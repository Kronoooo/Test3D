import { SONGS, DIFFICULTY_LABELS, rhythmGameId } from '../modes/rhythm/SongManager.js';
import { RhythmCalibration, STEP_MS } from '../modes/rhythm/RhythmSettings.js';

// Ecran RHYTHM SELECT : liste des chansons, chacune avec ses 3 boutons de difficulté (score
// courant affiché s'il y en a un) — cliquer une difficulté lance directement la chanson à
// cette difficulté (pas d'écran intermédiaire séparé, contrairement au karting qui lui a une
// étape "sélection du circuit" distincte du lancement : une carte par chanson montrant déjà
// les 3 difficultés est plus proche de l'écran de sélection demandé, voir CLAUDE.md "Mode
// Rythme"). DOM pur, comme ControlsMenu/AudioMenu/LeaderboardUI — ne connaît que
// SongManager/LeaderboardStore, jamais Three.js.
export class RhythmSongSelect {
  constructor(leaderboard) {
    this.leaderboard = leaderboard;
    this.root = document.getElementById('screen-rhythm-select');
    this.listEl = document.getElementById('rhythm-song-list');
    this.calibration = new RhythmCalibration();
    this.onPlay = null; // (songId, difficulty) => void, câblé par main.js

    document.getElementById('rhythm-audio-offset-minus').addEventListener('click', () => this._adjust('audio', -STEP_MS));
    document.getElementById('rhythm-audio-offset-plus').addEventListener('click', () => this._adjust('audio', STEP_MS));
    document.getElementById('rhythm-input-offset-minus').addEventListener('click', () => this._adjust('input', -STEP_MS));
    document.getElementById('rhythm-input-offset-plus').addEventListener('click', () => this._adjust('input', STEP_MS));
  }

  _adjust(kind, delta) {
    if (kind === 'audio') this.calibration.adjustAudio(delta);
    else this.calibration.adjustInput(delta);
    this._refreshCalibrationLabels();
  }

  _refreshCalibrationLabels() {
    document.getElementById('rhythm-audio-offset-value').textContent = `${this.calibration.values.audioOffsetMs} MS`;
    document.getElementById('rhythm-input-offset-value').textContent = `${this.calibration.values.inputOffsetMs} MS`;
  }

  // Rappelé à chaque affichage (pas seulement à la construction) : le meilleur score par
  // difficulté peut avoir changé depuis la dernière visite de cet écran (voir main.js,
  // openRhythmSelect()).
  show() {
    this._refreshCalibrationLabels();
    this._render();
    this.root.classList.remove('hidden');
  }

  hide() {
    this.root.classList.add('hidden');
  }

  _render() {
    this.listEl.innerHTML = '';
    for (const song of SONGS) {
      const card = document.createElement('div');
      card.className = 'rhythm-song-card';

      const title = document.createElement('div');
      title.className = 'rhythm-song-title';
      title.textContent = song.title;
      const meta = document.createElement('div');
      meta.className = 'rhythm-song-meta';
      meta.textContent = `${song.artist} — ${song.bpm} BPM`;
      card.append(title, meta);

      const diffRow = document.createElement('div');
      diffRow.className = 'rhythm-difficulty-row';
      for (const difficulty of song.difficulties) {
        const best = this.leaderboard.getTop(rhythmGameId(song.id, difficulty))[0];
        const btn = document.createElement('button');
        btn.className = `rhythm-difficulty-btn rhythm-difficulty-${difficulty}`;
        const label = document.createElement('span');
        label.textContent = DIFFICULTY_LABELS[difficulty];
        const score = document.createElement('span');
        score.className = 'rhythm-difficulty-best';
        score.textContent = best ? `BEST ${best.score}` : '—';
        btn.append(label, score);
        btn.addEventListener('click', () => this.onPlay?.(song.id, difficulty));
        diffRow.appendChild(btn);
      }
      card.appendChild(diffRow);
      this.listEl.appendChild(card);
    }
  }
}
