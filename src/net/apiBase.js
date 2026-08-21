// URL de base de l'API — vide par défaut (chemins relatifs, même origine que le client) :
// exactement le comportement historique, celui du déploiement à origine unique (voir
// docs/backend.md). Surchargeable au BUILD via la variable Vite `VITE_API_BASE_URL` pour un
// client déployé SÉPARÉMENT du backend (ex. client statique sur Vercel, backend Node sur un
// hébergeur avec disque persistant — voir docs/backend.md, "Déploiement à origines séparées").
// Import unique réutilisé par LeaderboardSync.js/CityClient.js/src/admin/AdminApp.js plutôt que
// trois lectures indépendantes de `import.meta.env` — même raisonnement que
// shared/leaderboardSchema.js pour GAME_IDS : une seule source de vérité.
//
// Figée au BUILD, jamais au runtime : Vite remplace `import.meta.env.VITE_*` par sa valeur
// littérale dans le bundle final (comme toute variable préfixée `VITE_`, seules exposées au
// code client par choix de sécurité de Vite) — un déploiement pointe donc vers UN backend fixé
// au moment du `npm run build`, jamais reconfigurable après coup sans rebuild.
const raw = import.meta.env.VITE_API_BASE_URL || '';
// Retire un slash final éventuel : tous les appelants préfixent un chemin commençant déjà par
// '/' (`${API_BASE_URL}/api/...`), un slash final laissé tel quel produirait un double slash.
export const API_BASE_URL = raw.replace(/\/$/, '');
