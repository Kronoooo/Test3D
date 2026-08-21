// Suivi d'UNE traversée de campagne Aventure (voir CLAUDE.md, "Mode Aventure (campagne)") —
// patron directement inspiré de `src/modes/karting/ChampionshipManager.js` (séquence +
// progression, vit dans main.js/`src/modes/adventure/` plutôt que dans `AdventureMode`,
// recréé à chaque niveau — voir "Architecture multi-mode" dans CLAUDE.md).
//
// Différence assumée avec `ChampionshipManager` : un championnat karting n'est JAMAIS persisté
// (l'abandonner via MENU PRINCIPAL le perd simplement) — une campagne Aventure DOIT survivre à
// un rechargement de page (voir la demande). La persistance elle-même (niveaux débloqués/
// terminés, cristaux, boss vaincu) vit entièrement dans `src/game/AdventureSave.js`, jamais
// dupliquée ici : cette classe ne fait qu'orchestrer UNE traversée en cours (temps de
// campagne pour le classement Any%, voir CLAUDE.md) et déléguer l'écriture réelle à
// `AdventureSave` — si la page est rechargée en pleine campagne, `campaignStartTime` est perdu
// (le temps Any% de cette tentative précise l'est aussi, comme un championnat karting
// abandonné) mais la progression (niveaux/cristaux) reste intacte car déjà persistée à chaque
// niveau terminé.
import { nextLevelId } from './LevelManager.js';
import * as AdventureSave from '../../game/AdventureSave.js';

export class CampaignManager {
  constructor() {
    this.campaignStartTime = Date.now();
  }

  get campaignElapsedSeconds() {
    return (Date.now() - this.campaignStartTime) / 1000;
  }

  get isComplete() {
    return AdventureSave.isBossDefeated();
  }

  // `results` : { gems, totalGems, time, hasCrystalReward }. Débloque le niveau suivant dans
  // `LEVEL_ORDER`, marque le niveau/le cristal, persiste immédiatement (voir AdventureSave) —
  // renvoie un résumé pour l'écran "NIVEAU TERMINÉ" (même rôle que
  // `ChampionshipManager.recordRaceResults`).
  recordLevelComplete(levelId, { gems = 0, totalGems = 0, time = null, hasCrystalReward = false } = {}) {
    const next = nextLevelId(levelId);
    AdventureSave.markLevelComplete(levelId, { nextLevelId: next, hasCrystalReward });
    return {
      levelId,
      nextLevelId: next,
      gems,
      totalGems,
      time,
      hasCrystalReward,
      allCrystals: AdventureSave.loadProgress().crystals.length >= 3, // jungle+sewers+space, voir CLAUDE.md
    };
  }
}
