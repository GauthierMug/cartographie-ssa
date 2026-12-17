/* ===========================================================================
 * tree-model.js — Construction des arbres de navigation a partir de l'arbre
 * allege renvoye par le backend (/api/assets/tree).
 *
 * Fonctions pures (aucun acces au DOM ni au reseau) : le backend fournit
 * l'integralite des relations Cluster -> VM -> Instance -> SI, on en deduit
 * ici les index utilises par les vues « Par localisation » et « Par SI ».
 *
 * Forme de l'arbre recu :
 *   { clusters:  [{ id, name }],
 *     vms:       [{ id, name, clusterIds: [], instanceIds: [] }],
 *     instances: [{ id, name, dept, siId, vmIds: [] }],
 *     sis:       [{ id, name, zone, comment }] }
 *
 * Le site d'une instance est donne par SON DEPARTMENT_PATH (« dept »), jamais
 * par celui du cluster. Une instance hors des sites connus est ignoree.
 * ======================================================================== */

/** Minuscules sans accents : « Bégin » et « BEGIN » sont equivalents. */
const norm = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Instance rattachee a un site si son DEPARTMENT_PATH contient le mot-cle du site. */
const matchesHia = (instance, hia) => norm(instance.dept).includes(norm(hia.dept));

/**
 * Arbre indexe d'UN site (vue « Par localisation »).
 *   clusters  : Map<clusterId, { id, name }>
 *   vms       : Map<vmId, { id, name, clusterIds:Set, instanceIds:Set }>
 *   instances : Map<instanceId, { id, siId, name, siName, zone, comment,
 *                                 clusters: Map<clusterId, Set<vmId>> }>
 *   sis       : Map<siId, { id, siId, name, siName, zone, comment,
 *                           instances: [instance], clusters: Map<clusterId, Set<vmId>> }>
 * @param {object} tree Arbre du backend.
 * @param {{dept: string}} hia Site selectionne.
 */
export function buildHiaTree(tree, hia) {
  const siInfo = new Map(tree.sis.map((s) => [s.id, s]));
  const clusterInfo = new Map(tree.clusters.map((c) => [c.id, c]));
  const siteInstances = new Map(tree.instances.filter((i) => matchesHia(i, hia)).map((i) => [i.id, i]));

  const clusters = new Map();
  const vms = new Map();
  tree.vms.forEach((v) => {
    const iids = v.instanceIds.filter((iid) => siteInstances.has(iid));
    const cids = v.clusterIds.filter((cid) => clusterInfo.has(cid));
    if (!iids.length || !cids.length) return;
    vms.set(v.id, { id: v.id, name: v.name, clusterIds: new Set(cids), instanceIds: new Set(iids) });
    cids.forEach((cid) => clusters.set(cid, { id: cid, name: clusterInfo.get(cid).name }));
  });

  const instances = new Map();
  vms.forEach((vm) => {
    vm.instanceIds.forEach((iid) => {
      if (!instances.has(iid)) {
        const inst = siteInstances.get(iid);
        const si = siInfo.get(inst.siId);
        instances.set(iid, {
          id: iid,
          siId: inst.siId,
          name: inst.name,
          siName: si?.name || `SI ${inst.siId}`,
          zone: si?.zone || null,
          comment: si?.comment || null,
          clusters: new Map(),
        });
      }
      const entry = instances.get(iid);
      vm.clusterIds.forEach((cid) => {
        if (!entry.clusters.has(cid)) entry.clusters.set(cid, new Set());
        entry.clusters.get(cid).add(vm.id);
      });
    });
  });

  // Regroupement par SI : un SI peut avoir plusieurs instances sur le meme site
  // (ex. PROD et PREPROD). « clusters » = union des clusters/VMs de ses instances.
  const sis = new Map();
  [...instances.values()]
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
    .forEach((inst) => {
      if (!sis.has(inst.siId)) {
        sis.set(inst.siId, {
          id: inst.siId,
          siId: inst.siId,
          name: inst.siName,
          siName: inst.siName,
          zone: inst.zone,
          comment: inst.comment,
          instances: [],
          clusters: new Map(),
        });
      }
      const entry = sis.get(inst.siId);
      entry.instances.push(inst);
      inst.clusters.forEach((vids, cid) => {
        if (!entry.clusters.has(cid)) entry.clusters.set(cid, new Set());
        vids.forEach((v) => entry.clusters.get(cid).add(v));
      });
    });

  return { clusters, vms, instances, sis };
}

/**
 * Arbre indexe GLOBAL (vue « Par SI ») : pour chaque SI, ses instances, les
 * sites ou elles tournent et, par site, les clusters et VMs concernes.
 *   sis : Map<siId, { id, name, zone, comment, instanceCount,
 *                     hias: Map<hiaKey, { hia, instances: [{id, name}],
 *                                         clusters: Map<clusterId, Set<vmId>> }> }>
 * @param {object} tree Arbre du backend.
 * @param {Array<{key: string, dept: string}>} hiaList Liste des sites connus.
 */
export function buildGlobalTree(tree, hiaList) {
  const siInfo = new Map(tree.sis.map((s) => [s.id, s]));
  const clusterInfo = new Map(tree.clusters.map((c) => [c.id, c]));

  // Chaque instance est rattachee au premier site dont le mot-cle correspond.
  const instanceHia = new Map();
  const instanceInfo = new Map();
  tree.instances.forEach((i) => {
    const hia = hiaList.find((h) => matchesHia(i, h));
    if (!hia) return; // instance hors des sites de la carte : ignoree
    instanceHia.set(i.id, hia);
    instanceInfo.set(i.id, i);
  });

  const clusters = new Map();
  const vms = new Map();
  const sis = new Map();
  tree.vms.forEach((v) => {
    const iids = v.instanceIds.filter((iid) => instanceHia.has(iid));
    const cids = v.clusterIds.filter((cid) => clusterInfo.has(cid));
    if (!iids.length || !cids.length) return;
    vms.set(v.id, { id: v.id, name: v.name, clusterIds: new Set(cids), instanceIds: new Set(iids) });
    cids.forEach((cid) => clusters.set(cid, { id: cid, name: clusterInfo.get(cid).name }));

    iids.forEach((iid) => {
      const inst = instanceInfo.get(iid);
      const hia = instanceHia.get(iid);
      if (!sis.has(inst.siId)) {
        const info = siInfo.get(inst.siId);
        sis.set(inst.siId, {
          id: inst.siId,
          name: info?.name || `SI ${inst.siId}`,
          zone: info?.zone || null,
          comment: info?.comment || null,
          instanceIds: new Set(),
          hias: new Map(),
        });
      }
      const entry = sis.get(inst.siId);
      entry.instanceIds.add(iid);
      if (!entry.hias.has(hia.key)) entry.hias.set(hia.key, { hia, instances: [], clusters: new Map() });
      const hiaEntry = entry.hias.get(hia.key);
      if (!hiaEntry.instances.some((x) => x.id === iid)) hiaEntry.instances.push({ id: iid, name: inst.name });
      cids.forEach((cid) => {
        if (!hiaEntry.clusters.has(cid)) hiaEntry.clusters.set(cid, new Set());
        hiaEntry.clusters.get(cid).add(v.id);
      });
    });
  });

  sis.forEach((s) => {
    s.instanceCount = s.instanceIds.size;
  });

  return { clusters, vms, sis };
}
