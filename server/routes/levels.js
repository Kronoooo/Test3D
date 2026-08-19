// GET /api/levels/superhero?seed= — génère (ou régénère à l'identique avec une seed donnée)
// les données de ville du mode super-héros. UNIQUEMENT ce mode : voir docs/backend.md pour la
// justification (les 3 autres générateurs de niveau mélangent Box/mesh Three.js directement
// dans les structures consommées par Collision.js, et le tracé du karting est validé par
// simulation headless contre l'auto-intersection — une régénération aléatoire l'invaliderait).
import express from 'express';
import { generateCityData } from '../../shared/cityGenerator.js';
import { asyncHandler } from '../middleware/asyncHandler.js';

const MAX_SEED = 2147483646; // borne du PRNG maison (seededRandom), voir shared/cityGenerator.js

export function createLevelsRouter() {
  const router = express.Router();

  router.get(
    '/superhero',
    asyncHandler(async (req, res) => {
      const raw = req.query.seed;
      const parsed = raw !== undefined ? Math.trunc(Number(raw)) : NaN;
      // Seed fournie et valide -> ville reproductible (ex. debug) ; sinon -> ville NOUVELLE à
      // chaque appel (c'est le point de "génération procédurale" demandé : une ville
      // différente à chaque partie quand le serveur est joignable).
      const seed = Number.isFinite(parsed) && parsed > 0 ? parsed : Math.floor(Math.random() * MAX_SEED) + 1;
      res.json(generateCityData(seed)); // 100% scalaire, JSON-sérialisable tel quel
    })
  );

  return router;
}
