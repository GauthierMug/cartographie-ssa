/* ===========================================================================
 * tree-model.js — Construction des arbres de navigation a partir de l'arbre
 * allege renvoye par le backend (/api/assets/tree).
 *
 * Fonctions pures (aucun acces au DOM ni au reseau) : le backend fournit
 * l'integralite des relations Cluster -> VM -> SI, on en deduit ici les index
 * utilises par les vues « Par localisation » et « Par SI ».
 *
 * Forme de l'arbre recu :
 *   { clusters: [{ id, name, dept }],
 *     vms:      [{ id, name, clusterIds: [], siIds: [] }],
 *     sis:      [{ id, name, zone }] }
 * ======================================================================== */

/** Cluster rattache a un HIA si son DEPARTMENT_PATH contient le mot-cle du HIA. */
const matchesHia = (cluster, hia) =>
  (cluster.dept || '').toLowerCase().includes(hia.dept.toLowerCase());

/**
 * Arbre indexe d'UN site (vue « Par localisation »).
 *   clusters : Map<clusterId, { id, name }>
 *   vms      : Map<vmId, { id, name, clusterIds:Set, siIds:Set }>
 *   sis      : Map<siId, { id, name, zone, clusters: Map<clusterId, Set<vmId>> }>
 * @param {object} tree Arbre du backend.
 * @param {{dept: string}} hia Site selectionne.
 */
export function buildHiaTree(tree, hia) {
  const siInfo = new Map(tree.sis.map((s) => [s.id, s]));

  const clusters = new Map();
  tree.clusters.filter((c) => matchesHia(c, hia)).forEach((c) => {
    clusters.set(c.id, { id: c.id, name: c.name });
  });

  // Seules les VMs des clusters du site sont retenues.
  const vms = new Map();
  tree.vms.forEach((v) => {
    const cids = v.clusterIds.filter((cid) => clusters.has(cid));
    if (!cids.length) return;
    vms.set(v.id, { id: v.id, name: v.name, clusterIds: new Set(cids), siIds: new Set(v.siIds) });
  });

  const sis = new Map();
  vms.forEach((vm) => {
    vm.siIds.forEach((sid) => {
      if (!sis.has(sid)) {
        const info = siInfo.get(sid);
        sis.set(sid, {
          id: sid,
          name: info?.name || `SI ${sid}`,
          zone: info?.zone || null,
          clusters: new Map(),
        });
      }
      const entry = sis.get(sid);
      vm.clusterIds.forEach((cid) => {
        if (!entry.clusters.has(cid)) entry.clusters.set(cid, new Set());
        entry.clusters.get(cid).add(vm.id);
      });
    });
  });

  return { clusters, vms, sis };
}

/**
 * Arbre indexe GLOBAL (vue « Par SI ») : pour chaque SI, les sites ou il tourne
 * et, par site, les clusters et VMs concernes.
 *   sis : Map<siId, { id, name, zone,
 *                     hias: Map<hiaKey, { hia, clusters: Map<clusterId, Set<vmId>> }> }>
 * @param {object} tree Arbre du backend.
 * @param {Array<{key: string, dept: string}>} hiaList Liste des sites connus.
 */
export function buildGlobalTree(tree, hiaList) {
  const siInfo = new Map(tree.sis.map((s) => [s.id, s]));

  // Chaque cluster est rattache au premier site dont le mot-cle correspond.
  const clusters = new Map();
  const clusterHia = new Map();
  tree.clusters.forEach((c) => {
    const hia = hiaList.find((h) => matchesHia(c, h));
    if (!hia) return; // cluster non rattache a un site connu
    clusters.set(c.id, { id: c.id, name: c.name, hia });
    clusterHia.set(c.id, hia);
  });

  const vms = new Map();
  tree.vms.forEach((v) => {
    const cids = v.clusterIds.filter((cid) => clusters.has(cid));
    if (!cids.length) return;
    vms.set(v.id, { id: v.id, name: v.name, clusterIds: new Set(cids), siIds: new Set(v.siIds) });
  });

  const sis = new Map();
  vms.forEach((vm) => {
    vm.siIds.forEach((sid) => {
      if (!sis.has(sid)) {
        const info = siInfo.get(sid);
        sis.set(sid, {
          id: sid,
          name: info?.name || `SI ${sid}`,
          zone: info?.zone || null,
          hias: new Map(),
        });
      }
      const entry = sis.get(sid);
      // Rattache la VM a chaque (site, cluster) auquel elle appartient.
      vm.clusterIds.forEach((cid) => {
        const hia = clusterHia.get(cid);
        if (!hia) return;
        if (!entry.hias.has(hia.key)) entry.hias.set(hia.key, { hia, clusters: new Map() });
        const hiaEntry = entry.hias.get(hia.key);
        if (!hiaEntry.clusters.has(cid)) hiaEntry.clusters.set(cid, new Set());
        hiaEntry.clusters.get(cid).add(vm.id);
      });
    });
  });

  return { clusters, vms, sis };
}
