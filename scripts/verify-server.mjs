// Vérification headless du serveur optionnel (server/app.js) — même patron que
// scripts/verify-input.mjs/verify-city-generator.mjs (Node `assert`, pas de framework de
// test). Démarre l'app EN MÉMOIRE sur un port éphémère avec un dossier de données temporaire
// (jamais server/data/ réel), teste les routes via `fetch` natif (Node 18+), nettoie tout à la
// fin. Nécessite `npm install --prefix server` au moins une fois (voir docs/backend.md).
//
// Usage : npm run test:server  (ou node scripts/verify-server.mjs)

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';

let failures = 0;
function check(label, cond, detail = '') {
  if (cond) {
    console.log(`OK   ${label}`);
  } else {
    console.log(`FAIL ${label}${detail ? ' — ' + detail : ''}`);
    failures++;
  }
}

const dataDir = mkdtempSync(path.join(tmpdir(), 'retro-adventure-test-'));
const app = createApp({ dataDir, serveClient: false });
const server = app.listen(0);
await new Promise((resolve) => server.once('listening', resolve));
const base = `http://localhost:${server.address().port}`;

try {
  console.log('=== A. Leaderboard : validation ===');
  {
    const res = await fetch(`${base}/api/leaderboard/adventure`);
    check('GET jeu vide -> 200, tableau vide', res.status === 200 && (await res.json()).length === 0);
  }
  {
    const res = await fetch(`${base}/api/leaderboard/adventure`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'BAD', score: 'abc' }),
    });
    check('POST score invalide -> 400', res.status === 400);
    const list = await (await fetch(`${base}/api/leaderboard/adventure`)).json();
    check('...et rien n\'a été persisté', list.length === 0);
  }
  {
    const res = await fetch(`${base}/api/leaderboard/chess`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'ACE', score: 100 }),
    });
    check('POST gameId inconnu -> 400 (no-op)', res.status === 400);
    const stillWorks = await fetch(`${base}/api/leaderboard/adventure`);
    check('...un vrai jeu répond toujours après', stillWorks.status === 200);
  }

  console.log('\n=== B. Leaderboard : top 10 trié et tronqué ===');
  {
    for (let i = 0; i < 11; i++) {
      const res = await fetch(`${base}/api/leaderboard/karting-track1`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: `P${i}`, score: i * 100, time: 60 - i }),
      });
      assert.equal(res.status, 201, `soumission ${i} devrait être acceptée`);
    }
    const list = await (await fetch(`${base}/api/leaderboard/karting-track1`)).json();
    check('11 soumissions -> top 10 tronqué à 10', list.length === 10, `longueur=${list.length}`);
    const sorted = list.every((e, i) => i === 0 || list[i - 1].score >= e.score);
    check('trié par score décroissant', sorted);
    check('le score le plus bas (P0, 0 point) est bien exclu du top 10', !list.some((e) => e.name === 'P0'));
  }

  console.log('\n=== C. Niveaux super-héros : déterminisme par seed ===');
  {
    const a = await (await fetch(`${base}/api/levels/superhero?seed=42`)).json();
    const b = await (await fetch(`${base}/api/levels/superhero?seed=42`)).json();
    check('même seed=42 appelée 2x -> mêmes buildings', JSON.stringify(a.buildings) === JSON.stringify(b.buildings));
  }
  {
    const res = await fetch(`${base}/api/levels/superhero`);
    const data = await res.json();
    check('sans seed -> 200, payload avec buildings + seed numérique', res.status === 200 && Array.isArray(data.buildings) && Number.isFinite(data.seed));
  }
  {
    const a = await (await fetch(`${base}/api/levels/superhero`)).json();
    const b = await (await fetch(`${base}/api/levels/superhero`)).json();
    check('sans seed -> deux appels donnent des seeds différentes (ville nouvelle à chaque fois)', a.seed !== b.seed);
  }
} finally {
  await new Promise((resolve) => server.close(resolve));
  rmSync(dataDir, { recursive: true, force: true });
}

console.log(failures === 0 ? '\n✅ TOUS LES TESTS PASSENT' : `\n❌ ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
