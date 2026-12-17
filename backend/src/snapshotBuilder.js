import { config } from './config.js';
import {
  ARTICLE_MODELS,
  listAssetsByArticleModel,
  getAsset,
  getAssetChildren,
  getConfigurationItem,
  getAssetComment,
} from './omegaClient.js';

/**
 * Construction de l'instantane des donnees OMEGA.
 *
 * Parcourt OMEGA une seule fois (clusters -> VMs -> instances -> SI, details,
 * zones fonctionnelles) et renvoie un objet serialisable. C'est lance une fois
 * par jour par « npm run refresh » : l'application ne lit ensuite que ce fichier.
 * Seules les chaines completes cluster -> VM -> instance -> SI sont conservees.
 *
 * Format :
 *   meta      : date, duree, source, volumes, erreurs
 *   clusters  : { assetId: record }   (detail OMEGA, complete par la liste)
 *   vms       : { assetId: record }
 *   instances : { assetId: record }   (DEPARTMENT_PATH = etablissement)
 *   sis       : { assetId: record }
 *   children  : { parentId: [enfant normalise] }
 *               (cluster -> VMs, VM -> instances, instance -> UN SI)
 *   zones    : { siId: zone | null }  (JENKINS_FIELD_2 du configuration-item)
 *   comments : { siId: texte | null } (COMMENT_ASSET, SI uniquement, en texte brut)
 */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const unique = (arr) => [...new Set(arr)];

/** Libelle ARTICLE_MODEL normalise (espaces insecables, casse). */
const normModel = (value) => String(value).replace(/\u00A0/g, ' ').trim().toLowerCase();

/** Valeur « vide » OMEGA frequente : chaine vide, " -", "-", null -> null. */
function clean(value) {
  if (value == null) return null;
  const s = String(value).trim();
  return s === '' || s === '-' ? null : s;
}

// Longueur maximale conservee pour un commentaire (le fichier d'instantane reste leger).
const COMMENT_MAX_LENGTH = 1200;

/**
 * Nettoie un commentaire OMEGA en texte brut : le HTML eventuel est converti
 * (sauts de ligne conserves, balises supprimees), les entites courantes sont
 * decodees, et la longueur est plafonnee. Le navigateur n'affiche jamais ce
 * texte comme du HTML.
 * @param {string|null} value
 * @returns {string|null} texte brut, ou null si vide.
 */
export function sanitizeComment(value) {
  if (value == null) return null;
  let text = String(value)
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|li|tr|h[1-6])\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&') // en dernier : evite de decoder deux fois
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!text) return null;
  if (text.length > COMMENT_MAX_LENGTH) text = `${text.slice(0, COMMENT_MAX_LENGTH).trimEnd()}…`;
  return text;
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

  log('[refresh] Liste des clusters, des instances et des applications...');
  const [clusterList, instanceList, appList] = await Promise.all([
    withRetry(() => listAssetsByArticleModel(ARTICLE_MODELS.cluster)),
    withRetry(() => listAssetsByArticleModel(ARTICLE_MODELS.instance)),
    withRetry(() => listAssetsByArticleModel(ARTICLE_MODELS.application)),
  ]);

  const clusterRecords = new Map(clusterList.records.map((r) => [String(r.ASSET_ID), r]));
  const appRecords = new Map(appList.records.map((r) => [String(r.ASSET_ID), r]));
  // Le filtre « search » d'OMEGA peut etre approximatif : on ne garde que les records
  // dont l'ARTICLE_MODEL est exactement « instance » (ou absent de la liste).
  const instanceRecords = new Map(
    instanceList.records
      .filter((r) => {
        const model = r?.CATALOG_ASSET?.ARTICLE_MODEL;
        return model == null || normModel(model) === 'instance';
      })
      .map((r) => [String(r.ASSET_ID), r])
  );
  const clusterIds = [...clusterRecords.keys()];
  if (!clusterIds.length) {
    throw new Error('Aucun cluster renvoye par OMEGA : instantane non remplace.');
  }
  if (!instanceRecords.size) {
    throw new Error('Aucune instance renvoyee par OMEGA : instantane non remplace.');
  }
  log(
    `[refresh] ${clusterIds.length} clusters, ${instanceRecords.size} instances, ` +
      `${appRecords.size} applications.`
  );

  const childIdsOf = (id, allowed) =>
    unique((children[id] || []).map((c) => String(c.childId)).filter((x) => x && allowed.has(x)));

  // 1) Cluster -> VMs (« FAIT TOURNER »).
  const children = {};
  await runPool('clusters (liens)', clusterIds, async (id) => {
    children[id] = (await withRetry(() => getAssetChildren(id))).children;
  }, ctx);

  const vmIds = unique(
    clusterIds.flatMap((id) => (children[id] || []).map((c) => String(c.childId)).filter(Boolean))
  );
  log(`[refresh] ${vmIds.length} machines virtuelles.`);

  // 2) VM -> instances (« HEBERGE »). Une VM n'est jamais liee directement a un SI :
  //    on ne garde que les enfants qui sont des instances connues.
  await runPool('VMs (liens)', vmIds, async (id) => {
    children[id] = (await withRetry(() => getAssetChildren(id))).children;
  }, ctx);

  const instanceIds = unique(vmIds.flatMap((id) => childIdsOf(id, new Set(instanceRecords.keys()))));
  log(`[refresh] ${instanceIds.length} instances hebergees sur une VM.`);

  // 3) Instance -> SI (« INSTANCIE PAR »). Une instance peut renvoyer plusieurs fois le
  //    meme SI : on dedoublonne ; avec plusieurs SI distincts, le premier est retenu.
  await runPool('instances (liens)', instanceIds, async (id) => {
    children[id] = (await withRetry(() => getAssetChildren(id))).children;
  }, ctx);

  const appKeys = new Set(appRecords.keys());
  const instanceSi = {}; // instanceId -> siId
  for (const id of instanceIds) {
    const [first] = childIdsOf(id, appKeys);
    if (first) instanceSi[id] = first;
  }

  // 4) Elagage : on ne garde que les chaines completes cluster -> VM -> instance -> SI.
  const keptInstanceSet = new Set(Object.keys(instanceSi));
  for (const id of instanceIds) {
    children[id] = instanceSi[id]
      ? (children[id] || []).filter((c) => String(c.childId) === instanceSi[id]).slice(0, 1)
      : [];
  }
  const keptVmIds = [];
  for (const id of vmIds) {
    const kept = (children[id] || []).filter((c) => keptInstanceSet.has(String(c.childId)));
    children[id] = kept;
    if (kept.length) keptVmIds.push(id);
  }
  const keptVmSet = new Set(keptVmIds);
  const keptClusterIds = [];
  for (const id of clusterIds) {
    const kept = (children[id] || []).filter((c) => keptVmSet.has(String(c.childId)));
    children[id] = kept;
    if (kept.length) keptClusterIds.push(id);
  }
  // Une instance doit aussi etre hebergee par une VM d'un cluster retenu.
  const finalInstanceIds = unique(keptVmIds.flatMap((id) => (children[id] || []).map((c) => String(c.childId))));
  const siIds = unique(finalInstanceIds.map((id) => instanceSi[id]));
  log(
    `[refresh] Chaines completes : ${keptClusterIds.length} clusters, ${keptVmIds.length} VMs, ` +
      `${finalInstanceIds.length} instances, ${siIds.length} systemes d'information.`
  );
  if (!finalInstanceIds.length) {
    throw new Error('Aucune chaine cluster -> VM -> instance -> SI trouvee : instantane non remplace.');
  }

  // 5) Detail de chaque asset. La liste complete le detail s'il manque un champ
  //    (ex. DEPARTMENT_PATH).
  const clusters = {};
  const vms = {};
  const instances = {};
  const sis = {};
  const detail = async (id, listRecord) => {
    const full = await withRetry(() => getAsset(id)).catch((err) => {
      if (!listRecord) throw err;
      return null;
    });
    return { ...listRecord, ...full };
  };
  await runPool('clusters (detail)', keptClusterIds, async (id) => {
    clusters[id] = await detail(id, clusterRecords.get(id));
  }, ctx);
  await runPool('VMs (detail)', keptVmIds, async (id) => {
    vms[id] = await detail(id);
  }, ctx);
  await runPool('instances (detail)', finalInstanceIds, async (id) => {
    instances[id] = await detail(id, instanceRecords.get(id));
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

  // 5) Commentaire (COMMENT_ASSET) : UNIQUEMENT pour les SI (siIds). Un 404 signifie
  //    « pas de commentaire » et n'est pas compte comme une erreur.
  const comments = {};
  await runPool('SI (commentaire)', siIds, async (id) => {
    try {
      comments[id] = sanitizeComment(await withRetry(() => getAssetComment(id)));
    } catch (err) {
      if (err.status === 404) {
        comments[id] = null;
        return;
      }
      throw err;
    }
  }, ctx);

  if (siIds.length > 0 && ctx.errors === 0 && !Object.values(comments).some(Boolean)) {
    log(
      "[refresh] Attention : aucun commentaire trouve. Verifier le format de la reponse de " +
        'configuration-items/{id}/comment_asset (champ COMMENT_ASSET attendu).'
    );
  }

  // Relations conservees : uniquement celles de la chaine retenue.
  const keptChildren = {};
  for (const id of [...keptClusterIds, ...keptVmIds, ...finalInstanceIds]) {
    keptChildren[id] = children[id] || [];
  }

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
      counts: {
        clusters: keptClusterIds.length,
        vms: keptVmIds.length,
        instances: finalInstanceIds.length,
        sis: siIds.length,
      },
      calls: ctx.calls,
      errors: ctx.errors,
    },
    clusters,
    vms,
    instances,
    sis,
    children: keptChildren,
    zones,
    comments,
  };
}
