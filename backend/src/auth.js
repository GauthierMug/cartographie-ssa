import {
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import express from 'express';
import { config } from './config.js';

/**
 * Authentification par identifiant / mot de passe.
 *
 * - Les comptes sont codes en dur ci-dessous. Seules les empreintes scrypt des
 *   mots de passe sont stockees (format « scrypt$sel$empreinte »), jamais les
 *   mots de passe en clair.
 * - La session est un cookie signe (HMAC-SHA256), HttpOnly et SameSite=Strict.
 * - Le secret de signature vient de SESSION_SECRET ; a defaut il est genere au
 *   demarrage (les sessions sont alors invalidees a chaque redemarrage).
 */

const USERS = [
  {
    username: 'admin',
    passwordHash:
      'scrypt$91eaccbc9554d1ae4d5ae360d838d760$67042dd240d0d6cbd9afe48a622ea177dc6efadc70f10becbaea38d254e7f6c9f36021035adae6913018894351471e00ba2e6282e034c725d384b30d7f1dfd60',
  },
  {
    username: 'ssa-consultation1',
    passwordHash:
      'scrypt$d67d7b91a57bab472569c0addda3b0e5$d009c846f97149b4f058dc2f1c29fd8651469c1ed554ef5ab907e58483b94cfe11361b4bc739c2cb119fca6febd6851547cbaaa0def70e657b1cca7f1dc283ba',
  },
  {
    username: 'ssa-consultation2',
    passwordHash:
      'scrypt$ddd5d8eb98fb46aaf5b79c93c5cf659f$f6c92bc37773cd3b4fff15b8cd4e20f4444ad2ca52156bdd35507855196c94cec30f15e3187aae32a0bd89ea3a25e1627fb1c2f1d93018a31b9b7ad3f7f93922',
  },
];

const COOKIE_NAME = 'ssa_session';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 heures
const SECRET = config.sessionSecret || randomBytes(32).toString('hex');

// Empreinte factice : permet de faire le meme travail de calcul quand
// l'identifiant n'existe pas (evite de reveler quels comptes existent).
const DUMMY_HASH = `scrypt$${'00'.repeat(16)}$${'00'.repeat(64)}`;

/** Verifie un mot de passe contre une empreinte « scrypt$sel$empreinte ». */
function verifyPassword(password, stored) {
  const [scheme, salt, hashHex] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(password, salt, expected.length);
  return timingSafeEqual(actual, expected);
}

// --- Cookie de session signe ----------------------------------------------

const sign = (payload) =>
  createHmac('sha256', SECRET).update(payload).digest('base64url');

function createToken(username) {
  const payload = Buffer.from(
    JSON.stringify({ u: username, exp: Date.now() + SESSION_TTL_MS })
  ).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

/** Renvoie le nom d'utilisateur si le jeton est valide et non expire, sinon null. */
function readToken(token) {
  if (!token || typeof token !== 'string') return null;
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return null;

  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;

  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (typeof data.exp !== 'number' || data.exp < Date.now()) return null;
    return USERS.some((u) => u.username === data.u) ? data.u : null;
  } catch {
    return null;
  }
}

function parseCookies(header = '') {
  const out = {};
  header.split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

const cookieAttrs = () =>
  `Path=/; HttpOnly; SameSite=Strict${config.cookieSecure ? '; Secure' : ''}`;

// --- Limitation des tentatives (en memoire, par IP) -----------------------

const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const attempts = new Map(); // ip -> { count, resetAt }

function isBlocked(ip) {
  const e = attempts.get(ip);
  if (!e) return false;
  if (e.resetAt < Date.now()) {
    attempts.delete(ip);
    return false;
  }
  return e.count >= MAX_ATTEMPTS;
}

function recordFailure(ip) {
  const e = attempts.get(ip);
  if (!e || e.resetAt < Date.now()) {
    attempts.set(ip, { count: 1, resetAt: Date.now() + WINDOW_MS });
  } else {
    e.count += 1;
  }
}

// --- Middleware -----------------------------------------------------------

/** Utilisateur connecte (ou null) d'apres le cookie de la requete. */
export function getSessionUser(req) {
  return readToken(parseCookies(req.headers.cookie)[COOKIE_NAME]);
}

/** Bloque l'acces aux routes API sans session valide (reponse 401 JSON). */
export function requireAuthApi(req, res, next) {
  const user = getSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Authentification requise.' });
  req.user = user;
  next();
}

/** Redirige vers la page de connexion les pages protegees sans session valide. */
export function requireAuthPage(req, res, next) {
  const user = getSessionUser(req);
  if (!user) return res.redirect('/login.html');
  req.user = user;
  next();
}

// --- Routes /auth ---------------------------------------------------------

export const authRouter = express.Router();
authRouter.use(express.json({ limit: '2kb' }));

authRouter.post('/login', (req, res) => {
  const ip = req.ip;
  if (isBlocked(ip)) {
    return res
      .status(429)
      .json({ error: 'Trop de tentatives. Reessayez dans quelques minutes.' });
  }

  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Identifiant et mot de passe requis.' });
  }

  const user = USERS.find((u) => u.username === username);
  // Calcul effectue meme si l'utilisateur est inconnu (temps constant).
  const ok = verifyPassword(password, user ? user.passwordHash : DUMMY_HASH) && !!user;

  if (!ok) {
    recordFailure(ip);
    return res.status(401).json({ error: 'Identifiant ou mot de passe incorrect.' });
  }

  attempts.delete(ip);
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=${createToken(user.username)}; Max-Age=${SESSION_TTL_MS / 1000}; ${cookieAttrs()}`
  );
  res.json({ username: user.username });
});

authRouter.post('/logout', (_req, res) => {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Max-Age=0; ${cookieAttrs()}`);
  res.json({ ok: true });
});

authRouter.get('/me', (req, res) => {
  const user = getSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Non authentifie.' });
  res.json({ username: user });
});
