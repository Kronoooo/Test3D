// Construit l'application Express SANS l'écouter sur un port (testable en mémoire, voir
// scripts/verify-server.mjs qui appelle createApp() directement avec un dataDir temporaire et
// server.listen(0)). Le vrai point d'entrée (server/index.js) importe cette fonction et
// l'écoute réellement. Voir docs/backend.md pour la vue d'ensemble.
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { createFileStore } from './data/fileStore.js';
import { createLeaderboardRouter } from './routes/leaderboard.js';
import { createLevelsRouter } from './routes/levels.js';
import { createAdminRouter } from './routes/admin.js';
import { errorHandler } from './middleware/errorHandler.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// `dataDir` injecté (jamais process.cwd() en dur) : en prod c'est server/data/, dans
// scripts/verify-server.mjs c'est un dossier temporaire isolé, jetable après le test.
// `serveClient` : si true (défaut) et que dist/ existe (après `npm run build`), sert le jeu
// buildé en statique avec fallback SPA — permet un déploiement à origine unique (voir
// docs/backend.md). Désactivé dans les tests (aucun besoin de dist/ pour tester les routes).
export function createApp({ dataDir = path.join(__dirname, 'data'), serveClient = true } = {}) {
  const app = express();
  app.use(cors()); // permissif : pas d'auth/cookies dans ce projet, robustesse hors proxy dev
  app.use(express.json({ limit: '10kb' })); // corps minuscules attendus (nom/score/temps)

  const fileStore = createFileStore(dataDir);
  app.use('/api/leaderboard', createLeaderboardRouter(fileStore));
  app.use('/api/levels', createLevelsRouter());
  // Seules routes protégées du projet (voir CLAUDE.md, "Panel admin") — désactivées de fait
  // tant que process.env.ADMIN_PASSWORD n'est pas configuré (voir routes/admin.js).
  app.use('/api/admin', createAdminRouter(fileStore));

  if (serveClient) {
    const distDir = path.join(__dirname, '..', 'dist');
    if (existsSync(distDir)) {
      app.use(express.static(distDir));
      // Alias explicite pour une URL propre en déploiement à origine unique — admin.html est
      // un point d'entrée Vite SÉPARÉ (voir vite.config.js), jamais atteignable depuis le menu
      // du jeu (voir CLAUDE.md, "Panel admin"). AVANT le fallback SPA générique ci-dessous, qui
      // servirait sinon index.html (le jeu) pour ce chemin.
      app.get('/admin', (req, res, next) => {
        const adminFile = path.join(distDir, 'admin.html');
        if (!existsSync(adminFile)) return next();
        res.sendFile(adminFile);
      });
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api/')) return next();
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.use(errorHandler); // toujours en dernier
  return app;
}
