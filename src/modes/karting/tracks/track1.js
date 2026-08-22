// Circuit 1 — CIRCUIT URBAIN : refonte complète autour du nouveau gameplay (saut/drift/boost/
// raccourcis, voir CLAUDE.md "REFONTE GAMEPLAY KARTING"). Le plus accessible des 3, pensé pour
// apprendre les mécaniques une par une (voir sections ci-dessous), mais un vrai circuit complet
// désormais (~2,2km, contre ~550m avant la refonte initiale) — plus un simple grand cercle agrandi.
//
// Topologie : un grand RECTANGLE (côté ouest/sud/est/nord) avec TROIS excroissances contrôlées
// (presqu'île sud-est SECTION 3, et 2 presqu'îles plus petites en SECTION 5 — voir "Raccourcis
// karting" ci-dessous) — choisi délibérément pour rendre l'absence d'auto-intersection évidente à
// la main (chaque côté occupe une bande X/Z bien à lui, voir docs/architecture.md "3 circuits
// karting") plutôt qu'un tracé libre difficile à vérifier visuellement avant même de lancer
// `npm run test:tracks`.
//
// STRUCTURE (voir CLAUDE.md point 11) :
//   SECTION 1 (côté ouest) — Départ : longue ligne droite (tunnel) + premier virage.
//   SECTION 2 (côté sud) — Chicane technique : enchaînement gauche-droite, drift/boost.
//   SECTION 3 (presqu'île sud-est) — Rampe de parking + RACCOURCI AU SAUT : un tremplin élevé
//     permet de sauter directement par-dessus la presqu'île qui suit (la route "normale" en fait
//     le tour, ~270m de plus) — raccourci accessible au saut, pas juste un mur en moins.
//   SECTION 4 (côté est) — Ligne rapide : grande ligne droite avec boost pads.
//   SECTION 5 (côté nord) — Retour : virage nord-est puis DEUX presqu'îles supplémentaires
//     (RACCOURCI B : ruelle technique, RACCOURCI C : chantier boosté — voir "Raccourcis karting"
//     ci-dessous) avant les derniers virages et le dernier boost avant la ligne.
import { evenCheckpointFractions } from '../Circuit.js';

// --- Raccourcis karting (voir CLAUDE.md "Raccourcis", docs/architecture.md "Raccourcis karting")
// 3 raccourcis, 3 profils différents plutôt que 3 variations du même :
//
// SHORTCUT 0 (existant, SECTION 3) — AU SAUT : ramp takeoff ~fraction 0.372 (juste avant P12),
// atterrissage ~0.528 (P17 — voir controlPoints, l'écart entrée/sortie n'est que d'~22m malgré les
// ~270m de tracé "normal" entre les deux). `extraWidth` généreux (30) : reste praticable même sans
// un saut parfaitement calé. `tier: 2` (le plus avancé) — nécessite un saut réussi ET une IA
// capable de viser une sortie délibérément (voir Racers.js `shortcutTier`).
//
// SHORTCUT A "Ruelle technique" (SECTION 5) — TECHNIQUE : coupe directement entre l'entrée du
// virage nord-est (P22) et la sortie (P25) pendant que le tracé "normal" fait un détour par un
// pâté de maisons (parking/chantier, voir "SECTION 5" plus haut). `extraWidth: 16` : une
// trajectoire plus exigeante qu'ailleurs sur ce circuit pour un JOUEUR (analogique, correction
// fine possible) — mais `tier: 3`, donc RÉSERVÉ AU JOUEUR : viser cette sortie juste après un
// virage déjà serré demande un braquage trop abrupt pour le pilotage "ligne droite vers la sortie"
// de l'IA (voir AIController.js) — testé à `tier: 2`, l'IA aggressive perdait largement plus de
// temps à négocier ce corridor (et le SHORTCUT B ci-dessous) qu'elle n'en gagnait en coupant
// (mesuré par simulation : tour COMPLET plus lent avec ces raccourcis activés que sans), quelle
// que soit sa largeur (retesté jusqu'à 16m sans amélioration mesurable — le goulot n'est pas la
// largeur du corridor mais l'angle de braquage exigé à l'entrée). Voir docs/architecture.md
// "Raccourcis karting : nouveaux raccourcis réservés au joueur (tier 3)".
//
// SHORTCUT B "Chantier boosté" (SECTION 5, juste après A) — AU BOOST : un boost pad est posé
// PILE à l'entrée (voir boostPads) — le corridor (`extraWidth: 20`) reste praticable sans, la
// vitesse gagnée aide à négocier la sortie resserrée. `tier: 3` — même raison que SHORTCUT A.
//
// Fractions calées précisément sur les points de contrôle réels (script de diagnostic ponctuel
// dédié — voir docs/architecture.md "Fractions de raccourci : remappage après insertion de
// nouveaux points de contrôle" — jamais estimées à la main : insérer nos deux nouvelles
// presqu'îles en SECTION 5 a mécaniquement décalé la fraction de TOUT ce qui suit sur le tracé,
// tunnel/pont/raccourci existant/rampe/boost pads/widthZones compris).
const SHORTCUTS = [
  { from: 0.3719, to: 0.5281, extraWidth: 30, tier: 2 }, // SHORTCUT 0 — au saut (existant)
  { from: 0.7063, to: 0.8, extraWidth: 16, tier: 3 }, // SHORTCUT A — technique (ruelle)
  { from: 0.8531, to: 0.9281, extraWidth: 20, tier: 3 }, // SHORTCUT B — au boost (chantier)
];

export const TRACK1 = {
  id: 'track1',
  name: 'CIRCUIT URBAIN',
  subtitle: 'Circuit de départ — apprendre les bases, 3 raccourcis',
  // Largeur quasi doublée (11 -> 20, voir CLAUDE.md "ROUTES PLUS LARGES") : sensation "petite rue"
  // remontée, place pour plusieurs trajectoires/dépassements/drift côte à côte sur l'essentiel du
  // tracé. `widthZones` (voir Circuit.js computeWidthProfile) crée le RYTHME demandé plutôt qu'une
  // largeur uniforme : très large sur la ligne rapide (section 4), resserrement ponctuel et
  // volontaire juste après le tunnel (avant la chicane, où la largeur de base élargie suffit déjà
  // largement au drift). `widthZone1.to` RACCOURCI (0.85 -> 0.65, voir plus haut) : la zone large
  // de la ligne rapide s'arrête maintenant avant le virage nord-est/l'entrée du RACCOURCI A —
  // sans ça, le corridor étroit voulu pour ce raccourci technique se serait retrouvé À L'INTÉRIEUR
  // d'une zone déjà large de base (27m), annulant l'effet "passage resserré" recherché.
  trackWidth: 20,
  widthZones: [
    { from: 0.1031, to: 0.1344, width: 15, ease: 0.015 }, // resserrement ponctuel, sortie de tunnel -> chicane
    { from: 0.5719, to: 0.65, width: 27, ease: 0.02 }, // SECTION 4 : grande ligne droite, boost pads
  ],
  controlPoints: [
    [0, 0, 0], // DÉPART / ARRIVÉE — cap initial vers -Z
    // --- SECTION 1 (côté ouest, X~0-6) : ligne droite (tunnel) + premier virage ---
    [5, 0, -70],
    [-3, 0, -160],
    [6, 0, -240],
    [0, 0.2, -320], // approche du virage sud-ouest
    // --- SECTION 2 (côté sud, Z~-355 à -400) : chicane technique (drift) ---
    [40, 0.4, -370], // virage, cap est
    [120, 0.8, -390],
    [200, 1.2, -355], // chicane gauche
    [280, 1.6, -400], // chicane droite
    [360, 2, -375], // sortie de chicane, cap ENE
    // --- SECTION 3 (presqu'île sud-est) : rampe élevée = SHORTCUT 0 (voir SHORTCUTS) ---
    [430, 3.5, -390], // approche rampe
    [475, 6.5, -385], // montée
    [510, 9, -395], // SOMMET DE RAMPE — décollage (fraction ~0.375, voir ramps ci-dessous)
    // --- boucle de la presqu'île (longue route, sautée par SHORTCUT 0) ---
    [560, 8, -430],
    [600, 5, -470], // pointe sud-est du circuit
    [590, 2, -510],
    [560, 0.5, -460],
    [530, 0.3, -405], // SHORTCUT 0 ATTERRIT ICI (fraction ~0.528, ~22m de la rampe malgré ~270m par la route normale)
    // --- SECTION 4 (côté est, X~545-555) : ligne rapide (boost pads) ---
    [545, 0.3, -350],
    [555, 0.2, -260],
    [548, 0.2, -170],
    [552, 0.2, -90],
    // --- SECTION 5 (côté nord) : retour, deux presqu'îles supplémentaires (RACCOURCIS A/B) ---
    [500, 0.1, -30], // virage nord-est, cap ouest — SHORTCUT A ENTRE ICI (fraction ~0.706)
    // --- boucle "pâté de maisons" (détour normal, coupé par le RACCOURCI A) ---
    [455, 0.2, 55],
    [410, 0.15, 35],
    [400, 0, -15], // SHORTCUT A ATTERRIT ICI (fraction ~0.800)
    [280, 0, 0], // SHORTCUT B ENTRE ICI (fraction ~0.853, boost pad juste à l'entrée)
    // --- boucle "chantier" (détour normal, coupé par le RACCOURCI B) ---
    [230, 0.3, 40],
    [190, 0.5, 30],
    [160, 0.2, 0],
    [150, 0, -10], // SHORTCUT B ATTERRIT ICI (fraction ~0.928)
    [60, 0, -25], // derniers mètres avant la ligne
  ],
  tunnels: [{ from: 0.0219, to: 0.075 }],
  bridges: [{ from: 0.3469, to: 0.4406 }], // pylônes visuels sous la rampe/presqu'île élevées
  shortcuts: SHORTCUTS,
  // Rampe de saut (voir Kart.js rampLaunch()) : juste avant le sommet, pour un décollage franc.
  ramps: [{ fraction: 0.375, offset: 0, radius: 4.5 }],
  // Boost pads (voir CLAUDE.md point 6) : départ (élan initial), juste avant la rampe (combo
  // boost -> saut -> SHORTCUT 0), ligne rapide, À L'ENTRÉE du SHORTCUT B (combo boost ->
  // raccourci, voir SHORTCUTS), avant l'arrivée.
  boostPads: [
    { fraction: 0.0281, offset: 0, radius: 2.4 },
    { fraction: 0.3656, offset: 0, radius: 2.4 },
    { fraction: 0.6375, offset: -6, radius: 2.4 }, // dans la zone large (widthZones) : offset repoussé pour un vrai choix de trajectoire
    { fraction: 0.8531, offset: 0, radius: 3 }, // entrée du SHORTCUT B — combo boost -> raccourci
    { fraction: 0.9625, offset: 0, radius: 2.4 },
  ],
  checkpointFractions: evenCheckpointFractions(46, SHORTCUTS),
  theme: {
    seed: 101,
    decorSet: 'urban',
    sky: 0x8fd6ff,
    fogNear: 34,
    fogFar: 150,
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
