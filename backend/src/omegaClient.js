import { Agent, setGlobalDispatcher } from 'undici';
import { config } from './config.js';
import {
  mockListByArticleModel,
  mockGetAsset,
  mockItemLinks,
  mockGetConfigurationItem,
  mockGetAssetComment,
} from './mockData.js';

/**
 * Client HTTP vers l'API OMEGA.
 *
 * Responsabilites :
 *  - porter l'authentification Basic (ID:PWD), jamais exposee au frontend ;
 *  - gerer le certificat TLS auto-signe si OMEGA_INSECURE_TLS=true (equivalent « -k ») ;
 *  - suivre la pagination via le champ « @next » jusqu'a epuisement des pages.
 */

// --- TLS auto-signe (equivalent curl -k) ---------------------------------
// N'affecte QUE les appels sortants de ce backend, jamais le navigateur.
if (config.omega.insecureTls) {
  setGlobalDispatcher(new Agent({ connect: { rejectUnauthorized: false } }));
  // eslint-disable-next-line no-console
  console.warn(
    '[omega] OMEGA_INSECURE_TLS=true : la verification du certificat TLS est DESACTIVEE.'
  );
}

// En-tete d'authentification Basic, calcule une seule fois (inutile en mock).
const authHeader = config.omega.mock
  ? null
  : 'Basic ' +
    Buffer.from(`${config.omega.username}:${config.omega.password}`).toString('base64');

if (config.omega.mock) {
  // eslint-disable-next-line no-console
  console.warn('[omega] OMEGA_MOCK=true : jeu de donnees fictif servi, OMEGA non appele.');
}

/**
 * Espace insecable (U+00A0) utilise dans les libelles ARTICLE_MODEL d'OMEGA.
 * URLSearchParams encode nativement ce caractere en %C2%A0 (UTF-8), ce qui
 * correspond exactement a l'encodage attendu par OMEGA.
 */
const NBSP = '\u00A0';

/**
 * Libelles ARTICLE_MODEL exacts, avec espaces insecables, tels qu'attendus
 * par le filtre « search » d'OMEGA.
 */
export const ARTICLE_MODELS = {
  cluster: `Cluster${NBSP}de${NBSP}virtualisation`,
  virtualServer: `Serveur${NBSP}virtuel`,
  application: 'Application',
  instance: 'INSTANCE',
};

/**
 * Effectue un GET authentifie vers une URL OMEGA absolue et renvoie la reponse
 * brute. Leve une erreur (avec le statut HTTP) si OMEGA ne repond pas 2xx.
 * @param {string} url URL absolue a appeler.
 * @returns {Promise<Response>}
 */
async function omegaFetch(url) {
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: authHeader,
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const err = new Error(
      `OMEGA a repondu ${res.status} ${res.statusText} pour ${url}`
    );
    err.status = res.status;
    err.body = body.slice(0, 500);
    throw err;
  }

  return res;
}

/** GET authentifie vers OMEGA, corps decode en JSON. */
async function omegaGet(url) {
  return (await omegaFetch(url)).json();
}

/** GET authentifie vers OMEGA, corps renvoye en texte brut. */
async function omegaGetText(url) {
  return (await omegaFetch(url)).text();
}

/**
 * Suit la pagination « @next » a partir d'une premiere URL et agrege tous les
 * « records » de toutes les pages.
 * @param {string} firstUrl URL de la premiere page.
 * @returns {Promise<{records: object[], totalRecordCount: number, pages: number}>}
 */
async function fetchAllPages(firstUrl) {
  const records = [];
  let nextUrl = firstUrl;
  let pages = 0;
  let totalRecordCount = 0;

  // Garde-fou contre une boucle infinie si « @next » pointait en boucle.
  const seen = new Set();

  while (nextUrl) {
    if (seen.has(nextUrl)) {
      // eslint-disable-next-line no-console
      console.warn(`[omega] URL @next deja visitee, arret de la pagination : ${nextUrl}`);
      break;
    }
    seen.add(nextUrl);

    const page = await omegaGet(nextUrl);
    pages += 1;

    if (Array.isArray(page.records)) {
      records.push(...page.records);
    }
    if (page.total_record_count != null) {
      totalRecordCount = Number(page.total_record_count) || totalRecordCount;
    }

    // OMEGA fournit l'URL absolue de la page suivante dans « @next ».
    nextUrl = page['@next'] || null;
  }

  return { records, totalRecordCount, pages };
}

/**
 * Recupere la liste complete (toutes pages) des assets dont le
 * CATALOG_ASSET.ARTICLE_MODEL correspond a la valeur fournie.
 * @param {string} articleModel Libelle ARTICLE_MODEL (avec espaces insecables si besoin).
 * @returns {Promise<{records: object[], totalRecordCount: number, pages: number}>}
 */
export async function listAssetsByArticleModel(articleModel) {
  if (config.omega.mock) {
    const records = mockListByArticleModel(articleModel);
    return { records, totalRecordCount: records.length, pages: 1 };
  }
  const params = new URLSearchParams({
    search: `CATALOG_ASSET.ARTICLE_MODEL:${articleModel}`,
  });
  const firstUrl = `${config.omega.apiRoot}/asset?${params.toString()}`;
  return fetchAllPages(firstUrl);
}

/**
 * Recupere le detail d'un asset unique.
 * @param {string} assetId Identifiant numerique de l'asset.
 * @returns {Promise<object>} corps JSON du detail de l'asset.
 */
export async function getAsset(assetId) {
  if (config.omega.mock) {
    const record = mockGetAsset(assetId);
    if (!record) {
      const err = new Error(`Asset ${assetId} introuvable (mock).`);
      err.status = 404;
      throw err;
    }
    return record;
  }
  const url = `${config.omega.apiRoot}/assets/${encodeURIComponent(assetId)}`;
  return omegaGet(url);
}

/**
 * Recupere les relations (item-links) d'un asset via le configuration-item
 * correspondant, en suivant la pagination « @next » jusqu'a epuisement.
 *
 * Note : le chemin « assets/{id}/item-links » renvoie des champs vides cote OMEGA ;
 * les relations parent/enfant sont portees par « configuration-items/{id}/item-links ».
 *
 * Modele de relation confirme : l'asset interroge est TOUJOURS le PARENT_CI
 * des enregistrements renvoyes ; ses descendants directs sont donc les CHILD_CI.
 * La relation d'hebergement porte le libelle RELATION_TYPE « FAIT TOURNER » :
 *   Cluster --FAIT TOURNER--> Serveur virtuel --FAIT TOURNER--> Application.
 *
 * @param {string} assetId Identifiant numerique de l'asset (= configuration-item).
 * @returns {Promise<{records: object[], totalRecordCount: number, pages: number}>}
 */
export async function getAssetLinks(assetId) {
  if (config.omega.mock) {
    const records = mockItemLinks(assetId);
    return { records, totalRecordCount: records.length, pages: 1 };
  }
  const firstUrl = `${config.omega.apiRoot}/configuration-items/${encodeURIComponent(assetId)}/item-links`;
  return fetchAllPages(firstUrl);
}

/**
 * Libelle de relation d'hebergement dans OMEGA (cluster->vm et vm->application).
 */
export const RELATION_HOSTS = 'FAIT TOURNER';

/**
 * Recupere et normalise les enfants directs d'un asset.
 *
 * Aplatit la structure item-links d'OMEGA en objets simples, prets a afficher,
 * en ne gardant que les relations ou l'asset interroge est bien le parent
 * (securite, meme si le modele garantit deja ce sens).
 *
 * @param {string} assetId Identifiant de l'asset parent.
 * @returns {Promise<{parentId: string, count: number, children: object[]}>}
 */
export async function getAssetChildren(assetId) {
  const { records } = await getAssetLinks(assetId);

  const children = records
    // Securite : ne conserver que les relations descendantes de cet asset.
    .filter((r) => String(r.PARENT_CI_ID) === String(assetId))
    .map((r) => {
      const child = r.CHILD_CI || {};
      const relation = r.RELATION_TYPE || {};
      return {
        childId: r.CHILD_CI_ID ?? child.ASSET_ID ?? null,
        href: r.HREF ?? null,
        relationType: relation.REFERENCE_FR ?? null,
        relationTypeId: r.RELATION_TYPE_ID ?? relation.REFERENCE_ID ?? null,
        blocking: r.BLOCKING ?? '',
        // Attributs utiles du CI enfant pour l'affichage cote frontend.
        assetTag: child.ASSET_TAG ?? null,
        assetLabel: child.ASSET_LABEL ?? null,
        networkIdentifier: child.NETWORK_IDENTIFIER ?? null,
        installationDate: child.INSTALLATION_DATE ?? null,
        entryDate: child.ENTRY_DATE ?? null,
        serialNumber: child.SERIAL_NUMBER ?? null,
      };
    });

  return { parentId: String(assetId), count: children.length, children };
}

// ---------------------------------------------------------------------------
// Configuration-item (porte notamment la zone fonctionnelle JENKINS_FIELD_2)
// ---------------------------------------------------------------------------

/**
 * Recupere le configuration-item d'un asset (meme identifiant que l'asset).
 * @param {string} assetId Identifiant numerique.
 * @returns {Promise<object>} corps JSON du configuration-item.
 */
export async function getConfigurationItem(assetId) {
  if (config.omega.mock) {
    const record = mockGetConfigurationItem(assetId);
    if (!record) {
      const err = new Error(`Configuration-item ${assetId} introuvable (mock).`);
      err.status = 404;
      throw err;
    }
    return record;
  }
  const url = `${config.omega.apiRoot}/configuration-items/${encodeURIComponent(assetId)}`;
  return omegaGet(url);
}


// ---------------------------------------------------------------------------
// Commentaire d'un SI (champ COMMENT_ASSET)
// ---------------------------------------------------------------------------

/**
 * Extrait le texte du commentaire d'une reponse OMEGA. Le format exact n'etant
 * pas fige, on accepte : un objet JSON portant COMMENT_ASSET, une chaine JSON,
 * ou du texte brut.
 * @param {string} raw Corps de la reponse.
 * @returns {string|null}
 */
function extractComment(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  try {
    const data = JSON.parse(text);
    if (typeof data === 'string') return data;
    if (data && typeof data === 'object') {
      // Format OMEGA : { "HREF": ..., "COMMENT_ASSET": ..., "PARENT_HREF": ... }.
      // Seul COMMENT_ASSET est lu : HREF et PARENT_HREF sont des liens, jamais un commentaire.
      const key = Object.keys(data).find((k) => k.toUpperCase() === 'COMMENT_ASSET');
      return key && data[key] != null ? String(data[key]) : null;
    }
    return null;
  } catch {
    return text; // pas du JSON : texte brut
  }
}

/**
 * Recupere le commentaire (COMMENT_ASSET) d'un configuration-item.
 * A n'appeler que pour des SI : un appel par SI, fait lors du rafraichissement
 * quotidien (jamais au survol).
 * @param {string} assetId Identifiant du SI.
 * @returns {Promise<string|null>} texte brut du commentaire, ou null si vide.
 */
export async function getAssetComment(assetId) {
  if (config.omega.mock) return extractComment(mockGetAssetComment(assetId));
  const url = `${config.omega.apiRoot}/configuration-items/${encodeURIComponent(assetId)}/comment_asset`;
  return extractComment(await omegaGetText(url));
}
