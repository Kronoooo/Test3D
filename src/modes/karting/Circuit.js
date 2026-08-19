import * as THREE from 'three';
import { scatterGrass, scatterFlowers, addSign, addBarrel, addTireStack } from '../../game/Vegetation.js';

// Construit le circuit de karting : piste (ruban suivant une courbe fermée), bas-côtés,
// barrières, décor low-poly, ligne de départ/arrivée, checkpoints ordonnés et pads de
// power-up. Tout est généré par code (pas d'assets externes) et optimisé pour peu de
// draw calls (géométrie fusionnée pour la piste, InstancedMesh pour les éléments répétés).

const TRACK_WIDTH = 10;
const SAMPLE_COUNT = 320; // points le long de la courbe, espacés uniformément en longueur d'arc
// 12 checkpoints répartis sur tout le tracé (hors ligne de départ, fraction 0) : assez
// rapprochés pour qu'aucun raccourci significatif ne soit possible entre deux d'entre eux,
// et alignés approximativement sur les transitions de section (voir CONTROL_POINTS).
const CHECKPOINT_FRACTIONS = [0.09, 0.17, 0.24, 0.31, 0.38, 0.46, 0.53, 0.6, 0.68, 0.76, 0.84, 0.92];

// Points de contrôle du tracé (x, y, z) — grand circuit en boucle fermée (~560m, plus de
// 2x l'ancien tracé) avec des sections clairement distinctes, pensé pour donner une vraie
// sensation de tour de circuit plutôt qu'une petite boucle artificielle :
//
//   DÉPART -> LIGNE DROITE -> VIRAGES -> SECTION TECHNIQUE -> MONTÉE -> DESCENTE
//   -> GRANDE LIGNE DROITE -> DERNIERS VIRAGES -> ARRIVÉE (= DÉPART)
//
// Forme d'ensemble : un grand "stade" allongé (deux longues lignes droites reliées par
// deux complexes de virages) plutôt qu'une boucle libre, pour garantir par construction
// qu'aucune section ne repasse près d'une autre (vérifié explicitement par simulation
// headless : distance mini de 27m entre sections non adjacentes, largement > largeur de
// piste + décor ; voir docs/architecture.md). Choisis à la main puis validés par
// simulation (longueur, absence d'auto-intersection, rayon de virage franchissable, tour
// IA complet) — ne pas resserrer un virage sans revalider par la même méthode.
const CONTROL_POINTS = [
  [0, 0, 0], // DÉPART / ARRIVÉE — cap initial vers -Z
  [2, 0, -20],
  [-2, 0, -42],
  [3, 0, -64], // --- fin LIGNE DROITE (~64m) ---
  [14, 0.4, -84], // --- VIRAGES : complexe de virages rapides enchaînés ---
  [40, 1.2, -98],
  [68, 1.8, -96],
  [86, 2.4, -80], // --- SECTION TECHNIQUE : chicane serrée ---
  [80, 3.0, -60],
  [96, 3.6, -44],
  [112, 4.2, -46],
  [128, 10, -50], // --- MONTÉE : grimpée jusqu'au sommet du circuit ---
  [140, 20, -46],
  [148, 14, -34], // --- DESCENTE : retour au niveau de la piste ---
  [150, 4, -16],
  [150, 1, 10], // --- GRANDE LIGNE DROITE : long retour à pleine vitesse (~90m) ---
  [149, 0.4, 34],
  [147, 0, 56],
  [134, 0, 72], // --- DERNIERS VIRAGES : enchaînement final avant l'arrivée ---
  [110, 0.3, 78],
  [86, 0.2, 68],
  [48, 0, 40],
  [18, 0, 14],
];

// Bornes approximatives (fraction de la longueur totale) de chaque section nommée,
// mesurées par simulation sur les points de contrôle ci-dessus — utilisées pour varier le
// décor par zone (buildDecor) et pour le placement de la signalisation, afin que chaque
// section ait une identité visuelle propre (voir CLAUDE.md, section Karting).
const SECTIONS = {
  ligneDroite: [0, 0.14],
  virages: [0.14, 0.28],
  technique: [0.28, 0.42],
  montee: [0.42, 0.5],
  descente: [0.5, 0.56],
  grandeLigneDroite: [0.56, 0.68],
  derniersVirages: [0.68, 1],
};

function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 1, metalness: 0, ...opts });
}

export function buildCircuit(scene) {
  const group = new THREE.Group();
  group.name = 'circuit';
  scene.add(group);

  const points = CONTROL_POINTS.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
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

  // --- Géométrie de la piste (ruban triangulé, un seul mesh -> 1 draw call) ---
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  const up = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i <= SAMPLE_COUNT; i++) {
    const s = samples[i % SAMPLE_COUNT];
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    const left = s.point.clone().addScaledVector(side, TRACK_WIDTH / 2);
    const right = s.point.clone().addScaledVector(side, -TRACK_WIDTH / 2);
    positions.push(left.x, left.y + 0.02, left.z, right.x, right.y + 0.02, right.z);
    normals.push(0, 1, 0, 0, 1, 0);
    const v = (i / SAMPLE_COUNT) * length * 0.2;
    uvs.push(0, v, 1, v);
    if (i < SAMPLE_COUNT) {
      const a = i * 2;
      const b = i * 2 + 1;
      const c = i * 2 + 2;
      const d = i * 2 + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const trackGeo = new THREE.BufferGeometry();
  trackGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  trackGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  trackGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  trackGeo.setIndex(indices);
  const trackMat = mat(0x4a4658, { roughness: 0.95 });
  const trackMesh = new THREE.Mesh(trackGeo, trackMat);
  trackMesh.receiveShadow = true;
  trackMesh.name = 'track-surface';
  group.add(trackMesh);

  // Ligne centrale en pointillés, en InstancedMesh (un tracé 2x plus long -> 2x plus de
  // tirets ; les garder en meshes individuels comme avant aurait doublé les draw calls
  // pour rien, voir CLAUDE.md règle perf "réutiliser/instancier").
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

  // --- Bas-côtés herbeux (légèrement plus larges que la piste, sous elle) ---
  // Centré/dimensionné sur l'étendue réelle du tracé (pas symétrique autour de l'origine,
  // voir la forme en "stade" décrite plus haut) plutôt qu'une taille fixe qui laisserait
  // apparaître le vide sous les sections les plus excentrées (montée/grande ligne droite).
  const bounds = getTrackBounds(samples, TRACK_WIDTH);
  const groundGeo = new THREE.PlaneGeometry(bounds.width + 120, bounds.depth + 120, 1, 1);
  const groundMesh = new THREE.Mesh(groundGeo, mat(0x3a9d4f));
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.set(bounds.centerX, -0.3, bounds.centerZ);
  groundMesh.receiveShadow = true;
  scene.add(groundMesh);

  // --- Barrières (InstancedMesh des deux côtés) ---
  const barrierGeo = new THREE.BoxGeometry(0.4, 0.7, 2.2);
  const barrierMat = mat(0xff5252);
  const barrierStep = 2; // un poteau tous les 2 échantillons
  const barrierCount = Math.floor(SAMPLE_COUNT / barrierStep) * 2;
  const barrierMesh = new THREE.InstancedMesh(barrierGeo, barrierMat, barrierCount);
  barrierMesh.castShadow = true;
  barrierMesh.receiveShadow = true;
  let bi = 0;
  for (let i = 0; i < SAMPLE_COUNT; i += barrierStep) {
    const s = samples[i];
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    const angle = Math.atan2(s.tangent.x, s.tangent.z);
    for (const sign of [1, -1]) {
      const pos = s.point.clone().addScaledVector(side, sign * (TRACK_WIDTH / 2 + 0.6));
      dummy.position.set(pos.x, pos.y + 0.35, pos.z);
      dummy.rotation.set(0, angle, 0);
      dummy.updateMatrix();
      barrierMesh.setMatrixAt(bi++, dummy.matrix);
      // couleur alternée rouge/blanc façon rambarde de course
      barrierMesh.setColorAt(bi - 1, new THREE.Color(Math.floor(i / barrierStep) % 2 === 0 ? 0xff5252 : 0xf5f5f5));
    }
  }
  barrierMesh.instanceMatrix.needsUpdate = true;
  if (barrierMesh.instanceColor) barrierMesh.instanceColor.needsUpdate = true;
  group.add(barrierMesh);

  // --- Décor low-poly (arbres/palmiers/rochers), variant par section, en InstancedMesh ---
  const rand = seededRandom(1337);
  const decorGroup = buildDecor(samples, up, rand, length);
  group.add(decorGroup);

  // --- Bordures colorées sur les deux bords de piste (kerbs), pour que la limite de la
  // piste soit lisible d'un coup d'oeil, indépendamment des barrières plus en retrait ---
  group.add(buildCurbs(samples, up));

  // --- Herbe/fleurs le long des bas-côtés (une seule passe d'InstancedMesh) ---
  const roadsideSpots = [];
  for (let i = 0; i < samples.length; i += 4) {
    const s = samples[i];
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    roadsideSpots.push(s.point.clone().addScaledVector(side, TRACK_WIDTH / 2 + 1.4));
    roadsideSpots.push(s.point.clone().addScaledVector(side, -(TRACK_WIDTH / 2 + 1.4)));
  }
  scatterGrass(scene, roadsideSpots, { seed: 42, perSpot: 3, radius: 1.6 });
  scatterFlowers(scene, roadsideSpots.filter((_, i) => i % 3 === 0), { seed: 43, perSpot: 2, radius: 1.2 });

  // --- Panneaux et tonneaux de signalisation : un par transition de section, pour que le
  // joueur comprenne toujours "où il en est" sur un tracé désormais long (voir CLAUDE.md,
  // règle lisibilité karting) ---
  const signageFractions = [SECTIONS.virages[0], SECTIONS.technique[0], SECTIONS.montee[0], SECTIONS.descente[0], SECTIONS.grandeLigneDroite[0], SECTIONS.derniersVirages[0]];
  for (const frac of signageFractions) {
    const i = Math.round(frac * SAMPLE_COUNT) % SAMPLE_COUNT;
    const s = samples[i];
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    const pos = s.point.clone().addScaledVector(side, TRACK_WIDTH / 2 + 1.8);
    const angle = Math.atan2(s.tangent.x, s.tangent.z);
    addSign(scene, pos.x, pos.y, pos.z, angle + Math.PI / 2, 0xffd400);
    const barrelPos = s.point.clone().addScaledVector(side, -(TRACK_WIDTH / 2 + 1.5));
    addBarrel(scene, barrelPos.x, barrelPos.y, barrelPos.z, 0.9);
  }

  // --- Piles de pneus aux virages serrés (chicane, montée, derniers virages) : renforce
  // la lisibilité de la trajectoire dans les portions techniques ---
  for (const frac of [0.27, 0.33, 0.47, 0.72, 0.78]) {
    const i = Math.round(frac * SAMPLE_COUNT) % SAMPLE_COUNT;
    const s = samples[i];
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    const pos = s.point.clone().addScaledVector(side, TRACK_WIDTH / 2 + 1.2);
    addTireStack(scene, pos.x, pos.y, pos.z, 3);
  }

  // --- Ligne de départ / arrivée (arche + damier au sol) ---
  const startSample = samples[0];
  const startArch = buildStartArch(startSample, up);
  group.add(startArch);

  // --- Checkpoints (invisibles, ordonnés) ---
  const checkpoints = CHECKPOINT_FRACTIONS.map((f, idx) => {
    const i = Math.round(f * SAMPLE_COUNT) % SAMPLE_COUNT;
    const s = samples[i];
    return { id: idx, distance: s.distance, point: s.point.clone(), sampleIndex: i };
  });

  // --- Pads de power-up (répartis sur le tracé) ---
  const powerUpFractions = [0.05, 0.13, 0.21, 0.29, 0.37, 0.44, 0.51, 0.58, 0.65, 0.72, 0.8, 0.88, 0.96];
  const powerUpPads = powerUpFractions.map((f) => {
    const i = Math.round(f * SAMPLE_COUNT) % SAMPLE_COUNT;
    const s = samples[i];
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    const offset = i % 2 === 0 ? 2 : -2;
    const pos = s.point.clone().addScaledVector(side, offset).setY(s.point.y + 0.6);
    return { position: pos, active: true, cooldown: 0, mesh: null };
  });

  // --- Grille de départ (4 positions décalées derrière la ligne) ---
  const startPositions = [];
  const behind = startSample.tangent.clone().multiplyScalar(-1);
  const side0 = new THREE.Vector3().crossVectors(up, startSample.tangent).normalize();
  for (let row = 0; row < 4; row++) {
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
    group,
    curve,
    length,
    width: TRACK_WIDTH,
    samples,
    checkpoints,
    powerUpPads,
    startPositions,
    startSample,
  };
}

// Boîte englobante réelle du tracé (centre + étendue), utilisée pour dimensionner/centrer
// le sol herbeux — le circuit n'est pas symétrique autour de l'origine (forme en "stade"
// allongé, voir CONTROL_POINTS), une taille/centre fixes laisseraient apparaître le vide
// sous les sections les plus excentrées (montée, grande ligne droite).
function getTrackBounds(samples, trackWidth) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const margin = trackWidth / 2 + 20; // barrières + décor
  for (const s of samples) {
    minX = Math.min(minX, s.point.x - margin);
    maxX = Math.max(maxX, s.point.x + margin);
    minZ = Math.min(minZ, s.point.z - margin);
    maxZ = Math.max(maxZ, s.point.z + margin);
  }
  return { centerX: (minX + maxX) / 2, centerZ: (minZ + maxZ) / 2, width: maxX - minX, depth: maxZ - minZ };
}

// Distance (en mètres le long du circuit) à dégager de tout décor solide autour de la
// ligne de départ/arrivée : devant (vers le premier virage) et derrière (où la grille de
// départ est positionnée, voir `startPositions`). Sans cette exclusion explicite, le
// placement pseudo-aléatoire du décor pouvait faire apparaître un arbre/rocher
// pratiquement sur la trajectoire de départ (la marge latérale minimale valait
// auparavant exactement la moitié de la largeur de piste, soit une garde nulle). Fixer
// ce cas au niveau du système de génération plutôt que déplacer un arbre au hasard.
const START_CLEARANCE_AHEAD = 20;
const START_CLEARANCE_BEHIND = 14;
// Marge latérale minimale entre le bord de piste et le décor : au-delà des barrières
// (TRACK_WIDTH/2 + 0.6, largeur 0.4 -> face extérieure à TRACK_WIDTH/2 + 0.8), pour que
// rien ne puisse jamais apparaître entre la piste et sa barrière.
const DECOR_MIN_CLEARANCE = 2.4;

// Section (voir SECTIONS) contenant une fraction donnée de la longueur totale.
function sectionAt(fraction) {
  for (const [name, [from, to]] of Object.entries(SECTIONS)) {
    if (fraction >= from && fraction < to) return name;
  }
  return 'derniersVirages';
}

function buildDecor(samples, up, rand, length) {
  const decorGroup = new THREE.Group();
  decorGroup.name = 'decor';

  const trunkMat = mat(0x8a5a2b);
  const leafMat = mat(0x2fae4a);
  const rockMat = mat(0x8a8a92);
  const palmLeafMat = mat(0x3fcf6a);
  // Palette plus minérale/aride pour la montée/descente (identité "montagne") : rochers
  // plus gris-froid, moins de feuillage, pour que cette section se distingue d'un coup
  // d'oeil des zones forestières du reste du tracé (voir CLAUDE.md, lisibilité karting).
  const mountainRockMat = mat(0x76747c);

  const treeSpots = [];
  const rockSpots = [];
  const mountainRockSpots = [];
  for (let i = 0; i < samples.length; i += 3) {
    const s = samples[i];

    // Zone dégagée autour de la ligne de départ/arrivée : `s.distance` proche de 0 = juste
    // devant (vers le premier virage), proche de `length` = juste derrière (où la grille
    // de départ est placée, voir `startPositions`). Aucun arbre/rocher dans ces deux zones.
    if (s.distance < START_CLEARANCE_AHEAD || s.distance > length - START_CLEARANCE_BEHIND) continue;

    const fraction = s.distance / length;
    const section = sectionAt(fraction);
    // Densité du décor par section : dense en forêt (virages/technique/derniers virages),
    // clairsemée sur la grande ligne droite (lisibilité + sensation de vitesse/ouverture),
    // rocailleuse sur la montée/descente.
    const skipChance = section === 'grandeLigneDroite' ? 0.75 : section === 'montee' || section === 'descente' ? 0.5 : 0.45;

    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    for (const sign of [1, -1]) {
      if (rand() < skipChance) continue; // décor épars, pas un mur continu
      const dist = TRACK_WIDTH / 2 + DECOR_MIN_CLEARANCE + rand() * 6;
      const pos = s.point.clone().addScaledVector(side, sign * dist);
      pos.y = s.point.y;
      if (section === 'montee' || section === 'descente') {
        // Zone "montagne" : surtout des rochers, quelques arbres épars.
        if (rand() < 0.7) mountainRockSpots.push(pos);
        else treeSpots.push(pos);
      } else if (rand() < 0.7) {
        treeSpots.push(pos);
      } else {
        rockSpots.push(pos);
      }
    }
  }

  // Arbres = tronc (cylindre) + feuillage (icosahedron), en InstancedMesh séparés
  const trunkGeo = new THREE.CylinderGeometry(0.15, 0.22, 1.6, 5);
  const leafGeo = new THREE.IcosahedronGeometry(1.1, 0);
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpots.length);
  const leafMesh = new THREE.InstancedMesh(leafGeo, Math.random() > 0.5 ? leafMat : palmLeafMat, treeSpots.length);
  trunkMesh.castShadow = true;
  leafMesh.castShadow = true;
  const dummy = new THREE.Object3D();
  treeSpots.forEach((pos, i) => {
    dummy.position.set(pos.x, pos.y + 0.8, pos.z);
    dummy.rotation.y = rand() * Math.PI * 2;
    dummy.scale.setScalar(0.8 + rand() * 0.6);
    dummy.updateMatrix();
    trunkMesh.setMatrixAt(i, dummy.matrix);
    dummy.position.set(pos.x, pos.y + 2.1, pos.z);
    dummy.updateMatrix();
    leafMesh.setMatrixAt(i, dummy.matrix);
  });
  trunkMesh.instanceMatrix.needsUpdate = true;
  leafMesh.instanceMatrix.needsUpdate = true;
  decorGroup.add(trunkMesh, leafMesh);

  // Rochers (bas-côtés "normaux")
  const rockGeo = new THREE.DodecahedronGeometry(0.7, 0);
  const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, rockSpots.length);
  rockMesh.castShadow = true;
  rockMesh.receiveShadow = true;
  rockSpots.forEach((pos, i) => {
    dummy.position.set(pos.x, pos.y + 0.4, pos.z);
    dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
    dummy.scale.setScalar(0.6 + rand() * 0.8);
    dummy.updateMatrix();
    rockMesh.setMatrixAt(i, dummy.matrix);
  });
  rockMesh.instanceMatrix.needsUpdate = true;
  decorGroup.add(rockMesh);

  // Rochers "montagne" (montée/descente) : plus gros en moyenne, matériau plus froid.
  const mountainRockGeo = new THREE.DodecahedronGeometry(1.1, 0);
  const mountainRockMesh = new THREE.InstancedMesh(mountainRockGeo, mountainRockMat, mountainRockSpots.length);
  mountainRockMesh.castShadow = true;
  mountainRockMesh.receiveShadow = true;
  mountainRockSpots.forEach((pos, i) => {
    dummy.position.set(pos.x, pos.y + 0.6, pos.z);
    dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
    dummy.scale.setScalar(0.8 + rand() * 1.4);
    dummy.updateMatrix();
    mountainRockMesh.setMatrixAt(i, dummy.matrix);
  });
  mountainRockMesh.instanceMatrix.needsUpdate = true;
  decorGroup.add(mountainRockMesh);

  return decorGroup;
}

// Bordures ("kerbs") rouge/blanc directement sur les deux bords de la piste : c'est le
// repère visuel le plus direct pour comprendre où s'arrête la piste, indépendamment des
// barrières (placées plus en retrait, hors piste). InstancedMesh -> 1 draw call.
function buildCurbs(samples, up) {
  const group = new THREE.Group();
  group.name = 'curbs';
  const geo = new THREE.BoxGeometry(0.6, 0.12, 1.9);
  const mesh = new THREE.InstancedMesh(geo, mat(0xffffff, { emissive: 0x222222 }), SAMPLE_COUNT * 2);
  mesh.receiveShadow = true;
  const dummy = new THREE.Object3D();
  let i2 = 0;
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const s = samples[i];
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    const angle = Math.atan2(s.tangent.x, s.tangent.z);
    for (const sign of [1, -1]) {
      const pos = s.point.clone().addScaledVector(side, sign * (TRACK_WIDTH / 2 + 0.25));
      dummy.position.set(pos.x, pos.y + 0.06, pos.z);
      dummy.rotation.set(0, angle, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i2, dummy.matrix);
      mesh.setColorAt(i2, new THREE.Color(i % 2 === 0 ? 0xff5252 : 0xffffff));
      i2++;
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  group.add(mesh);
  return group;
}

function buildStartArch(startSample, up) {
  const g = new THREE.Group();
  const side = new THREE.Vector3().crossVectors(up, startSample.tangent).normalize();
  const poleMat = mat(0xf5f5f5);
  const bannerMat = mat(0xffd400, { emissive: 0x332900 });

  for (const sign of [1, -1]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 5, 6), poleMat);
    const pos = startSample.point.clone().addScaledVector(side, sign * (TRACK_WIDTH / 2 + 0.3));
    pole.position.set(pos.x, pos.y + 2.5, pos.z);
    pole.castShadow = true;
    g.add(pole);
  }

  const banner = new THREE.Mesh(new THREE.BoxGeometry(TRACK_WIDTH + 1.2, 1, 0.3), bannerMat);
  banner.position.set(startSample.point.x, startSample.point.y + 5, startSample.point.z);
  const angle = Math.atan2(startSample.tangent.x, startSample.tangent.z);
  banner.rotation.y = angle;
  banner.castShadow = true;
  g.add(banner);

  // damier au sol
  const checkerMat1 = mat(0x1a1a1a);
  const checkerMat2 = mat(0xf5f5f5);
  const tiles = 6;
  for (let i = 0; i < tiles; i++) {
    const t = (i / tiles - 0.5) * TRACK_WIDTH;
    const tile = new THREE.Mesh(new THREE.PlaneGeometry(TRACK_WIDTH / tiles, 1.4), i % 2 === 0 ? checkerMat1 : checkerMat2);
    tile.rotation.x = -Math.PI / 2;
    tile.rotation.z = angle;
    const pos = startSample.point.clone().addScaledVector(side, t);
    tile.position.set(pos.x, pos.y + 0.03, pos.z);
    tile.receiveShadow = true;
    g.add(tile);
  }

  return g;
}

// Retourne {distance, sampleIndex, lateralOffset} pour une position donnée : la
// progression le long du circuit (utilisée pour l'IA, le classement et la détection
// hors-piste). Recherche brute sur les échantillons (peu coûteux : ~320 points, largement
// sous 1ms/appel même multiplié par 4 karts x 2 appels/frame — voir CLAUDE.md perf).
export function getTrackProgress(circuit, position) {
  let bestDist = Infinity;
  let bestIndex = 0;
  for (let i = 0; i < circuit.samples.length; i++) {
    const s = circuit.samples[i];
    const dx = position.x - s.point.x;
    const dz = position.z - s.point.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDist) {
      bestDist = d2;
      bestIndex = i;
    }
  }
  const s = circuit.samples[bestIndex];
  const side = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), s.tangent).normalize();
  const toPos = new THREE.Vector3(position.x - s.point.x, 0, position.z - s.point.z);
  const lateralOffset = toPos.dot(side);
  return { distance: s.distance, sampleIndex: bestIndex, lateralOffset, lateralDistance: Math.sqrt(bestDist) };
}
