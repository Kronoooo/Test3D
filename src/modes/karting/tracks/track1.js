// Circuit 1 — CIRCUIT URBAIN : le plus accessible des 3, pensé pour apprendre le jeu (voir
// CLAUDE.md, section Karting). Reprend la forme en "stade" du tracé original du projet (déjà
// validée par simulation headless : absence d'auto-intersection, virages franchissables, IA
// capable de boucler aux deux extrêmes de skill — voir docs/architecture.md), avec une
// élévation adoucie (0-7m au lieu de 0-20m) cohérente avec une ville plutôt qu'une montagne, et
// un tunnel sur la grande ligne droite.
export const TRACK1 = {
  id: 'track1',
  name: 'CIRCUIT URBAIN',
  subtitle: 'Circuit de départ — apprendre les bases',
  trackWidth: 11,
  controlPoints: [
    [0, 0, 0], // DÉPART / ARRIVÉE — cap initial vers -Z
    [2, 0, -20],
    [-2, 0, -42],
    [3, 0, -64], // --- fin LIGNE DROITE ---
    [14, 0.2, -84], // --- VIRAGES ---
    [40, 0.5, -98],
    [68, 0.7, -96],
    [86, 1, -80], // --- SECTION TECHNIQUE (chicane) ---
    [80, 1.3, -60],
    [96, 1.6, -44],
    [112, 1.8, -46],
    [128, 4, -50], // --- petite montée (viaduc urbain) ---
    [140, 7, -46],
    [148, 5, -34],
    [150, 2, -16],
    [150, 0.8, 10], // --- GRANDE LIGNE DROITE (tunnel ici) ---
    [149, 0.3, 34],
    [147, 0, 56],
    [134, 0, 72], // --- DERNIERS VIRAGES ---
    [110, 0.2, 78],
    [86, 0.1, 68],
    [48, 0, 40],
    [18, 0, 14],
  ],
  tunnels: [{ from: 0.6, to: 0.665 }],
  bridges: [{ from: 0.42, to: 0.5 }],
  theme: {
    seed: 101,
    decorSet: 'urban',
    sky: 0x8fd6ff,
    fogNear: 34,
    fogFar: 100,
    ambientIntensity: 0.8,
    sunIntensity: 1.05,
    ground: 0x3a9d4f,
    trackColor: 0x4a4658,
    barrierColors: [0xff5252, 0xf5f5f5],
    tunnelWallColor: 0x55555f,
    tunnelRoofColor: 0x33333e,
    tunnelLightColor: 0xffcf8a,
  },
};
