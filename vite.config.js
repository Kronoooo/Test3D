import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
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
