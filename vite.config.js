import { defineConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  base: './',
  build: {
    // Deuxième point d'entrée : admin.html (panel admin, voir CLAUDE.md "Panel admin"), un
    // module JS totalement séparé de src/main.js — sans ce `rollupOptions.input` explicite,
    // Vite ne build QUE index.html et admin.html ne serait jamais présent dans dist/. Aucun
    // des deux points d'entrée n'importe l'autre : le panel admin n'entre jamais dans le bundle
    // du jeu (déjà ~700 Ko), et réciproquement.
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        admin: path.resolve(__dirname, 'admin.html'),
      },
    },
  },
  server: {
    port: 5173,
    // Backend optionnel (voir docs/backend.md) : redirige les appels /api/* du client vers le
    // serveur Express en dev (npm run server, port 3001) pour que src/net/LeaderboardSync.js
    // et src/net/CityClient.js puissent toujours utiliser des chemins RELATIFS (`/api/...`),
    // identiques en dev et en prod (où server/app.js sert lui-même le build + les routes /api
    // sur la même origine). Si le serveur n'est pas lancé, le proxy renvoie simplement une
    // erreur réseau — jamais bloquant, voir le repli local de LeaderboardSync/CityClient.
    proxy: {
      '/api': { target: 'http://localhost:3001', changeOrigin: true },
    },
  },
});
