// Circuit 3 — CIRCUIT NOCTURNE : refonte complète autour du nouveau gameplay (voir CLAUDE.md
// "REFONTE GAMEPLAY KARTING"). La finale du championnat, désormais le plus long et le plus
// rapide des 3 (~2,7km) — virages plus larges/coulants que le circuit Montagne (moins technique,
// plus "vitesse pure"), pensé pour enchaîner drift/boost/boost pads sans interruption (voir
// CLAUDE.md, "particulièrement adapté au système de boost").
//
// Même topologie "rectangle + une presqu'île contrôlée" que track1.js/track2.js (voir leurs
// en-têtes pour le raisonnement) — désormais TROIS presqu'îles (voir "Raccourcis karting").
//
// STRUCTURE (voir CLAUDE.md point 14) :
//   SECTION 1 (côté ouest) — Départ : large avenue nocturne, RACCOURCI B "secret" (petite
//     presqu'île discrète, voir "Raccourcis karting").
//   SECTION 2 (côté sud) — Virages coulants + CHAÎNE de boost pads (le combo signature du
//     circuit, voir CLAUDE.md point 7).
//   SECTION 3 (presqu'île) — Parking/chantier au niveau du sol : SHORTCUT 0 accessible au drift/
//     à la prise de risque (large corridor hors-piste), pas au saut — voir controlPoints.
//   SECTION 4 (côté est) — Tunnel + grande ligne droite (boost pads).
//   SECTION 5 (côté nord) — Derniers virages coulants, RACCOURCI A "saut spectaculaire" (rampe +
//     boost + saut, voir "Raccourcis karting"), dernier boost avant la ligne.
import { evenCheckpointFractions } from '../Circuit.js';

// --- Raccourcis karting (voir CLAUDE.md "Raccourcis", docs/architecture.md "Raccourcis karting")
// SHORTCUT 0 (existant, SECTION 3) — AU DRIFT/RISQUE : entrée ~fraction 0.422, sortie ~0.506.
// `tier: 2` — le seul emprunté par l'IA (voir Racers.js `shortcutTier`), déjà validé de façon
// approfondie (voir plus bas, "réengagement en boucle").
//
// RACCOURCI A "Saut spectaculaire" (SECTION 5) — LE PLUS AMBITIEUX DES 3 CIRCUITS : un boost pad
// (voir boostPads) précède une rampe qui envoie le kart par-dessus le repli que le tracé "normal"
// contourne à basse altitude — exactement la séquence "drift -> boost -> rampe -> saut ->
// raccourci -> boost pad -> retour" demandée. `extraWidth: 22` (généreux, cohérent avec les deux
// autres raccourcis-sauts du jeu, track1.js/track2.js).
//
// RACCOURCI B "Secret" (SECTION 1, tout début du tour) — petite presqu'île discrète dans le
// premier virage de l'avenue de départ, gain modeste mais accessible dès le premier freinage du
// tour. `extraWidth: 16`.
//
// RACCOURCI A et B : `tier: 3`, donc RÉSERVÉS AU JOUEUR — même constat que sur les circuits
// Urbain/Montagne (voir tracks/track1.js, tracks/track2.js, docs/architecture.md "Raccourcis
// karting : nouveaux raccourcis réservés au joueur") : le pilotage "vise la sortie en ligne
// droite" de l'IA (AIController.js) perd plus de temps à négocier un corridor supplémentaire par
// tour qu'il n'en gagne à couper, quelle que soit sa largeur. SHORTCUT 0 (existant) reste le seul
// emprunté par l'IA, cohérent avec CLAUDE.md point 9.
//
// Fractions calées précisément sur les points de contrôle réels (script de diagnostic ponctuel
// dédié — voir docs/architecture.md "Fractions de raccourci : remappage..." — jamais estimées à la
// main).
const SHORTCUTS = [
  { from: 0.4219, to: 0.5062, extraWidth: 30, tier: 2 }, // SHORTCUT 0 — au drift/risque (existant)
  { from: 0.7969, to: 0.8781, extraWidth: 22, tier: 3 }, // RACCOURCI A — saut spectaculaire
  { from: 0.0375, to: 0.0906, extraWidth: 16, tier: 3 }, // RACCOURCI B — secret
];

// Checkpoint juste après SHORTCUT 0 : `evenCheckpointFractions` exclut déjà les fractions
// STRICTEMENT à l'intérieur de la plage du raccourci (voir plus bas), mais rien ne garantit que le
// prochain créneau "pair" après cette plage tombe PRÈS de la trajectoire réelle d'un kart qui coupe
// — ce raccourci coupe littéralement à travers la presqu'île (pas un saut, voir SECTION 3 plus
// bas), et le bras "aller" que la plage exclue contourne ENTIÈREMENT peut se retrouver à des
// dizaines de mètres de la trajectoire réelle de sortie, même à une fraction proche en apparence de
// la sortie officielle (voir docs/architecture.md pour l'historique complet de ce piège). Recalé au
// créneau pair suivant vers une fraction sûre juste après la sortie plutôt que celui choisi par
// l'auto-espacement pur — valeur re-calée après le remappage des fractions (0.518 -> 0.512, même
// marge relative qu'avant : +0.006 après la sortie réancrée à 0.5062).
const SHORTCUT_EXIT_SAFE_FRACTION = 0.512;

export const TRACK3 = {
  id: 'track3',
  name: 'CIRCUIT NOCTURNE',
  subtitle: 'Grande finale — ville la nuit, 3 raccourcis',
  // Largeur quasi doublée (12 -> 22, voir CLAUDE.md "ROUTES PLUS LARGES") — reste le plus large des
  // 3 en base (identité "vitesse pure" conservée). `widthZones` (voir Circuit.js
  // computeWidthProfile) : très large sur la section 2 (virages coulants + chaîne de boost pads,
  // le combo signature du circuit) et sur la grande ligne droite est après le tunnel ; un
  // resserrement ponctuel juste avant SHORTCUT 0 (le joueur choisit alors : route principale qui
  // se resserre, ou risque du raccourci en grand ouvert).
  trackWidth: 22,
  widthZones: [
    { from: 0.0969, to: 0.3187, width: 28, ease: 0.02 }, // SECTION 2 : virages coulants + chaîne de boost pads
    { from: 0.3563, to: 0.3906, width: 16, ease: 0.015 }, // resserrement ponctuel avant le choix de SHORTCUT 0
    { from: 0.6312, to: 0.7844, width: 26, ease: 0.02 }, // SECTION 4 : grande ligne droite après le tunnel
  ],
  controlPoints: [
    [0, 0, 0], // DÉPART / ARRIVÉE — cap initial vers -Z
    // --- SECTION 1 (côté ouest) : large avenue nocturne — RACCOURCI B ENTRE ICI (fraction ~0.038) ---
    [10, 0, -100],
    // --- boucle "premier virage" (détour normal, coupé par le RACCOURCI B) ---
    [35, 0.1, -160],
    [-8, 0.3, -220], // RACCOURCI B ATTERRIT ICI (fraction ~0.091)
    [12, 0.6, -340], // approche du virage sud-ouest
    // --- SECTION 2 (côté sud) : virages coulants + chaîne de boost pads ---
    [60, 1, -410], // virage, cap est
    [160, 2, -440],
    [260, 3, -420], // S-curve douce
    [360, 4, -450],
    [460, 5, -430], // chaîne de boost pads ici (voir boostPads)
    [540, 6, -460],
    // --- SECTION 3 (presqu'île) : parking/chantier au niveau du sol = SHORTCUT 0 (voir
    // SHORTCUTS) — délibérément SANS grand dénivelé (contrairement à track1.js/track2.js) : un
    // tremplin élevé ici ferait longuement grimper l'approche à proximité XZ de la zone
    // d'atterrissage AVANT même le décollage, ce qui a fait dérailler la navigation de l'IA lors
    // des tests (getTrackProgress ne compare qu'en X/Z, jamais en Y — voir docs/architecture.md,
    // "piège potentiel pour un futur tracé", trouvé concrètement ici par simulation headless,
    // pas en relisant le tracé). Le raccourci reste accessible SANS sauter (drift/large corridor
    // via `wallExtra`, voir Circuit.js) — cohérent avec CLAUDE.md point 8, un raccourci peut
    // s'ouvrir "au drift/à la prise de risque", pas uniquement au saut.
    [600, 5, -450],
    [650, 6, -460], // amorce de la presqu'île (fraction ~0.422)
    // --- route du bas (longue route, sautée par SHORTCUT 0) : boucle large, avec une vraie
    // séparation (jamais moins d'~50m) entre le trajet ALLER (vers le point le plus à l'est) et
    // le trajet RETOUR (vers la reprise section 4) à CHAQUE instant — pas seulement à l'atterrissage
    // déclaré. Une première version, plus compacte, faisait passer ces deux trajets à moins d'1m
    // l'un de l'autre en leur milieu (trouvé par une recherche exhaustive du plus proche
    // échantillon "hors voisinage", pas en relisant le tracé) : la recherche "échantillon le plus
    // proche" de l'IA (X/Z uniquement, voir getTrackProgress) confondait alors les deux trajets et
    // la faisait dérailler bien avant même la zone de raccourci officielle.
    [700, 6, -490],
    [740, 5, -530], // point le plus à l'est
    [715, 4.5, -570],
    [665, 4, -550], // SHORTCUT 0 ATTERRIT ICI
    [700, 3, -575], // trajet retour : reste au SUD de tout le trajet aller (Z <= -530 partout)
    [755, 1.5, -545],
    [790, 0.8, -480], // puis à l'EST de tout le trajet aller (X >= 750) en remontant
    // --- SECTION 4 (côté est) : tunnel + grande ligne droite (boost pads) ---
    [745, 0.4, -420],
    [705, 0.3, -380],
    [695, 0.2, -280],
    [700, 0.2, -180],
    [690, 0.2, -90],
    // --- SECTION 5 (côté nord) : derniers virages coulants ---
    [620, 0.1, -20], // virage nord-est, cap ouest
    [480, 0, -5], // RACCOURCI A ENTRE ICI (fraction ~0.797, rampe + boost pad juste avant)
    // --- boucle "repli nord" (détour normal, coupé au SAUT par le RACCOURCI A) ---
    [440, 3, 30],
    [400, 6, 45], // point culminant du saut
    [355, 3, 35],
    [320, 0, -20], // RACCOURCI A ATTERRIT ICI (fraction ~0.878)
    [170, 0, -10],
    [70, 0, -30], // derniers mètres avant la ligne
  ],
  tunnels: [{ from: 0.5719, to: 0.6219 }],
  shortcuts: SHORTCUTS,
  // Tremplin isolé sur la section sud (voir CLAUDE.md point 1, "section avec saut") — SANS
  // rapport avec SHORTCUT 0 (voir plus haut pourquoi les deux ont été séparés). Rampe du
  // RACCOURCI A : voir ramps[1].
  ramps: [
    { fraction: 0.1437, offset: 0, radius: 4.5 },
    { fraction: 0.7969, offset: 0, radius: 4.5 }, // rampe du RACCOURCI A — décollage
  ],
  // Boost pads : chaîne sur le côté sud (le combo signature, voir CLAUDE.md point 14), un juste
  // après SHORTCUT 0, un sur la grande ligne droite est, un PILE avant la rampe du RACCOURCI A
  // (combo boost -> rampe -> saut), un avant l'arrivée.
  boostPads: [
    { fraction: 0.1625, offset: 6, radius: 2.4 }, // dans la zone large (widthZones) : offsets repoussés pour un vrai choix de trajectoire
    { fraction: 0.1875, offset: -6, radius: 2.4 },
    { fraction: 0.5125, offset: 0, radius: 2.4 },
    { fraction: 0.6781, offset: 0, radius: 2.4 },
    { fraction: 0.7906, offset: 0, radius: 3 }, // juste avant la rampe du RACCOURCI A
    { fraction: 0.95, offset: 0, radius: 2.4 },
  ],
  // `.map(...)` : voir SHORTCUT_EXIT_SAFE_FRACTION plus haut — remplace UNIQUEMENT le créneau
  // auto-espacé qui tombait dans la zone dangereuse juste après la sortie de SHORTCUT 0, tous les
  // autres créneaux restent ceux de l'auto-espacement d'origine.
  checkpointFractions: evenCheckpointFractions(40, SHORTCUTS).map((f) =>
    f > SHORTCUTS[0].to && f < SHORTCUTS[0].to + 0.03 ? SHORTCUT_EXIT_SAFE_FRACTION : f
  ),
  theme: {
    seed: 303,
    decorSet: 'night',
    sky: 0x1c1c33,
    fogNear: 26,
    fogFar: 170,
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
