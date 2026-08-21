// Point d'entrée réel du serveur (`npm run server` depuis la racine, ou `npm start` depuis
// server/). Optionnel : le jeu (client) reste 100% jouable sans lui — voir docs/backend.md.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import { createApp } from './app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Petit loader `.env` maison (aucune dépendance de plus, voir CLAUDE.md "Conventions de
// code") — pour que ADMIN_PASSWORD (voir routes/admin.js, "Panel admin") puisse vivre dans
// server/.env en développement plutôt que dans le shell. Volontairement minimal : lignes
// `CLE=VALEUR`, `#` en tête de ligne ignorée, aucune interpolation/échappement. Une variable
// déjà présente dans l'environnement réel (déploiement) n'est JAMAIS écrasée par le fichier —
// c'est la même priorité que `dotenv` respecte, pour rester du comportement attendu si ce
// loader maison était un jour remplacé par ce package. Reste ICI (pas dans app.js) : app.js
// doit rester un module pur, appelé directement par scripts/verify-server.mjs sans jamais lire
// de fichier .env local pendant les tests.
function loadLocalEnv(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf-8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (key && !(key in process.env)) process.env[key] = value;
  }
}
loadLocalEnv(path.join(__dirname, '.env'));

const PORT = process.env.PORT || 3001;
if (!process.env.ADMIN_PASSWORD) {
  console.warn(
    '[server] ADMIN_PASSWORD non configuré — le panel admin (/admin) reste désactivé (voir docs/backend.md).'
  );
}
const app = createApp();
app.listen(PORT, () => {
  console.log(`[server] Retro Adventure backend sur http://localhost:${PORT}`);
});
