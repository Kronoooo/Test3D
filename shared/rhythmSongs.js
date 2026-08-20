// Registre des morceaux du mode Rythme — ESM pur, AUCUNE dépendance DOM/Three.js/Node-only
// (même contrat que shared/cityGenerator.js, voir CLAUDE.md "Backend optionnel") : importé
// par le client (SongManager.js, ProceduralTrack.js) ET par shared/leaderboardSchema.js (donc
// aussi par le serveur optionnel, sans qu'il ait besoin de connaître le mode Rythme lui-même).
//
// Ajouter une chanson plus tard (voir docs/rhythm.md pour le détail complet) :
//   1. déposer le mp3 dans public/music/
//   2. déposer les charts JSON dans public/charts/<id>/{easy,normal,hard}.json
//   3. ajouter une entrée ici (builtin: false, audio: '/music/<fichier>.mp3')
// Aucun fichier moteur (RhythmEngine/RhythmClock/RhythmMode...) n'a besoin d'être modifié —
// SongManager/ChartManager/leaderboardSchema lisent tous cette seule liste.

export const DIFFICULTIES = ['easy', 'normal', 'hard'];
export const DIFFICULTY_LABELS = { easy: 'EASY', normal: 'NORMAL', hard: 'HARD' };
export const LANE_COUNT = 4;

// `builtin: true` : l'audio est synthétisé au lancement par ProceduralTrack.js (aucun fichier
// à charger) — garantit que le mode est jouable sans qu'aucun mp3 n'existe encore (voir
// CLAUDE.md, règle "aucun asset externe" / "100% jouable sans rien d'autre"). `synth` ne
// concerne que ces 3 morceaux ; un morceau ajouté par l'utilisateur aura `builtin: false`,
// `audio: '/music/<fichier>.mp3'` et pas de champ `synth`.
export const SONGS = [
  {
    id: 'neon-runner',
    title: 'NEON RUNNER',
    artist: 'RETRO ADVENTURE SOUND TEAM',
    bpm: 128,
    audioOffset: 0,
    builtin: true,
    audio: null,
    difficulties: ['easy', 'normal', 'hard'],
    synth: { rootMidi: 57 }, // A3 — registre médium, énergique
  },
  {
    id: 'volt-drive',
    title: 'VOLT DRIVE',
    artist: 'RETRO ADVENTURE SOUND TEAM',
    bpm: 145,
    audioOffset: 0,
    builtin: true,
    audio: null,
    difficulties: ['easy', 'normal', 'hard'],
    synth: { rootMidi: 62 }, // D4 — plus aigu/brillant, tempo le plus rapide
  },
  {
    id: 'midnight-arcade',
    title: 'MIDNIGHT ARCADE',
    artist: 'RETRO ADVENTURE SOUND TEAM',
    bpm: 100,
    audioOffset: 0,
    builtin: true,
    audio: null,
    difficulties: ['easy', 'normal', 'hard'],
    synth: { rootMidi: 50 }, // D3 — plus grave/posé, tempo le plus lent
  },
];

export function getSong(songId) {
  return SONGS.find((s) => s.id === songId) || null;
}

export function chartUrl(songId, difficulty) {
  return `/charts/${songId}/${difficulty}.json`;
}

// Id de classement leaderboard pour une chanson+difficulté — un id par combinaison plutôt
// qu'un seul id générique (même principe que `karting-track1/2/3`, voir CLAUDE.md section
// Karting : des scores de chansons/difficultés différentes n'ont pas de sens comparés).
export function rhythmGameId(songId, difficulty) {
  return `rhythm-${songId}-${difficulty}`;
}

export function rhythmGameLabel(songId, difficulty) {
  const song = getSong(songId);
  const title = song ? song.title : songId.toUpperCase();
  return `${title} — ${DIFFICULTY_LABELS[difficulty] || difficulty.toUpperCase()}`;
}

// Toutes les combinaisons (chanson, difficulté) valides — utilisé par leaderboardSchema.js
// pour étendre GAME_IDS/GAME_LABELS, et par scripts/verify-rhythm.mjs.
export function allRhythmGameIds() {
  const ids = [];
  for (const song of SONGS) {
    for (const difficulty of song.difficulties) {
      ids.push(rhythmGameId(song.id, difficulty));
    }
  }
  return ids;
}
