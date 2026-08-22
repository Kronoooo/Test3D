import * as THREE from 'three';
import { buildCircuitDecor } from './CircuitDecor.js';
import { buildTunnel, buildBridgePylons, sampleRangeIndices } from './CircuitStructures.js';
import { addSign, addBarrel, addTireStack } from '../../game/Vegetation.js';
import { asphaltTexture, dirtTexture, grassTexture, metalPanelTexture } from './RetroTextures.js';

// Construit un circuit de karting à partir d'un `trackDef` (voir `tracks/track1.js` etc.) :
// piste (ruban suivant une courbe fermée), bas-côtés, barrières, tunnels/ponts, décor thématique,
// ligne de départ/arrivée, checkpoints ordonnés et pads de power-up. Générique par construction
// (voir CLAUDE.md, section Karting) — un 4e circuit futur n'est qu'un nouveau fichier de données
// dans `tracks/`, aucune logique à dupliquer ici. Tout est généré par code (pas d'assets externes)
// et optimisé pour peu de draw calls (géométrie fusionnée pour la piste, InstancedMesh pour les
// éléments répétés).

const SAMPLE_COUNT = 320; // points le long de la courbe, espacés uniformément en longueur d'arc

// Espacement cible (en mètres) des checkpoints/pads le long du tracé — un nombre d'éléments est
// dérivé de `length` plutôt qu'authoré à la main par circuit (voir CLAUDE.md : ça évite de
// tripler un array de fractions pour 3 circuits de longueurs différentes, tout en gardant le
// même niveau d'anti-triche : l'espacement reste largement sous toute distance de raccourci
// exploitable, comme le tracé original validé par simulation).
const CHECKPOINT_SPACING_METERS = 45;
const MIN_CHECKPOINTS = 10;
const POWERUP_SPACING_METERS = 40;
const MIN_POWERUP_PADS = 10;
const DEFAULT_SHORTCUT_EXTRA_WIDTH = 20; // mètres de corridor roulable EN PLUS de chaque côté
const DEFAULT_BOOST_PAD_RADIUS = 2.4;
const DEFAULT_RAMP_RADIUS = 3.2;
const WIDTH_ZONE_EASE = 0.025; // fraction du tour, transition en fondu de part et d'autre d'une zone

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 1, metalness: 0, ...opts });
}

// Distance circulaire (fraction de tour) entre deux fractions 0..1, en tenant compte de la
// couture 0/1 (le plus court des deux sens) — brique de base de computeWidthProfile ci-dessous,
// même besoin que le repli couture déjà géré ailleurs dans ce fichier (detectSharpTurns).
function circFracDist(a, b) {
  const d = Math.abs(a - b);
  return Math.min(d, 1 - d);
}

// Largeur de piste VARIABLE (voir CLAUDE.md, "ROUTES PLUS LARGES" — grande ligne droite/zone de
// drift très large, virage large mais technique, passage étroit ponctuel et volontaire) :
// `trackDef.trackWidth` reste la largeur DE BASE (comportement inchangé pour un circuit qui ne
// définit pas `widthZones`) ; `trackDef.widthZones: [{ from, to, width, ease? }]` (fractions 0..1,
// mêmes unités que `tunnels`/`bridges`/`shortcuts`, jamais à cheval sur la couture 0/1 — même
// contrainte que sampleRangeIndices) surcharge localement cette largeur, avec une transition en
// fondu (`ease`, fraction du tour, WIDTH_ZONE_EASE par défaut) de part et d'autre pour éviter un
// coude brutal dans le ruban/les barrières/les bas-côtés. Deux zones qui se chevauchent : le MAX
// des contributions l'emporte (une zone "large" prime toujours sur la largeur de base), jamais une
// somme — simple et prévisible à authorer. Retourne un Float32Array(SAMPLE_COUNT), même patron que
// `wallExtra` plus bas (un tableau par échantillon plutôt qu'un scalaire, lu par tout le reste de
// ce fichier ET par Kart.js pour le hors-piste/la collision de bordure — voir circuit.widths).
function computeWidthProfile(sampleCount, baseWidth, zones = []) {
  const widths = new Float32Array(sampleCount).fill(baseWidth);
  if (!zones.length) return widths;
  for (let i = 0; i < sampleCount; i++) {
    const f = i / sampleCount;
    let w = baseWidth;
    for (const zone of zones) {
      const ease = zone.ease ?? WIDTH_ZONE_EASE;
      let t;
      if (f >= zone.from && f <= zone.to) {
        t = 1;
      } else if (ease > 0) {
        const d = Math.min(circFracDist(f, zone.from), circFracDist(f, zone.to));
        t = THREE.MathUtils.clamp(1 - d / ease, 0, 1);
      } else {
        t = 0;
      }
      const eased = t * t * (3 - 2 * t); // smoothstep : transition douce, pas de coude
      w = Math.max(w, THREE.MathUtils.lerp(baseWidth, zone.width, eased));
    }
    widths[i] = w;
  }
  return widths;
}

// Aide pour les fichiers de circuit (tracks/trackN.js, voir CLAUDE.md "Raccourcis") : fractions
// de checkpoints régulièrement espacées (même formule que l'auto-espacement ci-dessous), en
// sautant toute fraction qui tomberait à l'intérieur d'une plage de raccourci — évite de
// recalculer les fractions à la main à chaque ajustement du tracé/des raccourcis pendant
// l'authoring. `count` = nombre de checkpoints VISÉ (le résultat peut en avoir légèrement moins
// si des fractions tombent dans un raccourci, jamais plus).
export function evenCheckpointFractions(count, shortcuts = []) {
  const fractions = [];
  for (let k = 0; k < count; k++) {
    const f = (k + 1) / (count + 1);
    if (!shortcuts.some((sc) => f > sc.from && f < sc.to)) fractions.push(f);
  }
  return fractions;
}

export function buildCircuit(scene, trackDef) {
  const group = new THREE.Group();
  group.name = `circuit-${trackDef.id}`;
  scene.add(group);

  const theme = trackDef.theme;
  const trackWidth = trackDef.trackWidth; // largeur DE BASE — voir computeWidthProfile plus haut
  const up = new THREE.Vector3(0, 1, 0);

  const points = trackDef.controlPoints.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const curve = new THREE.CatmullRomCurve3(points, true, 'catmullrom', 0.5);
  const length = curve.getLength();

  // --- Echantillonnage uniforme (longueur d'arc) ---
  const samples = [];
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const u = i / SAMPLE_COUNT;
    const point = curve.getPointAt(u);
    const tangent = curve.getTangentAt(u).normalize();
    samples.push({ point, tangent, distance: u * length, index: i });
  }

  // --- Largeur variable (voir computeWidthProfile plus haut) : un Float32Array par échantillon,
  // lu par TOUT ce qui suit dans ce fichier (ruban, barrières, curbs, bas-côtés, signalétique) ET
  // par Kart.js (hors-piste/collision de bordure, voir circuit.widths retourné plus bas) — même
  // patron que `wallExtra`. `maxWidth` sert de largeur "sûre" pour tout ce qui n'a besoin que
  // d'une seule valeur de dégagement (décor, sol, arrière-plan) : rester à distance du point le
  // PLUS large du circuit garantit un dégagement correct partout, y compris dans les sections plus
  // étroites (marge en plus, jamais en moins — sans risque).
  const widths = computeWidthProfile(SAMPLE_COUNT, trackWidth, trackDef.widthZones);
  const maxWidth = Math.max(...widths);

  // --- Géométrie de la piste (ruban triangulé, un seul mesh -> 1 draw call) ---
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= SAMPLE_COUNT; i++) {
    const s = samples[i % SAMPLE_COUNT];
    const w = widths[i % SAMPLE_COUNT];
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    const left = s.point.clone().addScaledVector(side, w / 2);
    const right = s.point.clone().addScaledVector(side, -w / 2);
    positions.push(left.x, left.y + 0.02, left.z, right.x, right.y + 0.02, right.z);
    normals.push(0, 1, 0, 0, 1, 0);
    const v = (i / SAMPLE_COUNT) * length * 0.2;
    // Étendue U réglée pour des tuiles d'asphalte à peu près carrées (voir RetroTextures.js — la
    // texture est tuilée par les UV du ruban lui-même, pas par `texture.repeat`), recalculée PAR
    // ÉCHANTILLON (pas une seule fois pour tout le ruban) pour que le grain reste à peu près à
    // l'échelle même là où la piste s'élargit/se resserre.
    const uWidth = Math.max(1, w / 6);
    uvs.push(0, v, uWidth, v);
    if (i < SAMPLE_COUNT) {
      const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
      // Ordre (a,b,c, b,d,c) — pas (a,c,b, b,c,d) : le winding inverse rendait le ruban de piste
      // FACE CACHÉE (culling) vu depuis AU-DESSUS, alors que `normals` déclare (0,1,0) et que
      // c'est précisément le point de vue de la caméra de jeu — trouvé par raycast direct
      // vertical (pas à l'œil ni par calcul de winding à la main, source d'erreur les fois
      // précédentes), voir CLAUDE.md "TOIT DE TUNNEL" / docs/architecture.md. Confirmé : la piste
      // n'a jamais été correctement visible depuis la caméra 3e personne — masqué jusqu'ici par
      // le sol d'herbe très proche en Y (0.02 contre -0.3) et les éléments latéraux (curbs,
      // barrières, tirets) qui, eux, sont des BoxGeometry indépendantes non affectées par ce bug.
      indices.push(a, b, c, b, d, c);
    }
  }

  const trackGeo = new THREE.BufferGeometry();
  trackGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  trackGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  trackGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  trackGeo.setIndex(indices);
  // Asphalte procédural basse résolution (voir CLAUDE.md, "Conventions de code" — exception
  // désormais partagée FPS + karting) plutôt qu'un aplat uni.
  const trackMat = mat(theme.trackColor ?? 0x4a4658, { roughness: 0.95, map: asphaltTexture() });
  const trackMesh = new THREE.Mesh(trackGeo, trackMat);
  trackMesh.receiveShadow = true;
  trackMesh.name = 'track-surface';
  group.add(trackMesh);

  // Ligne centrale en pointillés, en InstancedMesh
  const dashGeo = new THREE.BoxGeometry(0.3, 0.03, 1.6);
  const dashMat = mat(0xffffff, { emissive: 0x222222 });
  const dashCount = Math.ceil(SAMPLE_COUNT / 2);
  const dashMesh = new THREE.InstancedMesh(dashGeo, dashMat, dashCount);
  const dummy = new THREE.Object3D();
  let di = 0;
  for (let i = 0; i < SAMPLE_COUNT; i += 2) {
    const s = samples[i];
    const angle = Math.atan2(s.tangent.x, s.tangent.z);
    dummy.position.set(s.point.x, s.point.y + 0.03, s.point.z);
    dummy.rotation.set(0, angle, 0);
    dummy.updateMatrix();
    dashMesh.setMatrixAt(di++, dummy.matrix);
  }
  dashMesh.instanceMatrix.needsUpdate = true;
  group.add(dashMesh);

  // --- Tunnels (avant les barrières/décor : leurs indices en sont exclus) ---
  const tunnelIndexSet = new Set();
  for (const t of trackDef.tunnels || []) {
    // Largeur locale au MILIEU du tunnel (pas trackWidth/maxWidth) : un tunnel est une section
    // courte, authorée pour rester à largeur uniforme (voir tracks/trackN.js, `widthZones` ne
    // franchit jamais une plage de tunnel) — sa géométrie (murs/plafond/bandes-guide) reste donc
    // correcte avec une seule valeur représentative.
    const midIdx = Math.round(((t.from + t.to) / 2) * SAMPLE_COUNT) % SAMPLE_COUNT;
    const idx = buildTunnel(group, samples, up, {
      fromFraction: t.from,
      toFraction: t.to,
      trackWidth: widths[midIdx],
      wallColor: theme.tunnelWallColor,
      roofColor: theme.tunnelRoofColor,
      lightColor: theme.tunnelLightColor,
    });
    for (const i of idx) tunnelIndexSet.add(i);
  }

  // --- Ponts (pylônes visuels, la piste reste une seule voie — voir CLAUDE.md) ---
  for (const b of trackDef.bridges || []) {
    buildBridgePylons(group, samples, up, { fromFraction: b.from, toFraction: b.to });
  }

  // --- Raccourcis (voir CLAUDE.md, "Raccourcis") : élargit le corridor roulable (wallExtra,
  // lu par Kart.js pour désactiver le mur latéral sur cette plage) et exclut la plage des
  // barrières normales (même patron que les tunnels ci-dessus — sans mur, pour que le passage
  // reste réellement praticable) — jamais des checkpoints : c'est au circuit appelant (voir
  // tracks/trackN.js) de garantir qu'aucun `checkpointFractions` ne tombe STRICTEMENT à
  // l'intérieur d'une plage de raccourci (vérifié par scripts/verify-tracks.mjs). `[]` par
  // défaut -> `wallExtra` reste 0 partout, comportement de mur strictement inchangé.
  const shortcutIndexSet = new Set();
  const wallExtra = new Float32Array(SAMPLE_COUNT);
  // `shortcutInfo` (voir "IA ET RACCOURCIS", CLAUDE.md) : contrairement à `wallExtra`
  // (élargissement du corridor, déjà consommé par Kart.js), ceci expose les points d'ENTRÉE/
  // SORTIE réels du raccourci pour qu'une IA qui en a la capacité puisse délibérément viser la
  // sortie plutôt que de suivre le tracé "normal" qui en fait le tour — voir AIController.js.
  // `fromDistance` reste la fraction déclarée (début du corridor élargi, pas encore le tremplin
  // lui-même si le raccourci en a un) ; l'IA vise le point `to` (l'endroit où le raccourci
  // rejoint le tracé normal), pas un point intermédiaire.
  const shortcutInfo = [];
  for (const sc of trackDef.shortcuts || []) {
    const indices = sampleRangeIndices(samples, sc.from, sc.to);
    for (const i of indices) {
      shortcutIndexSet.add(i);
      wallExtra[i] = Math.max(wallExtra[i], sc.extraWidth ?? DEFAULT_SHORTCUT_EXTRA_WIDTH);
    }
    const fromIdx = Math.round(sc.from * SAMPLE_COUNT) % SAMPLE_COUNT;
    const toIdx = Math.round(sc.to * SAMPLE_COUNT) % SAMPLE_COUNT;

    // Signalétique d'entrée (voir CLAUDE.md point 7, "VISIBILITÉ" — un raccourci ne doit jamais
    // être complètement invisible, même découvert au premier passage) : un panneau distinct
    // (teal, ni le jaune des virages serrés ni l'orange des tremplins — voir plus bas/plus haut)
    // quelques échantillons AVANT l'entrée déclarée, plus une paire de piles de pneus qui
    // encadrent l'ouverture elle-même — l'absence de barrière à cet endroit (voir
    // `shortcutIndexSet`, déjà exclue des barrières normales plus bas) reste le signal principal,
    // ceci la rend repérable même de loin/à vitesse. Générique : s'applique à TOUT raccourci
    // authoré, existant ou nouveau, sans rien à ajouter côté tracks/trackN.js.
    const approachIdx = ((fromIdx - 6) % SAMPLE_COUNT + SAMPLE_COUNT) % SAMPLE_COUNT;
    const sApproach = samples[approachIdx];
    const sideApproach = new THREE.Vector3().crossVectors(up, sApproach.tangent).normalize();
    const angleApproach = Math.atan2(sApproach.tangent.x, sApproach.tangent.z);
    const scSignPos = sApproach.point.clone().addScaledVector(sideApproach, widths[approachIdx] / 2 + 1.8);
    addSign(scene, scSignPos.x, scSignPos.y, scSignPos.z, angleApproach + Math.PI / 2, 0x2ee6a6);
    const sEntry = samples[fromIdx];
    const sideEntry = new THREE.Vector3().crossVectors(up, sEntry.tangent).normalize();
    // `wallExtra[fromIdx]` (voir la boucle juste au-dessus, PAS 0 ici : `fromIdx` fait partie de
    // `indices`, déjà traité) — sans lui, les piles de pneus censées "encadrer l'ouverture"
    // finissaient plantées EN PLEINE largeur du corridor élargi, à des dizaines de mètres à
    // l'intérieur de la trajectoire de coupe pour les raccourcis les plus larges (trouvé par audit
    // headless dédié, voir "Audit collisions/placements décor" — le même oubli que le reste du
    // décor face à `wallExtra`, ici auto-infligé lors de l'ajout de cette signalétique). Max sur
    // une petite fenêtre autour de `fromIdx` (pas seulement sa propre valeur) : une presqu'île
    // resserrée peut passer proche d'elle-même juste après l'entrée déclarée (le "cou" qui rend la
    // coupe possible) — s'appuyer sur `wallExtra[fromIdx]` seul restait parfois insuffisant de
    // quelques mètres si le corridor s'élargit encore juste après (retrouvé par le même audit),
    // la fenêtre absorbe cette courbure locale sans dépendre d'un décalage fixe plus généreux.
    let entryExtra = 0;
    for (let k = -6; k <= 6; k++) entryExtra = Math.max(entryExtra, wallExtra[((fromIdx + k) % SAMPLE_COUNT + SAMPLE_COUNT) % SAMPLE_COUNT] || 0);
    const entryHalf = widths[fromIdx] / 2 + entryExtra;
    for (const sign of [1, -1]) {
      const tirePos = sEntry.point.clone().addScaledVector(sideEntry, sign * (entryHalf + 1.2));
      addTireStack(scene, tirePos.x, tirePos.y, tirePos.z, 3);
    }

    shortcutInfo.push({
      fromDistance: samples[fromIdx].distance,
      toDistance: samples[toIdx].distance,
      toPoint: samples[toIdx].point.clone(),
      toIndex: toIdx, // voir AIController.js — réancrage explicite de la progression à l'arrivée
      // Palier d'IA requis pour emprunter CE raccourci (voir Racers.js `shortcutTier`,
      // AIController.js) : 1 = simple/large par défaut si non précisé (comportement des raccourcis
      // authorés avant l'introduction des paliers), 2 = réservé aux IA les plus avancées.
      tier: sc.tier ?? 1,
    });
  }

  // Zone d'exclusion décor DILATÉE autour des tunnels/raccourcis (voir "Audit collisions/
  // placements décor" — `decorSpots`, CircuitDecor.js) : la plage déclarée elle-même
  // (`shortcutIndexSet`/`tunnelIndexSet`) suffit pour les barrières/`wallExtra`, mais PAS pour le
  // décor — un objet placé juste EN DEHORS de cette plage (donc à l'origine correctement décalé
  // de la largeur normale à cet endroit) peut malgré tout finir spatialement proche du corridor
  // élargi/de l'entrée de tunnel si le tracé s'y courbe fortement vers eux (typiquement
  // l'approche d'une rampe qui mène à un raccourci-saut) — trouvé par audit headless après le
  // premier correctif (qui ne dilatait rien) : quelques dizaines d'objets restaient à quelques
  // mètres seulement du corridor réel malgré une origine hors plage déclarée. Marge choisie
  // (8 échantillons ≈ 50-65m selon le circuit, voir HINT_WINDOW_RADIUS/espacement moyen) par
  // balayage : suffisante pour absorber la courbure d'approche observée sur les 3 circuits
  // actuels sans exclure des sections entières supplémentaires du tracé.
  const DECOR_EXCLUSION_DILATION = 8;
  function dilateIndexSet(set) {
    if (!set || set.size === 0) return set;
    const dilated = new Set();
    for (const i of set) {
      for (let k = -DECOR_EXCLUSION_DILATION; k <= DECOR_EXCLUSION_DILATION; k++) {
        dilated.add(((i + k) % SAMPLE_COUNT + SAMPLE_COUNT) % SAMPLE_COUNT);
      }
    }
    return dilated;
  }
  const decorTunnelExclude = dilateIndexSet(tunnelIndexSet);
  const decorShortcutExclude = dilateIndexSet(shortcutIndexSet);

  // --- Bas-côtés (centrés/dimensionnés sur l'étendue réelle du tracé) --- `maxWidth` (pas la
  // largeur de base) : le sol/l'englobant doivent couvrir le point le PLUS large du circuit.
  // `maxWidth + wallExtra le plus large` (pas `maxWidth` seul, voir "Audit collisions/placements
  // décor") : un raccourci élargit le corridor bien au-delà de la largeur de base — sans en tenir
  // compte ici, l'empreinte calculée pouvait être plus ÉTROITE que le corridor réellement roulable
  // d'un raccourci large, faisant placer l'arrière-plan (montagnes/skyline, rayon dérivé de
  // `bounds`) trop près de ce corridor par endroits — trouvé par audit headless dédié.
  const maxWallExtra = wallExtra.length ? Math.max(...wallExtra) : 0;
  const bounds = getTrackBounds(samples, maxWidth + maxWallExtra * 2);
  const groundGeo = new THREE.PlaneGeometry(bounds.width + 120, bounds.depth + 120, 1, 1);
  const groundTex = grassTexture();
  // Tuiles ~3m : `PlaneGeometry` a des UV 0-1 par défaut, donc c'est bien `texture.repeat` (pas
  // les UV de la géométrie) qui règle l'échelle ici, contrairement au ruban de piste.
  groundTex.repeat.set((bounds.width + 120) / 3, (bounds.depth + 120) / 3);
  const groundMesh = new THREE.Mesh(groundGeo, mat(theme.ground, { map: groundTex }));
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.set(bounds.centerX, -0.3, bounds.centerZ);
  groundMesh.receiveShadow = true;
  scene.add(groundMesh);

  // --- Bande de transition piste -> herbe (terre/gravier), juste au-delà des bordures : évite
  // la coupure brutale "route/herbe" (voir CLAUDE.md, section Karting / Vitesse et décor). ---
  group.add(buildShoulders(samples, up, widths));

  // --- Barrières (InstancedMesh des deux côtés, absentes là où un tunnel les remplace) ---
  const barrierGeo = new THREE.BoxGeometry(0.4, 0.7, 2.2);
  const [barrierColorA, barrierColorB] = theme.barrierColors || [0xff5252, 0xf5f5f5];
  const barrierMat = mat(barrierColorA, { map: metalPanelTexture() });
  const barrierStep = 2;
  const barrierSlots = [];
  for (let i = 0; i < SAMPLE_COUNT; i += barrierStep) {
    if (tunnelIndexSet.has(i) || shortcutIndexSet.has(i)) continue;
    barrierSlots.push(i);
  }
  const barrierMesh = new THREE.InstancedMesh(barrierGeo, barrierMat, barrierSlots.length * 2);
  barrierMesh.castShadow = true;
  barrierMesh.receiveShadow = true;
  let bi = 0;
  barrierSlots.forEach((i, slotIdx) => {
    const s = samples[i];
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    const angle = Math.atan2(s.tangent.x, s.tangent.z);
    for (const sign of [1, -1]) {
      const pos = s.point.clone().addScaledVector(side, sign * (widths[i] / 2 + 0.6));
      dummy.position.set(pos.x, pos.y + 0.35, pos.z);
      dummy.rotation.set(0, angle, 0);
      dummy.updateMatrix();
      barrierMesh.setMatrixAt(bi, dummy.matrix);
      barrierMesh.setColorAt(bi, new THREE.Color(slotIdx % 2 === 0 ? barrierColorA : barrierColorB));
      bi++;
    }
  });
  barrierMesh.count = bi;
  barrierMesh.instanceMatrix.needsUpdate = true;
  if (barrierMesh.instanceColor) barrierMesh.instanceColor.needsUpdate = true;
  group.add(barrierMesh);

  // --- Bordures colorées (kerbs) sur les deux bords de piste ---
  group.add(buildCurbs(samples, up, widths, theme.barrierColors));

  // --- Ligne de départ / arrivée (arche + damier au sol) --- largeur LOCALE au départ (widths[0])
  // : l'arche doit correspondre exactement à la route telle qu'elle est à cet endroit précis.
  const startSample = samples[0];
  group.add(buildStartArch(startSample, up, widths[0]));

  // --- Décor thématique (urbain / montagne / nocturne) --- `maxWidth` (pas la largeur de base) :
  // le décor ne doit jamais empiéter sur le point le PLUS large du circuit, voir plus haut.
  buildCircuitDecor(scene, group, { samples, up, length, trackWidth: maxWidth, theme, startSample, tunnelIndexSet: decorTunnelExclude, shortcutIndexSet: decorShortcutExclude, bounds });

  // --- Signalétique / piles de pneus, placées automatiquement aux virages détectés (delta
  // d'angle de tangente entre échantillons voisins) plutôt qu'à la main par circuit ---
  const sharpTurns = detectSharpTurns(samples, length);
  sharpTurns.forEach((i) => {
    if (tunnelIndexSet.has(i)) return;
    // `decorShortcutExclude` (voir "Audit collisions/placements décor", plus haut) plutôt qu'un
    // simple décalage par `wallExtra[i]` (essayé puis abandonné) : un virage détecté À
    // L'INTÉRIEUR d'un raccourci fait partie de la boucle de la presqu'île, pas du tracé qu'un
    // kart empruntant le raccourci négocie réellement — et décaler l'objet de `wallExtra[i]`
    // (jusqu'à ~30-40m) le faisait parfois atterrir près d'un AUTRE brin de la même presqu'île
    // (le "cou" resserré qui rend la coupe possible rapproche par construction deux portions
    // éloignées du tracé) au lieu de simplement s'éloigner du corridor — un déplacement plus
    // grand n'est pas toujours plus sûr sur une presqu'île. Ne rien placer y reste plus simple et
    // plus sûr : ce virage n'a de toute façon pas besoin d'être signalé pour un kart qui coupe.
    if (decorShortcutExclude.has(i)) return;
    const s = samples[i];
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    const angle = Math.atan2(s.tangent.x, s.tangent.z);
    const halfW = widths[i] / 2;
    const signPos = s.point.clone().addScaledVector(side, halfW + 1.8);
    addSign(scene, signPos.x, signPos.y, signPos.z, angle + Math.PI / 2, 0xffd400);
    const barrelPos = s.point.clone().addScaledVector(side, -(halfW + 1.5));
    addBarrel(scene, barrelPos.x, barrelPos.y, barrelPos.z, 0.9);
    const tirePos = s.point.clone().addScaledVector(side, halfW + 1.2);
    addTireStack(scene, tirePos.x, tirePos.y, tirePos.z, 3);
  });

  // --- Checkpoints (invisibles, ordonnés) : `trackDef.checkpointFractions` (fractions 0..1
  // explicites, authorées à la main) prend le pas sur l'auto-espacement quand fourni — c'est ce
  // qui permet de garantir qu'aucun checkpoint ne tombe à l'intérieur d'une plage de raccourci
  // (voir plus haut) tout en gardant l'auto-espacement d'origine par défaut pour un circuit qui
  // n'en a pas besoin (comportement inchangé si absent).
  let checkpoints;
  if (trackDef.checkpointFractions) {
    checkpoints = trackDef.checkpointFractions.map((f, k) => {
      const i = Math.round(f * SAMPLE_COUNT) % SAMPLE_COUNT;
      const s = samples[i];
      return { id: k, distance: s.distance, point: s.point.clone(), sampleIndex: i };
    });
  } else {
    const checkpointCount = Math.max(MIN_CHECKPOINTS, Math.round(length / CHECKPOINT_SPACING_METERS));
    checkpoints = [];
    for (let k = 0; k < checkpointCount; k++) {
      const f = (k + 1) / (checkpointCount + 1);
      const i = Math.round(f * SAMPLE_COUNT) % SAMPLE_COUNT;
      const s = samples[i];
      checkpoints.push({ id: k, distance: s.distance, point: s.point.clone(), sampleIndex: i });
    }
  }

  // --- Pads de power-up (répartis sur le tracé, auto-espacés) ---
  const padCount = Math.max(MIN_POWERUP_PADS, Math.round(length / POWERUP_SPACING_METERS));
  const powerUpPads = [];
  for (let k = 0; k < padCount; k++) {
    const f = (k + 0.5) / padCount;
    const i = Math.round(f * SAMPLE_COUNT) % SAMPLE_COUNT;
    const s = samples[i];
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    const offset = i % 2 === 0 ? 2 : -2;
    const pos = s.point.clone().addScaledVector(side, offset).setY(s.point.y + 0.6);
    powerUpPads.push({ position: pos, active: true, cooldown: 0, mesh: null });
  }

  // --- Boost pads (voir CLAUDE.md point 6) : entièrement authorés par circuit
  // (`trackDef.boostPads`), PAS auto-générés comme les pads de power-up ci-dessus — un boost
  // pad doit être placé avec une intention de level design précise (avant un saut, en ligne
  // droite de dépassement...), un auto-espacement générique n'aurait aucun sens ici. `[]` si
  // absent. Visuel : chevron peint au sol, voir buildBoostPadMesh plus bas.
  const boostPads = (trackDef.boostPads || []).map((def) => {
    const i = Math.round(def.fraction * SAMPLE_COUNT) % SAMPLE_COUNT;
    const s = samples[i];
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    const pos = s.point.clone().addScaledVector(side, def.offset ?? 0).setY(s.point.y + 0.04);
    const angle = Math.atan2(s.tangent.x, s.tangent.z);
    const pad = { position: pos, radius: def.radius ?? DEFAULT_BOOST_PAD_RADIUS, cooldown: 0 };
    group.add(buildBoostPadMesh(pos, angle));
    return pad;
  });

  // --- Tremplins (voir CLAUDE.md point 1) : idem, entièrement authorés (`trackDef.ramps`).
  // Le lancement lui-même (Kart.rampLaunch()) est déclenché par KartingMode selon `position`/
  // `radius`, la géométrie ici n'est qu'un wedge visuel incliné dans le sens du tracé.
  const ramps = (trackDef.ramps || []).map((def) => {
    const i = Math.round(def.fraction * SAMPLE_COUNT) % SAMPLE_COUNT;
    const s = samples[i];
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    const pos = s.point.clone().addScaledVector(side, def.offset ?? 0);
    const angle = Math.atan2(s.tangent.x, s.tangent.z);
    group.add(buildRampMesh(pos, angle, widths[i]));
    // Panneau d'annonce quelques échantillons AVANT le pied de la rampe (voir CLAUDE.md
    // "TREMPLIN VISIBLE" — le joueur doit comprendre "je peux sauter ici" avant d'y être, pas en
    // le découvrant dessus) — même patron que la signalétique auto-placée aux virages serrés
    // (`detectSharpTurns` plus bas), couleur distincte (orange) pour se différencier des panneaux
    // de virage (jaune).
    const approachIdx = ((i - 6) % SAMPLE_COUNT + SAMPLE_COUNT) % SAMPLE_COUNT;
    const sApproach = samples[approachIdx];
    const sideApproach = new THREE.Vector3().crossVectors(up, sApproach.tangent).normalize();
    const angleApproach = Math.atan2(sApproach.tangent.x, sApproach.tangent.z);
    const signPos = sApproach.point.clone().addScaledVector(sideApproach, widths[approachIdx] / 2 + 1.8);
    addSign(scene, signPos.x, signPos.y, signPos.z, angleApproach + Math.PI / 2, 0xff9a1a);
    return { position: pos, radius: def.radius ?? DEFAULT_RAMP_RADIUS };
  });

  // --- Grille de départ (8 positions décalées derrière la ligne, 2 par rangée) ---
  const startPositions = [];
  const behind = startSample.tangent.clone().multiplyScalar(-1);
  const side0 = new THREE.Vector3().crossVectors(up, startSample.tangent).normalize();
  for (let row = 0; row < 8; row++) {
    const lateral = row % 2 === 0 ? 1.6 : -1.6;
    const back = 3 + Math.floor(row / 2) * 4;
    const pos = startSample.point
      .clone()
      .addScaledVector(behind, back)
      .addScaledVector(side0, lateral);
    pos.y = startSample.point.y + 0.3;
    startPositions.push({ position: pos, yaw: Math.atan2(startSample.tangent.x, startSample.tangent.z) });
  }

  return {
    id: trackDef.id,
    name: trackDef.name,
    group,
    curve,
    length,
    width: trackWidth, // largeur DE BASE (scalaire) — gardé pour tout usage qui n'a besoin que d'un ordre de grandeur
    widths, // Float32Array(SAMPLE_COUNT), largeur RÉELLE par échantillon (voir computeWidthProfile) — source
    // de vérité pour le hors-piste/la collision de bordure, lue par Kart.js via `widths[sampleIndex]`
    samples,
    checkpoints,
    powerUpPads,
    boostPads,
    ramps,
    wallExtra, // Float32Array(SAMPLE_COUNT), 0 partout sauf sur une plage de raccourci — voir Kart.js
    shortcuts: shortcutInfo, // [{fromDistance, toDistance, toPoint}] — voir AIController.js, "IA ET RACCOURCIS"
    startPositions,
    startSample,
  };
}

// Chevron peint au sol (2 boîtes fines en "V" ouvert vers l'avant, façon flèche de boost
// arcade classique) + une bande émissive orange sous la piste — comptes faibles par circuit
// (quelques-uns), meshes individuels plutôt qu'InstancedMesh (voir CircuitStructures.js,
// "InstancedMesh réservé aux éléments répétés en grand nombre").
function buildBoostPadMesh(position, angle) {
  const g = new THREE.Group();
  const padMat = mat(0xff9a1a, { emissive: 0xff7a00, emissiveIntensity: 0.7, roughness: 0.6 });
  const stripe = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 3.4), padMat);
  stripe.rotation.x = -Math.PI / 2;
  stripe.position.set(0, 0.01, 0);
  g.add(stripe);
  const chevronMat = mat(0xfff2c4, { emissive: 0xfff2c4, emissiveIntensity: 0.9 });
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.05, 1.6), chevronMat);
    arm.position.set(side * 0.5, 0.03, 0);
    arm.rotation.y = side * 0.5;
    g.add(arm);
  }
  g.position.copy(position);
  g.rotation.y = angle;
  return g;
}

// Tremplin : wedge (prisme triangulaire) incliné dans le sens du tracé, texture métallique +
// rayures d'avertissement (réutilise metalPanelTexture déjà chargée pour les barrières, voir
// en-tête de fichier) pour rester lisible comme un élément de circuit plutôt qu'un décor inerte.
// Tremplin repensé pour rester lisible sur les pistes bien plus larges qu'avant (voir CLAUDE.md
// "TREMPLIN VISIBLE") : capturé en approche réelle (voir skill testing) AVANT ce correctif, sa
// géométrie existait et fonctionnait déjà correctement (pas un bug de rendu, contrairement au
// toit de tunnel) mais restait un petit wedge gris (même teinte que l'asphalte) totalement écrasé
// par l'échelle de la route élargie — un détail perdu, pas un signal "je peux sauter ici". Plus
// large/haut, chevrons d'avertissement montant sur toute la pente (pas juste au pied), lisse et
// embouts lumineux au décollage (`MeshBasicMaterial`, toujours visibles quel que soit l'éclairage
// — même principe que les bandes-guide de tunnel).
function buildRampMesh(position, angle, trackWidth) {
  const g = new THREE.Group();
  const width = Math.min(trackWidth * 0.85, 10);
  const rampLength = 6.5;
  const rampHeight = 2.4;

  const geo = new THREE.BufferGeometry();
  // Prisme : 2 triangles (faces latérales) + 1 rectangle incliné (rampe) + 1 rectangle vertical
  // (dos) + 1 rectangle au sol (base) — repère local : X = largeur, Z = longueur (0 = bas de
  // rampe/entrée, +rampLength = sommet), Y = hauteur.
  const hw = width / 2;
  const positions = new Float32Array([
    // Rampe (face inclinée), 2 triangles
    -hw, 0, 0, hw, 0, 0, hw, rampHeight, rampLength,
    -hw, 0, 0, hw, rampHeight, rampLength, -hw, rampHeight, rampLength,
    // Dos (vertical, au sommet)
    -hw, 0, rampLength, hw, 0, rampLength, hw, rampHeight, rampLength,
    -hw, 0, rampLength, hw, rampHeight, rampLength, -hw, rampHeight, rampLength,
    // Côté gauche
    -hw, 0, 0, -hw, rampHeight, rampLength, -hw, 0, rampLength,
    // Côté droit
    hw, 0, 0, hw, 0, rampLength, hw, rampHeight, rampLength,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  const rampMat = mat(0x8a8a92, { map: metalPanelTexture(), roughness: 0.7, metalness: 0.3 });
  const wedge = new THREE.Mesh(geo, rampMat);
  wedge.castShadow = true;
  wedge.receiveShadow = true;
  g.add(wedge);

  // Chevrons montant sur TOUTE la pente (pas juste un décalque au pied) : bandes jaune/noir en
  // léger relief, posées à plat sur la face inclinée (repère local, même paramétrisation que le
  // wedge lui-même — voir la normale de pente calculée juste en dessous, pas une rotation
  // devinée). `slopeAngle` : angle entre la normale de la pente et la verticale, dérivé du même
  // triangle que le wedge (cross((1,0,0), (0,rampHeight,rampLength)) donne la normale sortante
  // (0, rampLength, -rampHeight) — d'où la rotation -atan2(rampHeight, rampLength) autour de X
  // pour aligner l'axe d'épaisseur d'une boîte sur cette normale).
  const slopeAngle = Math.atan2(rampHeight, rampLength);
  const barCount = 4;
  const barMatYellow = mat(0xffd400, { emissive: 0xffd400, emissiveIntensity: 0.5 });
  const barMatBlack = mat(0x161616, { roughness: 1 });
  for (let i = 0; i < barCount; i++) {
    const t = (i + 0.5) / barCount;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(width * 0.9, 0.08, 0.4), i % 2 === 0 ? barMatYellow : barMatBlack);
    bar.rotation.x = -slopeAngle;
    bar.position.set(0, t * rampHeight + 0.05, t * rampLength);
    bar.castShadow = true;
    g.add(bar);
  }

  // Lisse lumineuse au bord de décollage — marque nettement OÙ finit la rampe, toujours visible
  // (MeshBasicMaterial, ignore l'éclairage de scène) même si le kart arrive à contre-jour.
  const edgeMat = new THREE.MeshBasicMaterial({ color: 0xff9a1a });
  const edge = new THREE.Mesh(new THREE.BoxGeometry(width, 0.12, 0.3), edgeMat);
  edge.position.set(0, rampHeight + 0.06, rampLength);
  g.add(edge);

  // Rambardes latérales : silhouette repérable de loin (même hors du champ de vision immédiat de
  // la route) + cadrent visuellement le point de décollage, comme un vrai tremplin arcade plutôt
  // qu'une simple bosse.
  const railMat = mat(0x2b2b33, { roughness: 0.6 });
  const capMat = new THREE.MeshBasicMaterial({ color: 0xff9a1a });
  const poleHeight = rampHeight + 1.4;
  for (const sign of [-1, 1]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, poleHeight, 6), railMat);
    pole.position.set(sign * hw, poleHeight / 2, rampLength);
    pole.castShadow = true;
    g.add(pole);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 5), capMat);
    cap.position.set(sign * hw, poleHeight, rampLength);
    g.add(cap);
  }

  // Rayures d'avertissement au pied de la rampe (bande jaune/noire, lisible de loin) — inchangé.
  const stripeMat = mat(0xffd400, { emissive: 0x332900 });
  const stripe = new THREE.Mesh(new THREE.PlaneGeometry(width, 0.6), stripeMat);
  stripe.rotation.x = -Math.PI / 2;
  stripe.position.set(0, 0.02, -0.5);
  g.add(stripe);

  // `angle` seul (pas +PI) : le repère local a Z+ = sens de la montée (voir positions ci-dessus,
  // hauteur 0 en Z=0 -> rampHeight en Z=rampLength), et une rotation.y de `angle` aligne
  // précisément l'axe local +Z sur la tangente AVANT du tracé (même convention que `forward =
  // (sin(yaw), 0, cos(yaw))` partout ailleurs dans le projet, voir Kart.js) — donc un kart qui
  // avance dans le sens du circuit monte bien la rampe, il ne fonce pas dans son dos vertical.
  g.position.copy(position);
  g.rotation.y = angle;
  return g;
}

// Boîte englobante réelle du tracé (centre + étendue), utilisée pour dimensionner/centrer le sol.
function getTrackBounds(samples, trackWidth) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const margin = trackWidth / 2 + 20;
  for (const s of samples) {
    minX = Math.min(minX, s.point.x - margin);
    maxX = Math.max(maxX, s.point.x + margin);
    minZ = Math.min(minZ, s.point.z - margin);
    maxZ = Math.max(maxZ, s.point.z + margin);
  }
  return { centerX: (minX + maxX) / 2, centerZ: (minZ + maxZ) / 2, width: maxX - minX, depth: maxZ - minZ };
}

// Détecte les virages serrés par delta d'angle de tangente sur une petite fenêtre (±4
// échantillons), garde les meilleurs candidats en imposant une séparation minimale (par
// distance le long du tracé, avec repli couture 0/1) — remplace les listes de fractions
// authorées à la main par circuit (voir CLAUDE.md).
function detectSharpTurns(samples, length, { angleThreshold = 0.32, minSeparation = 18, maxCount = 8 } = {}) {
  const n = samples.length;
  const angleOf = (s) => Math.atan2(s.tangent.x, s.tangent.z);
  const scored = samples.map((s, i) => {
    const prev = samples[(i - 4 + n) % n];
    const next = samples[(i + 4) % n];
    let delta = angleOf(next) - angleOf(prev);
    delta = ((delta + Math.PI) % (Math.PI * 2)) - Math.PI;
    return { i, score: Math.abs(delta) };
  });
  const candidates = scored.filter((c) => c.score > angleThreshold).sort((a, b) => b.score - a.score);
  const chosen = [];
  for (const c of candidates) {
    if (chosen.length >= maxCount) break;
    const d = samples[c.i].distance;
    const tooClose = chosen.some((ci) => {
      const dd = Math.abs(samples[ci].distance - d);
      return Math.min(dd, length - dd) < minSeparation;
    });
    if (!tooClose) chosen.push(c.i);
  }
  return chosen.sort((a, b) => a - b);
}

// Bande de terre/gravier entre le bord de piste (juste au-delà des kerbs) et l'herbe — même
// technique de ruban triangulé que la piste elle-même, mais un ruban PAR CÔTÉ (chacun va de
// `halfIn` à `halfOut` dans la même direction latérale, pas de part et d'autre de l'axe comme
// pour la piste) : `DoubleSide` évite d'avoir à dériver l'ordre de triangulation correct pour
// les deux côtés séparément — un strict "face visible du dessus uniquement" ne vaudrait pas le
// risque pour une bande purement décorative.
function buildShoulders(samples, up, widths) {
  const group = new THREE.Group();
  group.name = 'shoulders';
  const shoulderMat = mat(0x6b4f34, { map: dirtTexture(), side: THREE.DoubleSide });
  for (const sign of [1, -1]) {
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];
    for (let i = 0; i <= samples.length; i++) {
      const s = samples[i % samples.length];
      const halfIn = widths[i % samples.length] / 2 + 0.5;
      const halfOut = widths[i % samples.length] / 2 + 3.5;
      const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
      const inner = s.point.clone().addScaledVector(side, sign * halfIn);
      const outer = s.point.clone().addScaledVector(side, sign * halfOut);
      positions.push(inner.x, inner.y + 0.015, inner.z, outer.x, outer.y + 0.015, outer.z);
      normals.push(0, 1, 0, 0, 1, 0);
      const v = s.distance / 3; // tuiles ~3m, cohérent avec la largeur de la bande
      uvs.push(0, v, 1, v);
      if (i < samples.length) {
        const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
        indices.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    const mesh = new THREE.Mesh(geo, shoulderMat);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

function buildCurbs(samples, up, widths, barrierColors) {
  const [colorA, colorB] = barrierColors || [0xff5252, 0xf5f5f5];
  const group = new THREE.Group();
  group.name = 'curbs';
  const geo = new THREE.BoxGeometry(0.6, 0.12, 1.9);
  const mesh = new THREE.InstancedMesh(geo, mat(0xffffff, { emissive: 0x222222 }), samples.length * 2);
  mesh.receiveShadow = true;
  const dummy = new THREE.Object3D();
  let i2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    const angle = Math.atan2(s.tangent.x, s.tangent.z);
    for (const sign of [1, -1]) {
      const pos = s.point.clone().addScaledVector(side, sign * (widths[i] / 2 + 0.25));
      dummy.position.set(pos.x, pos.y + 0.06, pos.z);
      dummy.rotation.set(0, angle, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i2, dummy.matrix);
      mesh.setColorAt(i2, new THREE.Color(i % 2 === 0 ? colorA : colorB));
      i2++;
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  group.add(mesh);
  return group;
}

function buildStartArch(startSample, up, trackWidth) {
  const g = new THREE.Group();
  const side = new THREE.Vector3().crossVectors(up, startSample.tangent).normalize();
  const poleMat = mat(0xf5f5f5);
  const bannerMat = mat(0xffd400, { emissive: 0x332900 });

  for (const sign of [1, -1]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 5, 6), poleMat);
    const pos = startSample.point.clone().addScaledVector(side, sign * (trackWidth / 2 + 0.3));
    pole.position.set(pos.x, pos.y + 2.5, pos.z);
    pole.castShadow = true;
    g.add(pole);
  }

  const banner = new THREE.Mesh(new THREE.BoxGeometry(trackWidth + 1.2, 1, 0.3), bannerMat);
  banner.position.set(startSample.point.x, startSample.point.y + 5, startSample.point.z);
  const angle = Math.atan2(startSample.tangent.x, startSample.tangent.z);
  banner.rotation.y = angle;
  banner.castShadow = true;
  g.add(banner);

  const checkerMat1 = mat(0x1a1a1a);
  const checkerMat2 = mat(0xf5f5f5);
  const tiles = 6;
  for (let i = 0; i < tiles; i++) {
    const t = (i / tiles - 0.5) * trackWidth;
    const tile = new THREE.Mesh(new THREE.PlaneGeometry(trackWidth / tiles, 1.4), i % 2 === 0 ? checkerMat1 : checkerMat2);
    tile.rotation.x = -Math.PI / 2;
    tile.rotation.z = angle;
    const pos = startSample.point.clone().addScaledVector(side, t);
    tile.position.set(pos.x, pos.y + 0.03, pos.z);
    tile.receiveShadow = true;
    g.add(tile);
  }

  return g;
}

// Retourne {distance, sampleIndex, lateralOffset} pour une position donnée : la progression le
// long du circuit (utilisée pour l'IA, le classement et la détection hors-piste). Recherche
// brute sur les échantillons (peu coûteux : ~320 points, largement sous 1ms/appel même
// multiplié par 8 karts x 2 appels/frame — voir CLAUDE.md perf).
// Recherche brute (X/Z pur) sur TOUS les échantillons — comportement d'origine, gardé comme repli
// et pour le tout premier appel (aucun indice de continuité disponible). O(n), n=SAMPLE_COUNT.
function bruteForceNearest(samples, position) {
  let bestDist = Infinity;
  let bestIndex = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const dx = position.x - s.point.x;
    const dz = position.z - s.point.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDist) {
      bestDist = d2;
      bestIndex = i;
    }
  }
  return { bestIndex, bestDist };
}

// Fenêtre de recherche autour d'un indice connu (voir getTrackProgress) : un kart avance d'au
// plus quelques mètres par frame (dt plafonné à 0.05s, voir skill threejs) — largement moins
// qu'un espacement d'échantillon (~6-8m sur les 3 circuits) — donc son prochain échantillon le
// plus proche est presque toujours à 0 ou 1 indice de l'ancien. ±12 est très généreux (couvre
// plusieurs frames perdues d'affilée) tout en restant minuscule face à SAMPLE_COUNT=320.
const HINT_WINDOW_RADIUS = 12;
// (Un seuil de repli par distance — retomber en recherche complète si le résultat fenêtré est
// "trop loin" — a été essayé puis abandonné, voir getTrackProgress : sur un raccourci large, il
// retombait justement quand la continuité fenêtrée est le plus utile, et pouvait accrocher un
// échantillon plus proche en distance brute mais plus TÔT dans la progression — l'IA en déduisait
// qu'elle devait reculer. Le résultat fenêtré est donc toujours retenu tel quel quand un indice
// est fourni ; le filet de sécurité pour un kart réellement égaré vit déjà dans Kart.js,
// STRANDED_DISTANCE/STRANDED_TIME.)

function windowedNearest(samples, position, hintIndex) {
  const n = samples.length;
  let bestDist = Infinity;
  let bestIndex = hintIndex;
  for (let k = -HINT_WINDOW_RADIUS; k <= HINT_WINDOW_RADIUS; k++) {
    const i = ((hintIndex + k) % n + n) % n;
    const s = samples[i];
    const dx = position.x - s.point.x;
    const dz = position.z - s.point.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDist) {
      bestDist = d2;
      bestIndex = i;
    }
  }
  return { bestIndex, bestDist };
}

const _upY = new THREE.Vector3(0, 1, 0);
const _side = new THREE.Vector3();
const _toPos = new THREE.Vector3();

// Retourne {distance, sampleIndex, lateralOffset} pour une position donnée : la progression le
// long du circuit (utilisée pour l'IA, le classement et la détection hors-piste). `hintIndex`
// (optionnel, voir CLAUDE.md "PONTS/SURFACES INCLINÉES") : le `sampleIndex` obtenu à la frame
// PRÉCÉDENTE pour CE kart (`kart.progressSample?.sampleIndex`) — permet une recherche fenêtrée
// (voir windowedNearest) au lieu d'un balayage complet des ~320 échantillons à chaque appel.
//
// Pourquoi c'est plus qu'une optimisation : la recherche brute (X/Z pur, sans mémoire de la
// frame précédente) peut accrocher un échantillon d'une AUTRE section du circuit qui repasse
// proche en X/Z tout en étant à une altitude très différente (pont, route en épingle) — piège
// déjà documenté ("piège potentiel pour un futur tracé", voir docs/architecture.md) mais resté
// théorique jusqu'à ce qu'une vérification headless dédiée le confirme concrètement : sur le
// Circuit Montagne, une position décalée du centre (dérive, virage large — courant en conduite
// réelle, et plus probable encore depuis l'élargissement des pistes) pouvait accrocher un
// échantillon à 32m d'écart d'altitude. Le kart "coulait" alors brutalement vers cette mauvaise
// cible avant de revenir, perçu comme un passage sous la géométrie suivi d'une correction
// brutale — le symptôme rapporté sur les ponts à haute vitesse. La recherche fenêtrée, ancrée sur
// le dernier indice RÉELLEMENT suivi par ce kart, ne peut pas dériver vers une section éloignée
// du tracé même si elle est proche en X/Z : c'est une correction de la cause, pas seulement un
// lissage a posteriori (voir aussi Kart.js, SUSPENSION_LERP/PITCH_LERP — inchangés, le retard de
// lerp seul s'est avéré négligeable une fois la BONNE cible utilisée, voir le diagnostic de cette
// passe). `hintIndex` omis ou `-1` -> comportement identique à avant (recherche complète).
export function getTrackProgress(circuit, position, hintIndex = -1) {
  const samples = circuit.samples;
  // `hintIndex` fourni -> le résultat fenêtré est TOUJOURS retenu, même à grande distance : un
  // raccourci large (`extraWidth`, voir trackDef.shortcuts) peut
  // légitimement mettre un kart à 40-60m du tracé officiel EN PLEIN MILIEU d'une coupe normale,
  // et retomber alors sur une recherche brute (repli initial de ce correctif, abandonné après
  // diagnostic) pouvait accrocher un échantillon PLUS PROCHE par la distance brute mais plus tôt
  // dans la progression (donc "en arrière") — l'IA en déduisait qu'elle devait reculer et
  // s'emmêlait en boucle sur le raccourci du circuit Nocturne. Le filet de sécurité pour un kart
  // RÉELLEMENT égaré existe déjà ailleurs et n'a pas besoin d'être dupliqué ici : Kart.js
  // (STRANDED_DISTANCE/STRANDED_TIME) surveille `lateralDistance` en continu et remet le kart sur
  // la piste après 1.5s soutenues au-delà de 50m — largement au-dessus de tout raccourci authoré,
  // donc jamais déclenché par une coupe légitime. `hintIndex` omis (-1) reste la seule situation
  // où on ne devine pas (premier appel, aucun historique) -> recherche complète.
  const result = hintIndex >= 0 ? windowedNearest(samples, position, hintIndex) : bruteForceNearest(samples, position);
  const { bestIndex, bestDist } = result;
  const s = samples[bestIndex];
  _side.crossVectors(_upY, s.tangent).normalize();
  _toPos.set(position.x - s.point.x, 0, position.z - s.point.z);
  const lateralOffset = _toPos.dot(_side);
  return { distance: s.distance, sampleIndex: bestIndex, lateralOffset, lateralDistance: Math.sqrt(bestDist) };
}
