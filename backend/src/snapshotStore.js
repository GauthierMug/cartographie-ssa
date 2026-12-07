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
  const clusters = Object.entries(s.clusters).map(([id, rec]) => ({
    id,
    name: rec.NETWORK_IDENTIFIER || `Cluster ${id}`,
    dept: departmentOf(rec),
  }));

  // Cluster -> VMs.
  const vms = new Map();
  for (const { id: cid } of clusters) {
    for (const child of s.children[cid] || []) {
      const vid = String(child.childId);
      if (!vms.has(vid)) {
        vms.set(vid, {
          id: vid,
          name: child.networkIdentifier || child.assetTag || `VM ${vid}`,
          clusterIds: [],
          siIds: [],
        });
      }
      const vm = vms.get(vid);
      if (!vm.clusterIds.includes(cid)) vm.clusterIds.push(cid);
    }
  }

  // VM -> SI.
  const sis = new Map();
  for (const vm of vms.values()) {
    for (const child of s.children[vm.id] || []) {
      const sid = String(child.childId);
      if (!vm.siIds.includes(sid)) vm.siIds.push(sid);
      if (!sis.has(sid)) {
        sis.set(sid, {
          id: sid,
          name: child.networkIdentifier || child.assetTag || `SI ${sid}`,
          zone: s.zones?.[sid] ?? null,
        });
      }
    }
  }

  return { clusters, vms: [...vms.values()], sis: [...sis.values()] };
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
