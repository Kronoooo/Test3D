// Circuit 2 — CIRCUIT DE MONTAGNE : plus difficile que le circuit 1 (voir CLAUDE.md, section
// Karting). Piste plus étroite, dénivelé important (0 à 52m), hairpins, tunnel de col au
// sommet, pylônes de pont visuels sur la descente. Forme distincte du circuit 1 (pas le même
// tracé XZ) mais même topologie "boucle simple sans auto-intersection" — revalidée par
// `npm run test:tracks` (voir CLAUDE.md : toute modification du tracé doit être revalidée par
// la même méthode, pas jugée au visuel seul).
export const TRACK2 = {
  id: 'track2',
  name: 'CIRCUIT DE MONTAGNE',
  subtitle: 'Circuit technique — dénivelé et épingles',
  trackWidth: 8,
  controlPoints: [
    [0, 0, 0], // DÉPART / ARRIVÉE
    [-6, 0, -26],
    [4, 2, -54],
    [-2, 5, -80], // fin de la ligne d'ouverture, début de la montée
    [20, 10, -102], // virage 1 (droite, en montée)
    [52, 16, -108], // virage 2
    [78, 23, -90], // épingle serrée (gauche)
    [70, 30, -64], // apex de l'épingle
    [92, 37, -44], // virage, toujours en montée
    [122, 44, -48], // approche du sommet
    [140, 52, -70], // SOMMET — épingle (droite), tunnel de col ici
    [124, 46, -96], // début de la descente
    [136, 34, -122], // épingle de descente (gauche)
    [164, 22, -128],
    [182, 10, -104], // grande descente rapide
    [178, 2, -70],
    [168, 0, -36], // fond de vallée, ligne de retour
    [140, 0, -8],
    [104, 0, 6],
    [62, 0, 2],
    [26, 0, -10],
  ],
  tunnels: [{ from: 0.44, to: 0.49 }],
  bridges: [{ from: 0.5, to: 0.62 }],
  theme: {
    seed: 202,
    decorSet: 'mountain',
    sky: 0xbcd6e8,
    fogNear: 26,
    fogFar: 78,
    ambientIntensity: 0.7,
    sunIntensity: 1.15,
    ground: 0x6b6b52,
    trackColor: 0x574f45,
    barrierColors: [0xffd400, 0x1a1a1a],
    tunnelWallColor: 0x4a4438,
    tunnelRoofColor: 0x2f2b24,
    tunnelLightColor: 0xffe0a0,
  },
};
