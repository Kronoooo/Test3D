// Met à jour le HUD (DOM) à partir de l'état du jeu. Pas de dépendance Three.js.
export class HUD {
  constructor() {
    this.hud = document.getElementById('hud');
    this.livesEl = document.getElementById('hud-lives');
    this.gemCountEl = document.getElementById('gem-count');
    this.gemTotalEl = document.getElementById('gem-total');
    this.checkpointEl = document.getElementById('hud-checkpoint');
    this.crystalEl = document.getElementById('hud-crystal');
    this.messageEl = document.getElementById('hud-message');
    this.bossBar = document.getElementById('adventure-boss-bar');
    this.bossName = document.getElementById('adventure-boss-name');
    this.bossFill = document.getElementById('adventure-boss-fill');
    this._messageTimer = null;
  }

  show() {
    this.hud.classList.remove('hidden');
  }

  hide() {
    this.hud.classList.add('hidden');
  }

  update(gameState) {
    this.livesEl.textContent = 'VIES: ' + '❤'.repeat(Math.max(0, gameState.lives));
    this.gemCountEl.textContent = gameState.gems;
    this.gemTotalEl.textContent = gameState.totalGems;
    this.checkpointEl.textContent = `Checkpoint: ${gameState.currentCheckpointId === 0 ? 'Départ' : gameState.currentCheckpointId}`;
    this.crystalEl.classList.toggle('hud-crystal-off', !gameState.hasCrystal);
    this.crystalEl.classList.toggle('hud-crystal-on', gameState.hasCrystal);

    // Barre de vie du boss (Temple final, voir AdventureBoss.js) — même patron que
    // FPSHUD.update() (state.boss), affichée seulement pendant le combat réel (null tant qu'il
    // est dormant ou déjà vaincu, voir AdventureMode.js).
    if (gameState.boss) {
      this.bossBar.classList.remove('hidden');
      this.bossName.textContent = gameState.boss.name;
      const pct = Math.max(0, Math.min(1, gameState.boss.health / gameState.boss.maxHealth));
      this.bossFill.style.transform = `scaleX(${pct})`;
      this.bossFill.classList.toggle('adventure-boss-fill-low', pct <= 0.3);
    } else {
      this.bossBar.classList.add('hidden');
    }
  }

  showMessage(text) {
    this.messageEl.textContent = text;
    this.messageEl.classList.remove('hidden');
    // relance l'animation CSS
    this.messageEl.style.animation = 'none';
    // eslint-disable-next-line no-unused-expressions
    this.messageEl.offsetHeight;
    this.messageEl.style.animation = '';
    clearTimeout(this._messageTimer);
    this._messageTimer = setTimeout(() => this.messageEl.classList.add('hidden'), 2000);
  }
}
