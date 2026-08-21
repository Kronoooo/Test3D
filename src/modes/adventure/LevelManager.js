// Registre des niveaux de la campagne Aventure — voir CLAUDE.md, "Mode Aventure (campagne)".
// Même patron EXACT que `src/modes/karting/TrackManager.js` (registre + ordre) : un niveau de
// plus n'est qu'une entrée supplémentaire ici + un fichier de construction dans `src/game/`,
// aucune autre logique à dupliquer.
import { buildLevel as buildJungleLevel } from '../../game/Level.js';
import { buildSewersLevel } from '../../game/SewersLevel.js';
import { buildSpaceLevel } from '../../game/SpaceLevel.js';
import { buildTempleLevel } from '../../game/TempleLevel.js';

export const LEVEL_ORDER = ['jungle', 'sewers', 'space', 'temple'];

// `theme` : passé tel quel à `createSceneWithFog(theme.fogColor, theme.fogNear, theme.fogFar,
// { ambientIntensity, sunIntensity })` par AdventureMode.js — généralise ce qui était codé en
// dur dans son constructeur avant cette campagne (voir CLAUDE.md, "Mode Aventure (jungle)").
// `hasBoss`/`requiresAllCrystals` : lus par main.js pour la carte de campagne (voir
// CampaignManager.js) — `temple` reste affiché mais son accès dépend des 3 cristaux, pas
// seulement de la complétion séquentielle des niveaux précédents (voir CLAUDE.md).
export const LEVELS = {
  jungle: {
    id: 'jungle',
    label: 'JUNGLE',
    icon: '🌴',
    build: buildJungleLevel,
    theme: { fogColor: 0x9ecf8a, fogNear: 14, fogFar: 54, sunIntensity: 1.0 },
  },
  sewers: {
    id: 'sewers',
    label: 'ÉGOUTS',
    icon: '☣️',
    build: buildSewersLevel,
    theme: { fogColor: 0x3a4238, fogNear: 10, fogFar: 40, ambientIntensity: 0.5, sunIntensity: 0.55 },
  },
  space: {
    id: 'space',
    label: 'ESPACE',
    icon: '🚀',
    build: buildSpaceLevel,
    // fogFar relevé (60 -> 85) : le niveau s'étend désormais jusqu'à z=-122 + une section
    // verticale haute de 12u, un fogFar trop court aurait mangé la fin du niveau/le sommet de
    // la zone de gravité réduite (même piège que le rayon d'arrière-plan karting/jungle, voir
    // CLAUDE.md "Pièges connus" — revalidé par capture d'écran, pas seulement par calcul).
    theme: { fogColor: 0x0a0a1a, fogNear: 14, fogFar: 85, ambientIntensity: 0.35, sunIntensity: 0.6 },
  },
  temple: {
    id: 'temple',
    label: 'TEMPLE FINAL',
    icon: '💎',
    build: buildTempleLevel,
    theme: { fogColor: 0x1a1420, fogNear: 12, fogFar: 60, ambientIntensity: 0.4, sunIntensity: 0.9 },
    requiresAllCrystals: true,
    hasBoss: true,
  },
};

export function getLevel(levelId) {
  return LEVELS[levelId] || LEVELS.jungle;
}

export function nextLevelId(levelId) {
  const i = LEVEL_ORDER.indexOf(levelId);
  return i >= 0 && i + 1 < LEVEL_ORDER.length ? LEVEL_ORDER[i + 1] : null;
}
