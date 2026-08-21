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
    // Cristal de campagne (voir CLAUDE.md, "Mode Aventure (campagne)") — jamais compté dans
    // `gems`, mis à jour directement par AdventureMode.js à la collecte (pas de méthode dédiée
    // comme `collectGem()`, un simple booléen suffit : un seul cristal par niveau).
    this.hasCrystal = false;
    // État du boss pour le HUD (voir AdventureBoss.js/HUD.js) : `null` tant qu'aucun niveau
    // n'a de boss OU qu'il est encore dormant/déjà vaincu — mis à jour directement par
    // AdventureMode.js chaque frame (même patron que `hasCrystal`, pas de méthode dédiée).
    this.boss = null;
  }

  // `startingLives` (défaut 3, voir tous les niveaux hors Temple) : override générique, jamais
  // lu directement par ce fichier ailleurs — voir CLAUDE.md "Mode Aventure (campagne)". Le
  // Temple final l'utilise (5) car son boss est pensé pour un combat SOUTENU (plusieurs
  // échanges, contrairement à un contact d'ennemi normal évitable en un instant) sur la même
  // règle "un contact = mort" que le reste du jeu — augmenter le budget de vies plutôt
  // qu'inventer un second système de dégâts réservé au boss (qui aurait cassé la cohérence
  // "un contact = mort" partout ailleurs).
  reset(startPosition, totalGems, startingLives = 3) {
    this.lives = startingLives;
    this.gems = 0;
    this.totalGems = totalGems;
    this.currentCheckpointId = 0;
    this.checkpointPosition = startPosition.clone();
    this.hasCrystal = false;
    this.boss = null;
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
