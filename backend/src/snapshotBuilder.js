import { config } from './config.js';
import {
  ARTICLE_MODELS,
  listAssetsByArticleModel,
  getAsset,
  getAssetChildren,
  getConfigurationItem,
} from './omegaClient.js';

/**
 * Construction de l'instantane des donnees OMEGA.
 *
 * Parcourt OMEGA une seule fois (clusters -> VMs -> SI, details, zones
 * fonctionnelles) et renvoie un objet serialisable. C'est lance une fois par
 * jour par « npm run refresh » : l'application ne lit ensuite que ce fichier.
 *
 * Format :
 *   meta     : date, duree, source, volumes, erreurs
 *   clusters : { assetId: record }   (detail OMEGA, complete par la liste)
 *   vms      : { assetId: record }
 *   sis      : { assetId: record }
 *   children : { parentId: [enfant normalise] }  (cluster -> VMs, VM -> SI)
 *   zones    : { siId: zone | null }  (JENKINS_FIELD_2 du configuration-item)
 */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const unique = (arr) => [...new Set(arr)];

/** Valeur « vide » OMEGA frequente : chaine vide, " -", "-", null -> null. */
function clean(value) {
  if (value == null) return null;
  const s = String(value).trim();
  return s === '' || s === '-' ? null : s;
}

/** Localisation d'un record (racine ou objet DEPARTMENT), comme cote navigateur. */
export function departmentOf(record) {
  return clean(record?.DEPARTMENT_PATH) || clean(record?.DEPARTMENT?.DEPARTMENT_PATH) || null;
}

/** Relance un appel en cas d'erreur transitoire (sauf erreurs « definitives »). */
async function withRetry(fn, attempts = 3) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if ([400, 401, 403, 404].includes(err.status) || i === attempts) break;
      await sleep(500 * i);
    }
  }
  throw lastErr;
}

/**
 * Applique fn a chaque identifiant avec au plus `concurrency` appels en
 * parallele. Une erreur sur un element est comptee mais n'arrete pas le lot.
 */
async function runPool(label, ids, fn, ctx) {
  const step = Math.max(1, Math.floor(ids.length / 10));
  let next = 0;
  let done = 0;

  const worker = async () => {
    while (next < ids.length) {
      const id = ids[next++];
      try {
        await fn(id);
      } catch (err) {
        ctx.errors += 1;
        // On limite le bruit : seules les premieres erreurs sont detaillees.
        if (ctx.errors <= 20) ctx.log(`[refresh]   ! ${label} ${id} : ${err.message}`);
      }
      done += 1;
      if (done % step === 0 || done === ids.length) {
        ctx.log(`[refresh] ${label} : ${done}/${ids.length}`);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(ctx.concurrency, ids.length) }, worker));
  ctx.calls += ids.length;
}

/**
 * Construit l'instantane complet.
 * @param {{log?: (msg: string) => void}} [options]
 * @returns {Promise<object>} instantane pret a etre ecrit par writeSnapshot().
 * @throws si OMEGA ne renvoie rien d'exploitable ou si trop d'appels echouent
 *         (l'appelant doit alors conserver l'ancien instantane).
 */
export async function buildSnapshot({ log = () => {} } = {}) {
  const startedAt = Date.now();
  const ctx = { errors: 0, calls: 0, concurrency: config.refresh.concurrency, log };

  log('[refresh] Liste des clusters et des applications...');
  const [clusterList, appList] = await Promise.all([
    withRetry(() => listAssetsByArticleModel(ARTICLE_MODELS.cluster)),
    withRetry(() => listAssetsByArticleModel(ARTICLE_MODELS.application)),
  ]);

  const clusterRecords = new Map(clusterList.records.map((r) => [String(r.ASSET_ID), r]));
  const appRecords = new Map(appList.records.map((r) => [String(r.ASSET_ID), r]));
  const clusterIds = [...clusterRecords.keys()];
  if (!clusterIds.length) {
    throw new Error('Aucun cluster renvoye par OMEGA : instantane non remplace.');
  }
  log(`[refresh] ${clusterIds.length} clusters, ${appRecords.size} applications.`);

  // 1) Cluster -> VMs, puis 2) VM -> SI (relations « FAIT TOURNER »).
  const children = {};
  await runPool('clusters (liens)', clusterIds, async (id) => {
    children[id] = (await withRetry(() => getAssetChildren(id))).children;
  }, ctx);

  const vmIds = unique(
    clusterIds.flatMap((id) => (children[id] || []).map((c) => String(c.childId)).filter(Boolean))
  );
  log(`[refresh] ${vmIds.length} machines virtuelles.`);
  await runPool('VMs (liens)', vmIds, async (id) => {
    children[id] = (await withRetry(() => getAssetChildren(id))).children;
  }, ctx);

  const siIds = unique([
    ...appRecords.keys(),
    ...vmIds.flatMap((id) => (children[id] || []).map((c) => String(c.childId)).filter(Boolean)),
  ]);
  log(`[refresh] ${siIds.length} systemes d'information.`);

  // 3) Detail de chaque asset. Pour les clusters et les SI, la liste complete
  //    le champ s'il manque dans le detail (ex. DEPARTMENT_PATH).
  const clusters = {};
  const vms = {};
  const sis = {};
  const detail = async (id, listRecord) => {
    const full = await withRetry(() => getAsset(id)).catch((err) => {
      if (!listRecord) throw err;
      return null;
    });
    return { ...listRecord, ...full };
  };
  await runPool('clusters (detail)', clusterIds, async (id) => {
    clusters[id] = await detail(id, clusterRecords.get(id));
  }, ctx);
  await runPool('VMs (detail)', vmIds, async (id) => {
    vms[id] = await detail(id);
  }, ctx);
  await runPool('SI (detail)', siIds, async (id) => {
    sis[id] = await detail(id, appRecords.get(id));
  }, ctx);

  // 4) Zone fonctionnelle (JENKINS_FIELD_2) lue sur le configuration-item.
  const zones = {};
  await runPool('SI (zone fonctionnelle)', siIds, async (id) => {
    const ci = await withRetry(() => getConfigurationItem(id));
    zones[id] = clean(ci?.JENKINS_FIELD_2);
  }, ctx);

  // La zone lue sur le configuration-item fait foi : on la reporte dans la fiche du SI
  // pour qu'elle s'affiche meme si le detail de l'asset ne contient pas ce champ.
  for (const [id, zone] of Object.entries(zones)) {
    if (zone && sis[id]) sis[id] = { ...sis[id], JENKINS_FIELD_2: zone };
  }

  if (siIds.length > 0 && ctx.errors === 0 && !Object.values(zones).some(Boolean)) {
    log(
      '[refresh] Attention : aucune zone fonctionnelle trouvee. Verifier que JENKINS_FIELD_2 ' +
        'est bien a la racine de la reponse configuration-items/{id}.'
    );
  }

  // Trop d'erreurs : on prefere garder l'instantane de la veille.
  const ratio = ctx.calls ? ctx.errors / ctx.calls : 0;
  if (ratio > config.refresh.maxErrorRatio) {
    throw new Error(
      `${ctx.errors} appels en erreur sur ${ctx.calls} (${(ratio * 100).toFixed(1)} %), ` +
        `au-dela du seuil de ${(config.refresh.maxErrorRatio * 100).toFixed(1)} % : ` +
        `instantane non remplace.`
    );
  }

  return {
    meta: {
      version: 1,
      generatedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
      source: config.omega.mock ? 'mock' : 'omega',
      counts: { clusters: clusterIds.length, vms: vmIds.length, sis: siIds.length },
      calls: ctx.calls,
      errors: ctx.errors,
    },
    clusters,
    vms,
    sis,
    children,
    zones,
  };
}
