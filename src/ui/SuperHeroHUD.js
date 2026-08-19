// HUD du mode super-héros : mission en cours, chronomètre, objectif (anneaux X/Y),
// vitesse. Purement passif, lit `SuperHeroMode.getHudState()`.
function formatTimer(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export class SuperHeroHUD {
  constructor() {
    this.root = document.getElementById('hero-hud');
    this.missionEl = document.getElementById('hero-mission');
    this.timerEl = document.getElementById('hero-timer');
    this.objectiveEl = document.getElementById('hero-objective');
    this.speedEl = document.getElementById('hero-speed');
    this.boostEl = document.getElementById('hero-boost');
  }

  show() {
    this.root.classList.remove('hidden');
  }

  hide() {
    this.root.classList.add('hidden');
  }

  update(state) {
    this.missionEl.textContent = state.label;
    this.timerEl.textContent = formatTimer(state.timer);
    if (state.objective) {
      this.objectiveEl.textContent = `ANNEAUX ${state.objective.current} / ${state.objective.total}`;
      this.objectiveEl.classList.remove('hidden');
    } else {
      this.objectiveEl.classList.add('hidden');
    }
    this.speedEl.textContent = `${state.speedKmh} km/h`;
    this.boostEl.classList.toggle('hidden', !state.boosting);
  }
}
