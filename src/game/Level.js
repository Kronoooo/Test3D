import * as THREE from 'three';
import { Box } from './Collision.js';
import {
  scatterGrass,
  scatterFlowers,
  scatterFerns,
  addMushroom,
  addSign,
  addBarrel,
  addWaterfall,
  addPalmTree,
  addJungleTree,
  addLiana,
  addRuinPillar,
} from './Vegetation.js';
import { barkTexture, mossyStoneTexture, plankTexture } from './JungleTextures.js';

// Matériaux low-poly "PS1" : flat shading. Trois d'entre eux (stone/wood/trunk) utilisent
// désormais une texture procédurale (voir JungleTextures.js) — 3e exception documentée à la
// règle "aplats de couleur unie" du projet, voir CLAUDE.md "Mode Aventure (jungle)" : ces
// textures baquent déjà leur couleur dans le canvas (comme `rockTexture`/`barkTexture` de
// RetroTextures.js), donc le matériau garde `color: 0xffffff` pour ne pas la multiplier deux
// fois (piège déjà documenté pour le karting). Tout le reste (herbe, gemmes, plateformes
// mobile/qui-tombe/secrète...) reste en aplat de couleur, en particulier les couleurs qui
// SIGNALENT quelque chose au joueur (`moving`/`falling`/`secret`/`crate`/`danger`) —
// volontairement NON retouchées : ce sont des repères de gameplay, pas une question d'ambiance.
function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
    roughness: 1,
    metalness: 0,
    ...opts,
  });
}

function texturedMat(texture, repeat, opts = {}) {
  texture.repeat.set(repeat, repeat);
  return new THREE.MeshStandardMaterial({
    map: texture,
    color: 0xffffff, // la texture porte déjà sa couleur (voir commentaire ci-dessus)
    flatShading: true,
    roughness: 1,
    metalness: 0,
    ...opts,
  });
}

const bark = barkTexture(0x8a6a3a);
const mossyStone = mossyStoneTexture(0x9a9284);
const plank = plankTexture(0x8a6438);

const MATS = {
  grass: mat(0x3fae54),
  dirt: mat(0xa9773f),
  stone: texturedMat(mossyStone, 2.5),
  wood: texturedMat(plank, 1.5),
  crate: mat(0xd9a441),
  danger: mat(0xff4d4d),
  water: mat(0x2d7dff, { transparent: true, opacity: 0.75 }),
  gem: mat(0x4dffe0, { emissive: 0x25ffcc, emissiveIntensity: 0.85 }),
  gemRare: mat(0xffd400, { emissive: 0xffaa00, emissiveIntensity: 1.0 }),
  checkpoint: mat(0xffd400, { emissive: 0xaa7700, emissiveIntensity: 0.7 }),
  moving: mat(0xff8fd0),
  falling: mat(0xff7043),
  secret: mat(0xb26bff),
  trunk: texturedMat(bark, 1),
  leaf: mat(0x2e8b3a),
  leafAlt: mat(0x3fae54),
  cloud: mat(0xffffff, { transparent: true, opacity: 0.85 }),
  ruin: texturedMat(mossyStone, 1.2),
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

// Totem de checkpoint (reskin jungle du cône doré d'origine) : quelques tambours de pierre
// moussue surmontés d'une pierre-gemme émissive, plus lisible comme "élément du décor à
// activer" qu'un simple cône. Retourne un Group (utilisé tel quel comme `checkpoints[].mesh`,
// jamais relu ailleurs que par `disposeObject3D` — voir AdventureMode.js).
function buildCheckpointTotem(scene, x, y, z) {
  const group = addRuinPillar(scene, x, y, z, { height: 1.1, radius: 0.28, material: MATS.ruin });
  const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), MATS.checkpoint);
  cap.position.y = 1.35;
  cap.castShadow = true;
  group.add(cap);
  return group;
}

// Arrière-plan lointain : anneau de "collines de jungle" hors de l'empreinte réelle du niveau
// (Z de 0 à -98, X de -17 à +4 environ) — PAS seulement au-delà de `fogFar` (voir CLAUDE.md,
// "Système de course (karting)" pour le piège déjà documenté côté circuits : un rayon basé
// uniquement sur le brouillard traverserait un niveau qui s'étend plus loin que ça).
//
// **Piège trouvé EN ÉCRIVANT CE FICHIER** (pas seulement rejoué depuis le karting) : un premier
// rayon de 82 semblait largement suffisant au calcul ("bien au-delà de la demi-diagonale du
// niveau, ~50 unités") mais s'est révélé insuffisant à la vérification VISUELLE (capture d'écran
// en jeu, pas une relecture de code) — une colline pouvait se retrouver à une distance proche de
// `fogFar` pour un joueur situé près du CENTRE géométrique du niveau (le rayon utile n'est pas
// "rayon - demi-diagonale" dans l'absolu, il faut aussi que la MARGE restante après soustraction
// dépasse confortablement `fogFar`, pas juste être positive) — combinée à des collines
// individuellement bien trop grosses (rayon 9-17), le résultat était un pan de colline plein
// cadre plutôt qu'une silhouette lointaine. Corrigé sur les deux leviers à la fois : rayon
// largement relevé (115, contre une empreinte réelle de ~50-52 + `fogFar` ~54, voir
// AdventureMode.js) ET collines nettement plus petites (rayon 4-8, contre 9-17) — même à une
// distance proche du bord du brouillard, une petite colline ne peut plus "boucher" le cadre.
// Règle pour toute future extension de ce niveau : revalider ce rayon par capture d'écran à
// PLUSIEURS endroits du niveau (pas seulement au départ), pas seulement par le calcul — voir
// CLAUDE.md, "Mode Aventure (jungle)".
function buildJungleBackdrop(scene) {
  const center = new THREE.Vector3(-6.5, 0, -49);
  const radius = 115;
  const count = 30;
  const hillMat = mat(0x6fa085); // proche de la teinte du brouillard (voir AdventureMode.js) pour un fondu naturel plutôt qu'un contour dur
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const r = radius + (Math.sin(i * 2.7) + 1) * 12;
    const x = center.x + Math.cos(angle) * r;
    const z = center.z + Math.sin(angle) * r;
    const size = 4 + ((i * 5) % 5); // petites silhouettes -- jamais un mur, même proche du bord du brouillard
    const hill = new THREE.Mesh(new THREE.IcosahedronGeometry(size, 0), hillMat);
    hill.position.set(x, size * 0.4 + 2, z);
    hill.scale.y = 1.2 + (i % 3) * 0.12;
    scene.add(hill);
  }
}

export function buildLevel(scene) {
  const platforms = [];
  const collectibles = [];
  const checkpoints = [];
  const movingPlatforms = [];
  const fallingPlatforms = [];
  const enemySpawns = [];
  const hazards = []; // zones qui tuent au contact (lave/eau/vide géré par Y)
  const waterfalls = []; // voir updateLevelAnimations : pulsation de l'émissif, jusqu'ici jamais appelée (corrigé)

  const group = new THREE.Group();
  group.name = 'level';
  scene.add(group);

  buildJungleBackdrop(scene);

  // Sol immense décoratif "vide" en contrebas (juste visuel, pas solide) — teinte virée d'un
  // violet générique vers un fond de ravine jungle (vert-brun sombre).
  const voidFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(400, 400),
    mat(0x14200f)
  );
  voidFloor.rotation.x = -Math.PI / 2;
  voidFloor.position.y = -20;
  scene.add(voidFloor);

  // Rivière visuelle au fond du premier précipice (z entre -15 et -22) — purement décorative,
  // largement sous le chemin praticable, aucune incidence sur le saut requis pour le franchir.
  const river = new THREE.Mesh(new THREE.PlaneGeometry(6, 10), MATS.water);
  river.rotation.x = -Math.PI / 2;
  river.position.set(0, -3, -18.5);
  scene.add(river);

  // Points où disperser de l'herbe/des fougères/des fleurs à la fin (une seule passe
  // d'InstancedMesh pour tout le niveau plutôt que plateforme par plateforme -> peu de draw
  // calls). Aussi réutilisés (sous-ensemble) comme points de dispersion des lucioles
  // ambiantes, voir AdventureMode.js/AmbientMotes.js.
  const grassSpots = [];

  // --- Zone de départ ---
  addPlatform(scene, platforms, { x: 0, y: 0, z: 0, w: 8, h: 1, d: 8, material: MATS.grass, name: 'start' });
  addTree(scene, 3, 1, -3, 1.1);
  addJungleTree(scene, -3.2, 1, -2.5, { scale: 1, trunkMaterial: MATS.trunk });
  addPalmTree(scene, 3.5, 1, 2.5, { scale: 0.9, lean: 0.1, trunkMaterial: MATS.trunk });
  addSign(scene, 2.5, 1, 3.2, Math.PI * 0.15, 0xc98a4b);
  addLiana(scene, 3, 1, -3.6, { height: 2.6, seed: 21 });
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
  // trou entre -15 et -21 (précipice, habillé en ravine avec rivière — voir plus haut)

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
  addRuinPillar(scene, -6.2, 2.4, -36, { height: 2.2, radius: 0.24, broken: true, material: MATS.ruin, seed: 23 });
  grassSpots.push({ x: -8, y: 2.4, z: -35 }, { x: -4, y: 1.6, z: -27 });

  // Petite cascade décorative au bord du gouffre, pour l'ambiance falaise/jungle — `update()`
  // de retour désormais réellement appelée (voir updateLevelAnimations, corrige un bout de code
  // mort trouvé en travaillant sur ce fichier : la pulsation de l'émissif n'était jusqu'ici
  // jamais jouée).
  waterfalls.push(addWaterfall(scene, -10.5, 1, -37, 2.5, 5, Math.PI / 2));

  // --- Checkpoint 1 ---
  checkpoints.push({
    id: 1,
    position: new THREE.Vector3(-8, 3.4, -35),
    radius: 1.2,
    mesh: buildCheckpointTotem(scene, -8, 3, -35),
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

  // --- Détour du cristal (voir CLAUDE.md, "Mode Aventure (campagne)") — repositionné ici
  // (~milieu du niveau, juste après avoir franchi le gouffre mobile) suite à un retour
  // utilisateur explicite : le cristal était placé tout au bout du niveau, à peine visible et
  // perçu comme "pas un vrai objectif de niveau". AJOUTS PURS (2 nouvelles plateformes), les 19
  // `addPlatform` d'origine restent strictement inchangés — voir "Niveau Jungle" plus bas.
  // Détour clairement VISIBLE (pas un chemin "secret" comme celui du dodécaèdre gris plus loin
  // — le cristal ne doit jamais être manqué par un joueur normal) : le joueur, en arrivant sur
  // cette plateforme, voit le cristal briller sur le côté et comprend immédiatement qu'il doit
  // s'y rendre, avant de reprendre le chemin principal vers la plateforme qui tombe.
  addPlatform(scene, platforms, { x: -3, y: 2.6, z: -53, w: 2.2, h: 1, d: 2.2, material: MATS.stone, name: 'crystal-step' });
  addPlatform(scene, platforms, { x: 0, y: 3, z: -53, w: 2.5, h: 1, d: 2.5, material: MATS.stone, name: 'crystal-alcove' });
  addRuinPillar(scene, 1.3, 3, -54.3, { height: 1.6, radius: 0.2, broken: true, material: MATS.ruin, seed: 71 });
  grassSpots.push({ x: -3, y: 2.6, z: -53 }, { x: 0, y: 3, z: -53 });

  // --- Plateforme qui tombe (falling platform) ---
  const fallingEntry = addPlatform(scene, platforms, {
    x: -8, y: 2.4, z: -59, w: 3, h: 0.8, d: 3, material: MATS.falling, name: 'falling',
  });
  fallingPlatforms.push({ entry: fallingEntry, triggered: false, timer: 0, originalY: 2.4 });

  // --- Plateforme après le gouffre principal, avec des ennemis ---
  addPlatform(scene, platforms, { x: -8, y: 1.8, z: -66, w: 8, h: 1, d: 10, material: MATS.grass, name: 'arena' });
  addTree(scene, -5, 2.8, -62, 1);
  addJungleTree(scene, -11.5, 2.8, -70, { scale: 0.9, trunkMaterial: MATS.trunk });
  addSign(scene, -4.3, 2.8, -71, -Math.PI * 0.3, 0xff5252);
  // Clairière de ruines : quelques colonnes autour de l'arène (point 6 "temples/ruines"),
  // purement décoratives (jamais dans `platforms`, aucune collision).
  addRuinPillar(scene, -4.5, 1.8, -63, { height: 2.6, radius: 0.26, broken: false, material: MATS.ruin, seed: 27 });
  addRuinPillar(scene, -11.2, 1.8, -63.5, { height: 1.8, radius: 0.24, broken: true, material: MATS.ruin, seed: 29 });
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

  // --- Suite du chemin principal vers un pont étroit (test d'équilibre) — reskin rondins,
  // même position/taille EXACTE (voir CLAUDE.md : reskin, jamais un relayout). ---
  addPlatform(scene, platforms, { x: -8, y: 1.8, z: -74, w: 2, h: 1, d: 6, material: MATS.wood });
  addLiana(scene, -9.3, 3.4, -71.5, { height: 2, seed: 31 });
  addLiana(scene, -6.7, 3.4, -76.5, { height: 2.2, seed: 33 });
  addPlatform(scene, platforms, { x: -8, y: 1.8, z: -82, w: 6, h: 1, d: 6, material: MATS.grass });

  // Checkpoint 2
  checkpoints.push({
    id: 2,
    position: new THREE.Vector3(-8, 2.8, -82),
    radius: 1.2,
    mesh: buildCheckpointTotem(scene, -8, 2.3, -82),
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
  // Monument de fin reskin "cœur de temple" : deux colonnes qui encadrent une plus haute,
  // couronnée d'une pierre-gemme émissive — même emplacement EXACT que l'ancien monument
  // (cylindre+cône), toujours purement décoratif (addDecor, jamais dans `platforms`).
  addRuinPillar(scene, -9.4, 1.8, -98.8, { height: 2, radius: 0.22, broken: false, material: MATS.ruin, seed: 41 });
  addRuinPillar(scene, -11.6, 1.8, -98.8, { height: 2, radius: 0.22, broken: false, material: MATS.ruin, seed: 43 });
  addRuinPillar(scene, -10.5, 1.8, -98, { height: 3.4, radius: 0.32, broken: false, material: MATS.ruin, seed: 45 });
  // Le cristal lui-même vit désormais dans un détour au MILIEU du niveau (voir plus haut, ~z=
  // -53) — la pierre-gemme décorative qui coiffait ce monument a été retirée : la laisser ici
  // aurait fait croire à un cristal "à la toute fin", exactement ce que ce repositionnement
  // corrige. Le monument reste un pur décor de fin de temple (3 colonnes), sans rien à ramasser.
  const crystal = makeCrystal(scene, 0, 4.8, -53, 0x4dffe0);
  addTree(scene, -5.5, 2.8, -100, 1);
  addJungleTree(scene, -10.5, 2.8, -95, { scale: 1, trunkMaterial: MATS.trunk });
  addSign(scene, -6, 2.8, -95.5, Math.PI * 0.6, 0x4fd25a);
  grassSpots.push({ x: -8, y: 2.8, z: -98 }, { x: -6, y: 2.8, z: -96 }, { x: -10, y: 2.8, z: -100 });

  // --- Dispersion d'herbe/fougères/fleurs sur l'ensemble du niveau (peu de draw calls) ---
  scatterGrass(scene, grassSpots, { seed: 7, perSpot: 6, radius: 2.4 });
  scatterFerns(scene, grassSpots, { seed: 37, perSpot: 3, radius: 2 });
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

  // Sous-ensemble de grassSpots (un point sur deux, même patron que scatterFlowers plus haut) :
  // points d'ancrage des lucioles ambiantes (voir AmbientMotes.js, câblé par AdventureMode.js) —
  // pas TOUS les grassSpots, pour garder un nombre total d'instances raisonnable.
  const moteSpots = grassSpots.filter((_, i) => i % 2 === 1);

  return {
    group,
    platforms,
    collectibles,
    checkpoints,
    movingPlatforms,
    fallingPlatforms,
    enemySpawns,
    hazards, // aucun dans ce niveau (la mort par chute est gérée par Y, pas une zone) — voir SewersLevel.js pour la première vraie utilisation
    waterfalls,
    moteSpots,
    crystal,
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

// Cristal de campagne (voir CLAUDE.md, "Mode Aventure (campagne)") — EXPORTÉ pour que chaque
// niveau (Jungle ici, Égouts/Espace/Temple dans leurs propres fichiers) construise le SIEN avec
// la même silhouette/le même comportement, une seule définition à maintenir. Volontairement
// bien plus reconnaissable qu'une gemme normale : facetté (subdivision 1, pas 0), plus gros,
// glow marqué (`emissiveIntensity` élevée + `PointLight` dédiée — un seul cristal par niveau,
// contrairement aux gemmes, donc une vraie lumière par instance reste bon marché). Distinct
// des `collectibles[]` (gemmes) : suivi séparément par le niveau (`level.crystal`) et par
// `GameState.hasCrystal`/`AdventureSave`, jamais compté dans le score de gemmes.
export function makeCrystal(scene, x, y, z, color = 0x4dffe0) {
  const geo = new THREE.OctahedronGeometry(0.55, 1);
  const material = new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
    emissive: color,
    emissiveIntensity: 1.1,
    roughness: 0.3,
    metalness: 0.1,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  scene.add(mesh);

  const light = new THREE.PointLight(color, 1.4, 7);
  light.position.set(x, y, z);
  scene.add(light);

  return {
    mesh,
    light,
    position: new THREE.Vector3(x, y, z),
    radius: 0.8,
    collected: false,
    baseY: y,
  };
}

// Anime les gemmes (rotation + flottement), les plateformes mobiles/qui tombent, et les
// cascades (pulsation de l'émissif — `addWaterfall()` retournait déjà un `update(dt)` jamais
// appelé jusqu'ici, voir CLAUDE.md "Pièges connus").
export function updateLevelAnimations(level, dt, elapsed, playerPos, onPlayerFall) {
  for (const c of level.collectibles) {
    if (c.collected) continue;
    c.mesh.rotation.y += dt * 2;
    c.mesh.position.y = c.baseY + Math.sin(elapsed * 2 + c.position.x) * 0.15;
  }

  // Cristal (voir makeCrystal ci-dessus) : rotation plus lente/majestueuse qu'une gemme, léger
  // flottement, lumière qui pulse doucement pour rester "très reconnaissable" (voir CLAUDE.md).
  if (level.crystal && !level.crystal.collected) {
    const cr = level.crystal;
    cr.mesh.rotation.y += dt * 0.9;
    cr.mesh.rotation.x = Math.sin(elapsed * 0.6) * 0.15;
    cr.mesh.position.y = cr.baseY + Math.sin(elapsed * 1.4) * 0.12;
    cr.light.position.copy(cr.mesh.position);
    cr.light.intensity = 1.2 + Math.sin(elapsed * 3) * 0.3;
  }

  for (const wf of level.waterfalls) wf.update(dt);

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

  // Hazards (voir SewersLevel.js pour la première vraie utilisation — Jungle a toujours
  // `level.hazards = []`, cette boucle ne fait donc rien pour elle) : chaque hazard peut poser
  // un `update(elapsed)` optionnel pour sa propre animation (ex. rotation d'un obstacle). Le
  // test de contact JOUEUR lui-même (mort au toucher) vit dans AdventureMode.js, pas ici — ce
  // fichier ne gère que l'ANIMATION visuelle, comme pour le reste de cette fonction.
  for (const hz of level.hazards || []) {
    if (hz.update) hz.update(elapsed);
  }

  // Portes pilotées par une vanne/un interrupteur (voir SewersLevel.js) : générique par
  // construction — ne connaît que `triggerPosition`/`triggerRadius`/`gateEntry`/`open`, jamais
  // un détail visuel propre à un niveau (couleur de vanne, etc.), délégué aux callbacks
  // optionnels `onOpen`/`onUpdate` posés par le niveau lui-même. Une porte ouverte le reste
  // (pas de reverrouillage, garde la mécanique simple — voir CLAUDE.md).
  for (const gate of level.gates || []) {
    if (!gate.open) {
      const dx = playerPos.x - gate.triggerPosition.x;
      const dz = playerPos.z - gate.triggerPosition.z;
      if (dx * dx + dz * dz <= gate.triggerRadius * gate.triggerRadius) {
        gate.open = true;
        if (gate.onOpen) gate.onOpen();
      }
    } else {
      if (gate.onUpdate) gate.onUpdate(dt);
      if (gate.gateEntry.solid) gate.gateEntry.solid = false;
      const sinkTo = gate.sinkTo ?? -3;
      if (gate.gateEntry.mesh.position.y > sinkTo) {
        gate.gateEntry.mesh.position.y -= dt * 3;
        gate.gateEntry.box.y -= dt * 3;
      }
    }
  }
}
