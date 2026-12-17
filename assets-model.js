/* ===========================================================================
 * assets-model.js — Modele partage des assets OMEGA (cote navigateur)
 *
 * Utilise par les deux frontends (drilldown et eager). Centralise :
 *   - la detection du type d'asset (SI / VM / cluster) ;
 *   - l'extraction des champs d'affichage selon le mapping valide ;
 *   - quelques utilitaires de presentation.
 *
 * Mapping d'affichage (champs OMEGA -> libelle UI) :
 *   SI (Application)       : NETWORK_IDENTIFIER (Nom), E_TYPE (Type),
 *                            E_APP_ROLE (Perimetre), JENKINS_FIELD_2 (Zone fonctionnelle),
 *                            E_EDITEURS (Industriel),
 *                            E_END_USERS (Utilisateurs, si present)
 *   VM (Serveur virtuel)   : NETWORK_IDENTIFIER (Nom), ENTRY_DATE (Creation),
 *                            LAST_UPDATE (Mise a jour), JENKINS_FIELD_1 (OS)
 *   Cluster                : NETWORK_IDENTIFIER (Nom), DEPARTMENT_PATH (Localisation),
 *                            JENKINS_FIELD_1 (Plateforme de virtualisation),
 *                            ENTRY_DATE (Creation), LAST_UPDATE (Mise a jour)
 * ======================================================================== */

/** Libelles ARTICLE_MODEL OMEGA (avec espaces insecables U+00A0). */
export const ARTICLE_MODEL = {
  CLUSTER: `Cluster\u00A0de\u00A0virtualisation`,
  VIRTUAL_SERVER: `Serveur\u00A0virtuel`,
  APPLICATION: 'Application',
};

/** Types internes manipules par le frontend. */
export const ASSET_TYPE = {
  CLUSTER: 'cluster',
  VM: 'vm',
  SI: 'si',
  UNKNOWN: 'unknown',
};

/**
 * Deduit le type interne d'un asset a partir de son ARTICLE_MODEL.
 * Tolerant aux espaces normaux/insecables et a la casse.
 * @param {object} record Record OMEGA (liste ou detail).
 * @returns {string} valeur de ASSET_TYPE.
 */
export function detectType(record) {
  const model = record?.CATALOG_ASSET?.ARTICLE_MODEL ?? '';
  // Normalise : espaces insecables -> espaces, minuscules, trim.
  const norm = String(model).replace(/\u00A0/g, ' ').trim().toLowerCase();
  if (norm === 'cluster de virtualisation') return ASSET_TYPE.CLUSTER;
  if (norm === 'serveur virtuel') return ASSET_TYPE.VM;
  if (norm === 'application') return ASSET_TYPE.SI;
  return ASSET_TYPE.UNKNOWN;
}

/** Valeur « vide » OMEGA frequente : chaine vide, " -", "-", null. */
function clean(value) {
  if (value == null) return null;
  const s = String(value).trim();
  if (s === '' || s === '-') return null;
  return s;
}

/**
 * Normalise un record OMEGA (detail d'asset) en un objet d'affichage selon
 * le type detecte. Chaque champ absent devient null (affiche « — » cote UI).
 * @param {object} record Record OMEGA (idealement le detail getAsset).
 * @param {{name?: string}} [options] name : remplace le « Nom du SI » (SI uniquement).
 * @returns {{id:string|null, type:string, name:string|null, fields:Array<{label:string,value:string|null}>, raw:object}}
 */
export function toDisplayModel(record, { name: nameOverride } = {}) {
  const type = detectType(record);
  const name = clean(record?.NETWORK_IDENTIFIER);
  const fields = [];

  const push = (label, value) => fields.push({ label, value: clean(value) });

  if (type === ASSET_TYPE.SI) {
    // « nameOverride » : nom de l'instance, affiche a la place du nom du SI.
    push('Nom du SI', nameOverride ?? record?.NETWORK_IDENTIFIER);
    push('Type de SI', record?.E_TYPE);
    push('Perimetre', record?.E_APP_ROLE);
    push('Zone fonctionnelle', record?.JENKINS_FIELD_2);
    push('Industriel', record?.E_EDITEURS);
    // Utilisateurs : affiche uniquement si present.
    const users = clean(record?.E_END_USERS);
    if (users) push('Utilisateurs', users);
  } else if (type === ASSET_TYPE.VM) {
    push('Nom de la VM', record?.NETWORK_IDENTIFIER);
    push('Systeme d\'exploitation', record?.JENKINS_FIELD_1);
    push('Date de creation', record?.ENTRY_DATE);
    push('Date de mise a jour', record?.LAST_UPDATE);
  } else if (type === ASSET_TYPE.CLUSTER) {
    push('Nom du cluster', record?.NETWORK_IDENTIFIER);
    push('Localisation', record?.DEPARTMENT_PATH);
    push('Plateforme de virtualisation', record?.JENKINS_FIELD_1);
    push('Date de creation', record?.ENTRY_DATE);
    push('Date de mise a jour', record?.LAST_UPDATE);
  } else {
    push('Nom', record?.NETWORK_IDENTIFIER);
    push('Modele', record?.CATALOG_ASSET?.ARTICLE_MODEL);
  }

  return {
    id: clean(record?.ASSET_ID),
    type,
    name,
    fields,
    raw: record,
  };
}

/**
 * Localisation d'un cluster pour le rattachement a un HIA.
 * Le DEPARTMENT_PATH peut etre a la racine du record ou dans l'objet DEPARTMENT.
 * @param {object} record Record OMEGA d'un cluster.
 * @returns {string|null}
 */
export function departmentPath(record) {
  return (
    clean(record?.DEPARTMENT_PATH) ||
    clean(record?.DEPARTMENT?.DEPARTMENT_PATH) ||
    null
  );
}

/** Libelle court du type, pour les badges/titres. */
export function typeLabel(type) {
  switch (type) {
    case ASSET_TYPE.CLUSTER:
      return 'Cluster de virtualisation';
    case ASSET_TYPE.VM:
      return 'Serveur virtuel';
    case ASSET_TYPE.SI:
      return "Systeme d'information";
    default:
      return 'Asset';
  }
}

/** Normalise pour la recherche : minuscules, sans accents, trim. */
export function normalizeText(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/**
 * Plus petite distance d'edition entre `token` et n'importe quelle partie de
 * `text` (recherche approximative de sous-chaine, algorithme de Sellers).
 * Une insertion, une suppression, une substitution ou une inversion de deux
 * lettres voisines coute 1.
 */
function approxSubstringCost(token, text) {
  const m = token.length;
  const n = text.length;
  if (m === 0) return 0;

  // d[i][j] : cout pour aligner les i premieres lettres de `token` avec une
  // partie de `text` se terminant en j. La ligne 0 vaut 0 : le match peut
  // commencer n'importe ou dans `text`.
  const d = Array.from({ length: m + 1 }, (_, i) => {
    const row = new Array(n + 1).fill(0);
    row[0] = i;
    return row;
  });

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const sub = d[i - 1][j - 1] + (token[i - 1] === text[j - 1] ? 0 : 1);
      let best = Math.min(sub, d[i - 1][j] + 1, d[i][j - 1] + 1);
      // Inversion de deux lettres adjacentes (ex. « pcas » pour « pacs »).
      if (i > 1 && j > 1 && token[i - 1] === text[j - 2] && token[i - 2] === text[j - 1]) {
        best = Math.min(best, d[i - 2][j - 2] + 1);
      }
      d[i][j] = best;
    }
  }
  return Math.min(...d[m]);
}

/** Nombre de fautes tolerees selon la longueur du mot saisi. */
function allowedErrors(len) {
  if (len <= 2) return 0; // mots tres courts : pas de tolerance (trop de faux positifs)
  if (len <= 7) return 1;
  return 2;
}

/**
 * Recherche tolerante aux fautes de frappe.
 * - La saisie est decoupee en mots ; chacun doit etre trouve (ordre libre).
 * - Un mot est trouve s'il est contenu dans le nom, a quelques fautes pres.
 * @param {string} query Saisie utilisateur.
 * @param {string} text Texte cible (ex. nom du SI).
 * @returns {number|null} cout total (0 = correspondance exacte), ou null si pas de match.
 */
export function fuzzyScore(query, text) {
  const tokens = normalizeText(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return 0;
  const target = normalizeText(text);

  let total = 0;
  for (const token of tokens) {
    // Cas exact : sous-chaine presente telle quelle.
    if (target.includes(token)) continue;
    const cost = approxSubstringCost(token, target);
    if (cost > allowedErrors(token.length)) return null;
    total += cost;
  }
  return total;
}

/** Echappe le texte pour une insertion sure dans du HTML. */
export function esc(value) {
  if (value == null) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
