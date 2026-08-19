import { GAME_LABELS } from '../game/Leaderboard.js';
import { formatTime } from './KartingHUD.js';

// UI du leaderboard arcade : l'overlay de saisie du pseudo ("NEW HIGH SCORE") et le rendu
// du tableau top 10 d'un jeu. Purement DOM, comme ControlsMenu/AudioMenu — ne connaît que
// LeaderboardStore, pas les modes de jeu. Voir CLAUDE.md, section Leaderboard.
//
// `formatTime` est réutilisé tel quel depuis KartingHUD.js (MM:SS.CC, déjà exactement le
// format speedrun voulu ici) plutôt que dupliqué — un import entre deux fichiers `ui/`
// n'est pas le patron le plus habituel du projet, mais la fonction est pure et sans
// dépendance, donc sans risque, et c'est la façon la plus simple d'éviter une deuxième
// implémentation du même format à maintenir en parallèle (voir CLAUDE.md).
const NAME_MIN = 3;
const NAME_MAX = 6;

export class LeaderboardUI {
  constructor(store, audio) {
    this.store = store;
    this.audio = audio;

    this.overlay = document.getElementById('highscore-overlay');
    this.scoreValueEl = document.getElementById('highscore-score-value');
    this.timeRowEl = document.getElementById('highscore-time-row');
    this.timeValueEl = document.getElementById('highscore-time-value');
    this.inputEl = document.getElementById('highscore-input');
    this.listTitleEl = document.getElementById('leaderboard-list-title');
    this.rowsEl = document.getElementById('leaderboard-rows');

    this._active = false;
    this._name = '';
    this._gameId = null;
    this._pendingScore = 0;
    this._pendingTime = null;
    this._onDone = null;
    this._keydownHandler = (e) => this._onKeydown(e);
  }

  // Vrai tant que l'overlay de saisie du pseudo capture le clavier — main.js s'en sert pour
  // ne pas laisser Échap ouvrir la pause par-dessus (voir main.js, écouteur Échap global).
  get isActive() {
    return this._active;
  }

  // Affiche "NEW HIGH SCORE" et capture le clavier jusqu'à validation (Entrée, nom
  // enregistré) ou annulation (Échap, rien enregistré). `time` (secondes) est optionnel —
  // `null` masque la ligne TIME de l'overlay (ex. une partie perdue sans "temps de
  // complétion" au sens speedrun). `onDone()` est appelé dans les deux cas, sans argument
  // (main.js n'a pas besoin de savoir lequel : il referme juste l'overlay).
  promptHighScore(gameId, score, time, onDone) {
    this._gameId = gameId;
    this._pendingScore = score;
    this._pendingTime = time;
    this._name = '';
    this._onDone = onDone;
    this._active = true;
    this.scoreValueEl.textContent = String(Math.max(0, Math.round(score)));
    if (time !== null && time !== undefined) {
      this.timeValueEl.textContent = formatTime(time);
      this.timeRowEl.classList.remove('hidden');
    } else {
      this.timeRowEl.classList.add('hidden');
    }
    this._renderInput();
    this.overlay.classList.remove('hidden');
    window.addEventListener('keydown', this._keydownHandler);
  }

  _renderInput() {
    const shown = this._name + '_'.repeat(Math.max(0, NAME_MIN - this._name.length));
    this.inputEl.textContent = shown || '___';
    this.inputEl.classList.toggle('highscore-input-ready', this._name.length >= NAME_MIN);
  }

  _onKeydown(e) {
    if (!this._active) return;
    if (e.key === 'Backspace') {
      e.preventDefault();
      this._name = this._name.slice(0, -1);
      this._renderInput();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (this._name.length >= NAME_MIN) this._confirm();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      this._cancel();
      return;
    }
    // `.key` (pas `.code`) volontairement : on veut le caractère réellement produit par la
    // touche (AZERTY/QWERTY...), comme describeKey() dans ControlsMenu.js — la saisie de
    // pseudo n'est pas une action de gameplay, c'est du texte.
    if (/^[a-zA-Z0-9]$/.test(e.key) && this._name.length < NAME_MAX) {
      e.preventDefault();
      this._name += e.key.toUpperCase();
      this._renderInput();
      if (this.audio) this.audio.nameEntryType();
    }
  }

  _confirm() {
    const name = this._name;
    const gameId = this._gameId;
    const score = this._pendingScore;
    const time = this._pendingTime;
    this._close();
    this.store.submit(gameId, name, score, time);
    if (this.audio) this.audio.nameEntryConfirm();
    if (this._onDone) this._onDone();
  }

  _cancel() {
    this._close();
    if (this._onDone) this._onDone();
  }

  _close() {
    this._active = false;
    this.overlay.classList.add('hidden');
    window.removeEventListener('keydown', this._keydownHandler);
  }

  renderList(gameId) {
    this.listTitleEl.textContent = `${GAME_LABELS[gameId] || gameId.toUpperCase()} HIGH SCORES`;
    this.rowsEl.innerHTML = '';
    const top = this.store.getTop(gameId);
    if (top.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'leaderboard-empty';
      const line1 = document.createElement('p');
      line1.textContent = 'NO SCORES YET';
      const line2 = document.createElement('p');
      line2.className = 'leaderboard-empty-sub';
      line2.textContent = 'BE THE FIRST!';
      empty.append(line1, line2);
      this.rowsEl.appendChild(empty);
      return;
    }

    const header = document.createElement('div');
    header.className = 'leaderboard-row leaderboard-header';
    header.innerHTML = '<span>#</span><span>PLAYER</span><span>TIME</span><span>SCORE</span>';
    this.rowsEl.appendChild(header);

    top.forEach((entry, i) => {
      const row = document.createElement('div');
      row.className = 'leaderboard-row' + (i === 0 ? ' is-first' : '');
      const rank = document.createElement('span');
      rank.className = 'leaderboard-rank';
      rank.textContent = `${i + 1}`;
      const name = document.createElement('span');
      name.className = 'leaderboard-name';
      name.textContent = entry.name; // textContent : jamais d'innerHTML avec un pseudo saisi par un joueur
      const time = document.createElement('span');
      time.className = 'leaderboard-time';
      time.textContent = entry.time !== null ? formatTime(entry.time) : '—';
      const score = document.createElement('span');
      score.className = 'leaderboard-score';
      score.textContent = String(entry.score);
      row.append(rank, name, time, score);
      this.rowsEl.appendChild(row);
    });
  }
}
