// Sauvegarde de la progression de campagne Aventure (voir CLAUDE.md, "Mode Aventure
// (campagne)") — brique entièrement nouvelle : `GameState.js` n'a jamais rien persisté
// (vies/gemmes/checkpoint sont 100% en mémoire, réinitialisés à chaque `reset()`). Même
// convention que le reste du projet (`KeyBindingsStore`, `LeaderboardStore`) : une clé
// `localStorage` VERSIONNÉE, chargement défensif (jamais d'exception, jamais de forme
// invalide propagée), écriture silencieuse si le stockage est indisponible (mode privé
// strict...).
//
// Ne connaît PAS `LEVEL_ORDER` (pas d'import de `LevelManager.js`) : ce module est une pure
// brique de stockage, l'ordre des niveaux/la logique "quel niveau débloquer ensuite" vit dans
// `CampaignManager.js` (voir CLAUDE.md) — évite un cycle d'imports et garde cette brique
// testable en isolation (comme `LeaderboardStore` ne connaît pas les modes de jeu).

const STORAGE_KEY = 'retro-adventure-campaign-v1';

function defaultProgress() {
  return {
    unlockedLevels: ['jungle'], // le premier niveau est toujours débloqué
    completedLevels: [],
    crystals: [], // ids de niveau dont le cristal a été récupéré
    bossDefeated: false,
  };
}

// `data` peut être n'importe quoi (localStorage manipulé à la main, ancienne version du
// schéma...) : seule une forme reconnaissable est acceptée, tout le reste retombe sur la
// progression par défaut plutôt que de propager une forme invalide plus loin dans le code —
// même précaution que `LeaderboardStore.load()`.
function isValidProgress(data) {
  return (
    data &&
    typeof data === 'object' &&
    Array.isArray(data.unlockedLevels) &&
    Array.isArray(data.completedLevels) &&
    Array.isArray(data.crystals) &&
    typeof data.bossDefeated === 'boolean'
  );
}

export function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (isValidProgress(data)) return data;
    }
  } catch {
    // localStorage indisponible/corrompu (mode privé strict...) : on repart de la progression par défaut
  }
  return defaultProgress();
}

export function saveProgress(progress) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // stockage indisponible : on continue sans persister (jamais bloquant, voir CLAUDE.md)
  }
}

export function isLevelUnlocked(levelId) {
  return loadProgress().unlockedLevels.includes(levelId);
}

export function isLevelCompleted(levelId) {
  return loadProgress().completedLevels.includes(levelId);
}

export function hasCrystal(levelId) {
  return loadProgress().crystals.includes(levelId);
}

export function isBossDefeated() {
  return loadProgress().bossDefeated;
}

// Marque un niveau terminé + débloque `nextLevelId` (fourni par l'appelant — ce module ignore
// volontairement `LEVEL_ORDER`, voir l'en-tête) + ajoute le cristal si le niveau en a un.
// Idempotent : rejouer un niveau déjà terminé ne duplique rien et ne régresse rien.
export function markLevelComplete(levelId, { nextLevelId = null, hasCrystalReward = false } = {}) {
  const progress = loadProgress();
  if (!progress.completedLevels.includes(levelId)) progress.completedLevels.push(levelId);
  if (nextLevelId && !progress.unlockedLevels.includes(nextLevelId)) {
    progress.unlockedLevels.push(nextLevelId);
  }
  if (hasCrystalReward && !progress.crystals.includes(levelId)) progress.crystals.push(levelId);
  saveProgress(progress);
  return progress;
}

export function markBossDefeated() {
  const progress = loadProgress();
  progress.bossDefeated = true;
  saveProgress(progress);
  return progress;
}

// Remet la campagne à zéro (pas utilisé par le jeu aujourd'hui, exposé pour du debug/reset
// manuel éventuel — même esprit que RESTAURER PAR DÉFAUT dans ControlsMenu.js).
export function resetProgress() {
  const progress = defaultProgress();
  saveProgress(progress);
  return progress;
}
