// Machine à états simple pour le jeu + progression du joueur (vies, gemmes, checkpoint).
export const States = {
  TITLE: 'title',
  PLAYING: 'playing',
  GAME_OVER: 'gameover',
  VICTORY: 'victory',
};

export class GameState {
  constructor() {
    this.state = States.TITLE;
    this.lives = 3;
    this.gems = 0;
    this.totalGems = 0;
    this.currentCheckpointId = 0;
    this.checkpointPosition = null;
  }

  reset(startPosition, totalGems) {
    this.lives = 3;
    this.gems = 0;
    this.totalGems = totalGems;
    this.currentCheckpointId = 0;
    this.checkpointPosition = startPosition.clone();
    this.state = States.PLAYING;
  }

  collectGem(value = 1) {
    this.gems += value;
  }

  setCheckpoint(id, position) {
    this.currentCheckpointId = id;
    this.checkpointPosition = position.clone();
  }

  loseLife() {
    this.lives -= 1;
    return this.lives <= 0;
  }
}
