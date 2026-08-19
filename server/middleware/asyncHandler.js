// Enveloppe un handler Express async pour router toute exception/rejection vers next(err) au
// lieu de faire planter le process (Express 4 ne le fait pas automatiquement pour les handlers
// async — piège classique). Voir errorHandler.js pour ce qui se passe ensuite.
export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
