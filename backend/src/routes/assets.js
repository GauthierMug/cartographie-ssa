import { Router } from 'express';
import { ARTICLE_MODELS, getAssetLinks } from '../omegaClient.js';
import { getStore } from '../snapshotStore.js';

export const assetsRouter = Router();

/**
 * Les donnees sont lues dans l'instantane quotidien (voir « npm run refresh »),
 * jamais directement dans OMEGA : les reponses sont donc immediates.
 */

/** Renvoie l'instantane charge, ou leve une erreur 503 s'il n'existe pas encore. */
function store() {
  const s = getStore();
  if (!s) {
    const err = new Error(
      "Aucune donnee disponible : l'instantane OMEGA n'a pas encore ete genere " +
        '(lancer « npm run refresh » sur le serveur).'
    );
    err.status = 503;
    throw err;
  }
  return s;
}

/** Enveloppe un handler pour propager les erreurs vers le middleware Express. */
const wrap = (fn) => (req, res, next) => {
  try {
    Promise.resolve(fn(req, res, next)).catch(next);
  } catch (err) {
    next(err);
  }
};

/** Construit une reponse de liste normalisee pour le frontend. */
function listResponse(articleModel, byId) {
  const records = Object.values(byId);
  return {
    articleModel,
    count: records.length,
    totalRecordCount: records.length,
    pages: 1,
    records,
  };
}

// --- Informations sur l'instantane -----------------------------------------

// Date de generation, source et volumes (leger : sert a l'en-tete du site).
assetsRouter.get(
  '/meta',
  wrap((_req, res) => {
    res.json(store().meta);
  })
);

// Arbre complet allege : clusters, VMs, SI, relations et zones fonctionnelles.
// Le navigateur construit toutes ses vues a partir de cette unique reponse.
assetsRouter.get(
  '/tree',
  wrap((_req, res) => {
    const { meta, tree } = store();
    res.json({ generatedAt: meta?.generatedAt ?? null, ...tree });
  })
);

// --- Listes par type d'item ------------------------------------------------

assetsRouter.get(
  '/clusters',
  wrap((_req, res) => {
    res.json(listResponse(ARTICLE_MODELS.cluster, store().snapshot.clusters));
  })
);

assetsRouter.get(
  '/virtual-servers',
  wrap((_req, res) => {
    res.json(listResponse(ARTICLE_MODELS.virtualServer, store().snapshot.vms));
  })
);

assetsRouter.get(
  '/instances',
  wrap((_req, res) => {
    res.json(listResponse(ARTICLE_MODELS.instance, store().snapshot.instances || {}));
  })
);

assetsRouter.get(
  '/applications',
  wrap((_req, res) => {
    res.json(listResponse(ARTICLE_MODELS.application, store().snapshot.sis));
  })
);

// --- Detail et liens d'un asset -------------------------------------------
// Place APRES les routes nommees pour ne pas capturer « tree », « clusters », etc.

// Enfants directs normalises d'un asset (Cluster -> VMs, VM -> Applications).
assetsRouter.get(
  '/:id/children',
  wrap((req, res) => {
    const id = String(req.params.id);
    const children = store().snapshot.children[id] || [];
    res.json({ parentId: id, count: children.length, children });
  })
);

// Relations brutes (structure OMEGA item-links). Seule route qui interroge
// OMEGA en direct : utile au diagnostic, non utilisee par le frontend.
assetsRouter.get(
  '/:id/item-links',
  wrap(async (req, res) => {
    res.json(await getAssetLinks(req.params.id));
  })
);

assetsRouter.get(
  '/:id',
  wrap((req, res) => {
    const id = String(req.params.id);
    const { clusters, vms, instances, sis } = store().snapshot;
    const record = clusters[id] ?? vms[id] ?? instances?.[id] ?? sis[id];
    if (!record) {
      const err = new Error(`Asset ${id} introuvable.`);
      err.status = 404;
      throw err;
    }
    res.json(record);
  })
);
