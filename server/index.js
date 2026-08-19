// Point d'entrée réel du serveur (`npm run server` depuis la racine, ou `npm start` depuis
// server/). Optionnel : le jeu (client) reste 100% jouable sans lui — voir docs/backend.md.
import { createApp } from './app.js';

const PORT = process.env.PORT || 3001;
const app = createApp();
app.listen(PORT, () => {
  console.log(`[server] Retro Adventure backend sur http://localhost:${PORT}`);
});
