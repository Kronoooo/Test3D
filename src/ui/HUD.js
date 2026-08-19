// Met à jour le HUD (DOM) à partir de l'état du jeu. Pas de dépendance Three.js.
export class HUD {
  constructor() {
    this.hud = document.getElementById('hud');
    this.livesEl = document.getElementById('hud-lives');
    this.gemCountEl = document.getElementById('gem-count');
    this.gemTotalEl = document.getElementById('gem-total');
    this.checkpointEl = document.getElementById('hud-checkpoint');
    this.messageEl = document.getElementById('hud-message');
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
