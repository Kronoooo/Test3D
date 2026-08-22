// Vérification headless (sans navigateur/WebAudio) permanente des thèmes musicaux Aventure ET
// Karting — même patron que scripts/verify-rhythm.mjs : `src/audio/MusicThemes.js` est PUR
// (aucun AudioContext), donc testable directement sous Node (voir son en-tête). Ne couvre PAS le
// rendu WebAudio lui-même (MusicEngine.js) — comme `ProceduralTrack.renderTrackBuffer`, ce
// chemin reste vérifié à l'oreille (`npm run dev`), voir docs/architecture.md.
//
// Couvre :
//   A. TRACK_DEFS : structure valide (4 mesures, accords à 3 notes, fondamentales finies)
//   B. Chaque niveau de LevelManager.LEVEL_ORDER (Aventure) et chaque circuit de
//      TrackManager.TRACK_ORDER (Karting, via `theme.decorSet`) a bien un thème du même nom
//   C. getThemedStepEvents : aucune exception, aucun `inst` inconnu, toutes les fréquences/gains
//      dans des plages valides, sur TOUTE la grille (9 thèmes x 4 mesures x 16 pas), y compris
//      les niveaux d'intensité (boss 1-3, urban/mountain/night 1-2 "dernier tour")
//   D. Boss/Urbain/Montagne/Nocturne : un niveau d'intensité supérieur ajoute réellement des
//      couches (jamais un no-op silencieux)
//   E. Jingles (victoire de campagne, game over, victoire Karting) : non vides, courts,
//      événements valides
//
// Usage : npm run test:music (ou node scripts/verify-music.mjs)
// À relancer systématiquement si MusicThemes.js/MusicEngine.js/LevelManager.js/TrackManager.js
// changent.

// Section B importe LevelManager.js, qui construit les niveaux (donc des `CanvasTexture`
// procédurales, voir JungleTextures.js) au chargement du module — même contrainte que
// verify-tracks.mjs/verify-input.mjs : un `document.createElement('canvas')` minimal (contexte
// 2D no-op via Proxy, seule l'absence d'exception compte, jamais de vrai rendu ici).
function makeFakeCanvasContext() {
  return new Proxy(
    {},
    {
      get(target, prop) { return prop in target ? target[prop] : () => {}; },
      set(target, prop, value) { target[prop] = value; return true; },
    }
  );
}
global.document = {
  createElement: (tag) => (tag === 'canvas' ? { width: 0, height: 0, getContext: () => makeFakeCanvasContext() } : {}),
};
global.window = { addEventListener() {}, removeEventListener() {} };

let failures = 0;
function check(label, cond, detail = '') {
  const ok = !!cond;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
}

// `inst` valides = exactement les `case` du dispatcher `_playThemedEvent` dans MusicEngine.js —
// tenu à jour manuellement (pas d'import croisé possible, ce fichier reste 100% WebAudio).
const KNOWN_INSTS = new Set([
  'kick', 'clap', 'hat', 'bass', 'marimba', 'tribalTom', 'funkBass',
  'clav', 'metal', 'arp', 'subPulse', 'bell', 'pad', 'brass', 'boing',
  'pianoStab', 'acidBass', 'laserZap',
]);
const FREQ_FIELDS = ['freq', 'freqStart', 'freqEnd'];

function checkFiniteFreq(label, value) {
  check(label, typeof value === 'number' && Number.isFinite(value) && value > 0, `reçu ${value}`);
}

function checkEvent(label, ev) {
  check(`${label} : inst connu`, KNOWN_INSTS.has(ev.inst), `inst="${ev.inst}"`);
  for (const f of FREQ_FIELDS) {
    if (ev[f] !== undefined) checkFiniteFreq(`${label} : ${f} valide`, ev[f]);
  }
  if (ev.freqs !== undefined) {
    check(`${label} : freqs est un tableau non vide`, Array.isArray(ev.freqs) && ev.freqs.length > 0);
    for (const f of ev.freqs || []) checkFiniteFreq(`${label} : une freq de freqs valide`, f);
  }
  if (ev.gain !== undefined) {
    check(`${label} : gain dans ]0,1]`, typeof ev.gain === 'number' && ev.gain > 0 && ev.gain <= 1, `reçu ${ev.gain}`);
  }
  if (ev.offset !== undefined) {
    check(`${label} : offset dans [0,1[`, ev.offset >= 0 && ev.offset < 1, `reçu ${ev.offset}`);
  }
  if (ev.durationSteps !== undefined) {
    check(`${label} : durationSteps > 0`, ev.durationSteps > 0, `reçu ${ev.durationSteps}`);
  }
  if (ev.atTime !== undefined) {
    check(`${label} : atTime fini >= 0`, Number.isFinite(ev.atTime) && ev.atTime >= 0, `reçu ${ev.atTime}`);
  }
}

// ============================================================================
console.log('=== A. TRACK_DEFS : structure ===');
const {
  TRACK_DEFS, THEMED_TRACK_IDS, getThemedStepEvents,
  getVictoryJingleEvents, getGameOverJingleEvents, getKartingVictoryJingleEvents,
} = await import('../src/audio/MusicThemes.js');

const EXPECTED_THEMES = [
  'jungle', 'sewers', 'space', 'temple', 'boss', // Aventure
  'urban', 'mountain', 'night', 'kartingMenu', // Karting
];
// Niveaux d'intensité significatifs par thème (voir MusicEngine.setIntensity) — 1 seul pour un
// thème qui ignore `level` (jungle/sewers/space/temple/kartingMenu, voir MusicThemes.js).
const INTENSITY_LEVELS = { boss: [1, 2, 3], urban: [1, 2], mountain: [1, 2], night: [1, 2] };
function levelsFor(track) {
  return INTENSITY_LEVELS[track] || [1];
}

check('exactement les 9 thèmes attendus', EXPECTED_THEMES.every((t) => THEMED_TRACK_IDS.has(t)) && THEMED_TRACK_IDS.size === EXPECTED_THEMES.length, `reçu [${[...THEMED_TRACK_IDS]}]`);

for (const id of EXPECTED_THEMES) {
  const def = TRACK_DEFS[id];
  check(`${id} : bpm fini > 60 et < 200`, Number.isFinite(def.bpm) && def.bpm > 60 && def.bpm < 200, `bpm=${def.bpm}`);
  check(`${id} : 4 mesures d'accords`, def.chords.length === 4);
  check(`${id} : 4 fondamentales de basse`, def.roots.length === 4);
  def.chords.forEach((chord, i) => {
    check(`${id} bar${i} : accord à 3 notes MIDI valides`, chord.length === 3 && chord.every((n) => Number.isFinite(n) && n >= 20 && n <= 100), JSON.stringify(chord));
  });
  check(`${id} : fondamentales MIDI valides`, def.roots.every((n) => Number.isFinite(n) && n >= 10 && n <= 90), JSON.stringify(def.roots));
}

// ============================================================================
console.log('\n=== B. Chaque niveau/circuit a un thème du même nom ===');
{
  const { LEVEL_ORDER } = await import('../src/modes/adventure/LevelManager.js');
  for (const levelId of LEVEL_ORDER) {
    check(`niveau Aventure "${levelId}" -> thème "${levelId}" existe dans MusicThemes`, THEMED_TRACK_IDS.has(levelId));
  }
  // Le combat de boss n'est PAS un niveau (AdventureMode y transitionne explicitement via
  // transitionToMusic('boss', ...)) — vérifie juste qu'il existe bien à côté des niveaux.
  check('thème "boss" existe (hors LEVEL_ORDER, activé par AdventureMode)', THEMED_TRACK_IDS.has('boss') && !LEVEL_ORDER.includes('boss'));

  // Karting : `theme.decorSet` (déjà utilisé par CircuitDecor pour le décor) EST directement la
  // clé de thème (voir KartingMode.js) — pas de dépendance WebGL/Canvas ici, TrackManager.js
  // n'importe que des objets de données pures (tracks/track*.js), aucun stub nécessaire.
  const { TRACK_ORDER, getTrack } = await import('../src/modes/karting/TrackManager.js');
  check('3 circuits dans TRACK_ORDER', TRACK_ORDER.length === 3, `reçu ${TRACK_ORDER.length}`);
  for (const trackId of TRACK_ORDER) {
    const decorSet = getTrack(trackId).theme.decorSet;
    check(`circuit "${trackId}" (decorSet "${decorSet}") -> thème existe dans MusicThemes`, THEMED_TRACK_IDS.has(decorSet));
  }
  check('thème "kartingMenu" existe (hors TRACK_ORDER, menu Karting)', THEMED_TRACK_IDS.has('kartingMenu'));
}

// ============================================================================
console.log('\n=== C. getThemedStepEvents : toute la grille, aucune exception ===');
{
  let totalEvents = 0;
  for (const track of EXPECTED_THEMES) {
    for (const level of levelsFor(track)) {
      for (let bar = 0; bar < 4; bar++) {
        for (let step = 0; step < 16; step++) {
          let events;
          try {
            events = getThemedStepEvents(track, step, bar, level);
          } catch (e) {
            check(`${track} niveau${level} bar${bar} step${step} : ne lève pas d'exception`, false, e.message);
            continue;
          }
          check(`${track} niveau${level} bar${bar} step${step} : renvoie un tableau`, Array.isArray(events));
          events.forEach((ev, i) => checkEvent(`${track} niveau${level} bar${bar} step${step} ev${i}`, ev));
          totalEvents += events.length;
        }
      }
    }
  }
  check('au moins un événement généré au total (grille non silencieuse)', totalEvents > 0, `${totalEvents} événements`);
}

// ============================================================================
console.log('\n=== D. Boss/Urbain/Montagne/Nocturne : un niveau supérieur ajoute des couches ===');
{
  function totalForBar(track, bar, level) {
    let n = 0;
    for (let step = 0; step < 16; step++) n += getThemedStepEvents(track, step, bar, level).length;
    return n;
  }
  // Additionne sur une mesure entière plutôt qu'un seul pas (les couches ajoutées ne sont pas
  // forcément sur le même pas que celles du niveau précédent) — c'est la densité PAR MESURE qui
  // doit monter, pas nécessairement chaque pas individuellement.
  for (const track of Object.keys(INTENSITY_LEVELS)) {
    const levels = levelsFor(track);
    for (let i = 1; i < levels.length; i++) {
      const prevTotal = totalForBar(track, 0, levels[i - 1]);
      const total = totalForBar(track, 0, levels[i]);
      check(`${track} : niveau ${levels[i]} ajoute des événements par rapport au niveau ${levels[i - 1]}`, total > prevTotal, `${levels[i - 1]}=${prevTotal} ${levels[i]}=${total}`);
    }
  }
}

// ============================================================================
console.log('\n=== E. Jingles (victoire de campagne, game over, victoire Karting) ===');
{
  const jingles = [
    ['victoire Aventure', getVictoryJingleEvents()],
    ['game over', getGameOverJingleEvents()],
    ['victoire Karting', getKartingVictoryJingleEvents()],
  ];
  for (const [label, events] of jingles) {
    check(`jingle ${label} : non vide`, Array.isArray(events) && events.length > 0);
    events.forEach((ev, i) => checkEvent(`jingle ${label} ev${i}`, ev));
    const maxAtTime = Math.max(...events.map((e) => e.atTime));
    check(`jingle ${label} : court (dernier événement < 2s)`, maxAtTime < 2, `dernier atTime=${maxAtTime}`);
  }
}

console.log(`\n${failures === 0 ? '✅ TOUS LES TESTS PASSENT' : `❌ ${failures} ÉCHEC(S)`}`);
process.exit(failures === 0 ? 0 : 1);
