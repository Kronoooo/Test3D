import * as THREE from 'three';
import { Box } from './Collision.js';
import { addRuinPillar } from './Vegetation.js';
import { AdventureBoss } from './AdventureBoss.js';

// Niveau TEMPLE FINAL — 4e niveau de la campagne, accessible uniquement une fois les 3
// cristaux récupérés (vérifié par main.js/AdventureSave, pas par ce fichier — voir CLAUDE.md,
// "Mode Aventure (campagne)"). Contient désormais une vraie arène de boss (voir
// `src/game/AdventureBoss.js`) plutôt que l'ancien stub dont la `endZone` couvrait quasiment le
// point de spawn : un joueur qui débloquait ce niveau se retrouvait bascule en victoire en
// moins d'une frame, sans avoir rien vu ni combattu — c'était le vrai bug derrière "aucun accès
// au niveau/boss final" (l'accès EXISTAIT déjà, mais menait instantanément à un écran de fin
// sans contenu). Corrigé à la racine : ce niveau n'a plus de `endZone` franchissable du tout —
// AdventureMode.js le sait via `level.boss` et déclenche la victoire sur la MORT du boss (avec
// un court délai, voir AdventureMode.js), jamais via une zone au sol.
function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 1, metalness: 0, ...opts });
}

const MATS = {
  stone: mat(0x4a4256),
  stoneDark: mat(0x36303f),
  checkpoint: mat(0xd9a441, { emissive: 0x7a5c00, emissiveIntensity: 0.7 }),
};

function addPlatform(scene, platforms, { x, y, z, w, h, d, material, name = 'platform' }) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y + h / 2, z);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  const box = new Box(x, y, z, w, h, d);
  const entry = { box, solid: true, wall: false, mesh };
  platforms.push(entry);
  return entry;
}

// Torche murale : petit repère lumineux qui renforce l'ambiance "temple ancien" sans texture
// (voir CLAUDE.md, conventions du mode Aventure — aplats de couleur + `emissive`).
function addTorch(scene, x, y, z) {
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.9, 6), MATS.stoneDark);
  post.position.set(x, y + 0.45, z);
  post.castShadow = true;
  scene.add(post);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.32, 6), mat(0xffaa30, { emissive: 0xff6a10, emissiveIntensity: 1.3 }));
  flame.position.set(x, y + 1.05, z);
  scene.add(flame);
  const light = new THREE.PointLight(0xffaa50, 1.1, 6);
  light.position.set(x, y + 1.1, z);
  scene.add(light);
  return { flame, light, baseIntensity: 1.1 };
}

export function buildTempleLevel(scene) {
  const platforms = [];
  const collectibles = [];
  const checkpoints = [];
  const movingPlatforms = [];
  const fallingPlatforms = [];
  const enemySpawns = [];
  const hazards = [];
  const waterfalls = [];
  const moteSpots = [];

  const group = new THREE.Group();
  group.name = 'level-temple';
  scene.add(group);

  const voidFloor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), mat(0x0e0a14));
  voidFloor.rotation.x = -Math.PI / 2;
  voidFloor.position.y = -20;
  scene.add(voidFloor);

  // --- Approche : un court couloir avant l'arène, pour que le joueur ait le temps de
  // comprendre "j'arrive quelque part d'important" avant d'y être. ---
  addPlatform(scene, platforms, { x: 0, y: 0, z: 6, w: 8, h: 1, d: 6, material: MATS.stone, name: 'start' });
  addRuinPillar(scene, -3.2, 0.5, 6, { height: 2.6, radius: 0.3, material: MATS.stoneDark, seed: 61 });
  addRuinPillar(scene, 3.2, 0.5, 6, { height: 2.6, radius: 0.3, material: MATS.stoneDark, seed: 63 });
  addTorch(scene, -3.6, 0, 3);
  addTorch(scene, 3.6, 0, 3);

  // --- Arène du boss (grande plateforme circulaire simulée par un large carré, cohérent avec
  // le reste du projet — pas de géométrie circulaire pour la collision, voir Collision.js
  // (Box AABB uniquement)) : pilliers aux 4 coins (réutilise `addRuinPillar`, comme le stub
  // d'origine) + 2 piliers brisés supplémentaires pour la variété, torches, sol légèrement
  // surélevé pour marquer "ceci est un lieu différent". ---
  addPlatform(scene, platforms, { x: 0, y: 0, z: -8, w: 22, h: 1, d: 24, material: MATS.stone, name: 'arena' });
  addRuinPillar(scene, -9, 0.5, -1, { height: 3.4, radius: 0.4, material: MATS.stoneDark, seed: 51 });
  addRuinPillar(scene, 9, 0.5, -1, { height: 3.4, radius: 0.4, material: MATS.stoneDark, seed: 53 });
  addRuinPillar(scene, -9, 0.5, -16, { height: 3.4, radius: 0.4, material: MATS.stoneDark, seed: 55 });
  addRuinPillar(scene, 9, 0.5, -16, { height: 3.4, radius: 0.4, material: MATS.stoneDark, seed: 57 });
  addRuinPillar(scene, -5, 0.5, -19.5, { height: 1.6, radius: 0.35, material: MATS.stoneDark, seed: 65 }); // pilier brisé
  addRuinPillar(scene, 5.5, 0.5, -18.5, { height: 2.1, radius: 0.35, material: MATS.stoneDark, seed: 67 });
  for (const [tx, tz] of [[-8.5, -8], [8.5, -8], [0, 3.5]]) addTorch(scene, tx, 0, tz);

  // Décor d'arrière-plan spectaculaire (voir la demande) : quelques colonnes lointaines
  // suggérant un temple bien plus vaste que la seule arène jouable, sans coût de collision.
  const backdropMat = mat(0x241c30);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const bx = Math.cos(a) * 42;
    const bz = -8 + Math.sin(a) * 42;
    const h = 6 + (i % 3) * 2;
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, h, 6), backdropMat);
    col.position.set(bx, h / 2 - 20, bz);
    scene.add(col);
  }

  const totem = new THREE.Mesh(new THREE.ConeGeometry(0.4, 1.2, 4), MATS.checkpoint);
  totem.position.set(0, 1.6, -1);
  totem.castShadow = true;
  scene.add(totem);
  checkpoints.push({ id: 1, position: new THREE.Vector3(0, 1.6, -1), radius: 1.6, mesh: totem });

  // --- Boss : dort au fond de l'arène jusqu'à ce que le joueur franchisse `bossTrigger`
  // (voir AdventureMode.js, même patron que `bossTriggerZ` du FPS — pas de combat "dans le
  // dos" du joueur pendant qu'il traverse l'approche). `y: 1` = sommet du sol de l'arène (voir
  // `addPlatform`, `y + h/2` pour le mesh mais le TOP réel est `y + h` = 0 + 1 — AdventureBoss
  // n'a AUCUNE physique de sol (contrairement à Player.js) : sa position Y reste exactement
  // celle donnée ici tant qu'il ne saute/vole pas, donc elle doit correspondre exactement au
  // sol, pas être "à peu près au-dessus" comme `startPosition` du joueur (corrigé par la
  // gravité au premier frame, ce que le boss n'a pas). ---
  const boss = new AdventureBoss(scene, new THREE.Vector3(0, 1, -16));
  const bossTrigger = { x: 0, z: -6, radius: 4 };

  const startPosition = new THREE.Vector3(0, 1.2, 6);
  // `endZone` volontairement inatteignable (loin sous l'arène, jamais testée de toute façon —
  // voir AdventureMode.js, un niveau à boss ne vérifie plus `endZone` du tout) : gardée pour
  // respecter le contrat de retour commun à tous les niveaux, jamais lue en pratique ici.
  const endZone = { position: new THREE.Vector3(0, -50, -8), radius: 0.01 };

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
    crystal: null,
    boss,
    bossTrigger,
    // Voir GameState.js/AdventureMode.js : un combat de boss soutenu (plusieurs échanges,
    // contrairement à un ennemi normal évitable en un instant) mérite un budget de vies plus
    // généreux que les 3 niveaux précédents, sur la MÊME règle "un contact = mort".
    startingLives: 5,
    startPosition,
    endZone,
    totalGems: collectibles.length,
  };
}
