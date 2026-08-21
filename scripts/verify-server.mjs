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
  // 'adventure-jungle' (pas l'ancien id plat 'adventure', retiré de GAME_IDS depuis la
  // campagne multi-niveaux — voir CLAUDE.md "Mode Aventure (campagne)") : un id de classement
  // par niveau, comme karting-track1 juste en dessous.
  {
    const res = await fetch(`${base}/api/leaderboard/adventure-jungle`);
    check('GET jeu vide -> 200, tableau vide', res.status === 200 && (await res.json()).length === 0);
  }
  {
    const res = await fetch(`${base}/api/leaderboard/adventure-jungle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'BAD', score: 'abc' }),
    });
    check('POST score invalide -> 400', res.status === 400);
    const list = await (await fetch(`${base}/api/leaderboard/adventure-jungle`)).json();
    check('...et rien n\'a été persisté', list.length === 0);
  }
  {
    const res = await fetch(`${base}/api/leaderboard/chess`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'ACE', score: 100 }),
    });
    check('POST gameId inconnu -> 400 (no-op)', res.status === 400);
    const stillWorks = await fetch(`${base}/api/leaderboard/adventure-jungle`);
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

  console.log('\n=== D. Leaderboard : champ platform (voir shared/leaderboardSchema.js) ===');
  {
    const post = (body) =>
      fetch(`${base}/api/leaderboard/superhero`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    await post({ name: 'DESK', score: 10, platform: 'desktop' });
    await post({ name: 'PHON', score: 20, platform: 'ios' });
    await post({ name: 'DROI', score: 30, platform: 'android' });
    await post({ name: 'BAD1', score: 40, platform: 'commodore64' }); // valeur inconnue
    await post({ name: 'BAD2', score: 50 }); // absente
    const list = await (await fetch(`${base}/api/leaderboard/superhero`)).json();
    const byName = Object.fromEntries(list.map((e) => [e.name, e.platform]));
    check('platform valide "desktop" conservée', byName.DESK === 'desktop');
    check('platform valide "ios" conservée', byName.PHON === 'ios');
    check('platform valide "android" conservée', byName.DROI === 'android');
    check('platform inconnue -> "unknown"', byName.BAD1 === 'unknown', `reçu=${byName.BAD1}`);
    check('platform absente -> "unknown"', byName.BAD2 === 'unknown', `reçu=${byName.BAD2}`);

    const byNameFull = Object.fromEntries(list.map((e) => [e.name, e]));
    check('entrée sans time -> time: null (pas 0)', byNameFull.BAD2.time === null, `reçu=${byNameFull.BAD2.time}`);

    // Régression : normalizeEntry() est réappliquée à CHAQUE entrée à CHAQUE écriture (voir
    // normalizeList, appelée par ce POST comme par LeaderboardStore.submit()/mergeRemote() côté
    // client) — un `time: null` déjà stocké doit rester `null` après une écriture SUIVANTE dans
    // le même classement, pas devenir `0` (`Number(null) === 0` en JS, piège trouvé en testant
    // ce endpoint de bout en bout — voir CLAUDE.md, "Pièges connus").
    await post({ name: 'AFTER', score: 60, platform: 'desktop' }); // déclenche une réécriture de tout le jeu
    const listAfter = await (await fetch(`${base}/api/leaderboard/superhero`)).json();
    const bad2After = listAfter.find((e) => e.name === 'BAD2');
    check(
      'time: null reste null après une écriture SUIVANTE du même jeu (pas corrompu en 0)',
      bad2After.time === null,
      `reçu=${bad2After.time}`
    );
  }

  console.log('\n=== E. Panel admin : authentification + mutations protégées ===');
  {
    delete process.env.ADMIN_PASSWORD;
    const res = await fetch(`${base}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'whatever' }),
    });
    check('ADMIN_PASSWORD absent -> login 503 (admin désactivé)', res.status === 503);
  }

  process.env.ADMIN_PASSWORD = 'test-admin-pw-XYZ';
  let token;
  {
    const bad = await fetch(`${base}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'wrong' }),
    });
    check('mauvais mot de passe -> 401', bad.status === 401);

    const good = await fetch(`${base}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'test-admin-pw-XYZ' }),
    });
    check('bon mot de passe -> 200 + jeton', good.status === 200);
    token = (await good.json()).token;
    check('...jeton non vide', typeof token === 'string' && token.length > 10);
  }
  {
    const noAuth = await fetch(`${base}/api/admin/leaderboard/superhero`, { method: 'DELETE' });
    check('reset sans jeton -> 401', noAuth.status === 401);
    const badAuth = await fetch(`${base}/api/admin/leaderboard/superhero`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer not-a-real-token' },
    });
    check('reset avec jeton bidon -> 401', badAuth.status === 401);
    const stillThere = await (await fetch(`${base}/api/leaderboard/superhero`)).json();
    check('...et les scores de la section D sont toujours là', stillThere.length === 6, `longueur=${stillThere.length}`);
  }
  {
    const before = await (await fetch(`${base}/api/leaderboard/superhero`)).json();
    const target = before.find((e) => e.name === 'DROI');
    const del = await fetch(`${base}/api/admin/leaderboard/superhero/${target.date}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    check('suppression individuelle authentifiée -> 200', del.status === 200);
    const after = await (await fetch(`${base}/api/leaderboard/superhero`)).json();
    check('...l\'entrée ciblée a disparu', !after.some((e) => e.name === 'DROI'));
    check('...les autres entrées restent (5 au lieu de 6)', after.length === 5, `longueur=${after.length}`);
  }
  {
    const reset = await fetch(`${base}/api/admin/leaderboard/superhero`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    check('reset d\'un jeu authentifié -> 204', reset.status === 204);
    const after = await (await fetch(`${base}/api/leaderboard/superhero`)).json();
    check('...le jeu est bien vide', after.length === 0);
    const untouched = await (await fetch(`${base}/api/leaderboard/karting-track1`)).json();
    check('...un AUTRE jeu (karting-track1, section B) reste intact', untouched.length === 10, `longueur=${untouched.length}`);
  }
  {
    const resetAll = await fetch(`${base}/api/admin/leaderboard`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    check('reset global authentifié -> 204', resetAll.status === 204);
    const kartingAfter = await (await fetch(`${base}/api/leaderboard/karting-track1`)).json();
    check('...karting-track1 (qui avait 10 entrées) est maintenant vide aussi', kartingAfter.length === 0);
  }
  {
    const logout = await fetch(`${base}/api/admin/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    check('logout authentifié -> 204', logout.status === 204);
    const afterLogout = await fetch(`${base}/api/admin/leaderboard/adventure-jungle`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    check('le même jeton ne fonctionne plus après logout -> 401', afterLogout.status === 401);
  }
  {
    // Anti-brute-force : 5 échecs verrouillent l'IP, même un bon mot de passe est ensuite refusé.
    for (let i = 0; i < 5; i++) {
      await fetch(`${base}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'wrong-again' }),
      });
    }
    const locked = await fetch(`${base}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'test-admin-pw-XYZ' }), // bon mot de passe, sans effet une fois verrouillé
    });
    check('après 5 échecs -> 429 (verrouillage), même avec le bon mot de passe', locked.status === 429);
  }
} finally {
  await new Promise((resolve) => server.close(resolve));
  rmSync(dataDir, { recursive: true, force: true });
}

console.log(failures === 0 ? '\n✅ TOUS LES TESTS PASSENT' : `\n❌ ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
