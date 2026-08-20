// Vérification headless (sans navigateur) permanente du mode Rythme — même patron que
// scripts/verify-input.mjs/verify-tracks.mjs/verify-touch-input.mjs (voir CLAUDE.md,
// "Pièges connus" pour pourquoi une vérification dynamique est plus fiable qu'une relecture
// de code pour ce genre de pipeline). Couvre :
//   A. Les 4 actions rhythmLane1-4 dans KeyBindings.js (codes/labels attendus, AZERTY=Q/S/D/F)
//   B. GAME_IDS contient bien un id par (chanson, difficulté) — voir shared/rhythmSongs.js
//   C. Validité structurelle des 9 charts JSON committés (public/charts/**)
//   D. ChartManager.normalizeChart : filtrage défensif des entrées malformées
//   E. RhythmEngine : jugement PERFECT/GREAT/GOOD/MISS aux limites exactes, ET preuve que le
//      résultat ne dépend QUE de l'horloge audio simulée (getSongTime()), jamais du nombre ou
//      du rythme des appels à update() — voir CLAUDE.md, "Mode Rythme".
//
// Usage : npm run test:rhythm  (ou node scripts/verify-rhythm.mjs)
// À relancer systématiquement si KeyBindings.js, shared/rhythmSongs.js, ProceduralTrack.js,
// ChartManager.js ou RhythmEngine.js changent.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

let failures = 0;
function check(label, cond, detail = '') {
  const ok = !!cond;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
}

// ============================================================================
// A — KeyBindings.js : rhythmLane1-4 (voir CLAUDE.md "Mode Rythme", décision 1)
// ============================================================================
console.log('=== A. KeyBindings.js : rhythmLane1-4 ===');
{
  const { ACTIONS, LAYOUT_PRESETS } = await import('../src/game/KeyBindings.js');

  for (let lane = 1; lane <= 4; lane++) {
    check(`ACTIONS contient rhythmLane${lane}`, ACTIONS.some((a) => a.id === `rhythmLane${lane}`));
  }

  // code KeyboardEvent identique dans les deux presets (règle générale du fichier) ;
  // labels azerty = Q/S/D/F (demande explicite), qwerty = A/S/D/F.
  const EXPECTED_CODE = { rhythmLane1: 'KeyA', rhythmLane2: 'KeyS', rhythmLane3: 'KeyD', rhythmLane4: 'KeyF' };
  const EXPECTED_AZERTY_LABEL = { rhythmLane1: 'Q', rhythmLane2: 'S', rhythmLane3: 'D', rhythmLane4: 'F' };
  const EXPECTED_QWERTY_LABEL = { rhythmLane1: 'A', rhythmLane2: 'S', rhythmLane3: 'D', rhythmLane4: 'F' };

  for (const actionId of Object.keys(EXPECTED_CODE)) {
    const azerty = LAYOUT_PRESETS.azerty[actionId];
    const qwerty = LAYOUT_PRESETS.qwerty[actionId];
    check(`${actionId} : même code physique azerty/qwerty`, azerty.code === EXPECTED_CODE[actionId] && qwerty.code === EXPECTED_CODE[actionId], `azerty=${azerty.code} qwerty=${qwerty.code}`);
    check(`${actionId} : label azerty = "${EXPECTED_AZERTY_LABEL[actionId]}"`, azerty.label === EXPECTED_AZERTY_LABEL[actionId], `reçu "${azerty.label}"`);
    check(`${actionId} : label qwerty = "${EXPECTED_QWERTY_LABEL[actionId]}"`, qwerty.label === EXPECTED_QWERTY_LABEL[actionId], `reçu "${qwerty.label}"`);
  }
}

// ============================================================================
// B — GAME_IDS : un id par (chanson, difficulté)
// ============================================================================
console.log('\n=== B. GAME_IDS : ids rhythm ===');
{
  const { GAME_IDS, GAME_LABELS } = await import('../shared/leaderboardSchema.js');
  const { SONGS, allRhythmGameIds, rhythmGameId } = await import('../shared/rhythmSongs.js');

  check('au moins 3 chansons intégrées', SONGS.length >= 3, `${SONGS.length} chanson(s)`);
  const expected = allRhythmGameIds();
  check('GAME_IDS contient tous les ids rhythm attendus', expected.every((id) => GAME_IDS.includes(id)), `${expected.length} ids attendus`);
  check('GAME_LABELS a une entrée pour chaque id rhythm', expected.every((id) => typeof GAME_LABELS[id] === 'string' && GAME_LABELS[id].length > 0));
  check('rhythmGameId() est stable/déterministe', rhythmGameId('neon-runner', 'hard') === 'rhythm-neon-runner-hard');
}

// ============================================================================
// C — Charts JSON committés (public/charts/**)
// ============================================================================
console.log('\n=== C. Charts JSON (public/charts/**) ===');
{
  const { SONGS } = await import('../shared/rhythmSongs.js');
  const { normalizeChart } = await import('../src/modes/rhythm/ChartManager.js');

  for (const song of SONGS) {
    for (const difficulty of song.difficulties) {
      const file = path.join(ROOT, 'public', 'charts', song.id, `${difficulty}.json`);
      let raw;
      try {
        raw = JSON.parse(await readFile(file, 'utf8'));
      } catch (e) {
        check(`${song.id}/${difficulty}.json existe et est un JSON valide`, false, e.message);
        continue;
      }
      const normalized = normalizeChart(raw, 4);
      check(`${song.id}/${difficulty}.json : aucune entrée écartée par normalizeChart`, normalized.length === raw.length, `${normalized.length}/${raw.length}`);
      check(`${song.id}/${difficulty}.json : non vide`, raw.length > 0);
      const sorted = raw.every((n, i) => i === 0 || n.time >= raw[i - 1].time);
      check(`${song.id}/${difficulty}.json : trié par temps croissant`, sorted);
      const validLanes = raw.every((n) => Number.isInteger(n.lane) && n.lane >= 0 && n.lane < 4);
      check(`${song.id}/${difficulty}.json : toutes les lanes dans [0,4[`, validLanes);
      const keys = new Set(raw.map((n) => `${n.time}|${n.lane}`));
      check(`${song.id}/${difficulty}.json : pas de doublon (temps, lane)`, keys.size === raw.length);
    }
    // easy ⊆ normal ⊆ hard en nombre de notes (voir ProceduralTrack.js, "Décisions d'architecture")
    const counts = {};
    for (const difficulty of song.difficulties) {
      const raw = JSON.parse(await readFile(path.join(ROOT, 'public', 'charts', song.id, `${difficulty}.json`), 'utf8'));
      counts[difficulty] = raw.length;
    }
    check(`${song.id} : densité croissante easy <= normal <= hard`, counts.easy <= counts.normal && counts.normal <= counts.hard, JSON.stringify(counts));
  }
}

// ============================================================================
// D — ChartManager.normalizeChart : filtrage défensif
// ============================================================================
console.log('\n=== D. ChartManager.normalizeChart : entrées malformées ===');
{
  const { normalizeChart } = await import('../src/modes/rhythm/ChartManager.js');

  check('non-tableau -> []', normalizeChart({ not: 'an array' }).length === 0);
  check('null -> []', normalizeChart(null).length === 0);

  const raw = [
    { time: 1, lane: 0 },
    { time: 'nope', lane: 1 }, // time non numérique -> écarté
    { time: -1, lane: 1 }, // time négatif -> écarté
    { time: 2, lane: 4 }, // lane hors plage -> écarté
    { time: 3, lane: 1.5 }, // lane non entière -> écarté
    { time: 0, lane: 2 },
    null, // entrée nulle -> écartée
    { time: 1, lane: 0 }, // doublon exact -> dédupliqué
  ];
  const out = normalizeChart(raw, 4);
  // 3 entrées structurellement valides ({time:1,lane:0} x2 + {time:0,lane:2}), dont un doublon
  // exact -> 2 après déduplication.
  check('2 entrées valides conservées (doublon dédupliqué)', out.length === 2, `reçu ${out.length}`);
  check('résultat trié par temps croissant', out.every((n, i) => i === 0 || n.time >= out[i - 1].time));
}

// ============================================================================
// E — RhythmEngine : jugement PERFECT/GREAT/GOOD/MISS, indépendance au framerate
// ============================================================================
console.log('\n=== E. RhythmEngine : jugement ===');
{
  const { RhythmEngine, JUDGMENT_WINDOWS, LIFE_MAX } = await import('../src/modes/rhythm/RhythmEngine.js');
  const { ScoreManager } = await import('../src/modes/rhythm/ScoreManager.js');

  class FakeClock {
    constructor(duration = 999) {
      this.t = -Infinity;
      this.duration = duration;
    }
    getSongTime() {
      return this.t;
    }
  }
  class FakeInput {
    constructor() {
      this._queue = [];
    }
    push(lane, time) {
      this._queue.push({ lane, time });
    }
    drain() {
      const q = this._queue;
      this._queue = [];
      return q;
    }
  }

  // note.time=0 volontairement (pas 5+diff) : évite toute perte de précision flottante entre
  // la construction de `diff` et sa relecture via Math.abs(hitTime - note.time) — un test de
  // borne exacte (0.05/0.1/0.16 pile) doit comparer le MÊME nombre flottant des deux côtés,
  // pas un `5+0.16` qui ne "round-trip" pas exactement en IEEE754.
  function boundaryCase(label, diff, expected) {
    const clock = new FakeClock();
    const input = new FakeInput();
    const score = new ScoreManager();
    const engine = new RhythmEngine([{ time: 0, lane: 0 }], clock, input, score);
    clock.t = diff;
    input.push(0, diff);
    engine.update();
    check(label, engine.notes[0].judgment === expected, `attendu ${expected}, reçu ${engine.notes[0].judgment}`);
  }

  boundaryCase('diff=0 -> perfect', 0, 'perfect');
  boundaryCase(`diff=${JUDGMENT_WINDOWS.perfect} (borne incluse) -> perfect`, JUDGMENT_WINDOWS.perfect, 'perfect');
  boundaryCase(`diff=${JUDGMENT_WINDOWS.perfect + 0.001} -> great`, JUDGMENT_WINDOWS.perfect + 0.001, 'great');
  boundaryCase(`diff=${JUDGMENT_WINDOWS.great} (borne incluse) -> great`, JUDGMENT_WINDOWS.great, 'great');
  boundaryCase(`diff=${JUDGMENT_WINDOWS.great + 0.001} -> good`, JUDGMENT_WINDOWS.great + 0.001, 'good');
  boundaryCase(`diff=${JUDGMENT_WINDOWS.good} (borne incluse) -> good`, JUDGMENT_WINDOWS.good, 'good');
  // Une frappe hors fenêtre GOOD n'est PAS un jugement immédiat (voir RhythmEngine._judgeHit,
  // "ignoré, pas de pénalité") : la note reste en attente jusqu'à expiration -> miss auto.
  // `clock.t` reste volontairement PRÈS de la note (pas encore expirée par l'étape 2 de
  // update()) : seul l'horodatage de LA FRAPPE elle-même (poussée par RhythmInput bien avant
  // ou après la note, ex. un doigt qui traîne) est hors fenêtre — sans quoi ce test
  // confondrait "frappe ignorée" et "note auto-expirée", deux chemins différents du moteur.
  {
    const clock = new FakeClock();
    const input = new FakeInput();
    const score = new ScoreManager();
    const engine = new RhythmEngine([{ time: 5, lane: 0 }], clock, input, score);
    clock.t = 5.02; // toujours dans la fenêtre de la note, pas encore expirée
    input.push(0, 5 + JUDGMENT_WINDOWS.good + 0.5); // mais l'HORODATAGE de la frappe, lui, est loin hors fenêtre
    engine.update();
    check('frappe hors fenêtre GOOD : ignorée (note toujours en attente)', engine.notes[0].judged === false);
  }

  // MISS auto (aucune frappe) une fois la fenêtre GOOD expirée.
  {
    const clock = new FakeClock();
    const input = new FakeInput();
    const score = new ScoreManager();
    const engine = new RhythmEngine([{ time: 5, lane: 0 }], clock, input, score);
    clock.t = 5 + JUDGMENT_WINDOWS.good + 0.01;
    engine.update();
    check('MISS auto après expiration sans frappe', engine.notes[0].judgment === 'miss');
    check('MISS -> combo à 0, vie diminuée', score.combo === 0 && engine.life === LIFE_MAX - 8);
  }

  // Vie à 0 -> failed, plus aucun jugement supplémentaire après (voir RhythmEngine.update()).
  {
    const clock = new FakeClock();
    const input = new FakeInput();
    const score = new ScoreManager();
    const notes = Array.from({ length: 20 }, (_, i) => ({ time: i * 1, lane: i % 4 }));
    const engine = new RhythmEngine(notes, clock, input, score);
    clock.t = 100; // bien après toutes les notes -> expire un gros paquet de notes d'un coup
    engine.update();
    check('exactement 13 MISS (104 de perte) avant l\'arrêt net à l\'échec', score.counts.miss === 13, `reçu ${score.counts.miss}`);
    check('vie tombée à 0 pile au 13e MISS', engine.life === 0);
    check('failed devient vrai', engine.failed === true);
    check('les notes restantes (7) ne sont PAS jugées après l\'échec', engine.notes.filter((n) => !n.judged).length === 7);
    const missCountAtFailure = score.counts.miss;
    engine.update(); // ne doit plus rien changer (early return, voir RhythmEngine.update())
    check('update() après failed ne change plus rien', score.counts.miss === missCountAtFailure);
  }

  // Indépendance au framerate : mêmes frappes/mêmes instants d'horloge, mais un nombre très
  // différent d'appels à update() (simulateur "60 FPS" vs "7 FPS irrégulier") -> résultat
  // strictement identique (score/combo/jugements), preuve que rien ne dépend de `dt`/du
  // nombre de frames (voir CLAUDE.md "Mode Rythme").
  {
    function run(frameTimes) {
      const clock = new FakeClock();
      const input = new FakeInput();
      const score = new ScoreManager();
      const chart = [
        { time: 1, lane: 0 },
        { time: 2, lane: 1 },
        { time: 3, lane: 2 },
        { time: 4, lane: 3 },
      ];
      const engine = new RhythmEngine(chart, clock, input, score);
      // Frappes fixes, à un décalage PERFECT constant de chaque note.
      const hits = [
        { lane: 0, time: 1.01 },
        { lane: 1, time: 2.02 },
        { lane: 2, time: 3.0 },
        { lane: 3, time: 4.03 },
      ];
      let hitIdx = 0;
      for (const t of frameTimes) {
        clock.t = t;
        while (hitIdx < hits.length && hits[hitIdx].time <= t) {
          input.push(hits[hitIdx].lane, hits[hitIdx].time);
          hitIdx++;
        }
        engine.update();
      }
      return { score: score.score, combo: score.combo, counts: { ...score.counts } };
    }

    // 60 FPS régulier sur 5 secondes (300 frames) vs. un échantillonnage grossier/irrégulier
    // des mêmes 5 secondes (quelques dizaines de points seulement, pas espacés également).
    const regular = [];
    for (let f = 0; f <= 300; f++) regular.push(f / 60);
    const irregular = [0, 0.3, 0.9, 1.02, 1.4, 2.1, 2.5, 3.01, 3.6, 4.2, 4.31, 4.9, 5];

    const a = run(regular);
    const b = run(irregular);
    check(
      'même résultat (score/combo/jugements) quel que soit le nombre/l\'espacement des frames',
      a.score === b.score && a.combo === b.combo && JSON.stringify(a.counts) === JSON.stringify(b.counts),
      `regular=${JSON.stringify(a)} irregular=${JSON.stringify(b)}`
    );
    check('les 4 notes ont bien été jugées perfect', a.counts.perfect === 4 && a.counts.miss === 0);
  }
}

console.log(`\n${failures === 0 ? '✅ TOUS LES TESTS PASSENT' : `❌ ${failures} ÉCHEC(S)`}`);
process.exit(failures === 0 ? 0 : 1);
