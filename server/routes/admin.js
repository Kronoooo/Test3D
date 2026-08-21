// Panel admin (routes protégées) — voir CLAUDE.md "Panel admin" et docs/backend.md. C'est le
// SEUL endroit du projet qui vérifie une identité avant d'agir : toutes les autres routes
// (leaderboard, levels) restent volontairement ouvertes, cohérent avec "les lectures du
// leaderboard sont déjà publiques aujourd'hui" (voir CLAUDE.md, "Backend optionnel"). Réutilise
// fileStore/GAME_IDS exactement comme routes/leaderboard.js — même fichier JSON, mêmes
// écritures atomiques, aucun nouveau mécanisme de stockage.
//
// Mot de passe unique dans process.env.ADMIN_PASSWORD (jamais dans le code, jamais expédié au
// client) : absent -> admin désactivé (503 explicite), jamais un mot de passe par défaut
// devinable — voir CLAUDE.md, "Panel admin", section Sécurité, pour l'analyse complète et les
// limites assumées de ce modèle.
import express from 'express';
import crypto from 'node:crypto';
import { GAME_IDS, normalizeList } from '../../shared/leaderboardSchema.js';
import { asyncHandler } from '../middleware/asyncHandler.js';

const FILE = 'leaderboard.json';
const TOKEN_TTL_MS = 4 * 60 * 60 * 1000; // 4h, glissant (voir verifyToken) — un redémarrage
// du serveur invalide toutes les sessions (jetons en mémoire, jamais persistés sur disque),
// attendu et documenté plutôt qu'un bug.
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

// Compare deux chaînes en temps constant quelle que soit leur longueur respective — hache
// d'abord les deux côtés vers une longueur fixe (SHA-256) : évite à la fois une fuite
// d'information par timing ET l'exception que crypto.timingSafeEqual lève sur deux buffers de
// tailles différentes (ce que produirait une comparaison naïve sur deux mots de passe de
// longueurs différentes).
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function createAdminRouter(fileStore) {
  const router = express.Router();

  // --- Sessions : jetons opaques en mémoire (voir TOKEN_TTL_MS ci-dessus). ---
  const tokens = new Map(); // token -> expiresAt (ms epoch)
  // --- Anti-brute-force minimal, en mémoire par IP : quelques lignes, aucune dépendance de
  // plus, cohérent avec l'échelle du reste de ce backend (voir CLAUDE.md, "Panel admin"). ---
  const attempts = new Map(); // ip -> { count, lockedUntil }

  function issueToken() {
    const token = crypto.randomBytes(24).toString('hex');
    tokens.set(token, Date.now() + TOKEN_TTL_MS);
    return token;
  }

  function verifyToken(token) {
    const expiresAt = tokens.get(token);
    if (!expiresAt || expiresAt < Date.now()) {
      tokens.delete(token);
      return false;
    }
    tokens.set(token, Date.now() + TOKEN_TTL_MS); // expiration glissante : une session active ne meurt pas sous l'utilisateur
    return true;
  }

  function tokenFrom(req) {
    const header = req.get('authorization') || '';
    return header.startsWith('Bearer ') ? header.slice(7) : null;
  }

  function requireAdmin(req, res, next) {
    const token = tokenFrom(req);
    if (!token || !verifyToken(token)) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    next();
  }

  router.post(
    '/login',
    asyncHandler(async (req, res) => {
      const password = process.env.ADMIN_PASSWORD;
      if (!password) {
        // Jamais de mot de passe par défaut devinable : sans configuration explicite, l'admin
        // est désactivé plutôt que "faussement sécurisé" — voir CLAUDE.md, "Panel admin".
        return res.status(503).json({ error: 'admin disabled — ADMIN_PASSWORD not set' });
      }

      const ip = req.ip || 'unknown';
      const record = attempts.get(ip);
      if (record && record.lockedUntil > Date.now()) {
        return res.status(429).json({ error: 'too many attempts, try again later' });
      }

      const given = typeof req.body?.password === 'string' ? req.body.password : '';
      if (!safeEqual(given, password)) {
        const next = { count: (record?.count || 0) + 1, lockedUntil: 0 };
        if (next.count >= MAX_LOGIN_ATTEMPTS) next.lockedUntil = Date.now() + LOCKOUT_MS;
        attempts.set(ip, next);
        return res.status(401).json({ error: 'invalid password' });
      }

      attempts.delete(ip);
      res.json({ token: issueToken() });
    })
  );

  router.post('/logout', requireAdmin, (req, res) => {
    const token = tokenFrom(req);
    if (token) tokens.delete(token);
    res.status(204).end();
  });

  // Supprime UNE entrée précise, identifiée par son `date` (timestamp Date.now() déjà posé à
  // la soumission par LeaderboardStore.submit()/routes/leaderboard.js — unique en pratique,
  // pas besoin d'un id dédié en plus).
  router.delete(
    '/leaderboard/:gameId/:date',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const { gameId, date } = req.params;
      if (!GAME_IDS.includes(gameId)) return res.status(400).json({ error: 'unknown game' });
      const data = await fileStore.readJSON(FILE, {});
      const list = Array.isArray(data[gameId]) ? data[gameId] : [];
      const target = Number(date);
      data[gameId] = list.filter((e) => Number(e?.date) !== target);
      await fileStore.writeJSONAtomic(FILE, data);
      res.json(normalizeList(data[gameId]));
    })
  );

  // Réinitialise UN jeu.
  router.delete(
    '/leaderboard/:gameId',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const { gameId } = req.params;
      if (!GAME_IDS.includes(gameId)) return res.status(400).json({ error: 'unknown game' });
      const data = await fileStore.readJSON(FILE, {});
      data[gameId] = [];
      await fileStore.writeJSONAtomic(FILE, data);
      res.status(204).end();
    })
  );

  // Réinitialise TOUS les jeux. La confirmation "taper RESET ALL" est une friction côté
  // panel admin uniquement (src/admin/AdminApp.js) — cette route applique ce qui est demandé
  // dès que l'appelant est authentifié, même patron que le reste du projet où la confirmation
  // d'UI est distincte de l'autorisation serveur.
  router.delete(
    '/leaderboard',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const data = {};
      for (const id of GAME_IDS) data[id] = [];
      await fileStore.writeJSONAtomic(FILE, data);
      res.status(204).end();
    })
  );

  return router;
}
