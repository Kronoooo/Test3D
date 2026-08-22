// Circuit 2 — CIRCUIT DE MONTAGNE : refonte complète autour du nouveau gameplay (voir CLAUDE.md
// "REFONTE GAMEPLAY KARTING"). Exploite le dénivelé bien plus que l'ancienne version (0 à 62m
// contre 0-52m, mais surtout une vraie montée en épingles PUIS une descente rapide dédiée, pas
// une simple boucle avec un col) — ~2,1km contre ~700m avant cette passe.
//
// Même topologie "rectangle + une presqu'île contrôlée" que track1.js (voir son en-tête pour le
// raisonnement) : chaque côté occupe une bande X/Z distincte, la presqu'île du sommet (SECTION 3)
// est la SEULE zone volontairement rapprochée d'elle-même.
//
// STRUCTURE (voir CLAUDE.md point 13) :
//   SECTION 1 (côté ouest) — Départ : ligne droite, début de montée douce.
//   SECTION 2 (côté sud) — Montée en épingles : virages serrés, drift, boost, jusqu'au sommet.
//   SECTION 3 (presqu'île, sommet) — Saut au-dessus d'un col = RACCOURCI (la route normale fait
//     le tour du pic, ~250m de plus).
//   SECTION 4 (côté est) — Grande descente rapide avec boost pads ("Je suis lancé à pleine
//     vitesse dans une montagne", voir CLAUDE.md).
//   SECTION 5 (côté nord) — Retour en fond de vallée, derniers virages.
import { evenCheckpointFractions } from '../Circuit.js';

// --- Raccourcis karting (voir CLAUDE.md "Raccourcis", docs/architecture.md "Raccourcis karting")
// SHORTCUT 0 (existant, SECTION 3) — AU SAUT : décollage ~fraction 0.444 (P13, sommet), landing
// ~0.550 (P17). `extraWidth` généreux : atterrir légèrement à côté en altitude ne doit pas être
// puni plus durement qu'ailleurs.
//
// SHORTCUT A "Sentier risqué" (fin de la grande descente, SECTION 4) — RISQUÉ + BOOST : coupe la
// fin de la descente pendant que le tracé "normal" continue plus loin vers le fond de vallée avant
// de remonter. Un boost pad (voir boostPads) tombe PILE à l'entrée du corridor — un concours de
// circonstances gardé volontairement (voir remappage) plutôt qu'un second pad ajouté à côté :
// exactement le combo "chemin risqué -> boost -> retour" demandé.
//
// SHORTCUT B "Chemin technique" (SECTION 5, fond de vallée) — TECHNIQUE : coupe un repli du fond
// de vallée pendant que le tracé "normal" fait un léger looping.
//
// SHORTCUT A et B : `tier: 3`, donc RÉSERVÉS AU JOUEUR (même raison que sur le circuit Urbain, voir
// tracks/track1.js et docs/architecture.md "Raccourcis karting : nouveaux raccourcis réservés au
// joueur") — testés à `tier: 2`, l'IA "aggressive" (déjà pénalisée par les épingles de la montée,
// une friction préexistante indépendante de ces raccourcis) perdait beaucoup plus de temps à les
// négocier qu'elle n'en gagnait en coupant, quelle que soit leur largeur (retesté jusqu'à
// 26-28m sans amélioration mesurable). Le SHORTCUT 0 (existant, au saut) reste le seul emprunté
// par l'IA — cohérent avec CLAUDE.md point 9 : "les adversaires les plus avancés doivent pouvoir
// utiliser les MEILLEURS raccourcis", pas nécessairement tous.
//
// Fractions calées précisément sur les points de contrôle réels (script de diagnostic ponctuel
// dédié — voir docs/architecture.md "Fractions de raccourci : remappage..." — jamais estimées à la
// main : insérer les deux nouvelles presqu'îles a mécaniquement décalé la fraction de tout ce qui
// suit sur le tracé).
const SHORTCUTS = [
  { from: 0.4437, to: 0.55, extraWidth: 34, tier: 2 }, // SHORTCUT 0 — au saut (existant)
  { from: 0.6687, to: 0.7406, extraWidth: 18, tier: 3 }, // SHORTCUT A — risqué + boost
  { from: 0.8406, to: 0.925, extraWidth: 16, tier: 3 }, // SHORTCUT B — technique
];

export const TRACK2 = {
  id: 'track2',
  name: 'CIRCUIT DE MONTAGNE',
  subtitle: 'Circuit technique — épingles, dénivelé, 3 raccourcis',
  // Largeur doublée (9 -> 18, voir CLAUDE.md "ROUTES PLUS LARGES") — reste le plus étroit des 3 en
  // base (identité "circuit technique" conservée) mais bien plus large qu'avant sur toute la
  // route. `widthZones` (voir Circuit.js computeWidthProfile) : resserrement ponctuel tôt dans la
  // montée (ambiance route de montagne), large sur la grande descente/le pont — `widthZone1.to`
  // RACCOURCI (0.88 -> 0.65, voir plus haut) : la zone large s'arrête maintenant avant l'entrée du
  // SHORTCUT A, sans quoi son corridor resserré se serait retrouvé à l'intérieur d'une zone déjà
  // large de base (24m), annulant l'effet recherché (même piège que le circuit Urbain, voir
  // docs/architecture.md).
  trackWidth: 18,
  widthZones: [
    { from: 0.0781, to: 0.1031, width: 13, ease: 0.015 }, // resserrement ponctuel, début de montée
    { from: 0.5656, to: 0.65, width: 24, ease: 0.02 }, // SECTION 4 : grande descente + pont
  ],
  controlPoints: [
    [0, 0, 0], // DÉPART / ARRIVÉE — cap initial vers -Z
    // --- SECTION 1 (côté ouest) : ligne droite, début de montée douce ---
    [-8, 2, -90],
    [6, 6, -190],
    [-5, 10, -280], // approche du virage sud-ouest, Y=10
    // --- SECTION 2 (côté sud) : montée en épingles ---
    [30, 14, -340], // virage, cap est
    [90, 20, -360],
    [140, 28, -330], // épingle 1 (retour serré)
    [110, 34, -290], // apex de l'épingle
    [160, 40, -260], // reprise du cap est, montée continue
    [230, 46, -280],
    [290, 52, -320], // épingle 2
    [270, 56, -370],
    [330, 60, -390], // approche du sommet
    // --- SECTION 3 (presqu'île, sommet) : rampe = SHORTCUT 0 (voir SHORTCUTS) ---
    [390, 62, -400], // SOMMET — décollage (fraction ~0.441, voir ramps ci-dessous)
    // --- boucle du col (longue route, sautée par SHORTCUT 0) ---
    [440, 58, -430],
    [470, 50, -460], // point culminant de la boucle
    [450, 42, -490],
    [405, 38, -460], // SHORTCUT 0 ATTERRIT ICI (fraction ~0.550)
    // --- SECTION 4 (côté est) : grande descente rapide (boost pads) ---
    [420, 28, -400],
    [440, 16, -320],
    [425, 6, -230], // SHORTCUT A ENTRE ICI (fraction ~0.669, boost pad pile à l'entrée)
    // --- boucle "fin de descente" (détour normal, coupé par le RACCOURCI A) ---
    [480, 4, -190],
    [465, 2, -160],
    [435, 1, -140], // SHORTCUT A ATTERRIT ICI (fraction ~0.741)
    // --- SECTION 5 (côté nord) : retour en fond de vallée ---
    [390, 0.3, -60], // virage nord-est, cap ouest
    [280, 0, -30], // SHORTCUT B ENTRE ICI (fraction ~0.841)
    // --- boucle "repli du fond de vallée" (détour normal, coupé par le RACCOURCI B) ---
    [230, 0.3, 25],
    [190, 0.2, 15],
    [150, 0, -15], // SHORTCUT B ATTERRIT ICI (fraction ~0.925)
    [60, 0, -5], // derniers mètres avant la ligne
  ],
  tunnels: [{ from: 0.2313, to: 0.2687 }], // tunnel de montagne, section 2 (montée)
  bridges: [{ from: 0.5563, to: 0.6813 }], // pylônes visuels sous la grande descente
  shortcuts: SHORTCUTS,
  ramps: [{ fraction: 0.4406, offset: 0, radius: 4.5 }],
  // Boost pads : juste après SHORTCUT 0 (enchaîne avec la descente, voir CLAUDE.md "DESCENTE ->
  // BOOST -> SAUT..."), mi-descente, À L'ENTRÉE du SHORTCUT A (combo risque -> boost, voir
  // SHORTCUTS), départ.
  boostPads: [
    { fraction: 0.0375, offset: 0, radius: 2.4 },
    { fraction: 0.575, offset: 0, radius: 2.4 },
    { fraction: 0.6687, offset: 0, radius: 3 }, // entrée du SHORTCUT A — combo risque -> boost
    { fraction: 0.8531, offset: 0, radius: 2.4 },
  ],
  checkpointFractions: evenCheckpointFractions(44, SHORTCUTS),
  theme: {
    seed: 202,
    decorSet: 'mountain',
    sky: 0xbcd6e8,
    fogNear: 30,
    fogFar: 160,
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
