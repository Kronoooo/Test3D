import { GAME_LABELS } from '../game/Leaderboard.js';
import { NAME_MIN_LENGTH, NAME_MAX_LENGTH } from '../../shared/leaderboardSchema.js';
import { detectPlatform } from '../game/DeviceManager.js';
import { renderPlatformBadge } from './PlatformIcons.js';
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
//
// Le champ pseudo est un vrai <input> (voir index.html), pas un <div> qui affiche du texte
// capturé au clavier global comme avant — un <div> n'est focusable/tactile pour aucun
// navigateur mobile, donc aucun clavier virtuel ne pouvait jamais apparaître pour le taper.
// `NAME_MIN_LENGTH`/`NAME_MAX_LENGTH` viennent de shared/leaderboardSchema.js (même source
// que `sanitizeName()`, appliquée à l'enregistrement) plutôt que redéfinies ici en littéral,
// pour qu'une seule valeur pilote maxlength/le bouton SUBMIT ET le stockage — voir CLAUDE.md,
// "Pièges connus".
export class LeaderboardUI {
  constructor(store, audio) {
    this.store = store;
    this.audio = audio;

    this.overlay = document.getElementById('highscore-overlay');
    this.scoreValueEl = document.getElementById('highscore-score-value');
    this.timeRowEl = document.getElementById('highscore-time-row');
    this.timeValueEl = document.getElementById('highscore-time-value');
    this.form = document.getElementById('highscore-form');
    this.inputEl = document.getElementById('highscore-input');
    this.submitBtn = document.getElementById('highscore-submit');
    this.listTitleEl = document.getElementById('leaderboard-list-title');
    this.rowsEl = document.getElementById('leaderboard-rows');

    this._active = false;
    this._gameId = null;
    this._pendingScore = 0;
    this._pendingTime = null;
    this._onDone = null;

    // Entrée/caractères/Retour arrière passent nativement par l'<input>/le <form> (voir
    // _onInput/_onSubmit) — seul Échap (annulation) n'a pas d'équivalent DOM natif ici, donc
    // reste géré par un keydown dédié, comme avant.
    this._keydownHandler = (e) => this._onKeydown(e);
    this.inputEl.addEventListener('input', () => this._onInput());
    this.form.addEventListener('submit', (e) => this._onSubmit(e));
  }

  // Vrai tant que l'overlay de saisie du pseudo est ouvert — main.js s'en sert pour ne pas
  // laisser Échap ouvrir la pause par-dessus (voir main.js, écouteur Échap global) et pour ne
  // pas laisser le maintien de R (RECOMMENCER) redémarrer la partie pendant la saisie (voir
  // main.js, animate()/updateRestartHold — CLAUDE.md "Pièges connus").
  get isActive() {
    return this._active;
  }

  // Affiche "NEW HIGH SCORE" jusqu'à validation (SUBMIT ou Entrée, nom enregistré) ou
  // annulation (Échap, rien enregistré). `time` (secondes) est optionnel — `null` masque la
  // ligne TIME de l'overlay (ex. une partie perdue sans "temps de complétion" au sens
  // speedrun). `onDone()` est appelé dans les deux cas, sans argument (main.js n'a pas besoin
  // de savoir lequel : il referme juste l'overlay).
  promptHighScore(gameId, score, time, onDone) {
    this._gameId = gameId;
    this._pendingScore = score;
    this._pendingTime = time;
    this._onDone = onDone;
    this._active = true;
    this.scoreValueEl.textContent = String(Math.max(0, Math.round(score)));
    if (time !== null && time !== undefined) {
      this.timeValueEl.textContent = formatTime(time);
      this.timeRowEl.classList.remove('hidden');
    } else {
      this.timeRowEl.classList.add('hidden');
    }
    this.inputEl.value = '';
    this._updateReadyState();
    this.overlay.classList.remove('hidden');
    window.addEventListener('keydown', this._keydownHandler);
    // Focus direct : prêt à taper immédiatement au clavier physique sur desktop. Sans effet
    // néfaste sur mobile si le navigateur refuse d'ouvrir le clavier virtuel hors d'un geste
    // utilisateur direct (restriction courante, notamment iOS Safari) — le champ reste de
    // toute façon focusable/tactile nativement, le joueur peut toujours le sélectionner
    // lui-même pour faire apparaître le clavier.
    this.inputEl.focus({ preventScroll: true });
  }

  // Sanitize "au fil de la frappe" pour un retour visuel immédiat (majuscules, alphanumérique
  // uniquement, longueur bornée) — même règle que sanitizeName() dans leaderboardSchema.js,
  // qui reste la barrière d'autorité au moment de l'enregistrement (défense en profondeur,
  // voir CLAUDE.md).
  _onInput() {
    const raw = this.inputEl.value;
    const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, NAME_MAX_LENGTH);
    if (clean !== raw) this.inputEl.value = clean; // ne réécrit que si nécessaire, préserve la position du curseur sinon
    this._updateReadyState();
    if (clean.length > 0 && this.audio) this.audio.nameEntryType();
  }

  _updateReadyState() {
    const ready = this.inputEl.value.length >= NAME_MIN_LENGTH;
    this.inputEl.classList.toggle('highscore-input-ready', ready);
    this.submitBtn.disabled = !ready;
  }

  // Un <form> avec un seul champ texte valide déjà nativement sur Entrée (desktop) ET sur la
  // touche d'action du clavier virtuel mobile (`enterkeyhint="done"`, voir index.html) — pas
  // besoin d'intercepter Entrée nous-mêmes comme avec l'ancienne capture au clavier global.
  _onSubmit(e) {
    e.preventDefault(); // jamais de vraie navigation/rechargement de page
    if (!this._active) return;
    if (this.inputEl.value.length < NAME_MIN_LENGTH) return; // filet en plus du bouton disabled
    this._confirm();
  }

  _onKeydown(e) {
    if (!this._active) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      this._cancel();
    }
  }

  _confirm() {
    const name = this.inputEl.value;
    const gameId = this._gameId;
    const score = this._pendingScore;
    const time = this._pendingTime;
    // Détectée ici, jamais choisie par le joueur (voir DeviceManager.detectPlatform()) — capturée
    // au moment de l'enregistrement, comme le reste de l'entrée.
    const platform = detectPlatform();
    this._close();
    this.store.submit(gameId, name, score, time, platform);
    if (this.audio) this.audio.nameEntryConfirm();
    if (this._onDone) this._onDone();
  }

  _cancel() {
    this._close();
    if (this._onDone) this._onDone();
  }

  _close() {
    this._active = false;
    this.inputEl.blur(); // referme le clavier virtuel mobile s'il était ouvert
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
      // Badge plateforme inséré ICI (dans la cellule PLAYER), pas en 5e colonne : la grille
      // CSS à 4 colonnes (.leaderboard-row, voir style.css) reste inchangée et lisible sur
      // mobile étroit — voir CLAUDE.md, "Score et leaderboard arcade".
      name.append(
        document.createTextNode(entry.name), // textContent implicite via createTextNode : jamais d'innerHTML avec un pseudo saisi par un joueur
        renderPlatformBadge(entry.platform)
      );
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
