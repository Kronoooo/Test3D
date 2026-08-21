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
// Le mode Aventure suit désormais EXACTEMENT le même principe depuis sa campagne multi-niveaux
// (voir CLAUDE.md, "Mode Aventure (campagne)") : un id de classement PAR NIVEAU (des temps de
// Jungle et d'Égouts n'ont pas plus de sens comparés entre eux que ceux de deux circuits
// karting différents) plutôt que l'ancien id plat 'adventure'. Ces ids sont hardcodés ICI comme
// ceux du karting (pas importés depuis `src/modes/adventure/LevelManager.js` : ce fichier
// `shared/` doit rester importable par le serveur optionnel SANS dépendre de `src/`, voir
// CLAUDE.md "Backend optionnel"). `adventure-any` : temps de la campagne complète (Any%),
// soumis uniquement une fois les 4 niveaux terminés — voir CampaignManager.js. Migration
// silencieuse identique au karting : d'anciennes entrées sous l'id plat 'adventure' restent en
// localStorage mais ne sont plus jamais lues/écrites.
//
// Mode Rythme (voir CLAUDE.md, section "Mode Rythme") : même principe, poussé un cran plus
// loin — un id par (chanson, difficulté), généré depuis shared/rhythmSongs.js plutôt
// qu'énuméré à la main ici. Ajouter une chanson dans SONGS l'ajoute donc automatiquement au
// leaderboard (client ET serveur optionnel, qui importe GAME_IDS tel quel) sans toucher ce
// fichier.
export const GAME_IDS = [
  'adventure-jungle',
  'adventure-sewers',
  'adventure-space',
  'adventure-temple',
  'adventure-any',
  'karting-track1',
  'karting-track2',
  'karting-track3',
  'superhero',
  'fps',
  ...allRhythmGameIds(),
];
export const GAME_LABELS = {
  'adventure-jungle': 'AVENTURE — JUNGLE',
  'adventure-sewers': 'AVENTURE — ÉGOUTS',
  'adventure-space': 'AVENTURE — ESPACE',
  'adventure-temple': 'AVENTURE — TEMPLE FINAL',
  'adventure-any': 'AVENTURE — ANY% (CAMPAGNE)',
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

// Plateforme depuis laquelle le score a été réalisé (voir src/game/DeviceManager.js,
// détection automatique, jamais choisie par le joueur) — un champ de plus dans l'entrée,
// même patron que `time` : optionnel à la validation (une entrée sans `platform` reste
// valide), toujours normalisé vers une des 4 valeurs connues. `'unknown'` couvre à la fois
// un navigateur mobile non identifiable et — cas le plus courant en pratique — les entrées
// existantes créées avant l'ajout de ce champ (migration silencieuse, même patron que le
// reste de ce fichier : jamais d'exception, jamais de valeur inventée).
export const PLATFORMS = ['desktop', 'ios', 'android', 'unknown'];

// Bornes de longueur du pseudo — définies ICI (pas dupliquées en littéral dans
// LeaderboardUI.js/index.html) pour qu'un seul endroit règle la politique côté client
// (maxlength de l'<input>, bouton SUBMIT désactivé) ET côté stockage (sanitizeName
// ci-dessous, appliquée aussi par le serveur optionnel qui importe ce fichier tel quel).
export const NAME_MIN_LENGTH = 3;
export const NAME_MAX_LENGTH = 10;

// Alphanumérique majuscule uniquement, NAME_MIN_LENGTH-NAME_MAX_LENGTH caractères —
// filtrage déjà fait à la saisie (voir LeaderboardUI.js), appliqué une deuxième fois ici
// comme barrière côté stockage (défense en profondeur : jamais de HTML/texte arbitraire
// persisté comme "nom"). Le serveur applique cette même fonction à l'entrée reçue, donc la
// même barrière protège aussi le fichier JSON serveur.
export function sanitizeName(name) {
  return (name || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, NAME_MAX_LENGTH);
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
  // `raw.time == null` (donc `null` OU `undefined`) traité à part AVANT `Number(...)` :
  // `Number(null) === 0` alors que `Number(undefined) === NaN`, un piège classique qui rendait
  // cette fonction non idempotente. `normalizeList` (plus bas) réapplique `normalizeEntry` à
  // CHAQUE entrée à CHAQUE écriture, y compris des entrées déjà normalisées upstream
  // (`routes/leaderboard.js` normalise l'entrée reçue PUIS la repasse dans `normalizeList`,
  // `LeaderboardStore.submit()`/`mergeRemote()` font de même sur des entrées déjà en mémoire) —
  // une entrée sans temps stocke déjà `time: null` en sortie d'un premier passage ; sans ce
  // traitement à part, le passage SUIVANT lisait `Number(null) = 0`, jugé fini/valide
  // (`Number.isFinite(0) && 0 >= 0`), et transformait silencieusement "pas de temps" en
  // "0 seconde" (affiché "00:00.00" au lieu de "—") à chaque nouvelle soumission dans le même
  // classement. Trouvé en testant le champ `platform` de bout en bout contre le vrai serveur
  // (`curl`), pas à la relecture — voir CLAUDE.md, "Pièges connus".
  const time = raw.time === null || raw.time === undefined ? null : Number(raw.time);
  const date = Number(raw.date);
  return {
    name,
    score: Math.round(score),
    // Temps de complétion en secondes (voir CLAUDE.md, section Chronomètre) — optionnel :
    // `null` pour une entrée qui n'en a jamais eu, jamais une valeur inventée.
    time: time !== null && Number.isFinite(time) && time >= 0 ? time : null,
    date: Number.isFinite(date) ? date : Date.now(),
    platform: PLATFORMS.includes(raw.platform) ? raw.platform : 'unknown',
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
