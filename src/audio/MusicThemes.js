// Données musicales PURES (aucune API Web Audio ici) des thèmes Aventure ET Karting — un par
// niveau (jungle/sewers/space/temple) + le combat de boss côté Aventure, un par circuit
// (urban/mountain/night) + le menu Karting côté Karting (voir CLAUDE.md "Identité musicale par
// niveau (Aventure)" et "Identité musicale Karting — arcade racing PS1"), + les jingles courts
// (victoire de campagne, game over, victoire Karting). Même séparation que
// `src/modes/rhythm/ProceduralTrack.js` (logique de composition déterministe d'un côté, rendu
// WebAudio de l'autre dans MusicEngine.js) : ce fichier ne crée jamais un AudioContext/
// oscillateur, ce qui le rend testable sous Node sans stub (voir scripts/verify-music.mjs) et
// réutilisable tel quel si le moteur de rendu change un jour.
//
// Chaque fonction `_xxxStep(step, bar, phase)` reçoit un pas de GRILLE en doubles-croches
// (16 par mesure, 4 mesures par boucle — voir MusicEngine.js, `stepsPerBar`/`barsPerLoop`) et
// renvoie la liste des "événements" à jouer à ce pas exact : `{ inst, ...params, gain,
// offset? }`. `offset` (fraction de pas, 0..1) sert au swing : décale légèrement CERTAINS
// événements (jamais le kick, toujours le socle rythmique) plus tard dans le temps pour un
// groove funky plutôt que mécanique — voir SWING ci-dessous.
//
// Aucune valeur aléatoire (Math.random) dans la composition elle-même : tout est déterministe
// (pur pas -> pattern), comme ProceduralTrack.js — seule la synthèse (bruit filtré des hi-hats/
// claps dans MusicEngine.js) reste probabiliste, et ça n'affecte jamais QUAND une note joue.

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Amplitude de swing (fraction d'un pas de 16e) par thème — 0 = grille strictement droite.
// Les niveaux "funky" (jungle légèrement, égouts/boss/urbain franchement) swinguent leurs
// hi-hats ; espace/temple/montagne/nocturne restent droits (électronique rétro, solennel, ou
// techno/trance rectiligne — voir CLAUDE.md).
const SWING = {
  jungle: 0.16, sewers: 0.22, space: 0, temple: 0, boss: 0.2,
  urban: 0.18, mountain: 0, night: 0, kartingMenu: 0.1,
};
function sw(track, step) {
  return step % 2 === 1 ? SWING[track] : 0;
}

// ============================================================================
// Progressions d'accords + fondamentales de basse (une octave sous le registre de l'accord),
// 4 mesures par thème — voir en-tête de MusicEngine.js pour la notation MIDI relative déjà
// utilisée par le moteur "house" existant (CHORDS/BASS_ROOTS).
// ============================================================================
export const TRACK_DEFS = {
  // Ré mineur, i-bVII-bVI-bVII : progression "aventure" classique, ouverte/adventurous plutôt
  // que triste (voir CLAUDE.md "JUNGLE" — tropicale, énergique, légèrement mystérieuse).
  jungle: {
    bpm: 116,
    chords: [
      [50, 53, 57], // Dm (i)
      [48, 52, 55], // C  (bVII)
      [46, 50, 53], // Bb (bVI)
      [48, 52, 55], // C  (bVII)
    ],
    roots: [38, 36, 34, 36],
  },
  // Do mineur avec une couleur chromatique (Db, bII) pour le côté "déjanté" assumé — voir
  // CLAUDE.md "ÉGOUTS", éviter l'horreur générique.
  sewers: {
    bpm: 104,
    chords: [
      [48, 51, 55], // Cm (i)
      [41, 44, 48], // Fm (iv)
      [48, 51, 55], // Cm (i)
      [49, 53, 56], // Db (bII, couleur chromatique "déjantée")
    ],
    roots: [36, 29, 36, 37],
  },
  // La mineur modal (pas de cadence forte), pensé pour un arpège continu plutôt qu'une
  // progression "chantante" — voir CLAUDE.md "ESPACE".
  space: {
    bpm: 138,
    chords: [
      [45, 48, 52], // Am
      [48, 52, 55], // C
      [43, 47, 50], // G
      [40, 43, 47], // Em
    ],
    roots: [33, 36, 31, 28],
  },
  // Mi mineur avec cadence phrygienne (bII = Fa) pour la couleur "ancienne/exotique" — voir
  // CLAUDE.md "NIVEAU FINAL".
  temple: {
    bpm: 96,
    chords: [
      [40, 43, 47], // Em (i)
      [41, 45, 48], // F  (bII phrygien)
      [40, 43, 47], // Em (i)
      [36, 40, 43], // C  (bVI, registre grave — lift avant la boucle)
    ],
    roots: [28, 29, 28, 24],
  },
  // Mi mineur funky, i-bVII-bVI-bVII (même famille que Jungle, délibéré — voir CLAUDE.md
  // point 18 "même univers musical") mais tempo/instrumentation totalement différents.
  boss: {
    bpm: 128,
    chords: [
      [40, 43, 47], // Em (i)
      [38, 42, 45], // D  (bVII)
      [36, 40, 43], // C  (bVI)
      [38, 42, 45], // D  (bVII)
    ],
    roots: [28, 26, 24, 26],
  },

  // --- Karting (voir CLAUDE.md, "Identité musicale Karting — arcade racing PS1") ---

  // La mineur funky, i-iv-bVII-bIII : progression qui "bouge" plus que les vamps statiques
  // des autres thèmes — évoque le côté "club piano house" de Ridge Racer plutôt qu'une simple
  // boucle hypnotique.
  urban: {
    bpm: 124,
    chords: [
      [45, 48, 52], // Am (i)
      [50, 53, 57], // Dm (iv)
      [43, 47, 50], // G  (bVII)
      [48, 52, 55], // C  (bIII)
    ],
    roots: [33, 38, 31, 36],
  },
  // Mi mineur épique, i-bVI-bIII-bVII : grands intervalles entre accords (registre volontairement
  // large) pour la sensation "grands espaces" demandée, plus trance/anthemique que club.
  mountain: {
    bpm: 140,
    chords: [
      [40, 43, 47], // Em (i)
      [36, 40, 43], // C  (bVI, registre grave)
      [43, 47, 50], // G  (bIII)
      [38, 42, 45], // D  (bVII)
    ],
    roots: [28, 24, 31, 26],
  },
  // Fa# mineur, vamp à 2 accords SEULEMENT (i-bVII) — volontairement le plus statique/hypnotique
  // des 3 (voir CLAUDE.md "NOCTURNE") : la techno/club profonde de fin de set tourne souvent sur
  // très peu de mouvement harmonique, contrairement à Urbain/Montagne qui "avancent" davantage.
  night: {
    bpm: 148,
    chords: [
      [42, 45, 49], // F#m (i)
      [40, 44, 47], // E   (bVII)
      [42, 45, 49], // F#m (i)
      [40, 44, 47], // E   (bVII)
    ],
    roots: [30, 28, 30, 28],
  },
  // La mineur détendu, vi-IV-I-V : boucle "lounge" classique, la seule des tracks Karting SANS
  // acid bass/laser (signatures "course" volontairement réservées à la piste) — calme mais
  // donne toujours envie de lancer une course (voir CLAUDE.md point 9).
  kartingMenu: {
    bpm: 98,
    chords: [
      [45, 48, 52], // Am (vi)
      [41, 45, 48], // F  (IV)
      [48, 52, 55], // C  (I)
      [43, 47, 50], // G  (V)
    ],
    roots: [33, 29, 36, 31],
  },
};

export const THEMED_TRACK_IDS = new Set(Object.keys(TRACK_DEFS));

// Arpège un accord en alternant l'octave (idx pair -> +24, impair -> +12) pour un contour
// "rebondissant" plutôt qu'une simple montée/descente — réutilisé par Jungle/Espace/Temple.
function arpeggiate(chord, idx, upOctave = 24, downOctave = 12) {
  return chord[idx % chord.length] + (idx % 2 === 0 ? upOctave : downOctave);
}

// ============================================================================
// JUNGLE — tropicale, aventureuse, légèrement funky (marimba + basse funk + tom tribal)
// ============================================================================
const JUNGLE_MARIMBA_STEPS = [0, 3, 6, 8, 11, 14];
function jungleStep(step, bar) {
  const def = TRACK_DEFS.jungle;
  const chord = def.chords[bar];
  const root = def.roots[bar];
  const events = [];

  if ([0, 6, 8, 11].includes(step)) events.push({ inst: 'kick', gain: 0.42 });
  if (step === 4 || step === 12) events.push({ inst: 'clap', gain: 0.16 });
  if (step === 10) events.push({ inst: 'tribalTom', freq: 110, gain: 0.24 });
  if (step === 0) events.push({ inst: 'funkBass', freq: midiToFreq(root), gain: 0.26, slap: true });
  if (step === 6) events.push({ inst: 'funkBass', freq: midiToFreq(root + 7), gain: 0.14 });

  const marimbaIdx = JUNGLE_MARIMBA_STEPS.indexOf(step);
  if (marimbaIdx >= 0) events.push({ inst: 'marimba', freq: midiToFreq(arpeggiate(chord, marimbaIdx)), gain: 0.18 });

  if (step !== 14) {
    const accent = step === 2 || step === 6 || step === 10;
    events.push({ inst: 'hat', gain: accent ? 0.07 : 0.04, open: false, offset: sw('jungle', step) });
  } else {
    events.push({ inst: 'hat', gain: 0.09, open: true });
  }
  return events;
}

// ============================================================================
// ÉGOUTS — funky, underground, cartoon/déjanté (clav + basse slap + clangs métalliques)
// ============================================================================
function sewersStep(step, bar) {
  const def = TRACK_DEFS.sewers;
  const chord = def.chords[bar];
  const root = def.roots[bar];
  const events = [];

  if ([0, 7, 8].includes(step)) events.push({ inst: 'kick', gain: 0.4 });
  if (step === 4 || step === 12) events.push({ inst: 'clap', gain: 0.18, freq: 1300, q: 1.4 });
  if ([2, 6, 10, 14].includes(step)) events.push({ inst: 'clav', freqs: chord.map(midiToFreq), gain: 0.13 });
  if (step === 3 || step === 11) events.push({ inst: 'metal', freq: 900, gain: 0.13 });

  if (step === 0) events.push({ inst: 'funkBass', freq: midiToFreq(root), gain: 0.28, slap: true });
  if (step === 3) events.push({ inst: 'funkBass', freq: midiToFreq(root + 12), gain: 0.14 });
  if (step === 8) events.push({ inst: 'funkBass', freq: midiToFreq(root), gain: 0.26, slap: true });
  if (step === 10) events.push({ inst: 'funkBass', freq: midiToFreq(root + 7), gain: 0.15 });

  if (step % 2 === 1) events.push({ inst: 'hat', gain: 0.035, open: false, offset: sw('sewers', step) });
  if (step === 14) events.push({ inst: 'hat', gain: 0.08, open: true });

  // Petit effet comique (bulle/tuyau qui "boing") une mesure sur deux — voir CLAUDE.md, "petits
  // effets comiques" : jamais sur la mesure Db (bar 3), sa couleur chromatique porte déjà
  // l'étrangeté du niveau, pas besoin de cumuler les deux à la fois.
  if (step === 15 && bar === 1) events.push({ inst: 'boing', freqStart: 500, freqEnd: 180, duration: 0.32, gain: 0.15 });
  return events;
}

// ============================================================================
// ESPACE — rétro sci-fi, arpège continu, électronique (droit, sans swing)
// ============================================================================
const SPACE_ARP_DEGREES = [0, 1, 2, 1, 0, 1, 2, 1, 2, 1, 0, 1, 2, 1, 0, 1];
function spaceStep(step, bar) {
  const def = TRACK_DEFS.space;
  const chord = def.chords[bar];
  const root = def.roots[bar];
  const events = [];

  if ([0, 4, 8, 12].includes(step)) {
    events.push({ inst: 'kick', gain: 0.36 });
    events.push({ inst: 'subPulse', freq: midiToFreq(root), gain: 0.3 });
  }
  const octave = step < 8 ? 12 : 24;
  events.push({ inst: 'arp', freq: midiToFreq(chord[SPACE_ARP_DEGREES[step]] + octave), gain: 0.11 });
  if (step === 2 || step === 10) events.push({ inst: 'marimba', freq: midiToFreq(chord[0] + 36), gain: 0.14 });
  if ([2, 6, 10, 14].includes(step)) events.push({ inst: 'hat', gain: 0.06, open: false });
  return events;
}

// ============================================================================
// TEMPLE FINAL — mystérieux, épique, ancien, tension progressive DANS la boucle elle-même
// (mesures 0-1 = calme/spacieux, mesures 2-3 = tension qui monte, avant de reboucler) — voir
// CLAUDE.md point 4, "ajouter progressivement de la tension" sans état externe.
// ============================================================================
const TEMPLE_BELL_SPARSE = [0, 7, 12];
const TEMPLE_BELL_DENSE = [0, 3, 7, 10, 12, 14];
function templeStep(step, bar) {
  const def = TRACK_DEFS.temple;
  const chord = def.chords[bar];
  const root = def.roots[bar];
  const tense = bar >= 2;
  const events = [];

  if (step === 0) events.push({ inst: 'pad', freqs: chord.map(midiToFreq), gain: 0.13, durationSteps: 16 });

  const bellSteps = tense ? TEMPLE_BELL_DENSE : TEMPLE_BELL_SPARSE;
  const bellIdx = bellSteps.indexOf(step);
  if (bellIdx >= 0) events.push({ inst: 'bell', freq: midiToFreq(arpeggiate(chord, bellIdx, 24, 24)), gain: tense ? 0.16 : 0.14 });

  const tomSteps = tense ? [0, 4, 8, 12] : [0, 8];
  if (tomSteps.includes(step)) events.push({ inst: 'tribalTom', freq: tense ? 95 : 90, gain: tense ? 0.16 : 0.12 });

  if (tense && (step === 0 || step === 8)) {
    events.push({ inst: 'kick', gain: 0.3 });
    events.push({ inst: 'bass', freq: midiToFreq(root), gain: 0.22 });
  }
  return events;
}

// ============================================================================
// BOSS — funky, énergique, cartoon, PS1. Tempo/accords CONSTANTS sur les 3 phases (voir
// CLAUDE.md point 6) : seule la densité d'instrumentation change (couches ajoutées, jamais de
// changement de tempo — transition toujours propre, sans à-coup).
// ============================================================================
function bossStep(step, bar, phase) {
  const def = TRACK_DEFS.boss;
  const chord = def.chords[bar];
  const root = def.roots[bar];
  const mul = 1 + (phase - 1) * 0.12; // légère intensification progressive du socle
  const events = [];

  // --- Phase 1 : groove principal, toujours présent ---
  if ([0, 6, 8, 11].includes(step)) events.push({ inst: 'kick', gain: 0.44 * mul });
  if (step === 4 || step === 12) events.push({ inst: 'clap', gain: 0.2 * mul });
  if (step === 0) events.push({ inst: 'funkBass', freq: midiToFreq(root), gain: 0.34 * mul, slap: true });
  if (step === 3) events.push({ inst: 'funkBass', freq: midiToFreq(root + 12), gain: 0.16 * mul });
  if (step === 6) events.push({ inst: 'funkBass', freq: midiToFreq(root + 7), gain: 0.2 * mul, slap: true });
  if (step === 8) events.push({ inst: 'funkBass', freq: midiToFreq(root), gain: 0.32 * mul, slap: true });
  if (step === 10) events.push({ inst: 'funkBass', freq: midiToFreq(root + 12), gain: 0.16 * mul });
  if (step === 13) events.push({ inst: 'funkBass', freq: midiToFreq(root + 7), gain: 0.18 * mul });
  if (step === 2 || step === 10) events.push({ inst: 'clav', freqs: chord.map(midiToFreq), gain: 0.15 });
  if (step % 2 === 1) events.push({ inst: 'hat', gain: 0.06, open: false, offset: sw('boss', step) });
  if (step === 14) events.push({ inst: 'hat', gain: 0.1, open: true });

  // --- Phase 2 (>=2) : cuivres syncopés + hats de remplissage (intensification) ---
  if (phase >= 2) {
    if (step === 7 || step === 15) events.push({ inst: 'brass', freq: midiToFreq(chord[0] + 24), gain: 0.22 });
    if ([0, 4, 8, 12].includes(step)) events.push({ inst: 'hat', gain: 0.05, open: false });
  }

  // --- Phase 3 (>=3) : percussion métallique + accent comique + double-time fantôme ---
  if (phase >= 3) {
    if (step === 1 || step === 9) events.push({ inst: 'metal', freq: 950, gain: 0.16 });
    if (step === 5) events.push({ inst: 'boing', freqStart: 300, freqEnd: 700, duration: 0.22, gain: 0.18 });
    if ([3, 7, 11, 15].includes(step)) events.push({ inst: 'hat', gain: 0.05, open: false, offset: 0.5 });
  }

  return events;
}

// ============================================================================
// CIRCUIT URBAIN — Ridge Racer : funky/house/breakbeat, groove de club, "piano house" (voir
// _pianoStab, moteur legacy — réutilisé tel quel, c'est littéralement déjà un son "house piano").
// ============================================================================
function urbanStep(step, bar, level) {
  const def = TRACK_DEFS.urban;
  const chord = def.chords[bar];
  const root = def.roots[bar];
  const events = [];

  if ([0, 6, 8, 11].includes(step)) events.push({ inst: 'kick', gain: 0.42 });
  if (step === 4 || step === 12) events.push({ inst: 'clap', gain: 0.18 });
  if (step === 10) events.push({ inst: 'clap', gain: 0.08 }); // ghost snare breakbeat
  if ([0, 3, 6, 8, 11, 13].includes(step)) {
    const accent = step === 0 || step === 8;
    events.push({ inst: 'acidBass', freq: midiToFreq(step === 6 || step === 13 ? root + 7 : root), gain: accent ? 0.24 : 0.15, accent });
  }
  if (step === 2 || step === 10) events.push({ inst: 'clav', freqs: chord.map(midiToFreq), gain: 0.13 });
  if (step === 7) events.push({ inst: 'pianoStab', freq: midiToFreq(chord[2] + 12), gain: 0.16 });
  if (step % 2 === 1) events.push({ inst: 'hat', gain: 0.045, open: false, offset: sw('urban', step) });
  if (step === 14) events.push({ inst: 'hat', gain: 0.09, open: true });

  // Dernier tour (level 2, voir KartingMode) : un accent électronique en plus, jamais un
  // changement de morceau (voir CLAUDE.md point 7).
  if (level >= 2 && step === 15) events.push({ inst: 'laserZap', freqStart: 900, freqEnd: 1800, duration: 0.14, gain: 0.14 });
  return events;
}

// ============================================================================
// CIRCUIT DE MONTAGNE — techno/trance épique : four-on-the-floor droit, arpège large, nappe
// soutenue ("grands espaces"), pas de swing (la trance reste rectiligne).
// ============================================================================
const MOUNTAIN_ARP_DEGREES = [0, 1, 2, 1, 0, 1, 2, 1, 2, 1, 0, 1, 2, 1, 0, 1];
function mountainStep(step, bar, level) {
  const def = TRACK_DEFS.mountain;
  const chord = def.chords[bar];
  const root = def.roots[bar];
  const events = [];

  if ([0, 4, 8, 12].includes(step)) {
    events.push({ inst: 'kick', gain: 0.4 });
    events.push({ inst: 'subPulse', freq: midiToFreq(root), gain: 0.28 });
  }
  if (step === 4 || step === 12) events.push({ inst: 'clap', gain: 0.16 });
  if (step === 0) events.push({ inst: 'pad', freqs: chord.map(midiToFreq), gain: 0.11, durationSteps: 16 });
  const octave = step < 8 ? 24 : 36;
  events.push({ inst: 'arp', freq: midiToFreq(chord[MOUNTAIN_ARP_DEGREES[step]] + octave), gain: 0.1 });
  if ([2, 6, 10, 14].includes(step)) events.push({ inst: 'hat', gain: 0.06, open: false });

  // Riser toutes les 2 mesures : sensation de "montée" propre au circuit (voir CLAUDE.md).
  if (step === 15 && bar % 2 === 1) events.push({ inst: 'laserZap', freqStart: 500, freqEnd: 2200, duration: 0.3, gain: 0.13 });

  if (level >= 2) {
    if (step === 7 || step === 15) events.push({ inst: 'metal', freq: 700, gain: 0.13 });
    if ([0, 4, 8, 12].includes(step)) events.push({ inst: 'hat', gain: 0.04, open: false }); // remplissage sous le kick
  }
  return events;
}

// ============================================================================
// CIRCUIT NOCTURNE — WipEout/club techno : le plus sombre/rapide, hypnotique (2 accords),
// acid bass agressive, accents "laser" futuristes, hats secs et minimaux (électro, pas house).
// ============================================================================
function nightStep(step, bar, level) {
  const def = TRACK_DEFS.night;
  const root = def.roots[bar];
  const events = [];

  if ([0, 4, 8, 12].includes(step)) {
    events.push({ inst: 'kick', gain: 0.46 });
    events.push({ inst: 'subPulse', freq: midiToFreq(root), gain: 0.3 });
  }
  if (step === 10) events.push({ inst: 'subPulse', freq: midiToFreq(root - 12), gain: 0.18 });
  if ([0, 3, 6, 8, 10, 13].includes(step)) {
    const accent = step === 0 || step === 8;
    events.push({ inst: 'acidBass', freq: midiToFreq(root + (step === 6 || step === 13 ? 7 : 0)), gain: accent ? 0.26 : 0.17, accent: true });
  }
  if (step === 7 || step === 15) events.push({ inst: 'metal', freq: 1100, gain: 0.12 });
  if (step === 1 || step === 9) events.push({ inst: 'laserZap', freqStart: 2000, freqEnd: 500, duration: 0.12, gain: 0.12 });
  if ([2, 6, 10, 14].includes(step)) events.push({ inst: 'hat', gain: 0.04, open: false });

  // Dernier tour : la ligne de clap qui manquait à ce thème (volontairement absente en temps
  // normal, voir en-tête) fait irruption — un vrai "coup de collier" perceptible.
  if (level >= 2 && (step === 4 || step === 12)) events.push({ inst: 'clap', gain: 0.2 });
  if (level >= 2 && step === 5) events.push({ inst: 'laserZap', freqStart: 1200, freqEnd: 3000, duration: 0.16, gain: 0.16 });
  return events;
}

// ============================================================================
// MENU KARTING — lounge/house calme, aucune signature "course" (pas d'acid bass/laser, voir
// CLAUDE.md point 9) : donne envie de lancer une course sans jouer la même énergie qu'en piste.
// ============================================================================
function kartingMenuStep(step, bar) {
  const def = TRACK_DEFS.kartingMenu;
  const chord = def.chords[bar];
  const root = def.roots[bar];
  const events = [];

  if (step === 0 || step === 8) {
    events.push({ inst: 'kick', gain: 0.22 });
    events.push({ inst: 'bass', freq: midiToFreq(root), gain: 0.16 });
    events.push({ inst: 'pianoStab', freq: midiToFreq(chord[1] + 12), gain: 0.14 });
  }
  if (step === 12) events.push({ inst: 'clav', freqs: [chord[2] + 12].map(midiToFreq), gain: 0.09 });
  if ([2, 6, 10, 14].includes(step)) events.push({ inst: 'hat', gain: 0.035, open: false, offset: sw('kartingMenu', step) });
  return events;
}

// ============================================================================
// API publique — voir MusicEngine.js (dispatcher WebAudio) et scripts/verify-music.mjs (tests)
// ============================================================================
export function getThemedStepEvents(track, step, bar, level = 1) {
  const clampedLevel = Math.max(1, Math.min(3, level | 0));
  switch (track) {
    case 'jungle': return jungleStep(step, bar);
    case 'sewers': return sewersStep(step, bar);
    case 'space': return spaceStep(step, bar);
    case 'temple': return templeStep(step, bar);
    case 'boss': return bossStep(step, bar, clampedLevel);
    case 'urban': return urbanStep(step, bar, clampedLevel);
    case 'mountain': return mountainStep(step, bar, clampedLevel);
    case 'night': return nightStep(step, bar, clampedLevel);
    case 'kartingMenu': return kartingMenuStep(step, bar);
    default: return [];
  }
}

// --- Jingles courts (hors grille, un seul passage — pas de boucle) ---

// Victoire de campagne (voir CLAUDE.md point 9) : course de marimba ascendante en do majeur
// (volontairement dans une tonalité différente de tous les niveaux — "moment hors niveau") +
// accord de cuivres final + scintillement de cloche. ~1.4s, court et mémorable.
export function getVictoryJingleEvents() {
  const run = [60, 64, 67, 72, 76, 79, 84];
  const events = run.map((note, i) => ({ inst: 'marimba', atTime: i * 0.085, freq: midiToFreq(note), gain: 0.22 }));
  const chordTime = run.length * 0.085 + 0.08;
  for (const note of [60, 64, 67, 72]) events.push({ inst: 'brass', atTime: chordTime, freq: midiToFreq(note), gain: 0.22 });
  for (const note of [84, 91]) events.push({ inst: 'bell', atTime: chordTime + 0.15, freq: midiToFreq(note), gain: 0.16 });
  return events;
}

// Game over (voir CLAUDE.md point 10) : glissando "womp womp" cartoon + accord grave doux —
// reste cohérent avec le ton cartoon (jamais un son réaliste/glauque). ~1.4s.
export function getGameOverJingleEvents() {
  return [
    { inst: 'boing', atTime: 0, freqStart: 420, freqEnd: 200, duration: 0.35, gain: 0.16 },
    { inst: 'boing', atTime: 0.3, freqStart: 300, freqEnd: 140, duration: 0.4, gain: 0.14 },
    { inst: 'bass', atTime: 0.65, freq: midiToFreq(33), gain: 0.18 },
    { inst: 'clav', atTime: 0.65, freqs: [45, 48, 52].map(midiToFreq), gain: 0.12 },
  ];
}

// Victoire Karting (voir CLAUDE.md point 8) : arcade/funk/électronique/90s — acid bass qui
// "pop" + stabs de piano house montants + flourish laser + accord de cuivres final. Volontairement
// différent du jingle de victoire Aventure (marimba/cuivres, ambiance "trésor") : registre plus
// électronique/club, cohérent avec l'identité Karting. ~1.1s, joué uniquement en cas de victoire
// de la course (voir KartingMode.js) — sinon la fanfare générique `audio.victory()` suffit.
export function getKartingVictoryJingleEvents() {
  return [
    { inst: 'acidBass', atTime: 0, freq: midiToFreq(33), gain: 0.26, accent: true },
    { inst: 'clap', atTime: 0, gain: 0.2 },
    { inst: 'pianoStab', atTime: 0.12, freq: midiToFreq(60), gain: 0.18 },
    { inst: 'pianoStab', atTime: 0.2, freq: midiToFreq(64), gain: 0.18 },
    { inst: 'pianoStab', atTime: 0.28, freq: midiToFreq(67), gain: 0.18 },
    { inst: 'acidBass', atTime: 0.36, freq: midiToFreq(40), gain: 0.24, accent: true },
    { inst: 'clap', atTime: 0.36, gain: 0.2 },
    { inst: 'laserZap', atTime: 0.5, freqStart: 700, freqEnd: 2400, duration: 0.22, gain: 0.16 },
    { inst: 'brass', atTime: 0.58, freq: midiToFreq(60), gain: 0.22 },
    { inst: 'brass', atTime: 0.58, freq: midiToFreq(64), gain: 0.22 },
    { inst: 'brass', atTime: 0.58, freq: midiToFreq(69), gain: 0.22 },
    { inst: 'brass', atTime: 0.58, freq: midiToFreq(72), gain: 0.2 },
  ];
}
