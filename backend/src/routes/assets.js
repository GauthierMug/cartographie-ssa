import { Router } from 'express';
import {
  ARTICLE_MODELS,
  listAssetsByArticleModel,
  getAsset,
  getAssetLinks,
  getAssetChildren,
} from '../omegaClient.js';

export const assetsRouter = Router();

/**
 * Enveloppe un handler async pour propager les erreurs vers le middleware Express.
 */
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

/**
 * Construit une reponse de liste normalisee pour le frontend.
 */
function listResponse(articleModel, { records, totalRecordCount, pages }) {
  return {
    articleModel,
    count: records.length,
    totalRecordCount,
    pages,
    records,
  };
}

// --- Listes par type d'item ------------------------------------------------
// Chaque endpoint parcourt toutes les pages OMEGA (suivi de « @next »).

assetsRouter.get(
  '/clusters',
  wrap(async (_req, res) => {
    const data = await listAssetsByArticleModel(ARTICLE_MODELS.cluster);
    res.json(listResponse(ARTICLE_MODELS.cluster, data));
  })
);

assetsRouter.get(
  '/virtual-servers',
  wrap(async (_req, res) => {
    const data = await listAssetsByArticleModel(ARTICLE_MODELS.virtualServer);
    res.json(listResponse(ARTICLE_MODELS.virtualServer, data));
  })
);

assetsRouter.get(
  '/applications',
  wrap(async (_req, res) => {
    const data = await listAssetsByArticleModel(ARTICLE_MODELS.application);
    res.json(listResponse(ARTICLE_MODELS.application, data));
  })
);

// --- Detail et liens d'un asset -------------------------------------------
// Place APRES les routes nommees pour ne pas capturer « clusters », etc.

// Enfants directs normalises d'un asset (forme simplifiee, prete a afficher).
// A privilegier cote frontend : Cluster -> VMs, VM -> Applications.
assetsRouter.get(
  '/:id/children',
  wrap(async (req, res) => {
    const data = await getAssetChildren(req.params.id);
    res.json(data);
  })
);

// Relations brutes d'un asset (structure OMEGA item-links, toutes pages).
// Cote OMEGA, ce sont les configuration-items qui portent les relations.
assetsRouter.get(
  '/:id/item-links',
  wrap(async (req, res) => {
    const data = await getAssetLinks(req.params.id);
    res.json(data);
  })
);

assetsRouter.get(
  '/:id',
  wrap(async (req, res) => {
    const data = await getAsset(req.params.id);
    res.json(data);
  })
);
