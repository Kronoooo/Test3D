// Schéma + validation du leaderboard, PARTAGÉ entre le client (src/game/Leaderboard.js) et le
// serveur optionnel (server/routes/leaderboard.js) — voir CLAUDE.md, "Backend optionnel" et
// docs/backend.md. Fichier ESM pur : AUCUNE dépendance DOM/localStorage/Three.js/Node-only,
// pour rester importable tel quel des deux côtés (Vite côté client, Node côté serveur).
//
// Extrait à l'identique depuis src/game/Leaderboard.js (comportement inchangé) : c'est le
// serveur qui doit se conformer aux mêmes règles que le client, pas l'inverse — un score
// invalide côté serveur doit être rejeté exactement comme il l'aurait été localement.

import { SONGS, rhythmGameId, rhythmGameLabel, allRhythmGameIds } from './rhythmSongs.js';

export const MAX_ENTRIES = 10;

// Karting a désormais 3 circuits distincts (voir CLAUDE.md, section Karting) dont les temps de
// tour n'ont pas de sens comparés entre eux (longueurs différentes) : un id de classement par
// circuit plutôt qu'un seul id 'karting' générique. Les anciennes entrées 'karting' restent en
// localStorage (jamais purgées) mais ne sont plus affichées — migration silencieuse, même patron
// que pour toute évolution de schéma dans ce fichier (voir normalizeEntry/normalizeList).
//
// Mode Rythme (voir CLAUDE.md, section "Mode Rythme") : même principe, poussé un cran plus
// loin — un id par (chanson, difficulté), généré depuis shared/rhythmSongs.js plutôt
// qu'énuméré à la main ici. Ajouter une chanson dans SONGS l'ajoute donc automatiquement au
// leaderboard (client ET serveur optionnel, qui importe GAME_IDS tel quel) sans toucher ce
// fichier.
export const GAME_IDS = [
  'adventure',
  'karting-track1',
  'karting-track2',
  'karting-track3',
  'superhero',
  'fps',
  ...allRhythmGameIds(),
];
export const GAME_LABELS = {
  adventure: 'AVENTURE',
  'karting-track1': 'KARTING — CIRCUIT 1',
  'karting-track2': 'KARTING — CIRCUIT 2',
  'karting-track3': 'KARTING — CIRCUIT 3',
  superhero: 'SUPER-HÉROS',
  fps: 'FPS',
};
for (const song of SONGS) {
  for (const difficulty of song.difficulties) {
    GAME_LABELS[rhythmGameId(song.id, difficulty)] = rhythmGameLabel(song.id, difficulty);
  }
}

// Alphanumérique majuscule uniquement, 3-6 caractères — filtrage déjà fait à la saisie
// (voir LeaderboardUI.js), appliqué une deuxième fois ici comme barrière côté stockage
// (défense en profondeur : jamais de HTML/texte arbitraire persisté comme "nom"). Le serveur
// applique cette même fonction à l'entrée reçue, donc la même barrière protège aussi le
// fichier JSON serveur.
export function sanitizeName(name) {
  return (name || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

// Valide/normalise UNE entrée brute (venant de localStorage, d'un submit() en cours, OU
// désormais d'un corps de requête HTTP) et renvoie `null` si elle n'est pas récupérable —
// jamais une exception. Point d'entrée unique de toute donnée dans le store client ET dans le
// store fichier serveur : les deux peuvent donc compter sur le fait qu'une entrée acceptée a
// toujours `name`/`score` valides, sans re-vérifier à chaque usage.
export function normalizeEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const score = Number(raw.score);
  if (!Number.isFinite(score) || score < 0) return null; // pas de score exploitable -> entrée écartée
  const name = sanitizeName(raw.name) || 'AAA';
  const time = Number(raw.time);
  const date = Number(raw.date);
  return {
    name,
    score: Math.round(score),
    // Temps de complétion en secondes (voir CLAUDE.md, section Chronomètre) — optionnel :
    // `null` pour une entrée qui n'en a jamais eu, jamais une valeur inventée.
    time: Number.isFinite(time) && time >= 0 ? time : null,
    date: Number.isFinite(date) ? date : Date.now(),
  };
}

// Valide une liste entière (un jeu du classement) : tableau attendu, chaque entrée passée par
// `normalizeEntry` (celles invalides sont silencieusement écartées, pas de crash), triée et
// tronquée au Top 10 — une seule fonction pour cette logique, réutilisée par le client (au
// chargement ET à chaque submit()/mergeRemote()) et par le serveur (à chaque écriture).
export function normalizeList(rawList) {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .map(normalizeEntry)
    .filter((e) => e !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_ENTRIES);
}
