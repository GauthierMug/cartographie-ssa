import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Le .env est lu depuis backend/ quel que soit le dossier de lancement
// (indispensable pour une tache planifiee qui ne demarre pas dans backend/).
dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

/**
 * Lecture et validation de la configuration depuis les variables d'environnement.
 * Toute valeur sensible (identifiants, URL OMEGA) provient du fichier .env et
 * n'est JAMAIS exposee au frontend.
 */

function required(name) {
  const value = process.env[name];
  if (!value || value.trim() === '') {
    throw new Error(
      `Variable d'environnement manquante : ${name}. ` +
        `Copiez backend/.env.example vers backend/.env et renseignez-la.`
    );
  }
  return value.trim();
}

function optional(name, fallback = '') {
  const value = process.env[name];
  return value === undefined ? fallback : value.trim();
}

// Mode mock : sert un jeu de donnees fictif au lieu d'appeler OMEGA.
// En mode mock, les identifiants et l'URL OMEGA ne sont pas requis.
const mock = optional('OMEGA_MOCK', 'false').toLowerCase() === 'true';

// Hors mode mock, ces variables sont obligatoires ; en mock elles sont facultatives.
const omegaRequired = mock ? optional : required;

const baseUrl = (omegaRequired('OMEGA_BASE_URL') || 'https://omega.mock').replace(/\/+$/, '');
const account = omegaRequired('OMEGA_ACCOUNT') || '000000';

export const config = {
  // --- OMEGA ---
  omega: {
    baseUrl,
    account,
    username: omegaRequired('OMEGA_USERNAME'),
    password: omegaRequired('OMEGA_PASSWORD'),
    insecureTls: optional('OMEGA_INSECURE_TLS', 'false').toLowerCase() === 'true',
    mock,
    // Racine commune des appels assets : {baseUrl}/api/v1/{account}
    apiRoot: `${baseUrl}/api/v1/${account}`,
  },

  // --- Serveur HTTP ---
  port: Number(optional('PORT', '3001')),
  // Interface d'ecoute. Vide = toutes les interfaces (developpement).
  // En production derriere Apache : « 127.0.0.1 » pour que seul Apache joigne Node.
  host: optional('HOST', ''),
  // Nombre de reverse proxies de confiance devant Express (0 = aucun).
  // Derriere Apache httpd : « 1 ». Permet de lire la vraie IP client
  // (X-Forwarded-For) pour la limitation des tentatives de connexion.
  trustProxy: Math.max(0, Number(optional('TRUST_PROXY', '0')) || 0),

  // --- Instantane quotidien des donnees OMEGA ---
  snapshot: {
    // Fichier produit par « npm run refresh » et lu par le serveur.
    path: optional('SNAPSHOT_PATH', '') || path.resolve(__dirname, '..', 'data', 'snapshot.json'),
  },
  refresh: {
    // Appels simultanes maximum vers OMEGA pendant le rafraichissement.
    concurrency: Math.max(1, Number(optional('REFRESH_CONCURRENCY', '8')) || 8),
    // Part maximale d'appels en erreur toleree ; au-dela, l'ancien instantane est conserve.
    maxErrorRatio: Number(optional('REFRESH_MAX_ERROR_RATIO', '0.02')),
  },

  // --- Authentification ---
  // Secret de signature des cookies de session. Vide = genere au demarrage
  // (les sessions sont alors perdues a chaque redemarrage).
  sessionSecret: optional('SESSION_SECRET', ''),
  // A mettre a « true » des que le site est servi en HTTPS.
  cookieSecure: optional('COOKIE_SECURE', 'false').toLowerCase() === 'true',

  // --- CORS ---
  corsOrigins: optional('CORS_ORIGINS', '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
};
