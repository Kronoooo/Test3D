import { formatTime } from './KartingHUD.js';

// HUD DOM du mode FPS : vie, armure, munitions, arme actuelle, clés possédées, chronomètre,
// message contextuel (ramassage, porte verrouillée), crosshair réactif. Purement passif, lit
// `FPSMode.getHudState()` — même patron que KartingHUD/SuperHeroHUD, ne connaît pas
// Three.js. `formatTime` réutilisé de KartingHUD.js (MM:SS.CC, voir CLAUDE.md).
const WEAPON_LABELS = { pistol: 'PISTOLET', shotgun: 'SHOTGUN', energy: 'FUSEUR' };
const KEY_COLORS = { red: '#ff4040', blue: '#4090ff' };

export class FPSHUD {
  constructor() {
    this.root = document.getElementById('fps-hud');
    this.crosshair = document.getElementById('fps-crosshair');
    this.healthEl = document.getElementById('fps-health');
    this.armorEl = document.getElementById('fps-armor');
    this.ammoEl = document.getElementById('fps-ammo');
    this.weaponNameEl = document.getElementById('fps-weapon-name');
    this.keysEl = document.getElementById('fps-keys');
    this.messageEl = document.getElementById('fps-message');
    this.bossBar = document.getElementById('fps-boss-bar');
    this.bossName = document.getElementById('fps-boss-name');
    this.bossFill = document.getElementById('fps-boss-fill');
    this.timeEl = document.getElementById('fps-time');
    this._messageTimer = null;
    this._renderedKeys = '';
    this._hitTimer = null;
  }

  show() {
    this.root.classList.remove('hidden');
  }

  hide() {
    this.root.classList.add('hidden');
  }

  update(state) {
    this.timeEl.textContent = formatTime(state.time);
    this.healthEl.textContent = Math.ceil(state.health);
    this.healthEl.classList.toggle('fps-stat-low', state.health <= 25);
    this.armorEl.textContent = Math.ceil(state.armor);
    this.ammoEl.textContent = state.ammo;
    this.ammoEl.classList.toggle('fps-stat-low', state.ammo === 0);
    this.weaponNameEl.textContent = WEAPON_LABELS[state.weapon] || state.weapon;

    const keysSig = state.keys.join(',');
    if (keysSig !== this._renderedKeys) {
      this._renderedKeys = keysSig;
      this.keysEl.innerHTML = state.keys
        .map((k) => `<span class="fps-key-icon" style="background:${KEY_COLORS[k] || '#888'}"></span>`)
        .join('');
    }

    if (state.boss) {
      this.bossBar.classList.remove('hidden');
      this.bossName.textContent = state.boss.name;
      const pct = Math.max(0, Math.min(1, state.boss.health / state.boss.maxHealth));
      this.bossFill.style.transform = `scaleX(${pct})`;
      this.bossFill.classList.toggle('fps-boss-fill-low', pct <= 0.3);
    } else {
      this.bossBar.classList.add('hidden');
    }
  }

  showMessage(text) {
    this.messageEl.textContent = text;
    this.messageEl.classList.remove('hidden');
    this.messageEl.style.animation = 'none';
    // eslint-disable-next-line no-unused-expressions
    this.messageEl.offsetHeight;
    this.messageEl.style.animation = '';
    clearTimeout(this._messageTimer);
    this._messageTimer = setTimeout(() => this.messageEl.classList.add('hidden'), 1600);
  }

  // Petit retour visuel du crosshair : "hit" (touché) ou "empty" (plus de munitions) —
  // voir CLAUDE.md, section FPS.
  flashCrosshair(kind) {
    this.crosshair.classList.remove('fps-crosshair-hit', 'fps-crosshair-empty');
    void this.crosshair.offsetWidth; // relance l'animation CSS
    this.crosshair.classList.add(kind === 'hit' ? 'fps-crosshair-hit' : 'fps-crosshair-empty');
    clearTimeout(this._hitTimer);
    this._hitTimer = setTimeout(() => this.crosshair.classList.remove('fps-crosshair-hit', 'fps-crosshair-empty'), 180);
  }
}
