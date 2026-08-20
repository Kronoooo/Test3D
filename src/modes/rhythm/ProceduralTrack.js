// Synthé + grille rythmique des 3 morceaux intégrés du mode Rythme (voir CLAUDE.md, "Mode
// Rythme" et "Aucun asset externe" — le jeu doit rester jouable sans qu'aucun mp3 existe
// encore). Point clé de synchronisation : `buildLeadEvents()` est la SEULE source de vérité
// des instants où le "lead" (la mélodie principale) joue une note — utilisée à la fois pour
// synthétiser l'audio (`renderTrackBuffer`, ce fichier, navigateur uniquement) ET pour
// dériver les 3 charts easy/normal/hard (`generateChart`, réutilisé tel quel par
// scripts/generate-rhythm-charts.mjs sous Node). Un chart ne peut donc jamais désigner un
// instant où rien n'est réellement audible : easy ⊂ normal ⊂ hard, tous sous-ensembles du
// même événement source. Aucune génération aléatoire : tout est dérivé par arithmétique pure
// de l'index de pas/mesure, donc parfaitement reproductible (voir scripts/verify-rhythm.mjs).
//
// `renderTrackBuffer` (OfflineAudioContext) est une fonction navigateur uniquement — jamais
// importée par les scripts Node (qui n'utilisent que `generateChart`/`buildLeadEvents`, du
// JS pur sans API Web Audio).

export const BARS = 32;
export const STEPS_PER_BAR = 16; // subdivision en doubles-croches (16èmes de note), 4/4
export const TOTAL_STEPS = BARS * STEPS_PER_BAR;

// Accords en degrés (demi-tons relatifs à la fondamentale du morceau), progression I-V-vi-IV
// comme MusicEngine.js — mais 4 sons par accord (pas 3) pour un mapping direct 1:1 avec les
// 4 lanes (indice de degré = indice de lane, la plus grave à gauche/lane 0, la plus aiguë à
// droite/lane 3).
const CHORD_DEGREES = [
  [0, 4, 7, 16], // I
  [-5, -1, 2, 11], // V
  [-3, 0, 4, 12], // vi
  [-7, -3, 0, 9], // IV
];

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Palier de densité d'un pas dans sa mesure (0 = le plus simple/toujours présent, 2 = le
// plus dense) — les charts easy/normal/hard sont exactement les paliers <=0 / <=1 / <=2.
function stepTier(stepInBar) {
  const beatPos = stepInBar % 4;
  if (beatPos === 0) return 0; // noire (temps fort)
  if (beatPos === 2) return 1; // croche en contretemps
  return 2; // double-croche syncopée
}

// Un palier n'est pas forcément présent à CHAQUE mesure (respiration musicale plutôt qu'une
// grille rigide sur toute la longueur du morceau) — mais sa présence est déterministe (pure
// fonction de l'index de mesure/pas), donc identique à chaque génération.
function tierPresent(tier, stepInBar, barIndex) {
  if (tier === 0) return true;
  if (tier === 1) return barIndex % 3 !== 2; // une respiration toutes les 3 mesures
  const energetic = barIndex % 2 === 0; // une mesure sur deux seulement pour ce palier
  return energetic && (stepInBar % 8 === 3 || stepInBar % 8 === 7);
}

// Indice du degré d'accord (0-3) joué à ce pas -> lane directe.
function stepPitchIndex(stepInBar) {
  const beatIndex = Math.floor(stepInBar / 4); // 0..3
  const tier = stepTier(stepInBar);
  if (tier === 0) return [0, 2, 1, 3][beatIndex]; // arpège montant/descendant classique
  if (tier === 1) return [1, 3, 2, 0][beatIndex]; // "réponse" harmonique
  return 3; // double-croches syncopées : toujours le degré le plus aigu (le plus "excitant")
}

// Tous les instants où le lead joue réellement une note, du début à la fin du morceau —
// {time (s), lane (0-3), tier, chord (degrés de la mesure)}.
export function buildLeadEvents(song) {
  const secondsPerStep = 60 / song.bpm / 4;
  const events = [];
  for (let step = 0; step < TOTAL_STEPS; step++) {
    const barIndex = Math.floor(step / STEPS_PER_BAR);
    const stepInBar = step % STEPS_PER_BAR;
    const tier = stepTier(stepInBar);
    if (!tierPresent(tier, stepInBar, barIndex)) continue;
    const lane = stepPitchIndex(stepInBar);
    events.push({
      time: Math.round(step * secondsPerStep * 1000) / 1000,
      lane,
      tier,
      chord: CHORD_DEGREES[barIndex % 4],
    });
  }
  return events;
}

// Durée totale du morceau (secondes), avec un peu de silence après la dernière note pour
// laisser le son s'éteindre proprement (voir RhythmEngine.js — la fin de chanson attend que
// `songTime` dépasse cette durée).
export function songDuration(song) {
  return TOTAL_STEPS * (60 / song.bpm / 4) + 1.5;
}

// Dérive un chart {time, lane}[] pour une difficulté donnée, depuis les MÊMES événements que
// l'audio (voir en-tête de fichier) — easy ⊂ normal ⊂ hard. Pur JS, exécutable sous Node
// (scripts/generate-rhythm-charts.mjs) comme dans le navigateur.
export function generateChart(song, difficulty) {
  const maxTier = difficulty === 'easy' ? 0 : difficulty === 'normal' ? 1 : 2;
  return buildLeadEvents(song)
    .filter((e) => e.tier <= maxTier)
    .map((e) => ({ time: e.time, lane: e.lane }));
}

// ---------------------------------------------------------------------------------------
// Synthèse audio (navigateur uniquement, OfflineAudioContext) — voir RhythmClock.js pour
// l'appelant. Style WebAudio directement inspiré de MusicEngine.js (mêmes enveloppes
// kick/hat/basse) mais programmé "à plat" (toutes les notes planifiées d'un coup avant
// `startRendering()`) plutôt qu'avec un scheduler "lookahead" en direct : un rendu hors-ligne
// n'a pas besoin d'être temps réel, donc pas besoin de boucle de planification.
// ---------------------------------------------------------------------------------------

function scheduleKick(ctx, dest, time, gain) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(140, time);
  osc.frequency.exponentialRampToValueAtTime(45, time + 0.11);
  g.gain.setValueAtTime(gain, time);
  g.gain.exponentialRampToValueAtTime(0.001, time + 0.22);
  osc.connect(g).connect(dest);
  osc.start(time);
  osc.stop(time + 0.24);
}

function noiseBuffer(ctx, duration) {
  const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

function scheduleHat(ctx, dest, time, gain) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx, 0.06);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 7500;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, time);
  g.gain.exponentialRampToValueAtTime(0.001, time + 0.05);
  src.connect(hp).connect(g).connect(dest);
  src.start(time);
  src.stop(time + 0.06);
}

function scheduleBass(ctx, dest, time, freq, gain) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'sawtooth';
  osc.frequency.value = freq;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 300;
  g.gain.setValueAtTime(0.0001, time);
  g.gain.exponentialRampToValueAtTime(gain, time + 0.015);
  g.gain.exponentialRampToValueAtTime(0.001, time + 0.3);
  osc.connect(lp).connect(g).connect(dest);
  osc.start(time);
  osc.stop(time + 0.32);
}

// Pluck du lead : timbre "néon arcade" (carré+triangle mélangés, plus perçant qu'un piano)
// pour que chaque note du chart ait une signature sonore reconnaissable et bien distincte de
// la basse/percussion en dessous.
function scheduleLead(ctx, dest, time, freq, gain) {
  const g = ctx.createGain();
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 3400;
  g.gain.setValueAtTime(0.0001, time);
  g.gain.exponentialRampToValueAtTime(gain, time + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, time + 0.22);
  g.connect(lp).connect(dest);

  const square = ctx.createOscillator();
  square.type = 'square';
  square.frequency.value = freq;
  square.connect(g);
  square.start(time);
  square.stop(time + 0.24);

  const triangle = ctx.createOscillator();
  triangle.type = 'triangle';
  triangle.frequency.value = freq * 2; // octave au-dessus, "sparkle"
  triangle.detune.value = 6;
  const gt = ctx.createGain();
  gt.gain.value = 0.35;
  triangle.connect(gt).connect(g);
  triangle.start(time);
  triangle.stop(time + 0.24);
}

// Rend le morceau entier dans un AudioBuffer (voir RhythmClock.load()) — l'audio est
// IDENTIQUE quelle que soit la difficulté choisie par le joueur (seul le chart change,
// exactement comme un vrai jeu de rythme sur un vrai mp3) : basse/percussion sur toute la
// grille + TOUS les événements de `buildLeadEvents` (le tier le plus dense inclus), pas
// seulement ceux exposés par la difficulté en cours.
export async function renderTrackBuffer(song) {
  const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const duration = songDuration(song);
  const ctx = new OfflineCtx(2, Math.ceil(duration * 44100), 44100);
  const secondsPerBeat = 60 / song.bpm;
  const totalBeats = Math.ceil(duration / secondsPerBeat);
  const rootMidi = song.synth?.rootMidi ?? 57;

  for (let beat = 0; beat < totalBeats; beat++) {
    const t = beat * secondsPerBeat;
    const bar = Math.floor(beat / 4);
    const chord = CHORD_DEGREES[bar % 4];
    scheduleKick(ctx, ctx.destination, t, 0.42);
    scheduleHat(ctx, ctx.destination, t + secondsPerBeat / 2, 0.07);
    scheduleBass(ctx, ctx.destination, t, midiToFreq(rootMidi - 12 + chord[0]), 0.16);
  }

  for (const event of buildLeadEvents(song)) {
    const freq = midiToFreq(rootMidi + event.chord[event.lane]);
    scheduleLead(ctx, ctx.destination, event.time, freq, 0.14);
  }

  return ctx.startRendering();
}
