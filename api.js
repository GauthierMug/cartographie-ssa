/* ===========================================================================
 * api.js — Couche d'acces au backend proxy OMEGA (cote navigateur)
 *
 * Le frontend ne parle JAMAIS directement a OMEGA : il interroge le backend
 * proxy, qui seul detient les identifiants et suit la pagination.
 *
 * Tous les appels passent par apiGet(), qui centralise :
 *   - la construction de l'URL ;
 *   - la gestion des erreurs HTTP et reseau ;
 *   - le decodage JSON.
 * ======================================================================== */

/**
 * Base d'appel du backend. Vide = meme origine que la page (le backend sert
 * aussi le frontend). Sinon, renseigner l'URL du backend, ex. "http://localhost:3001".
 */
const API_BASE = '';

/**
 * Erreur enrichie levee par la couche API (statut HTTP + detail eventuel).
 */
export class ApiError extends Error {
  constructor(message, { status = 0, detail = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

/**
 * GET JSON vers le backend, avec gestion d'erreur homogene.
 * @param {string} path Chemin relatif (ex. "/api/assets/clusters").
 * @param {{signal?: AbortSignal}} [options]
 * @returns {Promise<any>}
 */
async function apiGet(path, { signal } = {}) {
  const url = `${API_BASE}${path}`;
  let res;
  try {
    res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError('Backend injoignable.', { detail: String(err?.message || err) });
  }

  // Tentative de lecture du corps JSON (meme en cas d'erreur, pour le detail).
  let body = null;
  const text = await res.text();
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }

  // Session absente ou expiree : retour a la page de connexion.
  if (res.status === 401) {
    window.location.replace('/login.html');
    throw new ApiError('Session expirée. Veuillez vous reconnecter.', { status: 401 });
  }

  if (!res.ok) {
    const detail =
      body && typeof body === 'object'
        ? body.detail || body.error || null
        : typeof body === 'string'
          ? body
          : null;
    throw new ApiError(`Erreur ${res.status} lors de l'appel a ${path}.`, {
      status: res.status,
      detail,
    });
  }

  return body;
}

/* ---------------------------------------------------------------------------
 * Appels metier — un par endpoint backend.
 * ------------------------------------------------------------------------ */

/** Liste complete des clusters (serveurs physiques). */
export function getClusters(options) {
  return apiGet('/api/assets/clusters', options);
}

/** Liste complete des serveurs virtuels (VM). */
export function getVirtualServers(options) {
  return apiGet('/api/assets/virtual-servers', options);
}

/** Liste complete des applications (SI). */
export function getApplications(options) {
  return apiGet('/api/assets/applications', options);
}

/**
 * Arbre allege complet (clusters, VMs, SI, relations, zones fonctionnelles),
 * issu de l'instantane quotidien. Une seule requete suffit a construire les vues.
 */
export function getTree(options) {
  return apiGet('/api/assets/tree', options);
}

/** Informations sur l'instantane : { generatedAt, source, counts, errors }. */
export function getMeta(options) {
  return apiGet('/api/assets/meta', options);
}

/** Detail d'un asset par son ASSET_ID. */
export function getAsset(assetId, options) {
  return apiGet(`/api/assets/${encodeURIComponent(assetId)}`, options);
}

/**
 * Enfants directs normalises d'un asset.
 * Cluster -> VMs, VM -> Applications. Renvoie { parentId, count, children[] }.
 */
export function getAssetChildren(assetId, options) {
  return apiGet(`/api/assets/${encodeURIComponent(assetId)}/children`, options);
}

/** Relations brutes (item-links OMEGA) d'un asset, si besoin du detail complet. */
export function getAssetLinks(assetId, options) {
  return apiGet(`/api/assets/${encodeURIComponent(assetId)}/item-links`, options);
}
