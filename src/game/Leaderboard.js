// Classement arcade "Top 10" par jeu, persistant en localStorage (voir CLAUDE.md, section
// Leaderboard). Générique par construction : ajouter un futur 5e jeu ne demande qu'un id de
// plus dans GAME_IDS/GAME_LABELS, aucun autre code à toucher (LeaderboardStore/LeaderboardUI
// ne connaissent que des ids de chaîne, jamais un mode en particulier).
//
// Le schéma/la validation (GAME_IDS/GAME_LABELS/sanitizeName/normalizeEntry/normalizeList)
// vivent désormais dans shared/leaderboardSchema.js, PARTAGÉ avec le serveur optionnel (voir
// CLAUDE.md, "Backend optionnel" et docs/backend.md) — pour que le serveur applique exactement
// les mêmes règles de validation que le client, sans dupliquer la logique. Ré-exportés ici tels
// quels pour qu'aucun import existant (main.js, LeaderboardUI.js) n'ait à changer.
import { GAME_IDS, GAME_LABELS, MAX_ENTRIES, sanitizeName, normalizeEntry, normalizeList } from '../../shared/leaderboardSchema.js';

export { GAME_IDS, GAME_LABELS, sanitizeName };

const STORAGE_KEY = 'retro-adventure-leaderboard-v1';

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

  // `time` (secondes, optionnel) : voir normalizeEntry pour le format stocké. `platform`
  // (voir shared/leaderboardSchema.js PLATFORMS) : détectée par DeviceManager.detectPlatform(),
  // jamais choisie par le joueur — 'unknown' par défaut si l'appelant ne la fournit pas.
  submit(gameId, name, score, time = null, platform = 'unknown') {
    if (!GAME_IDS.includes(gameId)) return this.getTop(gameId);
    const list = this.getTop(gameId);
    list.push({ name, score, time, date: Date.now(), platform });
    this.data[gameId] = normalizeList(list);
    this._save();
    return this.data[gameId];
  }

  // Fusionne une liste distante (reçue du serveur, voir src/net/LeaderboardSync.js) dans le
  // store local SANS l'écraser : combine avec les entrées locales déjà présentes, déduplique
  // (une même partie déjà synchronisée ne doit pas apparaître deux fois), puis retrie/tronque
  // via normalizeList comme n'importe quelle autre écriture. `localStorage` reste la source de
  // vérité immédiate — cette fusion ne fait qu'incorporer ce que le serveur sait en plus.
  mergeRemote(gameId, remoteList) {
    if (!GAME_IDS.includes(gameId)) return this.getTop(gameId);
    const combined = [...this.getTop(gameId), ...(Array.isArray(remoteList) ? remoteList : [])];
    const seen = new Set();
    const deduped = combined.filter((e) => {
      const key = `${e && e.name}|${e && e.score}|${e && e.time}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    this.data[gameId] = normalizeList(deduped);
    this._save();
    return this.data[gameId];
  }
}
