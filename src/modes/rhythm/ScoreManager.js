// Score/combo/précision du mode Rythme — formules volontairement simples (voir CLAUDE.md,
// "Score et leaderboard arcade" : pas de multiplicateurs complexes dans ce projet).
const JUDGMENT_SCORE = { perfect: 1000, great: 700, good: 300, miss: 0 };

// Petit bonus de combo, plafonné : +10% du score de base tous les 10 combo, jusqu'à +50%
// (récompense les longues séries sans faire exploser le score, voir demande produit).
function comboMultiplier(combo) {
  return 1 + Math.min(0.5, Math.floor(combo / 10) * 0.1);
}

export class ScoreManager {
  constructor() {
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.counts = { perfect: 0, great: 0, good: 0, miss: 0 };
  }

  get totalJudged() {
    return this.counts.perfect + this.counts.great + this.counts.good + this.counts.miss;
  }

  // Précision pondérée (PERFECT compte plein, GREAT/GOOD partiellement, MISS zéro) plutôt
  // qu'un simple ratio notes-touchées/total : une GREAT ne doit pas valoir autant qu'une
  // PERFECT dans le pourcentage affiché.
  get accuracy() {
    const total = this.totalJudged;
    if (total === 0) return 100;
    const weighted = this.counts.perfect * 1 + this.counts.great * 0.7 + this.counts.good * 0.3;
    return (weighted / total) * 100;
  }

  register(judgment) {
    this.counts[judgment]++;
    if (judgment === 'miss') {
      this.combo = 0;
      return;
    }
    this.combo++;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.score += Math.round(JUDGMENT_SCORE[judgment] * comboMultiplier(this.combo));
  }

  rank() {
    const acc = this.accuracy;
    if (this.counts.miss === 0 && acc >= 98) return 'S';
    if (acc >= 92) return 'A';
    if (acc >= 80) return 'B';
    if (acc >= 65) return 'C';
    return 'D';
  }
}
