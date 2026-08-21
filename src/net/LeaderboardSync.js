// Décore LeaderboardStore (src/game/Leaderboard.js) avec une synchronisation serveur
// optionnelle (voir server/routes/leaderboard.js, docs/backend.md), en conservant EXACTEMENT
// la même API SYNCHRONE (getTop/isHighScore/submit) — LeaderboardUI.js les appelle directement
// et de façon synchrone dans son propre code de rendu DOM, il ne doit subir AUCUNE modification
// pour cette évolution. `localStorage` (via LeaderboardStore) reste la source de vérité
// immédiate : toute opération réseau est en plus, jamais à la place.
import { GAME_IDS } from '../game/Leaderboard.js';
import { API_BASE_URL } from './apiBase.js';

export class LeaderboardSync {
  constructor(store, { fetchImpl = fetch, baseUrl = `${API_BASE_URL}/api/leaderboard`, timeoutMs = 2500 } = {}) {
    this.store = store;
    this._fetch = fetchImpl;
    this._baseUrl = baseUrl;
    this._timeoutMs = timeoutMs;
  }

  // --- API synchrone, identique à LeaderboardStore — LeaderboardUI.js ne voit aucune différence ---
  getTop(gameId) {
    return this.store.getTop(gameId);
  }

  isHighScore(gameId, score) {
    return this.store.isHighScore(gameId, score);
  }

  submit(gameId, name, score, time = null, platform = 'unknown') {
    const result = this.store.submit(gameId, name, score, time, platform); // local d'abord, synchrone, jamais bloqué
    this._pushRemote(gameId, name, score, time, platform); // fire-and-forget : aucune exception ne remonte à l'appelant
    return result;
  }

  // --- Réseau, tout en arrière-plan, jamais visible de l'appelant en cas d'échec ---
  async _pushRemote(gameId, name, score, time, platform) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this._timeoutMs);
    try {
      await this._fetch(`${this._baseUrl}/${gameId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, score, time, platform }),
        signal: controller.signal,
      });
    } catch {
      // serveur éteint/injoignable/timeout : le score est déjà persisté localement, rien de plus à faire
    } finally {
      clearTimeout(timer);
    }
  }

  // Récupère le classement serveur d'un jeu et le fusionne dans le store local (voir
  // LeaderboardStore.mergeRemote). Retourne `true` si l'appel a abouti (utile à main.js pour
  // décider de re-rendre l'écran), `false` en cas d'échec réseau — jamais d'exception.
  async pullRemote(gameId) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this._timeoutMs);
    try {
      const res = await this._fetch(`${this._baseUrl}/${gameId}`, { signal: controller.signal });
      if (!res.ok) return false;
      const remoteList = await res.json();
      this.store.mergeRemote(gameId, remoteList);
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  // Rafraîchit les 4 jeux séquentiellement — volontairement simple, pas de polling en boucle
  // (voir docs/backend.md) : appelé une fois au démarrage, en fire-and-forget.
  async pullAll() {
    for (const gameId of GAME_IDS) await this.pullRemote(gameId);
  }
}
