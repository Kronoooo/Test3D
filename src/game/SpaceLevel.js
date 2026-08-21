import * as THREE from 'three';
import { Box } from './Collision.js';
import { makeCrystal } from './Level.js';

// Niveau ESPACE — 3e niveau de la campagne (voir CLAUDE.md, "Mode Aventure (campagne)"). Même
// contrat de retour que `buildLevel()`/`buildSewersLevel()` : `AdventureMode.js` le consomme
// génériquement. Reconstruit en un vrai niveau à 7 zones (voir la demande de correction du
// niveau — l'ancienne version, 3 plateformes en ligne droite, se terminait en ~2 secondes) :
// progression INTRODUCTION -> APPRENTISSAGE -> COMBINAISON -> DIFFICULTÉ -> SECTION FINALE,
// mécaniques introduites une par une (jamais toutes en même temps) puis combinées en fin de
// parcours, même philosophie que les Égouts. Nouveauté propre à ce niveau : `gravityZones`
// (contrat générique lu par AdventureMode.js/Player.js, voir plus bas) et hazards `'laser'`/
// `'electric'` (mêmes contrats hazard génériques que les Égouts — `kind` est juste une étiquette
// de couleur/debug, AUCUNE logique dédiée dans le code générique, voir Level.js/AdventureMode.js).

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 1, metalness: 0, ...opts });
}

const MATS = {
  deck: mat(0x3a3f52, { emissive: 0x0a0a1a, emissiveIntensity: 0.15 }),
  deckAlt: mat(0x333850, { emissive: 0x0a0a1a, emissiveIntensity: 0.15 }),
  panel: mat(0x232838),
  checkpoint: mat(0x66ccff, { emissive: 0x2266aa, emissiveIntensity: 0.7 }),
  moving: mat(0xff8fd0),
  falling: mat(0xff7043),
  secret: mat(0xb26bff),
  console: mat(0x2a3040, { emissive: 0x0a1a2a, emissiveIntensity: 0.3 }),
  consoleOn: mat(0x4dff9e, { emissive: 0x1a9a5a, emissiveIntensity: 0.9 }),
  consoleOff: mat(0xffb020, { emissive: 0x8a5c00, emissiveIntensity: 0.6 }),
  gate: mat(0x2a3a55, { emissive: 0x102040, emissiveIntensity: 0.4 }),
  warning: mat(0xffcc00),
};

function addPlatform(scene, platforms, { x, y, z, w, h, d, material, wall = false, name = 'platform' }) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y + h / 2, z);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  const box = new Box(x, y, z, w, h, d);
  const entry = { box, solid: true, wall, mesh };
  platforms.push(entry);
  return entry;
}

function addDecor(scene, geo, material, x, y, z, ry = 0) {
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y, z);
  mesh.rotation.y = ry;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

function addWarningSign(scene, x, y, z, rotationY = 0) {
  const group = new THREE.Group();
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.1, 6), MATS.panel);
  post.position.y = 0.55;
  group.add(post);
  const plank = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.55, 0.06), MATS.warning);
  plank.position.y = 1.05;
  group.add(plank);
  group.position.set(x, y, z);
  group.rotation.y = rotationY;
  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  scene.add(group);
  return group;
}

// Console/interrupteur (équivalent thématique de la vanne des Égouts, même mécanique générique
// `gates`) : un pupitre qui passe de `consoleOff` à `consoleOn` à l'activation.
function addConsole(scene, x, y, z, ry = 0) {
  const group = new THREE.Group();
  const stand = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.9, 0.4), MATS.panel);
  stand.position.y = 0.45;
  group.add(stand);
  const screen = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 0.06), MATS.consoleOff);
  screen.position.set(0, 0.95, 0.19);
  screen.rotation.x = -0.35;
  group.add(screen);
  group.position.set(x, y, z);
  group.rotation.y = ry;
  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  scene.add(group);
  return { group, screen };
}

// Étoiles bas-poly + petites planètes lointaines en fond (voir stub d'origine, densifié).
function scatterStars(scene, count = 140) {
  const geo = new THREE.SphereGeometry(0.15, 4, 4);
  const m = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff }), count);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    dummy.position.set((Math.random() - 0.5) * 220, 4 + Math.random() * 90, 20 - Math.random() * 180);
    dummy.updateMatrix();
    m.setMatrixAt(i, dummy.matrix);
  }
  m.instanceMatrix.needsUpdate = true;
  scene.add(m);

  const planetGeo = new THREE.IcosahedronGeometry(1, 1);
  const planet1 = new THREE.Mesh(planetGeo, mat(0xc97a4b, { emissive: 0x4a2a10, emissiveIntensity: 0.4 }));
  planet1.scale.setScalar(9);
  planet1.position.set(-70, 40, -140);
  scene.add(planet1);
  const planet2 = new THREE.Mesh(planetGeo, mat(0x4b8ac9, { emissive: 0x102a4a, emissiveIntensity: 0.4 }));
  planet2.scale.setScalar(4.5);
  planet2.position.set(60, 25, -60);
  scene.add(planet2);
}

// --- Zone de gravité réduite : cylindre translucide + halo lumineux marquant clairement la
// zone (jamais une mécanique invisible) — voir CLAUDE.md, "Mode Aventure (campagne)". ---
function addGravityZoneVisual(scene, x, y, z, radius, height) {
  const geo = new THREE.CylinderGeometry(radius, radius, height, 16, 1, true);
  const material = mat(0x8fd6ff, { transparent: true, opacity: 0.09, emissive: 0x3a7aa0, emissiveIntensity: 0.3, side: THREE.DoubleSide });
  const cyl = new THREE.Mesh(geo, material);
  cyl.position.set(x, y + height / 2, z);
  scene.add(cyl);
  const light = new THREE.PointLight(0x8fd6ff, 0.8, radius * 2.4);
  light.position.set(x, y + height / 2, z);
  scene.add(light);
  return cyl;
}

function makeGem(scene, x, y, z, rare = false) {
  const geo = new THREE.OctahedronGeometry(rare ? 0.45 : 0.35, 0);
  const material = rare
    ? mat(0xffd400, { emissive: 0xffaa00, emissiveIntensity: 1.0 })
    : mat(0x66ccff, { emissive: 0x3399ff, emissiveIntensity: 0.85 });
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y, z);
  scene.add(mesh);
  return { mesh, position: new THREE.Vector3(x, y, z), radius: 0.6, collected: false, value: rare ? 5 : 1, baseY: y };
}

// Laser horizontal : émetteurs fixes aux deux bouts + faisceau qui s'épaissit/s'illumine
// pendant sa fenêtre active, faible/fin sinon (source TOUJOURS visible, jamais un mur invisible
// qui apparaît sans prévenir) — voir "Mode Aventure (campagne)", lisibilité des hazards.
function addLaser(scene, x, y, z1, z2, period, activeFraction) {
  const length = Math.abs(z2 - z1);
  const midZ = (z1 + z2) / 2;
  const emitterMat = mat(0x552030, { emissive: 0xff2d6a, emissiveIntensity: 0.7 });
  for (const zz of [z1, z2]) {
    const emitter = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.5, 8), emitterMat);
    emitter.rotation.x = Math.PI / 2;
    emitter.position.set(x, y, zz);
    emitter.castShadow = true;
    scene.add(emitter);
  }
  const beamMat = mat(0xff2d6a, { emissive: 0xff2d6a, emissiveIntensity: 0.4, transparent: true, opacity: 0.35 });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, length, 6), beamMat);
  beam.rotation.x = Math.PI / 2;
  beam.position.set(x, y, midZ);
  scene.add(beam);
  const beamLight = new THREE.PointLight(0xff2d6a, 0, 4);
  beamLight.position.set(x, y, midZ);
  scene.add(beamLight);

  const activeStart = period * (1 - activeFraction);
  const windupStart = Math.max(0, activeStart - 0.7);

  return {
    kind: 'laser',
    x,
    y,
    z: midZ,
    // La hitbox couvre toute la longueur du faisceau (approximée par un radius généreux le
    // long de Z n'étant pas possible avec le contrat XZ-circulaire générique) : on modélise
    // plutôt le laser comme PLUSIEURS points le long du faisceau via `radius` = demi-longueur
    // n'est pas praticable non plus (cercle, pas segment) — solution retenue : un `radius` qui
    // couvre la largeur du faisceau perpendiculairement, combiné à `yTolerance` généreux, et le
    // hazard est positionné pile au milieu du segment couloir que le joueur DOIT traverser
    // (le couloir lui-même est étroit, voir les murs `wall:true` autour), donc un joueur qui
    // marche tout droit passe forcément par ce point médian.
    radius: 0.55,
    yTolerance: 1.1,
    isActive(elapsed) {
      return (elapsed % period) >= activeStart;
    },
    windup(elapsed) {
      const t = elapsed % period;
      return t >= windupStart && t < activeStart ? (t - windupStart) / (activeStart - windupStart) : 0;
    },
    update(elapsed) {
      const t = elapsed % period;
      const active = t >= activeStart;
      const w = t >= windupStart && t < activeStart ? (t - windupStart) / (activeStart - windupStart) : 0;
      beam.material.opacity = active ? 0.9 : 0.25 + w * 0.4;
      beam.scale.set(active ? 2.2 : 1 + w, 1, active ? 2.2 : 1 + w);
      beamLight.intensity = active ? 1.4 : w * 0.8;
    },
  };
}

// Patch électrifié : bobine + arcs de particules générés directement ici (visuel permanent, pas
// seulement via le burst générique d'AdventureMode.js) — toujours actif (pas de fenêtre
// temporisée, contrairement au laser/à la vapeur) mais sa zone est petite et clairement délimitée
// au sol.
function addElectricPatch(scene, x, y, z, radius) {
  const ring = new THREE.Mesh(new THREE.RingGeometry(radius * 0.6, radius, 20), mat(0x4de0ff, { emissive: 0x1a7a9a, emissiveIntensity: 0.8, side: THREE.DoubleSide, transparent: true, opacity: 0.6 }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(x, y + 0.02, z);
  scene.add(ring);
  const coil = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.08, 6, 12), mat(0x2a3040, { emissive: 0x4de0ff, emissiveIntensity: 0.6 }));
  coil.rotation.x = Math.PI / 2;
  coil.position.set(x, y + 0.3, z);
  scene.add(coil);
  const arcLight = new THREE.PointLight(0x4de0ff, 1, 4);
  arcLight.position.set(x, y + 0.5, z);
  scene.add(arcLight);
  return {
    kind: 'electric',
    x,
    y: y + 0.4,
    z,
    radius,
    yTolerance: 1.0,
    update(elapsed) {
      // Crépitement irrégulier plutôt qu'un pulse lisse : lecture "électrique" instinctive.
      const flicker = Math.random() < 0.15 ? 0.4 : 1;
      arcLight.intensity = (1.1 + Math.sin(elapsed * 20) * 0.4) * flicker;
      coil.rotation.z += 0.1;
    },
  };
}

export function buildSpaceLevel(scene) {
  const platforms = [];
  const collectibles = [];
  const checkpoints = [];
  const movingPlatforms = [];
  const fallingPlatforms = [];
  const enemySpawns = [];
  const hazards = [];
  const waterfalls = [];
  const moteSpots = [];
  const gates = [];
  const gravityZones = [];

  const group = new THREE.Group();
  group.name = 'level-space';
  scene.add(group);

  scatterStars(scene);

  const voidFloor = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), mat(0x05050a));
  voidFloor.rotation.x = -Math.PI / 2;
  voidFloor.position.y = -20;
  scene.add(voidFloor);

  // ===== ZONE 1 — ENTRÉE DE LA STATION (introduction, z: 0 à -16) =====
  addPlatform(scene, platforms, { x: 0, y: 0, z: 0, w: 8, h: 1, d: 8, material: MATS.deck, name: 'start' });
  addDecor(scene, new THREE.BoxGeometry(0.4, 2.2, 8), MATS.panel, -4, 1.1, 0);
  addDecor(scene, new THREE.BoxGeometry(0.4, 2.2, 8), MATS.panel, 4, 1.1, 0);
  addPlatform(scene, platforms, { x: 0, y: 0.2, z: -7, w: 4, h: 1, d: 3, material: MATS.deckAlt });
  addPlatform(scene, platforms, { x: 0, y: 0.4, z: -13, w: 5, h: 1, d: 5, material: MATS.deck });
  collectibles.push(makeGem(scene, 1.5, 1.4, -13));
  addDecor(scene, new THREE.CylinderGeometry(0.12, 0.12, 2.4, 6), MATS.panel, -2, 1.2, -13);
  addDecor(scene, new THREE.CylinderGeometry(0.12, 0.12, 2.4, 6), MATS.panel, 2, 1.2, -13);

  // ===== ZONE 2 — PLATEFORMES ET OBSTACLES (apprentissage, z: -16 à -34) =====
  addPlatform(scene, platforms, { x: 0, y: 0.4, z: -18, w: 3, h: 1, d: 3, material: MATS.deckAlt });
  const move1Start = new THREE.Vector3(0, 0.6, -23);
  const move1End = new THREE.Vector3(3, 0.6, -23);
  const move1Entry = addPlatform(scene, platforms, { x: move1Start.x, y: move1Start.y, z: move1Start.z, w: 3, h: 0.8, d: 3, material: MATS.moving, name: 'moving1' });
  movingPlatforms.push({ entry: move1Entry, a: move1Start.clone(), b: move1End.clone(), speed: 0.55, t: 0 });
  addPlatform(scene, platforms, { x: 3, y: 0.6, z: -28, w: 4, h: 1, d: 4, material: MATS.deck });

  enemySpawns.push({
    type: 'patrol',
    variant: 'drone',
    color: 0x8a94a0,
    position: new THREE.Vector3(3, 1.6, -28),
    pointA: new THREE.Vector3(1.5, 1.6, -28),
    pointB: new THREE.Vector3(4.5, 1.6, -28),
  });

  const fall1Entry = addPlatform(scene, platforms, { x: 0.5, y: 0.6, z: -33, w: 3, h: 0.8, d: 3, material: MATS.falling, name: 'falling1' });
  fallingPlatforms.push({ entry: fall1Entry, triggered: false, timer: 0, originalY: 0.6 });

  addPlatform(scene, platforms, { x: 0, y: 0.6, z: -38, w: 5, h: 1, d: 5, material: MATS.deck, name: 'checkpoint-area-1' });
  checkpoints.push({
    id: 1,
    position: new THREE.Vector3(0, 1.6, -38),
    radius: 1.2,
    mesh: addDecor(scene, new THREE.ConeGeometry(0.4, 1.2, 4), MATS.checkpoint, 0, 2.1, -38),
  });

  // --- Détour du cristal (voir CLAUDE.md, "Mode Aventure (campagne)") — repositionné ici
  // (~milieu du niveau, juste après le 1er checkpoint) suite à un retour utilisateur explicite :
  // il était placé tout au bout du niveau. AJOUTS PURS (2 plateformes en branche latérale),
  // aucun élément existant de la zone 1/2/3+ déplacé — voir "Niveau Espace" (le reste du niveau
  // reste intentionnellement intact). Clairement visible depuis le checkpoint (pas un chemin
  // "secret" comme celui de la zone 3), 2 sauts faciles, retour naturel vers le couloir laser.
  addPlatform(scene, platforms, { x: 4.5, y: 0.8, z: -38, w: 2, h: 1, d: 2, material: MATS.deckAlt, name: 'crystal-step' });
  addPlatform(scene, platforms, { x: 7.5, y: 1.2, z: -38, w: 2.3, h: 1, d: 2.3, material: MATS.deckAlt, name: 'crystal-alcove' });
  addDecor(scene, new THREE.CylinderGeometry(0.1, 0.1, 2, 6), MATS.panel, 8.6, 1.8, -39);

  // ===== ZONE 3 — LASERS / DANGERS (z: -38 à -58) =====
  // Couloir muré (comme les Égouts, `wall: true`) pour garantir que le joueur passe bien par le
  // point médian du laser plutôt que de le contourner par un côté (voir addLaser, commentaire).
  addPlatform(scene, platforms, { x: 0, y: 0.6, z: -45, w: 3.4, h: 1, d: 12, material: MATS.deckAlt, name: 'laser-corridor' });
  addPlatform(scene, platforms, { x: -1.9, y: 0.6, z: -45, w: 0.4, h: 2.4, d: 12, material: MATS.panel, wall: true, name: 'laser-wall' });
  addPlatform(scene, platforms, { x: 1.9, y: 0.6, z: -45, w: 0.4, h: 2.4, d: 12, material: MATS.panel, wall: true, name: 'laser-wall' });
  addWarningSign(scene, -1.3, 1.1, -40.5, Math.PI * 0.15);
  hazards.push(addLaser(scene, 0, 1.35, -42.5, -42.5, 2.6, 0.45));
  hazards.push(addLaser(scene, 0, 1.35, -48, -48, 2.6, 0.45));

  addPlatform(scene, platforms, { x: 0, y: 0.6, z: -53, w: 4, h: 1, d: 4, material: MATS.deck });

  // Chemin secret (gemme rare) — branche latérale non signalée, comme les Égouts.
  addPlatform(scene, platforms, { x: 6.5, y: 0.6, z: -53, w: 3.5, h: 1, d: 3.5, material: MATS.secret, name: 'secret' });
  collectibles.push(makeGem(scene, 6.5, 1.8, -53, true));

  enemySpawns.push({
    type: 'chaser',
    variant: 'sentinel',
    color: 0xff5a3a,
    position: new THREE.Vector3(0, 1.6, -58),
  });
  addPlatform(scene, platforms, { x: 0, y: 0.6, z: -58, w: 5, h: 1, d: 5, material: MATS.deck });

  // ===== ZONE 4 — SECTION VERTICALE, gravité réduite (z ~-58 à -62, montée en Y) =====
  addGravityZoneVisual(scene, 0, 0, -66, 6.5, 22);
  gravityZones.push({ x: 0, z: -66, radius: 6.5, scale: 0.42 });
  addPlatform(scene, platforms, { x: -2, y: 1.2, z: -63, w: 2.6, h: 1, d: 2.6, material: MATS.deckAlt });
  addPlatform(scene, platforms, { x: 2, y: 3.4, z: -66, w: 2.6, h: 1, d: 2.6, material: MATS.deckAlt });
  addPlatform(scene, platforms, { x: -2, y: 5.8, z: -69, w: 2.6, h: 1, d: 2.6, material: MATS.deckAlt });
  addPlatform(scene, platforms, { x: 1.5, y: 8.4, z: -66, w: 2.8, h: 1, d: 2.8, material: MATS.deckAlt });
  addPlatform(scene, platforms, { x: 0, y: 11, z: -62, w: 5, h: 1, d: 5, material: MATS.deck, name: 'summit' });
  checkpoints.push({
    id: 2,
    position: new THREE.Vector3(0, 12, -62),
    radius: 1.4,
    mesh: addDecor(scene, new THREE.ConeGeometry(0.4, 1.2, 4), MATS.checkpoint, 0, 12.5, -62),
  });
  collectibles.push(makeGem(scene, 0, 12, -62));

  // ===== ZONE 5 — ZONE TECHNIQUE (console/interrupteur + électricité, redescend, z: -62 à -80) =====
  addPlatform(scene, platforms, { x: 0, y: 8, z: -68, w: 4, h: 1, d: 4, material: MATS.deckAlt });
  addPlatform(scene, platforms, { x: 0, y: 5, z: -73, w: 4, h: 1, d: 4, material: MATS.deckAlt });
  addPlatform(scene, platforms, { x: 0, y: 2, z: -78, w: 5, h: 1, d: 5, material: MATS.deck, name: 'console-room' });
  hazards.push(addElectricPatch(scene, 1.6, 2.5, -78, 0.9));
  addWarningSign(scene, -1.8, 2.5, -76.5, Math.PI * 0.4);
  const consoleObj = addConsole(scene, -1.6, 2.5, -78.5, Math.PI);
  const techGate = addPlatform(scene, platforms, { x: 0, y: 2, z: -82, w: 3.4, h: 2.2, d: 0.3, material: MATS.gate, wall: true, name: 'tech-gate' });
  gates.push({
    triggerPosition: new THREE.Vector3(-1.6, 2.5, -78.5),
    triggerRadius: 1,
    gateEntry: techGate,
    open: false,
    onOpen: () => { consoleObj.screen.material = MATS.consoleOn; },
    onUpdate: (dt) => { consoleObj.screen.rotation.z += dt * 1.5; },
  });

  enemySpawns.push({
    type: 'patrol',
    variant: 'drone',
    color: 0x8a94a0,
    position: new THREE.Vector3(0, 2.6, -78),
    pointA: new THREE.Vector3(-2, 2.6, -78),
    pointB: new THREE.Vector3(2, 2.6, -78),
  });

  // ===== ZONE 6 — SECTION FINALE (combine laser + plateforme mobile + ennemi, z: -82 à -100) =====
  addPlatform(scene, platforms, { x: 0, y: 2, z: -87, w: 4, h: 1, d: 4, material: MATS.deck });
  addWarningSign(scene, 1.6, 2.5, -85.5, -Math.PI * 0.15);
  hazards.push(addLaser(scene, -0.6, 2.75, -89.5, -89.5, 2.2, 0.5));
  hazards.push(addLaser(scene, 0.9, 2.75, -92, -92, 2.2, 0.5));
  addPlatform(scene, platforms, { x: 0, y: 2, z: -90.5, w: 3.4, h: 1, d: 6, material: MATS.deckAlt, name: 'final-laser-corridor' });
  addPlatform(scene, platforms, { x: -1.9, y: 2, z: -90.5, w: 0.4, h: 2.4, d: 6, material: MATS.panel, wall: true, name: 'final-laser-wall' });
  addPlatform(scene, platforms, { x: 1.9, y: 2, z: -90.5, w: 0.4, h: 2.4, d: 6, material: MATS.panel, wall: true, name: 'final-laser-wall' });

  addPlatform(scene, platforms, { x: 0, y: 2, z: -96, w: 4, h: 1, d: 4, material: MATS.deck });
  const move2Start = new THREE.Vector3(0, 2, -101);
  const move2End = new THREE.Vector3(0, 2, -107);
  const move2Entry = addPlatform(scene, platforms, { x: move2Start.x, y: move2Start.y, z: move2Start.z, w: 3, h: 0.8, d: 3, material: MATS.moving, name: 'moving2' });
  movingPlatforms.push({ entry: move2Entry, a: move2Start.clone(), b: move2End.clone(), speed: 0.5, t: 0 });

  enemySpawns.push({
    type: 'chaser',
    variant: 'sentinel',
    color: 0xff5a3a,
    position: new THREE.Vector3(0, 2.6, -110),
  });

  addPlatform(scene, platforms, { x: 0, y: 2, z: -112, w: 5, h: 1, d: 5, material: MATS.deck, name: 'checkpoint-area-3' });
  checkpoints.push({
    id: 3,
    position: new THREE.Vector3(0, 3, -112),
    radius: 1.2,
    mesh: addDecor(scene, new THREE.ConeGeometry(0.4, 1.2, 4), MATS.checkpoint, 0, 3.5, -112),
  });

  // ===== ZONE 7 — SORTIE DE LA STATION (z: -112 à -122) =====
  addPlatform(scene, platforms, { x: 0, y: 1.6, z: -117, w: 4, h: 1, d: 4, material: MATS.deckAlt });
  addPlatform(scene, platforms, { x: 0, y: 1.2, z: -122, w: 7, h: 1, d: 7, material: MATS.deck, name: 'end' });
  addDecor(scene, new THREE.BoxGeometry(0.4, 3, 7), MATS.panel, -3.5, 2.2, -122);
  addDecor(scene, new THREE.BoxGeometry(0.4, 3, 7), MATS.panel, 3.5, 2.2, -122);
  // Le cristal lui-même vit désormais dans un détour au MILIEU du niveau (voir plus haut,
  // juste après le checkpoint 1) — plus rien à ramasser ici, cette zone reste la sortie.
  const crystal = makeCrystal(scene, 7.5, 3, -38, 0x66ccff);

  const startPosition = new THREE.Vector3(0, 1.2, 0);
  const endZone = { position: new THREE.Vector3(0, 1.2, -122), radius: 3.5 };

  return {
    group,
    platforms,
    collectibles,
    checkpoints,
    movingPlatforms,
    fallingPlatforms,
    enemySpawns,
    hazards,
    waterfalls,
    moteSpots,
    gates,
    gravityZones,
    crystal,
    startPosition,
    endZone,
    totalGems: collectibles.length,
  };
}
