// HUD DOM du mode karting : tours, position, chronomètre, meilleur tour, décompte,
// power-up détenu, avertissement hors-piste. Purement passif : lit un état fourni par
// KartingMode (getHudState()), ne connaît pas Three.js.

const POWERUP_LABELS = {
  boost: 'BOOST',
  shield: 'BOUCLIER',
  missile: 'MISSILE',
  trap: 'PIÈGE',
};

export class KartingHUD {
  constructor() {
    this.root = document.getElementById('karting-hud');
    this.lapEl = document.getElementById('kart-lap');
    this.positionEl = document.getElementById('kart-position');
    this.timeEl = document.getElementById('kart-time');
    this.bestEl = document.getElementById('kart-best');
    this.offTrackEl = document.getElementById('kart-offtrack');
    this.powerUpEl = document.getElementById('kart-powerup');
    this.powerUpNameEl = document.getElementById('kart-powerup-name');
    this.countdownEl = document.getElementById('kart-countdown');
    this.raceBadgeEl = document.getElementById('kart-race-badge');
    this.trackNameEl = document.getElementById('kart-track-name');
    this.speedEl = document.getElementById('kart-speed');
  }

  show() {
    this.root.classList.remove('hidden');
  }

  hide() {
    this.root.classList.add('hidden');
  }

  update(state) {
    this.lapEl.textContent = `TOUR ${state.lap}/${state.totalLaps}`;
    this.positionEl.textContent = `POSITION ${state.position}/${state.totalRacers}`;
    this.timeEl.textContent = formatTime(state.raceTime);
    this.bestEl.textContent = `Meilleur tour : ${state.bestLap !== null ? formatTime(state.bestLap) : '—'}`;

    this.offTrackEl.classList.toggle('hidden', !state.offTrack);
    if (this.speedEl) this.speedEl.textContent = `${state.speedKmh} km/h`;

    if (state.heldPowerUp) {
      this.powerUpNameEl.textContent = POWERUP_LABELS[state.heldPowerUp] || state.heldPowerUp;
      this.powerUpEl.classList.remove('hidden');
    } else {
      this.powerUpEl.classList.add('hidden');
    }

    if (state.phase === 'countdown') {
      this.countdownEl.classList.remove('hidden');
      this.countdownEl.textContent = state.countdown > 0 ? String(state.countdown) : 'GO !';
    } else {
      this.countdownEl.classList.add('hidden');
    }

    // Badge "COURSE 2/3" — uniquement visible en mode CHAMPIONNAT (voir ChampionshipManager.js).
    if (state.raceContext) {
      this.raceBadgeEl.textContent = `COURSE ${state.raceContext.raceNumber}/${state.raceContext.totalRaces}`;
      this.raceBadgeEl.classList.remove('hidden');
    } else {
      this.raceBadgeEl.classList.add('hidden');
    }
    if (this.trackNameEl && state.trackName) this.trackNameEl.textContent = state.trackName;
  }
}

export function formatTime(seconds) {
  if (seconds === null || seconds === undefined) return '—';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 100);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(2, '0')}`;
}
