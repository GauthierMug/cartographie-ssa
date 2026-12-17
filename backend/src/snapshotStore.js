import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { departmentOf } from './snapshotBuilder.js';

/**
 * Stockage de l'instantane des donnees OMEGA (fichier JSON).
 *
 * - writeSnapshot() ecrit dans un fichier temporaire puis le renomme : un
 *   rafraichissement interrompu ne corrompt jamais l'instantane en place.
 * - getStore() charge le fichier en memoire et le recharge tout seul quand il
 *   change : le serveur n'a PAS besoin d'etre redemarre apres un rafraichissement.
 */

const CHECK_INTERVAL_MS = 2000; // delai minimal entre deux verifications du fichier
let state = null; // { mtimeMs, snapshot, meta, tree }
let lastCheck = 0;

/** Ecrit l'instantane de facon atomique. */
export async function writeSnapshot(snapshot) {
  const file = config.snapshot.path;
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.promises.writeFile(tmp, JSON.stringify(snapshot), 'utf8');
  await fs.promises.rename(tmp, file);
  state = null; // force le rechargement au prochain acces
  lastCheck = 0;
}

/**
 * Arbre allege envoye au navigateur : tout ce qu'il faut pour construire les
 * vues (clusters, VMs, SI, relations, zones), sans les details d'affichage.
 */
function buildTree(s) {
  const nameOf = (rec, child, fallback) =>
    rec?.NETWORK_IDENTIFIER || child?.networkIdentifier || child?.assetTag || fallback;

  const clusters = Object.entries(s.clusters).map(([id, rec]) => ({
    id,
    name: nameOf(rec, null, `Cluster ${id}`),
  }));

  // Cluster -> VMs.
  const vms = new Map();
  for (const { id: cid } of clusters) {
    for (const child of s.children[cid] || []) {
      const vid = String(child.childId);
      if (!vms.has(vid)) {
        vms.set(vid, {
          id: vid,
          name: nameOf(s.vms?.[vid], child, `VM ${vid}`),
          clusterIds: [],
          instanceIds: [],
        });
      }
      const vm = vms.get(vid);
      if (!vm.clusterIds.includes(cid)) vm.clusterIds.push(cid);
    }
  }

  // VM -> instances, puis instance -> SI (un seul SI par instance).
  const instances = new Map();
  const sis = new Map();
  for (const vm of vms.values()) {
    for (const child of s.children[vm.id] || []) {
      const iid = String(child.childId);
      if (!vm.instanceIds.includes(iid)) vm.instanceIds.push(iid);
      if (!instances.has(iid)) {
        const rec = s.instances?.[iid];
        const siChild = (s.children[iid] || [])[0];
        if (!siChild) continue; // chaine incomplete : ignoree
        const siId = String(siChild.childId);
        instances.set(iid, {
          id: iid,
          name: nameOf(rec, child, `Instance ${iid}`),
          dept: departmentOf(rec),
          siId,
          vmIds: [],
        });
        if (!sis.has(siId)) {
          sis.set(siId, {
            id: siId,
            name: nameOf(s.sis?.[siId], siChild, `SI ${siId}`),
            zone: s.zones?.[siId] ?? null,
            comment: s.comments?.[siId] ?? null,
          });
        }
      }
      const inst = instances.get(iid);
      if (inst && !inst.vmIds.includes(vm.id)) inst.vmIds.push(vm.id);
    }
    vm.instanceIds = vm.instanceIds.filter((i) => instances.has(i));
  }

  return {
    clusters,
    vms: [...vms.values()].filter((v) => v.instanceIds.length),
    instances: [...instances.values()],
    sis: [...sis.values()],
  };
}

/** Charge (ou recharge si le fichier a change) l'instantane. null si absent. */
export function getStore() {
  const now = Date.now();
  if (state && now - lastCheck < CHECK_INTERVAL_MS) return state;
  lastCheck = now;

  const file = config.snapshot.path;
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return state; // fichier absent : on garde ce qui est deja en memoire (ou null)
  }
  if (state && state.mtimeMs === stat.mtimeMs) return state;

  try {
    const snapshot = JSON.parse(fs.readFileSync(file, 'utf8'));
    state = { mtimeMs: stat.mtimeMs, snapshot, meta: snapshot.meta, tree: buildTree(snapshot) };
    // eslint-disable-next-line no-console
    console.log(`[snapshot] Charge : donnees du ${snapshot.meta?.generatedAt} (${snapshot.meta?.source}).`);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(`[snapshot] Lecture impossible, ancien instantane conserve : ${err.message}`);
  }
  return state;
}
