// HUD du mode Rythme — DOM/CSS pur, comme HUD.js/KartingHUD.js/SuperHeroHUD.js/FPSHUD.js.
// Affiche SCORE/COMBO/ACCURACY/vie/progression + le décompte 3-2-1 et le texte de jugement
// (PERFECT!/GREAT!/GOOD/MISS) — voir CLAUDE.md, "Mode Rythme".
const JUDGMENT_LABELS = { perfect: 'PERFECT!', great: 'GREAT!', good: 'GOOD', miss: 'MISS' };

export class RhythmHUD {
  constructor() {
    this.root = document.getElementById('rhythm-hud');
    this.scoreEl = document.getElementById('rhythm-score');
    this.comboEl = document.getElementById('rhythm-combo');
    this.comboWrapEl = document.getElementById('rhythm-combo-wrap');
    this.accuracyEl = document.getElementById('rhythm-accuracy');
    this.lifeFillEl = document.getElementById('rhythm-life-fill');
    this.progressFillEl = document.getElementById('rhythm-progress-fill');
    this.songTitleEl = document.getElementById('rhythm-song-title');
    this.countdownEl = document.getElementById('rhythm-countdown');
    this.judgmentEl = document.getElementById('rhythm-judgment');
  }

  show() {
    this.root.classList.remove('hidden');
  }

  hide() {
    this.root.classList.add('hidden');
  }

  update(state) {
    if (!state.ready) {
      // Chargement de l'audio (synthèse OfflineAudioContext pour un morceau intégré, ou
      // fetch+decodeAudioData pour un mp3 utilisateur — voir RhythmClock.js) : quasi
      // instantané sur un poste normal, mais peut prendre plusieurs secondes dans un
      // environnement contraint (rendu logiciel, pas d'accélération audio) — vérifié en
      // conditions réelles pendant le développement, voir CLAUDE.md "Mode Rythme". Réutilise
      // l'élément de décompte plutôt que d'en ajouter un troisième, même raisonnement que
      // `#hero-loading-indicator` (super-héros) : ne jamais laisser un chargement asynchrone
      // silencieux à l'écran.
      this.countdownEl.textContent = 'CHARGEMENT...';
      this.countdownEl.classList.remove('hidden');
      this.countdownEl.classList.add('rhythm-countdown-loading');
      return;
    }
    this.scoreEl.textContent = String(state.score);
    this.comboEl.textContent = String(state.combo);
    this.comboWrapEl.classList.toggle('hidden', state.combo < 2); // pas la peine d'afficher "COMBO 1"
    this.accuracyEl.textContent = `${state.accuracy.toFixed(1)}%`;
    this.lifeFillEl.style.transform = `scaleX(${Math.max(0, state.life / 100)})`;
    this.progressFillEl.style.transform = `scaleX(${state.progress})`;
    this.songTitleEl.textContent = `${state.songTitle} — ${state.difficulty.toUpperCase()}`;

    this.countdownEl.classList.remove('rhythm-countdown-loading'); // retire l'état "CHARGEMENT..." (voir plus haut)
    if (state.countdown > 0) {
      this.countdownEl.textContent = String(state.countdown);
      this.countdownEl.classList.remove('hidden');
    } else {
      this.countdownEl.classList.add('hidden');
    }

    if (state.judgment) {
      this.judgmentEl.textContent = JUDGMENT_LABELS[state.judgment] || '';
      this.judgmentEl.className = `rhythm-judgment-text rhythm-judgment-${state.judgment}`;
    } else {
      this.judgmentEl.className = 'rhythm-judgment-text hidden';
    }
  }
}
