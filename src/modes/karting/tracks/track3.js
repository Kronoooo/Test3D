// Circuit 3 — CIRCUIT NOCTURNE : la finale du championnat (voir CLAUDE.md, section Karting).
// Grande ville nocturne, piste large façon autoroute, tunnel + échangeur surélevé décoratif
// (voir CircuitDecor.buildOverpassSilhouette), ambiance crépuscule/nuit. Piste la plus large et
// la plus longue des 3, pour une sensation "grand final" — forme XZ distincte des circuits 1/2,
// revalidée par `npm run test:tracks`.
export const TRACK3 = {
  id: 'track3',
  name: 'CIRCUIT NOCTURNE',
  subtitle: 'Grande finale — ville la nuit',
  trackWidth: 12,
  controlPoints: [
    [0, 0, 0], // DÉPART / ARRIVÉE
    [8, 0, -34],
    [-6, 0.3, -68],
    [6, 0.6, -104], // fin de la ligne d'ouverture
    [30, 2, -134], // virages rapides
    [64, 5, -148],
    [100, 10, -140],
    [132, 16, -116],
    [152, 22, -82], // montée vers l'échangeur surélevé
    [160, 26, -44],
    [150, 24, -8], // sommet de l'échangeur, tunnel juste avant
    [128, 18, 24], // descente de l'échangeur
    [98, 10, 40],
    [62, 4, 38],
    [28, 1, 20], // derniers virages, retour vers le départ
  ],
  tunnels: [{ from: 0.58, to: 0.64 }],
  bridges: [{ from: 0.45, to: 0.7 }],
  theme: {
    seed: 303,
    decorSet: 'night',
    sky: 0x1c1c33,
    fogNear: 22,
    fogFar: 90,
    ambientIntensity: 0.32,
    sunIntensity: 0.28,
    ground: 0x24262f,
    trackColor: 0x2e2e38,
    barrierColors: [0xff2d6b, 0xf5f5f5],
    tunnelWallColor: 0x3a3a4a,
    tunnelRoofColor: 0x22222c,
    tunnelLightColor: 0xff9d5c,
  },
};
