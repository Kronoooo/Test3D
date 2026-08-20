// Roster fixe des 7 rivaux IA + profils de personnalité (voir CLAUDE.md, section Karting).
// Fixe et partagé entre KartingMode (construction des karts, même ordre à chaque course) et
// ChampionshipManager (initialisation du classement) pour que l'identité d'un rival (nom,
// couleur, style de pilotage) reste cohérente d'une course à l'autre au sein d'un même
// championnat — un rival "agressif" doit rester le même personnage sur les 3 circuits, pas
// re-tiré au hasard à chaque course.

// Profils de personnalité : modulent la vitesse de pointe relative et la prudence en virage
// (AIController.js). Pas de pathfinding/stratégie de dépassement — juste assez de variété pour
// donner l'impression de styles de pilotage différents, comme demandé dans le brief (rapide et
// agressif / équilibré / lent et régulier), sans complexifier l'IA à base de waypoints.
export const AI_PROFILES = {
  aggressive: {
    // Jamais de plafond sur l'accélérateur et lève très peu le pied dans les virages : dépasse
    // souvent, mais peut sortir de piste sur les virages les plus serrés (accepté, fait partie
    // du personnage plutôt que corrigé "à la main" par circuit).
    topSpeedMult: 1.0, // plafond de l'accélérateur (voir AIController.js) — 1 = aucun plafond
    cornerThrottle: 0.85, // fraction de régime conservée au virage le plus serré
  },
  balanced: {
    topSpeedMult: 0.95,
    cornerThrottle: 0.6,
  },
  steady: {
    // Plafonne l'accélérateur et lève beaucoup le pied en virage : plus lent en moyenne mais
    // très régulier, rarement hors piste.
    topSpeedMult: 0.85,
    cornerThrottle: 0.4,
  },
};

// 7 rivaux : 2 agressifs, 3 équilibrés, 2 réguliers — mélange qui donne du relief au peloton
// sans qu'aucun profil ne domine. Couleurs distinctes de celle du joueur (0xff3b3b, voir
// KartingMode.js) et entre elles.
export const AI_ROSTER = [
  { name: 'Blaze', color: 0xff7a1a, profile: 'aggressive' },
  { name: 'Rox', color: 0xff3b5c, profile: 'aggressive' },
  { name: 'Mira', color: 0x4dd2ff, profile: 'balanced' },
  { name: 'Nova', color: 0x8c52ff, profile: 'balanced' },
  { name: 'Ryder', color: 0x3fcf6a, profile: 'balanced' },
  { name: 'Doc', color: 0xffd400, profile: 'steady' },
  { name: 'Ghost', color: 0xaad9ff, profile: 'steady' },
];

export const PLAYER_NAME = 'Vous';
