import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { assetsRouter } from './routes/assets.js';
import { authRouter, requireAuthApi, requireAuthPage } from './auth.js';
import { buildSnapshot } from './snapshotBuilder.js';
import { writeSnapshot } from './snapshotStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Racine du frontend : dossier « files/ » (deux niveaux au-dessus de src/).
const FRONTEND_DIR = path.resolve(__dirname, '..', '..');

const app = express();

// Derriere Apache httpd (reverse proxy) : faire confiance a ses en-tetes
// X-Forwarded-* uniquement si TRUST_PROXY est renseigne. Sans reverse proxy,
// ne PAS l'activer : un client pourrait falsifier son adresse IP.
if (config.trustProxy > 0) app.set('trust proxy', config.trustProxy);

// --- CORS (optionnel) ------------------------------------------------------
// Utile uniquement si le frontend est servi depuis une autre origine que le
// backend. En dev, on peut servir le front statique depuis ce meme serveur.
if (config.corsOrigins.length > 0) {
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && config.corsOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });
}

// --- Sonde de sante --------------------------------------------------------
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});

// --- Authentification ------------------------------------------------------
app.use('/auth', authRouter);

// --- API (protegee : session requise) -------------------------------------
app.use('/api/assets', requireAuthApi, assetsRouter);

// --- Frontend statique -----------------------------------------------------
// Sert UNIQUEMENT les fichiers front autorises du dossier files/.
// On liste explicitement les fichiers servis pour ne JAMAIS exposer le dossier
// backend/ (et donc .env, node_modules, le code serveur). Permet aussi de
// charger les modules ES via HTTP (le protocole file:// les bloque) sans CORS.
// Fichiers publics : uniquement ce qui est necessaire a la page de connexion.
const PUBLIC_FILES = new Set([
  '/login.html',
  '/login.js',
  '/style.css',
  '/logo-ssa.png',
  '/logo-ssa.svg',
]);

// Fichiers proteges : session requise (sinon redirection vers /login.html).
const PROTECTED_FILES = new Set([
  '/',
  '/index.html',
  '/index-si.html',
  '/api.js',
  '/assets-model.js',
  '/tree-model.js',
  '/map.js',
  '/app.js',
  '/app-si.js',
]);

const sendFront = (req, res) => {
  const file = req.path === '/' ? 'index-si.html' : req.path.slice(1);
  res.sendFile(path.join(FRONTEND_DIR, file));
};

app.get(/^\/[^/]*$/, (req, res, next) => {
  if (PUBLIC_FILES.has(req.path)) return sendFront(req, res);
  if (PROTECTED_FILES.has(req.path)) {
    return requireAuthPage(req, res, () => sendFront(req, res));
  }
  next();
});

// --- 404 pour les routes API inconnues ------------------------------------
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Route API introuvable.' });
});

// --- Gestion centralisee des erreurs --------------------------------------
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  // eslint-disable-next-line no-console
  console.error('[erreur]', err.message);
  const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 502;
  res.status(status).json({
    error: "Erreur lors de l'appel a l'API OMEGA.",
    detail: err.message,
  });
});

// En mode demonstration, l'instantane est regenere a chaque demarrage a partir
// du jeu de donnees fictif (aucun rafraichissement a lancer, pas de donnees perimees).
// En production, il est produit par « npm run refresh » (voir scripts/refresh.js).
if (config.omega.mock) {
  const snapshot = await buildSnapshot();
  await writeSnapshot(snapshot);
  // eslint-disable-next-line no-console
  console.log('[snapshot] Instantane de demonstration genere.');
}

const listenArgs = config.host ? [config.port, config.host] : [config.port];
app.listen(...listenArgs, () => {
  // eslint-disable-next-line no-console
  console.log(`Backend proxy OMEGA a l'ecoute sur http://localhost:${config.port}`);
  // eslint-disable-next-line no-console
  console.log(`  API OMEGA cible : ${config.omega.apiRoot}`);
});
