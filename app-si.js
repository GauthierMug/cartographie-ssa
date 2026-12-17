/* ===========================================================================
 * app-si.js — Frontend « Vue orientee SI » (parcours user-friendly).
 *
 * Nouveau flux (le SI d'abord, puis l'infrastructure) :
 *   1. Clic sur un etablissement (carte)
 *   2. -> liste des SI presents sur le HIA
 *   3. Clic sur un SI
 *   4. -> le(s) cluster(s) qui portent ce SI + leurs informations
 *        (plusieurs possibles : production / qualification / test...)
 *   5. Clic sur un cluster
 *   6. -> les VMs de CE cluster qui portent CE SI (intersection) + detail
 *
 * Le modele de donnees OMEGA va Cluster -> VM -> SI. Pour partir du SI il faut
 * connaitre toute la structure du HIA : on charge donc tout l'arbre du HIA
 * A L'OUVERTURE (modele eager) et on indexe les correspondances
 * SI -> clusters -> VMs en memoire. Les etapes suivantes sont alors exactes
 * et instantanees, sans appel « parents » (non disponible cote OMEGA).
 * ======================================================================== */

import * as api from './api.js';
import { HIA, renderPins, setActivePin } from './map.js';
import { toDisplayModel, typeLabel, esc, fuzzyScore } from './assets-model.js';
import { buildHiaTree, buildGlobalTree } from './tree-model.js';

// --- Etat ------------------------------------------------------------------
let currentController = null;

// Mode de navigation : 'loc' (par localisation, carte) ou 'si' (par SI).
let viewMode = 'loc';

/**
 * Arbre global (tous sites), construit une fois pour la vue par SI :
 *   globalTree = {
 *     sites:    Map<dept, { key, name }>  // non utilise directement ici
 *     clusters: Map<clusterId, { id, name, record, hia }>,
 *     vms:      Map<vmId, { id, name, clusterIds:Set, instanceIds:Set }>,
 *     sis:      Map<siId, { id, name, instanceCount,
 *                           // par HIA : instances du SI + HIA -> clusterId -> Set<vmId>
 *                           hias: Map<hiaKey, { hia, instances:[{id,name}],
 *                                               clusters: Map<clusterId, Set<vmId>> }> }>,
 *   }
 */
let globalTree = null;

/**
 * Arbre indexe du HIA courant, construit a l'ouverture :
 *   hiaTree = {
 *     clusters: Map<clusterId, { id, name, record }>,
 *     vms:      Map<vmId,      { id, name, clusterIds:Set, instanceIds:Set }>,
 *     instances: Map<instanceId, { id, siId, name, siName, zone, comment,
 *                                  clusters: Map<clusterId, Set<vmId>> }>,
 *   }
 * Pour une instance : instances.get(id).clusters donne les clusters qui la
 * portent, et pour chacun l'ensemble des VMs (de ce cluster) qui l'hebergent.
 */
let hiaTree = null;

const $ = (id) => document.getElementById(id);

function showPanel() {
  $('panel').classList.add('show');
  $('mapbox').hidden = true;
  $('si-home').hidden = true;
  window.scrollTo({ top: 0 });
}

/** Revient a l'accueil du mode courant (carte ou liste des SI). */
function showHome() {
  $('panel').classList.remove('show');
  setActivePin(-1);
  if (currentController) currentController.abort();
  if (overviewResizeHandler) {
    window.removeEventListener('resize', overviewResizeHandler);
    overviewResizeHandler = null;
  }
  if (viewMode === 'si') {
    $('mapbox').hidden = true;
    $('si-home').hidden = false;
  } else {
    $('mapbox').hidden = false;
    $('si-home').hidden = true;
  }
  window.scrollTo({ top: 0 });
}
// Conserve le nom showMap utilise ailleurs (bouton « Retour »).
const showMap = showHome;

function setBreadcrumb(parts) {
  const el = $('si-breadcrumb');
  // Au niveau racine (un seul element = le HIA), le fil d'Ariane ferait doublon
  // avec le titre de l'en-tete : on ne l'affiche qu'a partir de 2 niveaux.
  if (parts.length < 2) {
    el.innerHTML = '';
    return;
  }
  el.innerHTML = parts
    .map((p, i) =>
      p.onClick
        ? `<button class="crumb" data-crumb="${i}">${esc(p.label)}</button>`
        : `<span class="crumb-current">${esc(p.label)}</span>`
    )
    .join('<span class="crumb-sep"> › </span>');
  el.querySelectorAll('[data-crumb]').forEach((b) => {
    b.addEventListener('click', parts[+b.dataset.crumb].onClick);
  });
}

function renderLoading(msg) {
  $('si-content').innerHTML = `<div class="empty">⏳ ${esc(msg)}</div>`;
}
function renderError(err) {
  const detail = err?.detail ? `<br><small>${esc(err.detail)}</small>` : '';
  $('si-content').innerHTML =
    `<div class="empty">⚠️ ${esc(err?.message || 'Erreur inattendue.')}${detail}</div>`;
}

function fieldsToRows(fields) {
  return fields
    .map((f) => `<div class="row"><span>${esc(f.label)}</span><b>${esc(f.value ?? '—')}</b></div>`)
    .join('');
}

// --- Arbre complet (instantane quotidien) ----------------------------------

/**
 * Arbre allege (clusters, VMs, SI, relations, zones) fourni par le backend a
 * partir de l'instantane quotidien OMEGA. Une seule requete, gardee en memoire.
 * Volontairement SANS signal d'annulation : changer de vue ne doit pas
 * l'interrompre (la reponse sert a toutes les vues).
 */
let treePromise = null;
function loadTree() {
  if (!treePromise) {
    treePromise = api.getTree().catch((err) => {
      treePromise = null; // permet de reessayer a la prochaine ouverture
      throw err;
    });
  }
  return treePromise;
}

/** Arbre indexe du HIA (clusters -> VMs -> SI), deduit de l'arbre complet. */
async function loadHiaTree(hia) {
  return buildHiaTree(await loadTree(), hia);
}

// --- Etape 2 : liste des SI du HIA ----------------------------------------
async function openHia(hia, index) {
  if (currentController) currentController.abort();
  currentController = new AbortController();
  const { signal } = currentController;

  setActivePin(index);
  showPanel();
  $('si-title').textContent = hia.name;
  $('si-sub').textContent = `${hia.city} — systèmes d'information (source OMEGA)`;
  setBreadcrumb([{ label: hia.name }]);
  renderLoading("Chargement des systèmes d'information…");

  try {
    const tree = await loadHiaTree(hia);
    if (signal.aborted) return; // l'utilisateur a change de vue entre-temps
    hiaTree = tree;
    // Une entree de liste = un SI (une seule fois, meme s'il a plusieurs instances
    // sur ce site, ex. PROD et PREPROD), triee par nom.
    const siList = [...hiaTree.sis.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'));

    const overviewBtn = siList.length
      ? `<button type="button" class="overview-btn" id="overview-btn">${TREE_ICON}<span>Voir toutes les chaînes d'hébergement</span></button>`
      : '';
    const lis = siList
      .map(
        (s, k) =>
          `<li data-k="${k}"><span class="dot metier"></span>${esc(s.name)}` +
          (s.instances.length > 1 ? `<span class="vmn">${s.instances.length} instances</span>` : '') +
          `</li>`
      )
      .join('');

    $('si-content').innerHTML = siList.length
      ? overviewBtn +
        `<div class="section-title">Systèmes d'information</div>` +
        `<ul class="si-list" id="si-list">${lis}</ul>`
      : `<div class="empty">Aucun système d'information rattaché à cet établissement dans OMEGA.</div>`;

    if (siList.length) {
      $('si-list')
        .querySelectorAll('li')
        .forEach((li) =>
          li.addEventListener('click', () => openSi(hia, siList[+li.dataset.k]))
        );
      $('overview-btn').addEventListener('click', () => openOverview(hia));
    }
  } catch (err) {
    if (err?.name !== 'AbortError') renderError(err);
  }
}

// --- Etape 4 : cluster(s) qui portent le SI -------------------------------
async function openSi(hia, siEntry) {
  if (currentController) currentController.abort();
  currentController = new AbortController();
  const { signal } = currentController;

  setBreadcrumb([
    { label: hia.name, onClick: () => openHia(hia, HIA.indexOf(hia)) },
    { label: siEntry.name },
  ]);
  renderLoading('Chargement du système d\'information…');

  try {
    // Detail du SI (champs du mapping Application). Avec une seule instance sur le
    // site, le « Nom du SI » affiche est celui de l'instance ; avec plusieurs, on
    // garde le nom du SI et on liste les instances. Le reste vient de l'objet SI.
    const insts = siEntry.instances;
    const single = insts.length === 1;
    const siRecord = await api.getAsset(siEntry.siId, { signal });
    const siModel = toDisplayModel(siRecord, single ? { name: insts[0].name } : {});
    if (!single) siModel.fields.splice(1, 0, { label: 'Instances', value: insts.map((i) => i.name).join(', ') });

    // Clusters qui portent ce SI (indexes a l'ouverture du HIA).
    const clusterIds = [...siEntry.clusters.keys()];
    const clusterItems = clusterIds.map((cid) => hiaTree.clusters.get(cid)).filter(Boolean);

    const siDetail =
      `<div class="section-title">Système d'information</div>` +
      `<div class="si-detail show">` +
      `<div class="row"><span>Type</span><b>${esc(typeLabel(siModel.type))}</b></div>` +
      fieldsToRows(siModel.fields) +
      `</div>`;

    const clusterLis = clusterItems
      .map(
        (c, k) =>
          `<li data-k="${k}"><span class="dot prod"></span>${esc(c.name)}` +
          `<span class="vmn">${siEntry.clusters.get(c.id).size} VM</span></li>`
      )
      .join('');
    const clusterBlock = clusterItems.length
      ? `<div class="section-title" style="margin-top:22px">Cluster(s) hébergeant ce SI</div>` +
        `<ul class="si-list" id="si-list">${clusterLis}</ul>`
      : `<div class="section-title" style="margin-top:22px">Cluster(s) hébergeant ce SI</div>` +
        `<div class="empty">Aucun cluster rattaché à ce SI.</div>`;

    // Schema « Chaine d'hebergement » en arbre : SI -> Cluster -> Instance(s) -> VMs
    // (chaque objet une seule fois ; une fleche par relation). Les instances d'un
    // SI sur un site sont sur un meme cluster ; une instance peut avoir plusieurs VMs.
    const chainGroups = clusterItems.map((c) => ({
      cluster: { id: c.id, name: c.name },
      instances: insts
        .filter((i) => i.clusters.has(c.id))
        .map((i) => ({
          id: i.id,
          name: i.name,
          vms: [...i.clusters.get(c.id)].map((vid) => ({ id: vid, name: hiaTree.vms.get(vid)?.name || `VM ${vid}` })),
        })),
    }));
    const schema = clusterItems.length
      ? renderChainSchema({
          si: { id: siEntry.siId, name: siEntry.siName },
          groups: chainGroups,
        })
      : '';

    $('si-content').innerHTML = siDetail + clusterBlock + schema;

    if (clusterItems.length) {
      $('si-list')
        .querySelectorAll('li')
        .forEach((li) =>
          li.addEventListener('click', () => openCluster(hia, siEntry, clusterItems[+li.dataset.k]))
        );
      wireChainSchema({ hia, siEntry });
      // Fleches tracees apres le rendu, et recalculees au redimensionnement.
      requestAnimationFrame(drawChainLinks);
      if (overviewResizeHandler) window.removeEventListener('resize', overviewResizeHandler);
      overviewResizeHandler = drawChainLinks;
      window.addEventListener('resize', overviewResizeHandler);
    }
  } catch (err) {
    if (err?.name !== 'AbortError') renderError(err);
  }
}

/**
 * Fiches des VMs regroupees par instance : pour chaque instance, son nom en
 * en-tete puis les fiches techniques des VMs qui la font tourner.
 * @param {Array<{id,name}>} instances Instances du SI concernees.
 * @param {string[]} vmIds VMs affichees (meme ordre que vmModels).
 * @param {object[]} vmModels Modeles d'affichage des VMs (toDisplayModel).
 * @param {Map<string,{instanceIds:Set<string>}>} vmIndex Index des VMs (arbre).
 */
function vmBlocksByInstance(instances, vmIds, vmModels, vmIndex) {
  const block = (vm) =>
    `<div class="vm-detail show"><h5>${esc(vm.name || 'Machine virtuelle')}</h5>${fieldsToRows(vm.fields)}</div>`;
  const modelOf = new Map(vmIds.map((vid, k) => [vid, vmModels[k]]));
  const shown = new Set();

  const groups = (instances || [])
    .map((inst) => {
      const vids = vmIds.filter((vid) => vmIndex.get(vid)?.instanceIds?.has(inst.id));
      if (!vids.length) return '';
      vids.forEach((vid) => shown.add(vid));
      return (
        `<div class="vm-inst-group">` +
        `<div class="vm-inst-title chain-instance">` +
        `<span class="chain-ico" aria-hidden="true">${ICONS.instance}</span>` +
        `<span>Instance : <b>${esc(inst.name)}</b></span>` +
        `<span class="vmn">${vids.length} VM</span>` +
        `</div>` +
        vids.map((vid) => block(modelOf.get(vid))).join('') +
        `</div>`
      );
    })
    .join('');

  // VMs sans instance identifiee (cas improbable) : affichees a la suite.
  const rest = vmIds.filter((vid) => !shown.has(vid)).map((vid) => block(modelOf.get(vid))).join('');
  return groups + rest;
}

// --- Etape 6 : VMs de CE cluster qui portent CE SI ------------------------
async function openCluster(hia, siEntry, clusterItem) {
  if (currentController) currentController.abort();
  currentController = new AbortController();
  const { signal } = currentController;

  setBreadcrumb([
    { label: hia.name, onClick: () => openHia(hia, HIA.indexOf(hia)) },
    { label: siEntry.name, onClick: () => openSi(hia, siEntry) },
    { label: clusterItem.name },
  ]);
  renderLoading('Chargement du cluster et des machines virtuelles…');

  try {
    // Intersection : VMs de ce cluster qui portent ce SI (indexe).
    const vmIds = [...(siEntry.clusters.get(clusterItem.id) || new Set())];

    // Detail du cluster + detail de chaque VM concernee, en parallele.
    const [clusterRecord, vmModels] = await Promise.all([
      api.getAsset(clusterItem.id, { signal }),
      Promise.all(
        vmIds.map((vid) => {
          const ref = hiaTree.vms.get(vid);
          return api
            .getAsset(vid, { signal })
            .then((rec) => toDisplayModel(rec))
            .catch(() => ({
              type: 'vm',
              name: ref?.name,
              fields: [{ label: 'Nom de la VM', value: ref?.name }],
            }));
        })
      ),
    ]);

    const clusterModel = toDisplayModel(clusterRecord);

    const clusterDetail =
      `<div class="section-title">Cluster de virtualisation</div>` +
      `<div class="si-detail show">` +
      `<div class="row"><span>Type</span><b>${esc(typeLabel(clusterModel.type))}</b></div>` +
      fieldsToRows(clusterModel.fields) +
      `</div>`;

    const vmBlocks = vmModels.length
      ? vmBlocksByInstance(siEntry.instances, vmIds, vmModels, hiaTree.vms)
      : '<div class="empty">Aucune machine virtuelle de ce cluster ne porte ce SI.</div>';

    const vmTitle =
      `<div class="section-title" style="margin-top:22px">Machines virtuelles de ce cluster portant « ${esc(siEntry.name)} » (${vmModels.length})</div>`;

    // Le schema d'hebergement est desormais affiche sur la page du SI (etape 4),
    // pas ici : cette page se concentre sur le cluster et ses VMs.
    $('si-content').innerHTML = clusterDetail + vmTitle + vmBlocks;
  } catch (err) {
    if (err?.name !== 'AbortError') renderError(err);
  }
}

// --- Vue d'ensemble : toutes les chaines d'hebergement du HIA -------------
async function openOverview(hia) {
  if (currentController) currentController.abort();
  currentController = new AbortController();

  setBreadcrumb([
    { label: hia.name, onClick: () => openHia(hia, HIA.indexOf(hia)) },
    { label: "Vue d'ensemble" },
  ]);

  // L'arbre est deja charge (hiaTree) : on le projette sur la structure
  // attendue par renderOverview.
  const clusters = [...hiaTree.clusters.values()].map((c) => ({
    id: c.id,
    name: c.name,
    vmIds: new Set(
      [...hiaTree.vms.values()].filter((v) => v.clusterIds.has(c.id)).map((v) => v.id)
    ),
  }));
  const vmMap = new Map(
    [...hiaTree.vms.values()].map((v) => [v.id, { id: v.id, name: v.name, instanceIds: v.instanceIds }])
  );
  const instMap = new Map(
    [...hiaTree.instances.values()].map((i) => [
      i.id,
      { id: i.id, name: i.name, siId: i.siId, clusterIds: [...i.clusters.keys()] },
    ])
  );
  // SI uniques (plusieurs instances d'un meme SI partagent un seul noeud).
  const siMap = new Map();
  hiaTree.instances.forEach((i) => {
    if (!siMap.has(i.siId)) siMap.set(i.siId, { id: i.siId, name: i.siName });
  });

  renderOverview(hia, { clusters, vmMap, instMap, siMap, clusterMap: hiaTree.clusters });
}

// --- Icones SVG inline (charte navy/rouge) --------------------------------
const ICONS = {
  cluster: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/></svg>`,
  vm: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="13" height="10" rx="1.5"/><path d="M7 18h6M9 14v4"/><rect x="17" y="7" width="5" height="13" rx="1.2"/><path d="M19.5 10h.01M19.5 12h.01"/></svg>`,
  si: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4a2 2 0 1 1 4 0h3v3a2 2 0 1 1 0 4v4h-4a2 2 0 1 0-4 0H4v-4a2 2 0 1 0 0-4V4h5z"/></svg>`,
  instance: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 3 7.5l9 4.5 9-4.5z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/></svg>`,
};

/**
 * Icone « arbre de noeuds » du bouton de vue d'ensemble : 6 pastilles en 3
 * niveaux reliees entre elles. Une seule couleur, « currentColor », donc celle
 * du texte du bouton (bleu marine du site, qui vire au rouge au survol et
 * s'eclaircit en mode sombre). Chaque pastille a deux nuances : moitie gauche
 * attenuee, moitie droite pleine. Les traits s'arretent au bord des pastilles
 * pour ne pas transparaitre a travers la moitie attenuee.
 */
const TREE_ICON = (() => {
  const R = 64;
  const nodes = {
    a: [256, 64],
    b: [160, 256],
    c: [352, 256],
    d: [64, 448],
    e: [256, 448],
    f: [448, 448],
  };
  const links = [['a', 'b', 0.28], ['a', 'c', 0.4], ['b', 'd', 0.28], ['c', 'e', 0.4], ['c', 'f', 0.4]];

  // Trait entre deux pastilles, de bord a bord.
  const line = ([from, to, opacity]) => {
    const [x1, y1] = nodes[from];
    const [x2, y2] = nodes[to];
    const len = Math.hypot(x2 - x1, y2 - y1);
    const ux = (x2 - x1) / len;
    const uy = (y2 - y1) / len;
    const p = (v) => v.toFixed(1);
    return (
      `<line x1="${p(x1 + ux * R)}" y1="${p(y1 + uy * R)}" x2="${p(x2 - ux * R)}" y2="${p(y2 - uy * R)}" ` +
      `stroke="currentColor" stroke-opacity="${opacity}" stroke-width="30"/>`
    );
  };

  // Pastille : moitie gauche attenuee, moitie droite pleine.
  const dot = ([cx, cy]) =>
    `<path d="M${cx} ${cy - R}A${R} ${R} 0 0 0 ${cx} ${cy + R}Z" fill="currentColor" fill-opacity="0.55"/>` +
    `<path d="M${cx} ${cy - R}A${R} ${R} 0 0 1 ${cx} ${cy + R}Z" fill="currentColor"/>`;

  return (
    `<svg class="overview-ico" viewBox="0 0 512 512" aria-hidden="true" focusable="false">` +
    links.map(line).join('') +
    Object.values(nodes).map(dot).join('') +
    `</svg>`
  );
})();


/**
 * Schema de la chaine d'hebergement en arbre : SI -> Cluster(s) -> Instance(s) -> VMs.
 * Chaque objet n'apparait qu'une fois ; une fleche par relation (SI -> son
 * cluster, cluster -> chacune de ses instances, instance -> chacune de ses VMs),
 * tracees par drawChainLinks.
 * @param {{si, groups: Array<{cluster:{id,name},
 *          instances: Array<{id,name, vms:Array<{id,name}>}>}>}} p
 */
function renderChainSchema({ si, groups }) {
  const node = (kind, label, sub, dataAttr) =>
    `<button type="button" class="chain-node chain-${kind}" ${dataAttr}>` +
    `<span class="chain-ico">${ICONS[kind]}</span>` +
    `<span class="chain-label">${esc(label)}</span>` +
    `<span class="chain-sub">${esc(sub)}</span>` +
    `</button>`;

  const siNode = node('si', si.name, "Système d'information", `data-kind="si" data-node="s"`);

  // Un groupe par cluster : le cluster, puis ses instances, chacune suivie de ses VMs.
  const groupHtml = groups
    .map((g) => {
      const clusterNode = node(
        'cluster',
        g.cluster.name,
        'Cluster de virtualisation',
        `data-kind="cluster" data-id="${esc(g.cluster.id)}" data-name="${esc(g.cluster.name)}" data-node="c:${esc(g.cluster.id)}"`
      );
      const instGroups = g.instances
        .map((inst) => {
          const instNode = node('instance', inst.name, 'Instance', `data-kind="instance" data-node="i:${esc(inst.id)}"`);
          const vmNodes = inst.vms
            .map((vm) =>
              node(
                'vm',
                vm.name,
                'Machine virtuelle',
                `data-kind="vm" data-id="${esc(vm.id)}" data-name="${esc(vm.name)}" data-cluster-id="${esc(g.cluster.id)}" data-node="v:${esc(vm.id)}"`
              )
            )
            .join('');
          return `<div class="chain-inst-group">${instNode}<div class="chain-vms">${vmNodes}</div></div>`;
        })
        .join('');
      return `<div class="chain-group">${clusterNode}<div class="chain-insts">${instGroups}</div></div>`;
    })
    .join('');

  return (
    `<div class="chain" id="chain-schema">` +
    `<h5 class="chain-title">Chaîne d'hébergement</h5>` +
    `<div class="chain-scroll"><div class="chain-tree" id="chain-tree">` +
    `<svg class="chain-links" id="chain-links" aria-hidden="true"></svg>` +
    siNode +
    (groupHtml ? `<div class="chain-clusters">${groupHtml}</div>` : '') +
    `</div></div>` +
    `</div>`
  );
}

/**
 * Fleche de a (bord droit du depart) a b (bord gauche de l'arrivee), en SVG.
 * - Meme hauteur : trait droit.
 * - Sinon : coude a angles droits NETS (horizontal, vertical a mi-chemin,
 *   horizontal), sans arrondi.
 * La pointe est un triangle dessine explicitement (pas de « marker » SVG), qui
 * touche le bord de l'objet d'arrivee : rendu identique dans tous les navigateurs.
 * Les coordonnees sont calees sur la grille des pixels pour des traits nets.
 */
const ARROW_LEN = 8;
const ARROW_HALF = 4;
function linkSvg(a, b) {
  const px = (v) => Math.round(v) + 0.5; // trait de 1px net sur la grille des pixels
  const ax = Math.round(a.x);
  const bx = Math.round(b.x);
  const ay = px(a.y);
  const by = Math.abs(b.y - a.y) < 2 ? ay : px(b.y); // quasi alignes : trait droit
  const endX = bx - ARROW_LEN;
  const d =
    ay === by
      ? `M ${ax} ${ay} H ${endX}`
      : `M ${ax} ${ay} H ${px((ax + endX) / 2)} V ${by} H ${endX}`;
  const head = `M ${endX} ${by - ARROW_HALF} L ${bx} ${by} L ${endX} ${by + ARROW_HALF} Z`;
  return `<path d="${d}" class="ov-link"/><path d="${head}" class="ov-arrow"/>`;
}

/** Trace les fleches du schema en arbre : SI -> cluster(s) -> instances -> VMs. */
function drawChainLinks() {
  const tree = $('chain-tree');
  const svg = $('chain-links');
  if (!tree || !svg) return;
  const box = tree.getBoundingClientRect();
  svg.setAttribute('width', box.width);
  svg.setAttribute('height', box.height);
  svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);

  const pt = (el, side) => {
    const rc = el.getBoundingClientRect();
    return { x: (side === 'right' ? rc.right : rc.left) - box.left, y: rc.top + rc.height / 2 - box.top };
  };
  const link = (from, to) =>
    from && to ? linkSvg(pt(from, 'right'), pt(to, 'left')) : '';

  const si = tree.querySelector('[data-node="s"]');
  let paths = '';
  // SI -> chaque cluster ; cluster -> chacune de ses instances ; instance -> chacune de ses VMs.
  tree.querySelectorAll('.chain-group').forEach((g) => {
    const cl = g.querySelector(':scope > .chain-cluster');
    paths += link(si, cl);
    g.querySelectorAll('.chain-inst-group').forEach((ig) => {
      const inst = ig.querySelector(':scope > .chain-instance');
      paths += link(cl, inst);
      ig.querySelectorAll('.chain-vm').forEach((vm) => {
        paths += link(inst, vm);
      });
    });
  });
  svg.innerHTML = paths;
}

/** Cable les clics du schema (delegation d'evenements), sur la page du SI. */
function wireChainSchema(context) {
  const root = $('chain-schema');
  if (!root) return;
  root.querySelectorAll('.chain-node[data-kind]').forEach((btn) => {
    const kind = btn.dataset.kind;
    btn.addEventListener('click', () => {
      root.querySelectorAll('.chain-node').forEach((n) => n.classList.remove('sel'));
      btn.classList.add('sel');

      if (kind === 'si' || kind === 'instance') {
        // Reclic sur le SI ou l'instance : recharge sa vue (niveau courant).
        openSi(context.hia, context.siEntry);
      } else if (kind === 'cluster' || kind === 'vm') {
        // Cluster : descend vers ce cluster. VM : meme destination que le
        // cluster de sa ligne (VMs de ce cluster portant ce SI).
        const clusterId = kind === 'vm' ? btn.dataset.clusterId : btn.dataset.id;
        const clusterItem = hiaTree.clusters.get(clusterId);
        if (clusterItem) openCluster(context.hia, context.siEntry, clusterItem);
      }
    });
  });
}

// --- Vue d'ensemble : rendu 4 colonnes + connecteurs SVG ------------------

/**
 * Vue d'ensemble d'un site, en 4 colonnes : SI | Clusters | Instances | VMs.
 * Liens : SI -> Cluster, Cluster -> Instance, Instance -> VM.
 * Regles conservees : chaque objet n'apparait qu'une fois ; toutes les instances
 * d'un SI sur un site sont sur le meme cluster ; une instance peut tourner sur
 * plusieurs VMs (elle est alors centree sur elles) ; un SI peut avoir plusieurs
 * instances (PROD, PREPROD...) et est centre sur elles.
 */
function renderOverview(hia, graph) {
  const { vmMap, instMap, siMap, clusterMap } = graph;

  const card = (kind, id, label, sub) =>
    `<div class="ov-node chain-${kind}" data-node="${esc(id)}">` +
    `<span class="chain-ico">${ICONS[kind]}</span>` +
    `<span class="ov-text"><span class="chain-label">${esc(label)}</span>` +
    `<span class="chain-sub">${esc(sub)}</span></span>` +
    `</div>`;

  // --- Modele de placement : bandes par cluster -----------------------------
  // SI tries par nom ; chaque SI est range dans la bande du cluster de ses
  // instances. Les clusters suivent l'ordre du premier SI qui les utilise.
  const byName = (a, b) => a.name.localeCompare(b.name, 'fr');
  const sis = [...siMap.values()].sort(byName);
  const instsOfSi = new Map();
  [...instMap.values()].sort(byName).forEach((i) => {
    if (!instsOfSi.has(i.siId)) instsOfSi.set(i.siId, []);
    instsOfSi.get(i.siId).push(i);
  });

  const bands = []; // [{ cid, groups: [{ sid|null, insts: [instanceId] }] }]
  const bandOf = new Map();
  const siPlaced = new Set();
  sis.forEach((s) => {
    const perCluster = new Map();
    (instsOfSi.get(s.id) || []).forEach((i) => {
      const cid = i.clusterIds[0] ?? null;
      if (!perCluster.has(cid)) perCluster.set(cid, []);
      perCluster.get(cid).push(i.id);
    });
    perCluster.forEach((iids, cid) => {
      if (!bandOf.has(cid)) {
        const band = { cid, groups: [] };
        bandOf.set(cid, band);
        bands.push(band);
      }
      // Le SI n'est dessine qu'une fois (dans la bande de sa premiere instance).
      const sid = siPlaced.has(s.id) ? null : s.id;
      siPlaced.add(s.id);
      bandOf.get(cid).groups.push({ sid: sid && `s:${sid}`, insts: iids.map((x) => `i:${x}`) });
    });
  });

  // Chaque VM est rangee sous la premiere instance du site qu'elle heberge.
  const vmsOfInst = new Map();
  vmMap.forEach((v) => {
    const owner = [...v.instanceIds].find((iid) => instMap.has(iid));
    if (!owner) return;
    const key = `i:${owner}`;
    if (!vmsOfInst.has(key)) vmsOfInst.set(key, []);
    vmsOfInst.get(key).push(`v:${v.id}`);
  });

  // --- Colonnes (ordre DOM = ordre de placement, pour la lecture d'ecran) ---
  const order = { s: [], c: [], i: [], v: [] };
  bands.forEach((b) => {
    if (b.cid != null) order.c.push(b.cid);
    b.groups.forEach((g) => {
      if (g.sid) order.s.push(g.sid.slice(2));
      g.insts.forEach((iid) => {
        order.i.push(iid.slice(2));
        (vmsOfInst.get(iid) || []).forEach((vid) => order.v.push(vid.slice(2)));
      });
    });
  });

  const vmSub = (v) => {
    const names = [...v.instanceIds].map((i) => instMap.get(i)?.name).filter(Boolean);
    return names.length ? `Héberge : ${names.join(', ')}` : 'Machine virtuelle';
  };
  const siCol = order.s.map((id) => card('si', `s:${id}`, siMap.get(id).name, "Système d'information")).join('');
  const clusterCol = order.c
    .map((id) => card('cluster', `c:${id}`, clusterMap.get(id)?.name || `Cluster ${id}`, 'Cluster de virtualisation'))
    .join('');
  const instCol = order.i.map((id) => card('instance', `i:${id}`, instMap.get(id).name, 'Instance')).join('');
  const vmCol = order.v.map((id) => card('vm', `v:${id}`, vmMap.get(id).name, vmSub(vmMap.get(id)))).join('');

  $('si-content').innerHTML =
    `<div class="section-title">Toutes les chaînes d'hébergement</div>` +
    `<div class="ov-wrap ov-wrap-layout">` +
    `<svg class="ov-links" id="ov-links" aria-hidden="true"></svg>` +
    `<div class="ov-grid">` +
    `<div class="ov-col" id="ov-col-si"><div class="ov-col-head">Systèmes d'information</div>${siCol}</div>` +
    `<div class="ov-col ov-col-abs" id="ov-col-cluster"><div class="ov-col-head">Clusters</div>${clusterCol}</div>` +
    `<div class="ov-col ov-col-abs" id="ov-col-instance"><div class="ov-col-head">Instances</div>${instCol}</div>` +
    `<div class="ov-col ov-col-abs" id="ov-col-vm"><div class="ov-col-head">Serveurs virtuels</div>${vmCol}</div>` +
    `</div></div>`;

  // --- Liens : SI -> Cluster, Cluster -> Instance, Instance -> VM -----------
  const edges = [];
  const seen = new Set();
  const addEdge = (a, b) => {
    const k = `${a}->${b}`;
    if (seen.has(k)) return;
    seen.add(k);
    edges.push([a, b]);
  };
  instMap.forEach((i) =>
    i.clusterIds.forEach((cid) => {
      addEdge(`s:${i.siId}`, `c:${cid}`);
      addEdge(`c:${cid}`, `i:${i.id}`);
    })
  );
  vmMap.forEach((v) =>
    v.instanceIds.forEach((iid) => {
      if (instMap.has(iid)) addEdge(`i:${iid}`, `v:${v.id}`);
    })
  );

  const draw = () => {
    layoutOverview({ bands, vmsOfInst });
    drawOverviewLinks(edges);
  };
  requestAnimationFrame(draw);
  if (overviewResizeHandler) window.removeEventListener('resize', overviewResizeHandler);
  overviewResizeHandler = draw;
  window.addEventListener('resize', overviewResizeHandler);
}

/**
 * Positionne les 4 colonnes (SI | Clusters | Instances | VMs) par « bandes de
 * clusters » :
 *   - une bande par cluster, contenant ses SI, leurs instances et les VMs de
 *     celles-ci ; le cluster est centre sur sa bande ; les bandes ne se
 *     chevauchent pas ;
 *   - le creneau d'une instance a la hauteur de ses VMs empilees : l'instance
 *     est centree sur ses VMs (quel que soit leur nombre) ;
 *   - le creneau d'un SI regroupe ceux de ses instances : le SI est centre sur
 *     ses instances (PROD, PREPROD...).
 * @param {{bands: Array<{cid, groups: Array<{sid, insts: string[]}>}>, vmsOfInst: Map<string,string[]>}} model
 */
function layoutOverview({ bands, vmsOfInst }) {
  const wrap = $('ov-links')?.parentElement;
  const grid = wrap?.querySelector('.ov-grid');
  if (!wrap || !grid) return;

  const GAP = 12;
  const CLUSTER_GAP = 26;
  const gridTop = () => grid.getBoundingClientRect().top;
  const nodeEl = (id) => wrap.querySelector(`[data-node="${CSS.escape(id)}"]`);
  const cols = ['ov-col-si', 'ov-col-cluster', 'ov-col-instance', 'ov-col-vm'].map((id) => $(id));
  const idsOf = (col) => [...(col?.querySelectorAll('.ov-node') || [])].map((el) => el.getAttribute('data-node'));

  // Tous les noeuds en position absolue dans leur colonne (repere = haut de la
  // grille, les colonnes commencant toutes en haut).
  cols.forEach((col) => {
    if (!col) return;
    col.style.position = 'relative';
    col.querySelectorAll('.ov-node').forEach((el) => {
      el.style.position = 'absolute';
      el.style.left = '0';
      el.style.right = '0';
    });
  });

  const heightOf = (id) => (id ? nodeEl(id)?.offsetHeight || 0 : 0);
  const placed = new Map(); // id -> top
  const put = (id, top) => {
    const el = nodeEl(id);
    if (!el) return;
    el.style.top = `${Math.round(top)}px`;
    placed.set(id, top);
  };

  // Origine commune : sous l'en-tete de colonne le plus bas.
  const origin = Math.max(
    0,
    ...cols.filter(Boolean).map((col) => {
      const head = col.querySelector('.ov-col-head');
      return head ? head.getBoundingClientRect().bottom - gridTop() + 14 : 0;
    })
  );

  const stackH = (ids) => ids.reduce((s, id) => s + heightOf(id), 0) + Math.max(0, ids.length - 1) * GAP;
  const instSlot = (iid) => Math.max(heightOf(iid), stackH(vmsOfInst.get(iid) || []));
  const instsTotal = (insts) => insts.reduce((s, i) => s + instSlot(i), 0) + Math.max(0, insts.length - 1) * GAP;
  const groupSlot = (g) => Math.max(heightOf(g.sid), instsTotal(g.insts));

  let cursor = origin;
  let lastClusterBottom = origin;
  bands.forEach((b) => {
    const cid = b.cid != null ? `c:${b.cid}` : null;
    const total = b.groups.reduce((s, g) => s + groupSlot(g), 0) + Math.max(0, b.groups.length - 1) * GAP;
    const band = Math.max(total, heightOf(cid));

    let y = cursor + (band - total) / 2;
    b.groups.forEach((g) => {
      const slot = groupSlot(g);
      if (g.sid) put(g.sid, y + (slot - heightOf(g.sid)) / 2);
      let iy = y + (slot - instsTotal(g.insts)) / 2;
      g.insts.forEach((iid) => {
        const s = instSlot(iid);
        put(iid, iy + (s - heightOf(iid)) / 2);
        const vids = (vmsOfInst.get(iid) || []).filter((v) => !placed.has(v));
        let vy = iy + (s - stackH(vids)) / 2;
        vids.forEach((vid) => {
          put(vid, vy);
          vy += heightOf(vid) + GAP;
        });
        iy += s + GAP;
      });
      y += slot + GAP;
    });
    // Cluster centre verticalement entre le PREMIER et le DERNIER SI qui lui sont
    // lies (milieu de leurs centres). A defaut de SI dans la bande, centre de la bande.
    if (cid) {
      const siCenters = b.groups
        .filter((g) => g.sid && placed.has(g.sid))
        .map((g) => placed.get(g.sid) + heightOf(g.sid) / 2);
      const cy = siCenters.length
        ? (Math.min(...siCenters) + Math.max(...siCenters)) / 2
        : cursor + band / 2;
      // Jamais au-dessus du bas du cluster precedent.
      const top = Math.max(cy - heightOf(cid) / 2, lastClusterBottom);
      put(cid, top);
      lastClusterBottom = top + heightOf(cid) + GAP;
    }
    cursor += band + CLUSTER_GAP;
  });

  // Noeuds non rattaches (cas improbable) : empiles sous le reste de leur colonne.
  cols.forEach((col) => {
    let y = cursor;
    idsOf(col).forEach((id) => {
      if (placed.has(id)) return;
      put(id, y);
      y += heightOf(id) + GAP;
    });
  });

  // Hauteur du conteneur = bas du noeud le plus bas.
  let bottom = origin;
  placed.forEach((top, id) => {
    bottom = Math.max(bottom, top + heightOf(id));
  });
  wrap.style.height = `${Math.round(bottom + 4)}px`;
}

let overviewResizeHandler = null;

function drawOverviewLinks(edges) {
  const svg = $('ov-links');
  const wrap = svg?.parentElement;
  if (!svg || !wrap) return;

  const wrapRect = wrap.getBoundingClientRect();
  svg.setAttribute('width', wrapRect.width);
  svg.setAttribute('height', wrapRect.height);
  svg.setAttribute('viewBox', `0 0 ${wrapRect.width} ${wrapRect.height}`);

  const center = (id, side) => {
    const el = wrap.querySelector(`[data-node="${CSS.escape(id)}"]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      x: (side === 'right' ? r.right : r.left) - wrapRect.left,
      y: r.top + r.height / 2 - wrapRect.top,
    };
  };

  // Traits orthogonaux : horizontal, vertical (a mi-chemin), horizontal, avec des
  // angles droits arrondis, et une pointe de fleche a l'arrivee.
  const paths = edges
    .map(([from, to]) => {
      const a = center(from, 'right');
      const b = center(to, 'left');
      if (!a || !b) return '';
      return linkSvg(a, b);
    })
    .join('');

  svg.innerHTML = paths;
}

// ===========================================================================
// VUE PAR SI — liste de tous les SI (tous sites), puis sites / clusters / VMs
// ===========================================================================

/**
 * Charge et indexe l'arbre GLOBAL (tous les HIA/DC) pour la vue par SI.
 * Pour chaque SI, on connait tous les sites (HIA) ou il tourne, et pour chaque
 * site les clusters et les VMs concernes.
 */
async function loadGlobalTree() {
  return buildGlobalTree(await loadTree(), HIA);
}

// --- Encart de commentaire au survol d'un SI ---------------------------------
let siTooltipEl = null;

/** Encart unique, cree a la demande et reutilise pour tous les SI. */
function getSiTooltip() {
  if (!siTooltipEl) {
    siTooltipEl = document.createElement('div');
    siTooltipEl.className = 'si-tooltip';
    siTooltipEl.setAttribute('role', 'tooltip');
    siTooltipEl.hidden = true;
    document.body.appendChild(siTooltipEl);
  }
  return siTooltipEl;
}

/** Affiche le commentaire sous l'element survole (au-dessus s'il manque de place). */
function showSiTooltip(anchor, comment) {
  const tip = getSiTooltip();
  // Texte brut uniquement (echappe) : un commentaire OMEGA n'est jamais interprete comme du HTML.
  tip.innerHTML =
    `<div class="si-tooltip-title">Commentaire</div>` + `<div class="si-tooltip-body">${esc(comment)}</div>`;
  tip.hidden = false;

  const r = anchor.getBoundingClientRect();
  const margin = 8;
  const left = Math.min(Math.max(margin, r.left), window.innerWidth - tip.offsetWidth - margin);
  let top = r.bottom + 6;
  if (top + tip.offsetHeight > window.innerHeight - margin && r.top - tip.offsetHeight - 6 > margin) {
    top = r.top - tip.offsetHeight - 6;
  }
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

function hideSiTooltip() {
  if (siTooltipEl) siTooltipEl.hidden = true;
}

// Un defilement deplacerait la liste sous l'encart : on le masque.
window.addEventListener('scroll', hideSiTooltip, { passive: true });

/** Accueil de la vue par SI : barre de recherche + liste des SI (dedoublonnes). */
async function openSiHome() {
  if (currentController) currentController.abort();
  currentController = new AbortController();
  const { signal } = currentController;

  $('si-home-content').innerHTML = '<div class="empty">⏳ Chargement des systèmes d\'information…</div>';

  try {
    if (!globalTree) {
      const tree = await loadGlobalTree();
      if (signal.aborted) return; // l'utilisateur a change de vue entre-temps
      globalTree = tree;
    }
    const siList = [...globalTree.sis.values()].sort((a, b) => a.name.localeCompare(b.name));

    if (!siList.length) {
      $('si-home-content').innerHTML = `<div class="empty">Aucun système d'information dans OMEGA.</div>`;
      return;
    }

    // Barre de recherche + bouton de filtre + conteneur de liste (rempli par renderSiList).
    $('si-home-content').innerHTML =
      `<div class="si-search-row">` +
      `<div class="si-search">` +
      `<svg class="si-search-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>` +
      `<input type="search" id="si-search-input" placeholder="Rechercher un système d'information…" autocomplete="off" aria-label="Rechercher un système d'information">` +
      `</div>` +
      `<button type="button" class="si-filter-btn" id="si-filter-btn" aria-expanded="false" aria-controls="si-filter-panel">` +
      `<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="3,4 21,4 14,12.5 14,19 10,21 10,12.5"/></svg>` +
      `<span>Filtrer</span>` +
      `<span class="si-filter-badge" id="si-filter-badge" hidden></span>` +
      `</button>` +
      `</div>` +
      `<div class="si-filter-panel" id="si-filter-panel" hidden></div>` +
      `<div id="si-list-wrap"></div>`;

    // --- Filtre par zone fonctionnelle (JENKINS_FIELD_2) -------------------
    // Cle de regroupement des SI sans zone renseignee.
    const NO_ZONE = '__aucune_zone__';
    const selectedZones = new Set(); // cles de zones cochees (vide = pas de filtre)
    const zoneOf = (s) => s.zone || NO_ZONE; // zone fournie par l'instantane quotidien
    const zoneLabel = (key) => (key === NO_ZONE ? 'Non renseignée' : key);

    // (Re)construit la liste filtree et recable les clics.
    // Recherche tolerante : accents, casse, ordre des mots et fautes de frappe.
    // Les correspondances exactes passent d'abord, puis les approximatives
    // (tri stable : a score egal, l'ordre alphabetique de siList est conserve).
    // Le filtre par zone se combine avec la recherche (les deux doivent correspondre).
    const renderSiList = (filter = '') => {
      hideSiTooltip(); // la liste va etre reconstruite : l'encart ne doit pas rester affiche
      const q = filter.trim();
      const byZone = selectedZones.size
        ? siList.filter((s) => selectedZones.has(zoneOf(s)))
        : siList;
      const filtered = q
        ? byZone
            .map((s) => ({ s, score: fuzzyScore(q, s.name) }))
            .filter((x) => x.score !== null)
            .sort((a, b) => a.score - b.score)
            .map((x) => x.s)
        : byZone;

      const wrap = $('si-list-wrap');
      if (!filtered.length) {
        const zonesTxt = selectedZones.size ? ' dans les zones fonctionnelles sélectionnées' : '';
        wrap.innerHTML = q
          ? `<div class="empty">Aucun SI ne correspond à « ${esc(filter)} »${zonesTxt}.</div>`
          : `<div class="empty">Aucun SI${zonesTxt}.</div>`;
        return;
      }
      wrap.innerHTML =
        `<ul class="si-list" id="si-home-list">` +
        filtered
          .map(
            (s, k) =>
              `<li data-k="${k}"><span class="dot metier"></span>${esc(s.name)}` +
              `<span class="vmn">${s.instanceCount} instance${s.instanceCount > 1 ? 's' : ''}</span></li>`
          )
          .join('') +
        `</ul>`;
      wrap.querySelectorAll('li').forEach((li) => {
        const si = filtered[+li.dataset.k];
        li.addEventListener('click', () => {
          hideSiTooltip();
          openSiGlobal(si);
        });
        // Commentaire du SI (COMMENT_ASSET) : visible tant que la souris est sur le SI.
        // Aucun encart si le SI n'a pas de commentaire.
        if (si.comment) {
          li.addEventListener('mouseenter', () => showSiTooltip(li, si.comment));
          li.addEventListener('mouseleave', hideSiTooltip);
        }
      });
    };

    renderSiList('');
    const input = $('si-search-input');
    input.addEventListener('input', () => renderSiList(input.value));

    // --- Panneau de filtre : liste des zones disponibles ------------------
    const filterBtn = $('si-filter-btn');
    const filterPanel = $('si-filter-panel');
    const filterBadge = $('si-filter-badge');

    const updateBadge = () => {
      filterBadge.textContent = String(selectedZones.size);
      filterBadge.hidden = selectedZones.size === 0;
    };

    const setPanelOpen = (open) => {
      filterPanel.hidden = !open;
      filterBtn.setAttribute('aria-expanded', String(open));
    };

    /** Construit la liste des zones (avec le nombre de SI de chacune). */
    const buildZonePanel = () => {
      const counts = new Map();
      siList.forEach((s) => counts.set(zoneOf(s), (counts.get(zoneOf(s)) || 0) + 1));
      // Ordre alphabetique ; « Non renseignee » toujours en dernier.
      const keys = [...counts.keys()].sort((a, b) =>
        a === NO_ZONE ? 1 : b === NO_ZONE ? -1 : a.localeCompare(b, 'fr')
      );

      filterPanel.innerHTML =
        `<fieldset class="si-filter-fieldset"><legend>Zone fonctionnelle</legend>` +
        keys
          .map(
            (k) =>
              `<label class="si-zone-opt"><input type="checkbox" value="${esc(k)}"${selectedZones.has(k) ? ' checked' : ''}>` +
              `<span class="si-zone-name">${esc(zoneLabel(k))}</span>` +
              `<span class="vmn">${counts.get(k)}</span></label>`
          )
          .join('') +
        `</fieldset>` +
        `<button type="button" class="si-zone-reset" id="si-zone-reset">Réinitialiser le filtre</button>`;

      filterPanel.querySelectorAll('input[type="checkbox"]').forEach((cb) =>
        cb.addEventListener('change', () => {
          if (cb.checked) selectedZones.add(cb.value);
          else selectedZones.delete(cb.value);
          updateBadge();
          renderSiList(input.value);
        })
      );
      $('si-zone-reset').addEventListener('click', () => {
        selectedZones.clear();
        filterPanel.querySelectorAll('input[type="checkbox"]').forEach((cb) => (cb.checked = false));
        updateBadge();
        renderSiList(input.value);
      });
    };

    filterBtn.addEventListener('click', () => setPanelOpen(filterPanel.hidden));
    filterPanel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        setPanelOpen(false);
        filterBtn.focus();
      }
    });

    buildZonePanel();
  } catch (err) {
    if (err?.name !== 'AbortError') {
      $('si-home-content').innerHTML = `<div class="empty">⚠️ ${esc(err.message)}</div>`;
    }
  }
}

/** Vue par SI — niveau 2 : detail du SI + sites (HIA/DC) ou il tourne. */
async function openSiGlobal(siEntry) {
  if (currentController) currentController.abort();
  currentController = new AbortController();
  const { signal } = currentController;

  showPanel();
  $('si-title').textContent = siEntry.name;
  $('si-sub').textContent =
    `Système d'information — ${siEntry.instanceCount} instance(s) sur ${siEntry.hias.size} site(s)`;
  setBreadcrumb([{ label: 'Systèmes d\'information', onClick: () => backToSiHome() }, { label: siEntry.name }]);
  renderLoading('Chargement du système d\'information…');

  try {
    const siRecord = await api.getAsset(siEntry.id, { signal });
    const siModel = toDisplayModel(siRecord);

    const siDetail =
      `<div class="section-title">Système d'information</div>` +
      `<div class="si-detail show">` +
      `<div class="row"><span>Type</span><b>${esc(typeLabel(siModel.type))}</b></div>` +
      fieldsToRows(siModel.fields) +
      `</div>`;

    const siteEntries = [...siEntry.hias.values()];
    const siteLis = siteEntries
      .map(
        (e, k) =>
          `<li data-k="${k}"><span class="dot prod"></span>${esc(e.hia.name)}` +
          `<span class="vmn">${e.instances.length} instance${e.instances.length > 1 ? 's' : ''}</span></li>`
      )
      .join('');
    const siteBlock =
      `<div class="section-title" style="margin-top:22px">Sites hébergeant ce SI</div>` +
      `<ul class="si-list" id="si-list">${siteLis}</ul>`;

    $('si-content').innerHTML = siDetail + siteBlock;
    $('si-list')
      .querySelectorAll('li')
      .forEach((li) =>
        li.addEventListener('click', () => openSiSite(siEntry, siteEntries[+li.dataset.k]))
      );
  } catch (err) {
    if (err?.name !== 'AbortError') renderError(err);
  }
}

/** Vue par SI — niveau 3 : clusters d'un site portant ce SI. */
async function openSiSite(siEntry, siteEntry) {
  setBreadcrumb([
    { label: 'Systèmes d\'information', onClick: () => backToSiHome() },
    { label: siEntry.name, onClick: () => openSiGlobal(siEntry) },
    { label: siteEntry.hia.name },
  ]);

  const clusterIds = [...siteEntry.clusters.keys()];
  const clusterItems = clusterIds.map((cid) => globalTree.clusters.get(cid)).filter(Boolean);

  const lis = clusterItems
    .map(
      (c, k) =>
        `<li data-k="${k}"><span class="dot prod"></span>${esc(c.name)}` +
        `<span class="vmn">${siteEntry.clusters.get(c.id).size} VM</span></li>`
    )
    .join('');
  // Les instances sont indiquees sur la page suivante (VMs regroupees par instance).
  $('si-content').innerHTML =
    `<div class="section-title">Cluster(s) de ${esc(siteEntry.hia.name)} hébergeant « ${esc(siEntry.name)} »</div>` +
    `<ul class="si-list" id="si-list">${lis}</ul>`;
  $('si-list')
    .querySelectorAll('li')
    .forEach((li) =>
      li.addEventListener('click', () => openSiCluster(siEntry, siteEntry, clusterItems[+li.dataset.k]))
    );
}

/** Vue par SI — niveau 4 : VMs d'un cluster portant ce SI. */
async function openSiCluster(siEntry, siteEntry, clusterItem) {
  if (currentController) currentController.abort();
  currentController = new AbortController();
  const { signal } = currentController;

  setBreadcrumb([
    { label: 'Systèmes d\'information', onClick: () => backToSiHome() },
    { label: siEntry.name, onClick: () => openSiGlobal(siEntry) },
    { label: siteEntry.hia.name, onClick: () => openSiSite(siEntry, siteEntry) },
    { label: clusterItem.name },
  ]);
  renderLoading('Chargement du cluster et des machines virtuelles…');

  try {
    const vmIds = [...(siteEntry.clusters.get(clusterItem.id) || new Set())];
    const [clusterRecord, vmModels] = await Promise.all([
      api.getAsset(clusterItem.id, { signal }),
      Promise.all(
        vmIds.map((vid) => {
          const ref = globalTree.vms.get(vid);
          return api
            .getAsset(vid, { signal })
            .then((rec) => toDisplayModel(rec))
            .catch(() => ({ type: 'vm', name: ref?.name, fields: [{ label: 'Nom de la VM', value: ref?.name }] }));
        })
      ),
    ]);

    const clusterModel = toDisplayModel(clusterRecord);
    const clusterDetail =
      `<div class="section-title">Cluster de virtualisation</div>` +
      `<div class="si-detail show">` +
      `<div class="row"><span>Type</span><b>${esc(typeLabel(clusterModel.type))}</b></div>` +
      fieldsToRows(clusterModel.fields) +
      `</div>`;
    const vmBlocks = vmModels.length
      ? vmBlocksByInstance(siteEntry.instances, vmIds, vmModels, globalTree.vms)
      : '<div class="empty">Aucune machine virtuelle de ce cluster ne porte ce SI.</div>';
    const vmTitle =
      `<div class="section-title" style="margin-top:22px">Machines virtuelles portant « ${esc(siEntry.name)} » (${vmModels.length})</div>`;

    $('si-content').innerHTML = clusterDetail + vmTitle + vmBlocks;
  } catch (err) {
    if (err?.name !== 'AbortError') renderError(err);
  }
}

/** Retour a la liste des SI (accueil vue par SI). */
function backToSiHome() {
  showHome();
}

// --- Bascule de mode -------------------------------------------------------
function setViewMode(mode) {
  viewMode = mode;
  $('toggle-loc').classList.toggle('on', mode === 'loc');
  $('toggle-loc').setAttribute('aria-selected', String(mode === 'loc'));
  $('toggle-si').classList.toggle('on', mode === 'si');
  $('toggle-si').setAttribute('aria-selected', String(mode === 'si'));

  // Revient a l'accueil du mode.
  $('panel').classList.remove('show');
  setActivePin(-1);
  if (currentController) currentController.abort();

  if (mode === 'si') {
    $('mapbox').hidden = true;
    $('si-home').hidden = false;
    openSiHome();
  } else {
    $('si-home').hidden = true;
    $('mapbox').hidden = false;
  }
  window.scrollTo({ top: 0 });
}

// --- Initialisation --------------------------------------------------------
renderPins((hia, i) => openHia(hia, i));
$('back').addEventListener('click', showMap);
$('toggle-loc').addEventListener('click', () => setViewMode('loc'));
$('toggle-si').addEventListener('click', () => setViewMode('si'));

// Date de l'instantane affichee dans l'en-tete (les donnees OMEGA sont mises a
// jour une fois par jour, elles ne sont plus « en direct »).
api
  .getMeta()
  .then((meta) => {
    const date = new Date(meta.generatedAt).toLocaleString('fr-FR', {
      dateStyle: 'short',
      timeStyle: 'short',
    });
    // Aucune mention en mode demonstration ; la date n'apparait qu'avec les vraies donnees.
    $('sync-date').textContent = meta.source === 'mock' ? '' : ` · dernière mise à jour : ${date}`;
  })
  .catch(() => {
    $('sync-date').textContent = ' · données indisponibles';
    $('sync-dot').classList.add('off');
  });

$('logout-btn').addEventListener('click', async () => {
  try {
    await fetch('/auth/logout', { method: 'POST' });
  } finally {
    window.location.replace('/login.html');
  }
});
