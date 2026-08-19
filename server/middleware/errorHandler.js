// Middleware d'erreur Express (signature 4 arguments obligatoire pour qu'Express le
// reconnaisse comme tel) — dernier maillon de la chaîne : loggue et répond 500 JSON, ne fait
// JAMAIS planter le process. Le jeu (client) doit rester jouable même si cette route précise
// est cassée : voir src/net/LeaderboardSync.js/CityClient.js, qui traitent toute réponse non-OK
// comme un échec réseau silencieux avec repli local.
export function errorHandler(err, req, res, next) {
  console.error('[server] erreur non gérée :', err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'internal error' });
}
