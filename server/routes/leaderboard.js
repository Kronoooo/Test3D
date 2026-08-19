// GET/POST /api/leaderboard/:gameId — synchronise (ne remplace pas) le LeaderboardStore
// client (voir src/net/LeaderboardSync.js). Réutilise EXACTEMENT la même validation que le
// client via shared/leaderboardSchema.js : un score invalide est rejeté ici de la même façon
// qu'il l'aurait été localement, pas de logique dupliquée/divergente.
import express from 'express';
import { GAME_IDS, normalizeEntry, normalizeList } from '../../shared/leaderboardSchema.js';
import { asyncHandler } from '../middleware/asyncHandler.js';

const FILE = 'leaderboard.json';

export function createLeaderboardRouter(fileStore) {
  const router = express.Router();

  router.get(
    '/:gameId',
    asyncHandler(async (req, res) => {
      if (!GAME_IDS.includes(req.params.gameId)) {
        return res.status(400).json({ error: 'unknown game' });
      }
      const data = await fileStore.readJSON(FILE, {});
      res.json(normalizeList(data[req.params.gameId]));
    })
  );

  router.post(
    '/:gameId',
    asyncHandler(async (req, res) => {
      const { gameId } = req.params;
      if (!GAME_IDS.includes(gameId)) {
        return res.status(400).json({ error: 'unknown game' }); // no-op, même comportement que LeaderboardStore.submit()
      }

      const entry = normalizeEntry(req.body); // null si malformé -> jamais persisté
      if (!entry) {
        return res.status(400).json({ error: 'invalid entry' });
      }

      const data = await fileStore.readJSON(FILE, {});
      const list = normalizeList([...(Array.isArray(data[gameId]) ? data[gameId] : []), entry]);
      data[gameId] = list;
      await fileStore.writeJSONAtomic(FILE, data);
      res.status(201).json(list);
    })
  );

  return router;
}
