import * as THREE from 'three';
import { Box } from './Collision.js';
import { scatterGrass, scatterFlowers, addMushroom, addSign, addBarrel, addWaterfall } from './Vegetation.js';

// Matériaux low-poly "PS1" : flat shading, pas de textures, couleurs vives.
function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
    roughness: 1,
    metalness: 0,
    ...opts,
  });
}

const MATS = {
  grass: mat(0x4fd25a),
  dirt: mat(0xa9773f),
  stone: mat(0x8f8f9c),
  wood: mat(0xc98a4b),
  crate: mat(0xd9a441),
  danger: mat(0xff4d4d),
  water: mat(0x2d7dff, { transparent: true, opacity: 0.75 }),
  gem: mat(0x4dffe0, { emissive: 0x116655, emissiveIntensity: 0.6 }),
  gemRare: mat(0xffd400, { emissive: 0x664400, emissiveIntensity: 0.8 }),
  checkpoint: mat(0xffffff, { emissive: 0x333333 }),
  moving: mat(0xff8fd0),
  falling: mat(0xff7043),
  secret: mat(0xb26bff),
  trunk: mat(0x8a5a2b),
  leaf: mat(0x2e8b3a),
  leafAlt: mat(0x3fae54),
  cloud: mat(0xffffff, { transparent: true, opacity: 0.85 }),
};

// Ajoute une plateforme "boîte" à la scène + à la liste de collisions.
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

// Petit bosquet décoratif low-poly (tronc + feuillage), purement visuel, pour enrichir
// l'environnement sans ajouter de collisions.
function addTree(scene, x, y, z, scale = 1) {
  const trunk = addDecor(scene, new THREE.CylinderGeometry(0.15, 0.22, 1.4 * scale, 5), MATS.trunk, x, y + 0.7 * scale, z);
  addDecor(scene, new THREE.IcosahedronGeometry(0.9 * scale, 0), MATS.leaf, x, y + 1.8 * scale, z);
  return trunk;
}

export function buildLevel(scene) {
  const platforms = [];
  const collectibles = [];
  const checkpoints = [];
  const movingPlatforms = [];
  const fallingPlatforms = [];
  const enemySpawns = [];
  const hazards = []; // zones qui tuent au contact (lave/eau/vide géré par Y)

  const group = new THREE.Group();
  group.name = 'level';
  scene.add(group);

  // Sol immense décoratif "vide" en contrebas (juste visuel, pas solide)
  const voidFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(400, 400),
    mat(0x1a1030)
  );
  voidFloor.rotation.x = -Math.PI / 2;
  voidFloor.position.y = -20;
  scene.add(voidFloor);

  // Points où disperser de l'herbe/des fleurs à la fin (une seule passe d'InstancedMesh
  // pour tout le niveau plutôt que plateforme par plateforme -> peu de draw calls).
  const grassSpots = [];

  // --- Zone de départ ---
  addPlatform(scene, platforms, { x: 0, y: 0, z: 0, w: 8, h: 1, d: 8, material: MATS.grass, name: 'start' });
  addTree(scene, 3, 1, -3, 1.1);
  addTree(scene, -3.2, 1, -2.5, 0.9);
  addTree(scene, 3.5, 1, 2.5, 0.8);
  addSign(scene, 2.5, 1, 3.2, Math.PI * 0.15, 0xc98a4b);
  grassSpots.push({ x: 0, y: 1, z: 0 }, { x: -1.5, y: 1, z: 1.5 }, { x: 1.8, y: 1, z: -1 });

  // Nuages bas-poly flottants (purement décoratifs) au-dessus du chemin
  addDecor(scene, new THREE.IcosahedronGeometry(1.4, 0), MATS.cloud, -2, 9, -12);
  addDecor(scene, new THREE.IcosahedronGeometry(1.0, 0), MATS.cloud, 3, 8, -20);
  addDecor(scene, new THREE.IcosahedronGeometry(1.6, 0), MATS.cloud, -6, 10, -45);
  addDecor(scene, new THREE.IcosahedronGeometry(1.2, 0), MATS.cloud, 4, 9, -70);

  // --- Chemin de plateformes simples vers l'avant (avec trous) ---
  addPlatform(scene, platforms, { x: 0, y: 0, z: -8, w: 5, h: 1, d: 5, material: MATS.grass });
  addTree(scene, 2.8, 1, -8, 0.9);
  addPlatform(scene, platforms, { x: 0, y: 0.4, z: -15, w: 4, h: 1, d: 4, material: MATS.stone });
  // trou entre -15 et -21 (précipice)

  addPlatform(scene, platforms, { x: 0, y: 0.8, z: -22, w: 4, h: 1, d: 4, material: MATS.stone });

  // --- Caisses / obstacles à contourner ou casser (visuel, cassable par attaque plus tard) ---
  addPlatform(scene, platforms, { x: 1.2, y: 1.3, z: -22, w: 1, h: 1, d: 1, material: MATS.crate, name: 'crate' });
  addBarrel(scene, -1.2, 1.3, -21.5, 0.9);
  addBarrel(scene, -1.6, 1.3, -22.6, 0.8);
  grassSpots.push({ x: 0, y: 1.3, z: -22 });

  // --- Plateformes à différentes hauteurs (montée) ---
  addPlatform(scene, platforms, { x: -4, y: 1.6, z: -27, w: 3, h: 1, d: 3, material: MATS.stone });
  addPlatform(scene, platforms, { x: -8, y: 2.4, z: -30, w: 3, h: 1, d: 3, material: MATS.stone });
  addPlatform(scene, platforms, { x: -8, y: 2.4, z: -35, w: 4, h: 1, d: 6, material: MATS.stone, name: 'checkpoint-area' });
  addMushroom(scene, -9.2, 2.4, -34, 1, 0xff5252);
  addMushroom(scene, -9.5, 2.4, -33.4, 0.7, 0xffd400);
  grassSpots.push({ x: -8, y: 2.4, z: -35 }, { x: -4, y: 1.6, z: -27 });

  // Petite cascade décorative au bord du gouffre, pour l'ambiance falaise/jungle
  addWaterfall(scene, -10.5, 1, -37, 2.5, 5, Math.PI / 2);

  // --- Checkpoint 1 ---
  checkpoints.push({
    id: 1,
    position: new THREE.Vector3(-8, 3.4, -35),
    radius: 1.2,
    mesh: addDecor(scene, new THREE.ConeGeometry(0.4, 1.4, 4), MATS.checkpoint, -8, 4.1, -35),
  });

  // --- Plateforme mobile au-dessus d'un gouffre ---
  const moveStart = new THREE.Vector3(-8, 2.4, -40);
  const moveEnd = new THREE.Vector3(-8, 2.4, -48);
  const movingEntry = addPlatform(scene, platforms, {
    x: moveStart.x, y: moveStart.y, z: moveStart.z, w: 3, h: 0.8, d: 3, material: MATS.moving, name: 'moving',
  });
  movingPlatforms.push({
    entry: movingEntry,
    a: moveStart.clone(),
    b: moveEnd.clone(),
    speed: 0.5,
    t: 0,
  });

  // --- Zone d'arrivée du gouffre mobile ---
  addPlatform(scene, platforms, { x: -8, y: 2.4, z: -53, w: 5, h: 1, d: 5, material: MATS.grass });

  // --- Plateforme qui tombe (falling platform) ---
  const fallingEntry = addPlatform(scene, platforms, {
    x: -8, y: 2.4, z: -59, w: 3, h: 0.8, d: 3, material: MATS.falling, name: 'falling',
  });
  fallingPlatforms.push({ entry: fallingEntry, triggered: false, timer: 0, originalY: 2.4 });

  // --- Plateforme après le gouffre principal, avec des ennemis ---
  addPlatform(scene, platforms, { x: -8, y: 1.8, z: -66, w: 8, h: 1, d: 10, material: MATS.grass, name: 'arena' });
  addTree(scene, -5, 2.8, -62, 1);
  addTree(scene, -11.5, 2.8, -70, 0.85);
  addSign(scene, -4.3, 2.8, -71, -Math.PI * 0.3, 0xff5252);
  grassSpots.push({ x: -8, y: 2.8, z: -66 }, { x: -6, y: 2.8, z: -68 }, { x: -10, y: 2.8, z: -63 });

  enemySpawns.push({
    type: 'patrol',
    position: new THREE.Vector3(-11, 2.8, -66),
    pointA: new THREE.Vector3(-11, 2.8, -66),
    pointB: new THREE.Vector3(-5, 2.8, -66),
  });
  enemySpawns.push({
    type: 'chaser',
    position: new THREE.Vector3(-8, 2.8, -70),
  });

  // --- Passage alternatif / secret: chemin latéral caché derrière des rochers ---
  addPlatform(scene, platforms, { x: -15, y: 1.8, z: -66, w: 4, h: 1, d: 4, material: MATS.secret, name: 'secret' });
  addDecor(scene, new THREE.DodecahedronGeometry(1.1), mat(0x777777), -13, 3, -64);
  addMushroom(scene, -16, 2.8, -67, 1.2, 0x9d6bff);
  collectibles.push(makeGem(scene, collectibles, -15, 3.2, -66, true));

  // --- Suite du chemin principal vers un pont étroit (test d'équilibre) ---
  addPlatform(scene, platforms, { x: -8, y: 1.8, z: -74, w: 2, h: 1, d: 6, material: MATS.wood });
  addPlatform(scene, platforms, { x: -8, y: 1.8, z: -82, w: 6, h: 1, d: 6, material: MATS.grass });

  // Checkpoint 2
  checkpoints.push({
    id: 2,
    position: new THREE.Vector3(-8, 2.8, -82),
    radius: 1.2,
    mesh: addDecor(scene, new THREE.ConeGeometry(0.4, 1.4, 4), MATS.checkpoint, -8, 3.5, -82),
  });
  grassSpots.push({ x: -8, y: 1.8, z: -82 });

  // --- Zone bonus surélevée (petit défi optionnel) ---
  addPlatform(scene, platforms, { x: -3, y: 3.2, z: -82, w: 2, h: 1, d: 2, material: MATS.stone });
  addPlatform(scene, platforms, { x: 1, y: 4.6, z: -82, w: 2.2, h: 1, d: 2.2, material: MATS.stone, name: 'bonus' });
  collectibles.push(makeGem(scene, collectibles, 1, 5.6, -82, true));

  // --- Dernière ligne droite avec ennemi patrouilleur ---
  addPlatform(scene, platforms, { x: -8, y: 1.8, z: -90, w: 5, h: 1, d: 5, material: MATS.stone });
  addDecor(scene, new THREE.DodecahedronGeometry(0.8), mat(0x8a8a92), -6, 2.3, -92);
  addDecor(scene, new THREE.DodecahedronGeometry(0.6), mat(0x8a8a92), -10, 2.2, -88);
  enemySpawns.push({
    type: 'patrol',
    position: new THREE.Vector3(-8, 2.8, -90),
    pointA: new THREE.Vector3(-10, 2.8, -90),
    pointB: new THREE.Vector3(-6, 2.8, -90),
  });

  addPlatform(scene, platforms, { x: -8, y: 1.8, z: -98, w: 7, h: 1, d: 7, material: MATS.grass, name: 'end' });
  addDecor(scene, new THREE.CylinderGeometry(0.15, 0.2, 3, 6), mat(0xffd400), -10.5, 3.3, -98);
  addDecor(scene, new THREE.ConeGeometry(0.8, 1.2, 8), mat(0xff4d4d), -10.5, 5.4, -98);
  addTree(scene, -5.5, 2.8, -100, 1);
  addTree(scene, -10.5, 2.8, -95, 0.9);
  addSign(scene, -6, 2.8, -95.5, Math.PI * 0.6, 0x4fd25a);
  grassSpots.push({ x: -8, y: 2.8, z: -98 }, { x: -6, y: 2.8, z: -96 }, { x: -10, y: 2.8, z: -100 });

  // --- Dispersion d'herbe et de fleurs sur l'ensemble du niveau (peu de draw calls) ---
  scatterGrass(scene, grassSpots, { seed: 7, perSpot: 5, radius: 2.2 });
  scatterFlowers(scene, grassSpots.filter((_, i) => i % 2 === 0), { seed: 9, perSpot: 2, radius: 1.6 });

  // Collectibles disséminés le long du chemin principal
  collectibles.push(makeGem(scene, collectibles, 0, 1.6, -8));
  collectibles.push(makeGem(scene, collectibles, 0, 2, -15));
  collectibles.push(makeGem(scene, collectibles, -4, 3.2, -27));
  collectibles.push(makeGem(scene, collectibles, -8, 4, -30));
  collectibles.push(makeGem(scene, collectibles, -8, 4, -35));
  collectibles.push(makeGem(scene, collectibles, -8, 4, -53));
  collectibles.push(makeGem(scene, collectibles, -8, 3.4, -66));
  collectibles.push(makeGem(scene, collectibles, -8, 3.4, -74));
  collectibles.push(makeGem(scene, collectibles, -8, 3.4, -90));
  collectibles.push(makeGem(scene, collectibles, -8, 3.4, -98));

  const startPosition = new THREE.Vector3(0, 1.2, 0);
  const endZone = { position: new THREE.Vector3(-8, 1.8, -98), radius: 3.5 };

  return {
    group,
    platforms,
    collectibles,
    checkpoints,
    movingPlatforms,
    fallingPlatforms,
    enemySpawns,
    startPosition,
    endZone,
    totalGems: collectibles.length,
  };
}

function makeGem(scene, list, x, y, z, rare = false) {
  const geo = new THREE.OctahedronGeometry(rare ? 0.45 : 0.35, 0);
  const mesh = new THREE.Mesh(geo, rare ? MATS.gemRare : MATS.gem);
  mesh.position.set(x, y, z);
  scene.add(mesh);
  return {
    mesh,
    position: new THREE.Vector3(x, y, z),
    radius: 0.6,
    collected: false,
    value: rare ? 5 : 1,
    baseY: y,
  };
}

// Anime les gemmes (rotation + flottement) et les plateformes mobiles/qui tombent.
export function updateLevelAnimations(level, dt, elapsed, playerPos, onPlayerFall) {
  for (const c of level.collectibles) {
    if (c.collected) continue;
    c.mesh.rotation.y += dt * 2;
    c.mesh.position.y = c.baseY + Math.sin(elapsed * 2 + c.position.x) * 0.15;
  }

  for (const mp of level.movingPlatforms) {
    mp.t += dt * mp.speed;
    const s = (Math.sin(mp.t) + 1) / 2;
    const pos = mp.a.clone().lerp(mp.b, s);
    mp.entry.box.x = pos.x;
    mp.entry.box.y = pos.y - mp.entry.box.h / 2;
    mp.entry.box.z = pos.z;
    mp.entry.mesh.position.set(pos.x, pos.y, pos.z);
    mp.entry.deltaX = 0;
    mp.entry.deltaZ = 0;
  }

  for (const fp of level.fallingPlatforms) {
    if (fp.triggered) {
      fp.timer += dt;
      if (fp.timer > 0.6 && fp.entry.solid) {
        fp.entry.solid = false;
      }
      if (fp.timer > 0.6) {
        fp.entry.mesh.position.y -= dt * 6;
        fp.entry.box.y -= dt * 6;
      }
      if (fp.timer > 3 && fp.timer < 3.5) {
        // reset après un délai (facilite le retry sans recharger le niveau)
        fp.entry.mesh.position.y = fp.originalY + fp.entry.box.h / 2;
        fp.entry.box.y = fp.originalY;
        fp.entry.solid = true;
        fp.triggered = false;
        fp.timer = 0;
        fp.entry.mesh.visible = true;
      } else if (fp.timer > 0.6) {
        fp.entry.mesh.visible = fp.entry.mesh.position.y > -15;
      }
    } else {
      // déclenche si le joueur marche dessus
      if (fp.entry.box.containsXZ(playerPos.x, playerPos.z) &&
          Math.abs(playerPos.y - fp.entry.box.maxY) < 0.4) {
        fp.triggered = true;
      }
    }
  }
}
