// Classement arcade "Top 10" par jeu, persistant en localStorage (voir CLAUDE.md, section
// Leaderboard). Générique par construction : ajouter un futur 5e jeu ne demande qu'un id de
// plus dans GAME_IDS/GAME_LABELS, aucun autre code à toucher (LeaderboardStore/LeaderboardUI
// ne connaissent que des ids de chaîne, jamais un mode en particulier).
const STORAGE_KEY = 'retro-adventure-leaderboard-v1';
const MAX_ENTRIES = 10;

export const GAME_IDS = ['adventure', 'karting', 'superhero', 'fps'];
export const GAME_LABELS = {
  adventure: 'AVENTURE',
  karting: 'KARTING',
  superhero: 'SUPER-HÉROS',
  fps: 'FPS',
};

// `data` peut être n'importe quoi (localStorage manipulé à la main, ancienne version du
// schéma, écriture partielle...) : seul un objet simple (pas `null`, pas un tableau — un
// tableau est aussi `typeof 'object'` en JS, piège classique) est accepté comme conteneur
// racine. Tout le reste retombe sur un classement vide plutôt que de propager une forme
// invalide plus loin dans le code.
function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (data && typeof data === 'object' && !Array.isArray(data)) return data;
    }
  } catch (e) {
    // localStorage indisponible/corrompu (mode privé strict...) : on repart d'un classement vide
  }
  return {};
}

// Alphanumérique majuscule uniquement, 3-6 caractères — filtrage déjà fait à la saisie
// (voir LeaderboardUI.js), appliqué une deuxième fois ici comme barrière côté stockage
// (défense en profondeur : jamais de HTML/texte arbitraire persisté comme "nom").
export function sanitizeName(name) {
  return (name || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

// Valide/normalise UNE entrée brute (venant de localStorage OU d'un submit() en cours) et
// renvoie `null` si elle n'est pas récupérable — jamais une exception. C'est le point
// d'entrée unique de toute donnée dans le store : `LeaderboardUI`/le reste du code peut donc
// compter sur le fait qu'une entrée lue via `getTop()` a toujours `name`/`score` valides,
// sans avoir à re-vérifier à chaque usage (voir CLAUDE.md, bug corrigé : un tableau
// contenant une entrée `null`/malformée faisait planter `LeaderboardUI.renderList` en
// lisant `entry.name` sur `null`).
function normalizeEntry(raw) {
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
    // `null` pour une entrée qui n'en a jamais eu (donnée d'avant l'ajout du chronomètre,
    // ou jeu qui n'en fournit pas), jamais une valeur inventée.
    time: Number.isFinite(time) && time >= 0 ? time : null,
    date: Number.isFinite(date) ? date : Date.now(),
  };
}

// Valide une liste entière (un jeu du classement) : tableau attendu, chaque entrée passée
// par `normalizeEntry` (celles invalides sont silencieusement écartées, pas de crash),
// triée et tronquée au Top 10 — une seule fonction pour cette logique, réutilisée au
// chargement ET à chaque `submit()` plutôt que dupliquée.
function normalizeList(rawList) {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .map(normalizeEntry)
    .filter((e) => e !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_ENTRIES);
}

export class LeaderboardStore {
  constructor() {
    const loaded = load();
    this.data = {};
    for (const id of GAME_IDS) {
      this.data[id] = normalizeList(loaded[id]);
    }
    // Migration silencieuse : si des données existaient sous une forme légèrement invalide
    // (entrées `null`, score en chaîne, ancien schéma sans `time`...), on les réécrit tout
    // de suite sous la forme propre plutôt que de re-nettoyer à chaque lecture — le
    // classement "guérit" dès le premier chargement suivant la mise à jour du code.
    this._save();
  }

  _save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch (e) {
      // stockage indisponible : on continue sans persister
    }
  }

  getTop(gameId) {
    const list = this.data[gameId];
    return Array.isArray(list) ? list.slice(0, MAX_ENTRIES) : [];
  }

  // true si `score` entrerait dans le top 10 actuel de ce jeu — utilisé pour déclencher (ou
  // non) la saisie du pseudo. Un score de 0 (ou non numérique) n'est jamais un "high score"
  // (évite de proposer la saisie à chaque partie ratée sans le moindre point).
  isHighScore(gameId, score) {
    if (!(Number(score) > 0)) return false;
    const list = this.getTop(gameId);
    if (list.length < MAX_ENTRIES) return true;
    return score > list[list.length - 1].score;
  }

  // `time` (secondes, optionnel) : voir normalizeEntry pour le format stocké.
  submit(gameId, name, score, time = null) {
    if (!GAME_IDS.includes(gameId)) return this.getTop(gameId);
    const list = this.getTop(gameId);
    list.push({ name, score, time, date: Date.now() });
    this.data[gameId] = normalizeList(list);
    this._save();
    return this.data[gameId];
  }
}
