import * as THREE from 'three';
import { buildCircuitDecor } from './CircuitDecor.js';
import { buildTunnel, buildBridgePylons } from './CircuitStructures.js';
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

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 1, metalness: 0, ...opts });
}

export function buildCircuit(scene, trackDef) {
  const group = new THREE.Group();
  group.name = `circuit-${trackDef.id}`;
  scene.add(group);

  const theme = trackDef.theme;
  const trackWidth = trackDef.trackWidth;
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

  // --- Géométrie de la piste (ruban triangulé, un seul mesh -> 1 draw call) ---
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  // Étendue U réglée pour des tuiles d'asphalte à peu près carrées (voir RetroTextures.js —
  // la texture est tuilée par les UV du ruban lui-même, pas par `texture.repeat`).
  const uWidth = Math.max(1, trackWidth / 6);
  for (let i = 0; i <= SAMPLE_COUNT; i++) {
    const s = samples[i % SAMPLE_COUNT];
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    const left = s.point.clone().addScaledVector(side, trackWidth / 2);
    const right = s.point.clone().addScaledVector(side, -trackWidth / 2);
    positions.push(left.x, left.y + 0.02, left.z, right.x, right.y + 0.02, right.z);
    normals.push(0, 1, 0, 0, 1, 0);
    const v = (i / SAMPLE_COUNT) * length * 0.2;
    uvs.push(0, v, uWidth, v);
    if (i < SAMPLE_COUNT) {
      const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
      indices.push(a, c, b, b, c, d);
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
    const idx = buildTunnel(group, samples, up, {
      fromFraction: t.from,
      toFraction: t.to,
      trackWidth,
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

  // --- Bas-côtés (centrés/dimensionnés sur l'étendue réelle du tracé) ---
  const bounds = getTrackBounds(samples, trackWidth);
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
  group.add(buildShoulders(samples, up, trackWidth));

  // --- Barrières (InstancedMesh des deux côtés, absentes là où un tunnel les remplace) ---
  const barrierGeo = new THREE.BoxGeometry(0.4, 0.7, 2.2);
  const [barrierColorA, barrierColorB] = theme.barrierColors || [0xff5252, 0xf5f5f5];
  const barrierMat = mat(barrierColorA, { map: metalPanelTexture() });
  const barrierStep = 2;
  const barrierSlots = [];
  for (let i = 0; i < SAMPLE_COUNT; i += barrierStep) {
    if (tunnelIndexSet.has(i)) continue;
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
      const pos = s.point.clone().addScaledVector(side, sign * (trackWidth / 2 + 0.6));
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
  group.add(buildCurbs(samples, up, trackWidth, theme.barrierColors));

  // --- Ligne de départ / arrivée (arche + damier au sol) ---
  const startSample = samples[0];
  group.add(buildStartArch(startSample, up, trackWidth));

  // --- Décor thématique (urbain / montagne / nocturne) ---
  buildCircuitDecor(scene, group, { samples, up, length, trackWidth, theme, startSample, tunnelIndexSet, bounds });

  // --- Signalétique / piles de pneus, placées automatiquement aux virages détectés (delta
  // d'angle de tangente entre échantillons voisins) plutôt qu'à la main par circuit ---
  const sharpTurns = detectSharpTurns(samples, length);
  sharpTurns.forEach((i) => {
    if (tunnelIndexSet.has(i)) return;
    const s = samples[i];
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    const angle = Math.atan2(s.tangent.x, s.tangent.z);
    const signPos = s.point.clone().addScaledVector(side, trackWidth / 2 + 1.8);
    addSign(scene, signPos.x, signPos.y, signPos.z, angle + Math.PI / 2, 0xffd400);
    const barrelPos = s.point.clone().addScaledVector(side, -(trackWidth / 2 + 1.5));
    addBarrel(scene, barrelPos.x, barrelPos.y, barrelPos.z, 0.9);
    const tirePos = s.point.clone().addScaledVector(side, trackWidth / 2 + 1.2);
    addTireStack(scene, tirePos.x, tirePos.y, tirePos.z, 3);
  });

  // --- Checkpoints (invisibles, ordonnés, auto-espacés) ---
  const checkpointCount = Math.max(MIN_CHECKPOINTS, Math.round(length / CHECKPOINT_SPACING_METERS));
  const checkpoints = [];
  for (let k = 0; k < checkpointCount; k++) {
    const f = (k + 1) / (checkpointCount + 1);
    const i = Math.round(f * SAMPLE_COUNT) % SAMPLE_COUNT;
    const s = samples[i];
    checkpoints.push({ id: k, distance: s.distance, point: s.point.clone(), sampleIndex: i });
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
    width: trackWidth,
    samples,
    checkpoints,
    powerUpPads,
    startPositions,
    startSample,
  };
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
function buildShoulders(samples, up, trackWidth) {
  const halfIn = trackWidth / 2 + 0.5;
  const halfOut = trackWidth / 2 + 3.5;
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

function buildCurbs(samples, up, trackWidth, barrierColors) {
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
      const pos = s.point.clone().addScaledVector(side, sign * (trackWidth / 2 + 0.25));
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
