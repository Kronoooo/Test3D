import * as THREE from 'three';
import { Box } from '../../game/Collision.js';

// Niveau du mode FPS : géométrie + collisions, codé en dur comme Level.js/Circuit.js/
// City.js (voir CLAUDE.md, "Le niveau aventure et le circuit karting sont codés en dur").
// Réutilise directement les briques de collision de `Collision.js` (Box/findGroundY/
// isWallBlocked) plutôt que d'inventer un système dédié au FPS : les sols (y compris
// l'ascenseur, qui n'est qu'une "plateforme mobile" comme dans Level.js) et les murs/portes
// sont des entrées `{ box, solid, wall, mesh }` dans le même tableau `solids`, exactement
// la forme déjà attendue par `findGroundY`/`isWallBlocked`. Pas de collision de plafond
// (même simplification assumée que le reste du projet, voir docs/architecture.md,
// "Limite acceptée" du système de collision) : les plafonds sont posés assez haut pour que
// ça ne se sente jamais.
//
// Tracé : DÉPART -> COULOIR -> SALLE (clé rouge) -> PORTE ROUGE -> COULOIR (piège, coude)
// -> ZONE DE COMBAT (+ branche SECRÈTE) -> ASCENSEUR -> MEZZANINE/GRANDE SALLE (clé bleue)
// -> PORTE BLEUE -> FIN.

const WALL_H = 4.6; // hauteur de mur/plafond standard (généreuse : pas de collision plafond)
const BIG_WALL_H = 6.2; // mezzanine/grande salle, pour une vraie sensation de grande salle
const WALL_T = 0.4; // épaisseur des murs

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 1, metalness: 0, ...opts });
}

// Petite texture procédurale "basse résolution" (aucun fichier externe, voir ASSETS.md) :
// un canvas minuscule dessiné à la main puis échantillonné en NearestFilter (pas de
// filtrage bilinéaire) pour le côté "textures blocky" PS1 explicitement recherché, plutôt
// que les aplats de couleur unie des trois autres modes. Une poignée de matériaux
// singletons (comme `MATS` dans Level.js) réutilisés partout, jamais recréés par mur.
function blockyTexture(base, line, size = 8, gridEvery = 4) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = `#${base.toString(16).padStart(6, '0')}`;
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = `#${line.toString(16).padStart(6, '0')}`;
  for (let i = 0; i < size; i += gridEvery) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2);
  return tex;
}

// Signalétique de danger (sol toxique, COULOIR 2) : un panneau ne suffit pas à lui seul à
// se lire comme "danger" dans un couloir sombre à distance — on combine trois signaux
// redondants (bande de rayures jaune/noir au sol, panneaux d'avertissement verticaux,
// pulsation + bulles animées, voir updateFPSLevel/_updateHazards) plutôt qu'un seul,
// pour que le joueur comprenne AVANT de marcher dedans (voir CLAUDE.md, section FPS).
function warningSignTexture() {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f4d21c';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#1a1408';
  ctx.fillRect(0, 0, size, 3);
  ctx.fillRect(0, size - 3, size, 3);
  ctx.fillRect(0, 0, 3, size);
  ctx.fillRect(size - 3, 0, 3, size);
  ctx.beginPath();
  ctx.moveTo(size / 2, 6);
  ctx.lineTo(size - 7, size - 8);
  ctx.lineTo(7, size - 8);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#f4d21c';
  ctx.fillRect(size / 2 - 1, 12, 2, 8);
  ctx.fillRect(size / 2 - 1, 22, 2, 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  return tex;
}

function hazardStripeTexture() {
  const size = 16;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1a1408';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#f4d21c';
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.rotate(Math.PI / 4);
  ctx.fillRect(-size, -3, size * 2, 6);
  ctx.restore();
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 1);
  return tex;
}

const MATS = {
  wall: mat(0x4a4550, { map: blockyTexture(0x4a4550, 0x37333c) }),
  wallDark: mat(0x33303a, { map: blockyTexture(0x33303a, 0x232028) }),
  floor: mat(0x2c2a33, { map: blockyTexture(0x2c2a33, 0x211f27, 8, 2), roughness: 0.95 }),
  ceiling: mat(0x1c1a22),
  doorRed: mat(0xb02020, { emissive: 0x3a0808, emissiveIntensity: 0.6 }),
  doorBlue: mat(0x2050c0, { emissive: 0x081a3a, emissiveIntensity: 0.6 }),
  pillar: mat(0x55505c, { map: blockyTexture(0x55505c, 0x403c48) }),
  // Mare toxique : couleur plus acide (vert-jaune, pas le vert franc des lumières
  // d'ambiance voisines, pour ne pas se confondre avec elles) + émissivité pulsée par
  // `updateFPSLevel` (voir plus bas) pour un effet "bouillonnant" repérable de loin.
  hazard: mat(0x9aff2a, { emissive: 0x3a7a10, emissiveIntensity: 0.9, transparent: true, opacity: 0.88 }),
  hazardStripe: mat(0xf4d21c, { map: hazardStripeTexture(), emissive: 0x3a2a05, emissiveIntensity: 0.35 }),
  warningSign: mat(0xf4d21c, { map: warningSignTexture(), emissive: 0x4a3a08, emissiveIntensity: 0.7 }),
  signPole: mat(0x2a2a30),
  secretWall: mat(0x453f4d, { map: blockyTexture(0x453f4d, 0x352f3d) }), // visuellement ~identique au mur normal, volontairement (secret "loyal")
  elevator: mat(0x6a6472, { emissive: 0x1a1820, emissiveIntensity: 0.3 }),
  key: { red: mat(0xff3030, { emissive: 0x661010, emissiveIntensity: 0.9 }), blue: mat(0x3080ff, { emissive: 0x102a66, emissiveIntensity: 0.9 }) },
};

// Panneau d'avertissement bas-poly (poteau + pancarte texturée) : purement décoratif, pas
// ajouté à `solids`/`occluders` — on ne veut pas risquer de bloquer le joueur ou le tir
// avec un élément de signalétique, seulement le voir. `ry` oriente la pancarte vers le sens
// d'approche attendu du joueur.
function buildWarningSign(group, x, z, ry) {
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.3, 6), MATS.signPole);
  pole.position.set(x, 0.65, z);
  pole.castShadow = true;
  group.add(pole);
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.06), MATS.warningSign);
  board.position.set(x, 1.35, z);
  board.rotation.y = ry;
  board.castShadow = true;
  group.add(board);
}

function addSolid(scene, group, solids, occluders, { x, y, z, w, h, d, material, wall = false, name = 'solid', castShadow = true }) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y + h / 2, z);
  mesh.name = name;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  group.add(mesh);
  const box = new Box(x, y, z, w, h, d);
  const entry = { box, solid: true, wall, mesh };
  solids.push(entry);
  if (wall) occluders.push(mesh);
  return entry;
}

// Mesh purement visuel (sol/plafond décoratif), sans entrée de collision — le sol utilise
// déjà `findGroundY` via les entrées `wall:false` de `addSolid` pour la hauteur, ce helper
// sert aux plafonds (jamais de collision plafond, voir en-tête de fichier).
function addVisual(group, geo, material, x, y, z, ry = 0) {
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y, z);
  mesh.rotation.y = ry;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function addLight(group, color, x, y, z, intensity = 1.2, distance = 12) {
  const light = new THREE.PointLight(color, intensity, distance);
  light.position.set(x, y, z);
  group.add(light);
  return light;
}

// Silhouette distincte par type de power-up (santé/armure/munitions/arme secrète) pour
// qu'il soit identifiable au premier coup d'oeil, sans texte — voir CLAUDE.md, lisibilité.
function buildPowerupMesh(group, type, position) {
  let mesh;
  if (type === 'health') {
    const g = new THREE.Group();
    const ballMat = mat(0xffffff, { emissive: 0xff3050, emissiveIntensity: 0.6 });
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), ballMat));
    const crossMat = mat(0xff3050, { emissive: 0x660018, emissiveIntensity: 0.7 });
    const bar1 = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.12), crossMat);
    const bar2 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.4, 0.12), crossMat);
    g.add(bar1, bar2);
    mesh = g;
  } else if (type === 'armor') {
    mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), mat(0x4070c0, { emissive: 0x102a5a, emissiveIntensity: 0.5 }));
  } else if (type === 'weaponEnergy') {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 0), mat(0x4dd2ff, { emissive: 0x1a6a8a, emissiveIntensity: 0.8 })));
    g.add(new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.05, 6, 10), mat(0x1c2a34)));
    mesh = g;
  } else { // ammo
    mesh = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 0.3), mat(0xd9a441));
  }
  mesh.position.copy(position);
  mesh.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  group.add(mesh);
  return mesh;
}

export function buildFPSLevel(scene) {
  const group = new THREE.Group();
  group.name = 'fps-level';
  scene.add(group);

  const solids = []; // {box, solid, wall, mesh} — consommé par Collision.js (findGroundY/isWallBlocked)
  const occluders = []; // meshes de mur/porte pour le raycast (tir, ligne de vue IA)
  const doors = [];
  const keyPickups = [];
  const powerups = [];
  const hazards = [];
  const enemySpawns = [];

  // Sol + plafond d'une salle/couloir rectangulaire (centre cx,cz, largeur w en X,
  // profondeur d en Z), sans les murs (ajoutés séparément par segment pour ménager les
  // ouvertures de porte/couloir — voir plus bas).
  // `PAD` : léger débord du sol (et du plafond, purement cosmétique) au-delà des limites
  // "officielles" du segment. Les couloirs/salles sont raccordés par de nombreux calculs
  // de bornes indépendants (un par segment) — un débord généreux évite qu'un écart de
  // quelques dizaines de cm entre deux calculs ne laisse un trou dans le sol (bug trouvé
  // par simulation de traversée complète : sans lui, un vide de 1m sous la porte rouge
  // faisait tomber le joueur à l'infini — voir docs/architecture.md). Les MURS, eux,
  // restent précis (un débord y créerait de fausses collisions dans les ouvertures).
  const PAD = 0.6;
  function addFloorAndCeiling(cx, cz, w, d, floorY = 0, height = WALL_H, floorMat = MATS.floor) {
    addSolid(scene, group, solids, occluders, { x: cx, y: floorY - 0.5, z: cz, w: w + PAD, h: 1, d: d + PAD, material: floorMat, wall: false, name: 'floor' });
    addVisual(group, new THREE.PlaneGeometry(w + PAD, d + PAD), MATS.ceiling, cx, floorY + height, cz, 0).rotation.x = Math.PI / 2;
  }

  function wallSeg(cx, cz, w, d, floorY = 0, height = WALL_H, material = MATS.wall) {
    return addSolid(scene, group, solids, occluders, { x: cx, y: floorY, z: cz, w, h: height, d, material, wall: true, name: 'wall' });
  }

  // ==========================================================================
  // DÉPART
  // ==========================================================================
  const START = { x0: -5, x1: 5, z0: -5, z1: 5 }; // salle 10x10 ; tout le niveau s'étend vers -Z depuis ici
  addFloorAndCeiling(0, 0, 10, 10);
  wallSeg(0, START.z1, 10, WALL_T, 0); // mur "derrière" le spawn (z positif)
  wallSeg(START.x0, 0, WALL_T, 10, 0); // mur ouest
  wallSeg(START.x1, 0, WALL_T, 10, 0); // mur est
  // Mur côté -Z avec ouverture centrale (largeur 4) vers le couloir 1 : le niveau se
  // développe entièrement vers les Z négatifs à partir d'ici (voir C1/RA/... plus bas).
  wallSeg(-3.5, START.z0, 3, WALL_T, 0);
  wallSeg(3.5, START.z0, 3, WALL_T, 0);
  addLight(group, 0xfff2c0, 0, 3.5, 0, 1.4, 14);
  const startPosition = new THREE.Vector3(0, 0, 3);
  // `FirstPersonCamera` ne suit pas la convention forward(yaw)=(sin yaw, cos yaw) des 3
  // autres modes (elle pilote camera.rotation directement plutôt que via lookAt(), voir
  // CLAUDE.md "Vue et tir (FPS)") : sa formule réelle est forward(yaw)=(-sin yaw,-cos yaw),
  // donc yaw=0 (pas Math.PI) regarde vers -Z. Vérifié contre `camera.matrixWorld` — voir
  // FirstPersonCamera.js. Avec Math.PI ici, le joueur spawnait face au mur du fond (à peine
  // 2m derrière lui) plutôt que vers le couloir (8m devant, voir START/C1 plus haut) : bug
  // de spawn trouvé et corrigé (voir CLAUDE.md, "Pièges connus").
  const startYaw = 0; // face -Z, vers l'ouverture x:[-2,2] du mur sud -> couloir 1

  // ==========================================================================
  // COULOIR 1 : DÉPART -> SALLE A
  // ==========================================================================
  const C1 = { z0: START.z0, z1: -19, x0: -2, x1: 2 }; // x:[-2,2] z:[-5,-19]
  addFloorAndCeiling(0, (C1.z0 + C1.z1) / 2, 4, C1.z0 - C1.z1);
  wallSeg(C1.x0, (C1.z0 + C1.z1) / 2, WALL_T, C1.z0 - C1.z1, 0);
  wallSeg(C1.x1, (C1.z0 + C1.z1) / 2, WALL_T, C1.z0 - C1.z1, 0);
  addLight(group, 0xbcd0ff, 0, 3, -12, 1.0, 12);

  // ==========================================================================
  // SALLE A ("SALLE") : clé rouge, 1er ennemi (mêlée)
  // ==========================================================================
  const RA = { x0: -8, x1: 8, z0: C1.z1, z1: -33 }; // z:[-19,-33]
  addFloorAndCeiling(0, (RA.z0 + RA.z1) / 2, 16, RA.z0 - RA.z1);
  wallSeg(RA.x0, (RA.z0 + RA.z1) / 2, WALL_T, RA.z0 - RA.z1, 0);
  wallSeg(RA.x1, (RA.z0 + RA.z1) / 2, WALL_T, RA.z0 - RA.z1, 0);
  // mur nord de la salle A, avec l'ouverture qui rejoint le couloir 1 (déjà x:[-2,2])
  wallSeg(-5, RA.z0, 6, WALL_T, 0);
  wallSeg(5, RA.z0, 6, WALL_T, 0);
  // mur sud (fond de salle), ouverture centrale vers la porte rouge
  wallSeg(-5, RA.z1, 6, WALL_T, 0);
  wallSeg(5, RA.z1, 6, WALL_T, 0);
  // Piliers décoratifs (aussi des obstacles/couvertures et bloqueurs de ligne de vue)
  addSolid(scene, group, solids, occluders, { x: -4.5, y: 0, z: -23, w: 1.4, h: WALL_H, d: 1.4, material: MATS.pillar, wall: true, name: 'pillar' });
  addSolid(scene, group, solids, occluders, { x: 4.5, y: 0, z: -23, w: 1.4, h: WALL_H, d: 1.4, material: MATS.pillar, wall: true, name: 'pillar' });
  addLight(group, 0xffd9a0, -4.5, 3.5, -23, 1.0, 8);
  addLight(group, 0xffd9a0, 4.5, 3.5, -23, 1.0, 8);
  addLight(group, 0xff5555, 0, 3, -29, 0.9, 8); // ambiance rougeâtre près de la porte

  keyPickups.push({ id: 'red', color: 'red', position: new THREE.Vector3(5.5, 1, -27), radius: 0.9, collected: false, mesh: null });
  enemySpawns.push({ type: 'melee', position: new THREE.Vector3(-4, 0, -27) });

  // ==========================================================================
  // PORTE ROUGE (verrouillée, nécessite la clé rouge)
  // ==========================================================================
  const doorRedZ = RA.z1 - 0.5;
  const doorRedEntry = addSolid(scene, group, solids, occluders, { x: 0, y: 0, z: doorRedZ, w: 4, h: WALL_H, d: WALL_T, material: MATS.doorRed, wall: true, name: 'door-red', castShadow: false });
  doors.push({ id: 'red', entry: doorRedEntry, locked: 'red', open: false, timer: 0, closedY: 0, openY: WALL_H - 0.15 });

  // ==========================================================================
  // COULOIR 2 : coude en L, piège (sol toxique) — donne le sentiment labyrinthique
  // ==========================================================================
  // Toutes les ouvertures ci-dessous sont définies UNE fois par des constantes partagées
  // entre les deux segments qu'elles relient (plutôt que recalculées indépendamment de
  // chaque côté), pour éviter le genre de décalage trouvé par simulation de traversée
  // complète (un mur "avec ouverture" légèrement désaligné avec l'ouverture du segment
  // voisin bloque le passage ou laisse un trou dans le sol) — voir docs/architecture.md.
  const CORNER_Z0 = -42; // bord le plus profond du coude (= C2B.z1)
  const CORNER_Z1 = -38; // bord du coude côté couloir nord-sud (= C2B.z0)
  const C2A = { x0: -2, x1: 2, z0: doorRedZ - 0.5, z1: CORNER_Z0 }; // segment nord-sud
  addFloorAndCeiling(0, (C2A.z0 + C2A.z1) / 2, 4, C2A.z0 - C2A.z1);
  wallSeg(C2A.x0, (C2A.z0 + C2A.z1) / 2, WALL_T, C2A.z0 - C2A.z1, 0); // mur ouest, plein
  // Mur est : solide de la porte jusqu'à CORNER_Z1, ouvert au-delà (raccord avec C2B).
  wallSeg(C2A.x1, (C2A.z0 + CORNER_Z1) / 2, WALL_T, C2A.z0 - CORNER_Z1, 0);

  const hazardCz = (C2A.z0 - 3 + C2A.z1) / 2;
  const hazardDepth = (C2A.z0 - C2A.z1) - 6;
  const hazardWidth = 3.4;
  hazards.push({ box: new Box(0, 0, hazardCz, hazardWidth, 0.2, hazardDepth), dps: 14 });
  addVisual(group, new THREE.PlaneGeometry(hazardWidth, hazardDepth), MATS.hazard, 0, 0.03, hazardCz, -Math.PI / 2 + Math.PI).rotation.x = -Math.PI / 2;
  addLight(group, 0x9aff2a, 0, 1.5, hazardCz, 1.2, 9);
  // Signalétique (voir en-tête MATS/buildWarningSign) : bande de rayures jaune/noir sur les
  // deux bords longs de la mare + 2 panneaux plantés juste AVANT le bord nord (côté porte
  // rouge, sens d'approche du joueur) — le tout doit se voir avant de marcher dans le
  // liquide, pas seulement une fois dedans.
  addVisual(group, new THREE.PlaneGeometry(0.3, hazardDepth + 0.6), MATS.hazardStripe, -hazardWidth / 2 - 0.1, 0.04, hazardCz).rotation.x = -Math.PI / 2;
  addVisual(group, new THREE.PlaneGeometry(0.3, hazardDepth + 0.6), MATS.hazardStripe, hazardWidth / 2 + 0.1, 0.04, hazardCz).rotation.x = -Math.PI / 2;
  buildWarningSign(group, -1.5, hazardCz + hazardDepth / 2 + 1.5, 0);
  buildWarningSign(group, 1.5, hazardCz + hazardDepth / 2 + 1.5, 0);

  const C2B = { x0: C2A.x1, x1: 10, z0: CORNER_Z1, z1: CORNER_Z0 }; // segment est-ouest (le coude)
  addFloorAndCeiling((C2B.x0 + C2B.x1) / 2, (C2B.z0 + C2B.z1) / 2, C2B.x1 - C2B.x0, C2B.z0 - C2B.z1);
  // Mur nord PLEIN : le raccord avec C2A se fait via le mur est de C2A ci-dessus (x=2),
  // pas via celui-ci — lui laisser une ouverture ici serait un second trou inutile
  // donnant sur du vide (piège rencontré dans la 1ère version de ce fichier).
  wallSeg((C2B.x0 + C2B.x1) / 2, C2B.z0, C2B.x1 - C2B.x0, WALL_T, 0);
  // Mur sud : ouvert sur la portion partagée avec la zone de combat (ENTRANCE_X0/X1).
  const ENTRANCE_X0 = 3.5;
  const ENTRANCE_X1 = 8.5;
  wallSeg((C2B.x0 + ENTRANCE_X0) / 2, C2B.z1, ENTRANCE_X0 - C2B.x0, WALL_T, 0);
  wallSeg((ENTRANCE_X1 + C2B.x1) / 2, C2B.z1, C2B.x1 - ENTRANCE_X1, WALL_T, 0);

  // ==========================================================================
  // ZONE DE COMBAT
  // ==========================================================================
  const CZ = { x0: C2B.x0, x1: C2B.x0 + 24, z0: C2B.z1, z1: -62 };
  const czCx = (CZ.x0 + CZ.x1) / 2;
  const czCz = (CZ.z0 + CZ.z1) / 2;
  addFloorAndCeiling(czCx, czCz, CZ.x1 - CZ.x0, CZ.z0 - CZ.z1, 0, BIG_WALL_H);
  // Dalle de raccord généreuse sur tout le coin C2B/CZ (x:[C2B.x0,C2B.x1], z autour de
  // CORNER_Z0) : un joueur qui coupe le virage en diagonale (plutôt que de passer
  // précisément par l'ouverture ENTRANCE_X0/X1) tombait dans un vide au coin nord-est de
  // C2B, ni couvert par le sol de C2B (bordé à x<=10) ni par celui de CZ (bordé à
  // z<=CZ.z0=-42) — trouvé par simulation de traversée complète, voir docs/architecture.md.
  addSolid(scene, group, solids, occluders, { x: (C2B.x0 + CZ.x1) / 2, y: -0.5, z: CORNER_Z0, w: (CZ.x1 - C2B.x0) + 2, h: 1, d: 10, material: MATS.floor, wall: false, name: 'floor', castShadow: false });
  // Mur nord : même ouverture ENTRANCE_X0/X1 que le mur sud de C2B ci-dessus (raccord).
  wallSeg((CZ.x0 + ENTRANCE_X0) / 2, CZ.z0, ENTRANCE_X0 - CZ.x0, WALL_T, 0, BIG_WALL_H);
  wallSeg((ENTRANCE_X1 + CZ.x1) / 2, CZ.z0, CZ.x1 - ENTRANCE_X1, WALL_T, 0, BIG_WALL_H);
  // Mur ouest en 2 tronçons : laisse un passage de 6m (czCz +/- 3) vers la branche
  // secrète — SANS ce trou, le vrai mur plein bloquerait le passage avant même d'atteindre
  // `secretWallMesh` (qui n'est que visuel, voir plus bas), rendant le secret inaccessible
  // (bug trouvé et corrigé par la simulation "traversée complète du niveau", voir
  // docs/architecture.md).
  wallSeg(CZ.x0, (CZ.z0 + (czCz + 3)) / 2, WALL_T, CZ.z0 - (czCz + 3), 0, BIG_WALL_H);
  wallSeg(CZ.x0, ((czCz - 3) + CZ.z1) / 2, WALL_T, (czCz - 3) - CZ.z1, 0, BIG_WALL_H);
  wallSeg(CZ.x1, czCz, WALL_T, CZ.z0 - CZ.z1, 0, BIG_WALL_H);
  // Mur sud : ouverture centrée sur l'ascenseur (voir plus bas, elevatorCx = czCx),
  // largeur 6 pour englober confortablement sa plateforme (4.4m) + sa marge d'approche.
  wallSeg((CZ.x0 + czCx - 3) / 2, CZ.z1, czCx - 3 - CZ.x0, WALL_T, 0, BIG_WALL_H);
  wallSeg((czCx + 3 + CZ.x1) / 2, CZ.z1, CZ.x1 - (czCx + 3), WALL_T, 0, BIG_WALL_H);

  addSolid(scene, group, solids, occluders, { x: czCx - 4, y: 0, z: czCz + 2, w: 1.6, h: BIG_WALL_H, d: 1.6, material: MATS.pillar, wall: true, name: 'pillar' });
  addSolid(scene, group, solids, occluders, { x: czCx + 5, y: 0, z: czCz - 3, w: 1.6, h: BIG_WALL_H, d: 1.6, material: MATS.pillar, wall: true, name: 'pillar' });
  addLight(group, 0xffaa55, czCx, 4.5, czCz, 1.3, 16);
  addLight(group, 0xff4040, czCx - 6, 3, czCz - 6, 1.0, 8);

  enemySpawns.push({ type: 'ranged', position: new THREE.Vector3(czCx + 6, 0, czCz - 6) });
  enemySpawns.push({ type: 'melee', position: new THREE.Vector3(czCx - 6, 0, czCz + 4) });
  powerups.push({ type: 'health', position: new THREE.Vector3(czCx, 1, czCz), radius: 0.9, collected: false, mesh: null });

  // --- Branche secrète (mur "loyal", visuellement quasi identique, simplement non solide) ---
  const secretX = CZ.x0;
  const secretRoom = { x0: secretX - 6, x1: secretX, z0: czCz - 3, z1: czCz + 3 };
  addFloorAndCeiling((secretRoom.x0 + secretRoom.x1) / 2, czCz, 6, 6);
  wallSeg(secretRoom.x0, czCz, WALL_T, 6, 0);
  wallSeg((secretRoom.x0 + secretRoom.x1) / 2, secretRoom.z0, 6, WALL_T, 0);
  wallSeg((secretRoom.x0 + secretRoom.x1) / 2, secretRoom.z1, 6, WALL_T, 0);
  // Le "mur" côté zone de combat existe visuellement (mêmes matériaux) mais n'est PAS
  // solide : le joueur peut le traverser en marchant simplement dessus, sans bouton ni
  // interaction — secret "à l'ancienne", récompense l'exploration plutôt qu'un indice.
  const secretWallMesh = new THREE.Mesh(new THREE.BoxGeometry(WALL_T, WALL_H, 6), MATS.secretWall);
  secretWallMesh.position.set(secretX, WALL_H / 2, czCz);
  secretWallMesh.receiveShadow = true;
  group.add(secretWallMesh);
  const secretTrigger = { box: new Box(secretX, 0, czCz, 2, WALL_H, 6), revealed: false };
  powerups.push({ type: 'armor', position: new THREE.Vector3(secretRoom.x0 + 2, 1, czCz - 1.5), radius: 0.9, collected: false, mesh: null });
  powerups.push({ type: 'weaponEnergy', position: new THREE.Vector3(secretRoom.x0 + 2, 1, czCz + 1.5), radius: 0.9, collected: false, mesh: null });
  addLight(group, 0x8a6bff, (secretRoom.x0 + secretRoom.x1) / 2, 2.6, czCz, 0.9, 7);

  // ==========================================================================
  // ASCENSEUR : de la zone de combat (y=0) à la mezzanine (y=ELEVATOR_TOP)
  // ==========================================================================
  const ELEVATOR_TOP = 8;
  const elevatorCx = czCx;
  const elevatorCz = CZ.z1 - 3;
  // Dalle de raccord entre le sol de la zone de combat et la plateforme d'ascenseur : les
  // deux sols sont dimensionnés/positionnés indépendamment (un bord "officiel" à CZ.z1, un
  // autre à elevatorCz +/- 2.2) et un écart de quelques dizaines de cm entre les deux
  // suffit à laisser tomber le joueur à l'infini (bug trouvé par simulation de traversée
  // complète — voir docs/architecture.md) ; cette dalle, volontairement large, garantit le
  // recouvrement plutôt que de dépendre d'un calcul de bornes exact.
  addSolid(scene, group, solids, occluders, { x: elevatorCx, y: -0.5, z: (CZ.z1 + elevatorCz) / 2, w: 6, h: 1, d: Math.abs(CZ.z1 - elevatorCz) + 2, material: MATS.floor, wall: false, name: 'floor', castShadow: false });
  const elevatorGeo = new THREE.BoxGeometry(4.4, 0.4, 4.4);
  const elevatorMesh = new THREE.Mesh(elevatorGeo, MATS.elevator);
  elevatorMesh.position.set(elevatorCx, 0.2, elevatorCz);
  elevatorMesh.castShadow = true;
  elevatorMesh.receiveShadow = true;
  group.add(elevatorMesh);
  const elevatorBox = new Box(elevatorCx, 0, elevatorCz, 4.4, 0.4, 4.4);
  const elevatorEntry = { box: elevatorBox, solid: true, wall: false, mesh: elevatorMesh };
  solids.push(elevatorEntry);
  // Pas de puits fermé par des murs : la plateforme est simplement entourée de vide (comme
  // les précipices du mode aventure) — un joueur qui en descend tombe et prend des dégâts
  // de chute (voir FPSPlayer) au lieu d'être physiquement bloqué par une boîte à ouvertures
  // percées à 2 hauteurs différentes (bas/haut), plus simple et sans risque de désalignement
  // (piège rencontré en écrivant ce fichier, voir docs/architecture.md).
  addLight(group, 0xbcd0ff, elevatorCx, 3, elevatorCz, 1.0, 8);
  const elevator = { entry: elevatorEntry, mesh: elevatorMesh, box: elevatorBox, restY: 0, topY: ELEVATOR_TOP, state: 'idle', timer: 0 };

  // ==========================================================================
  // MEZZANINE / GRANDE SALLE : clé bleue, ennemi lourd, porte finale
  // ==========================================================================
  const GS = { x0: elevatorCx - 12, x1: elevatorCx + 12, z0: elevatorCz - 2, z1: elevatorCz - 26 };
  const gsCx = (GS.x0 + GS.x1) / 2;
  const gsCz = (GS.z0 + GS.z1) / 2;
  // Dalle de raccord haut d'ascenseur <-> mezzanine (même précaution que côté zone de
  // combat plus haut : deux sols bornés indépendamment, débord généreux plutôt qu'un
  // calcul de bornes exact).
  addSolid(scene, group, solids, occluders, { x: elevatorCx, y: ELEVATOR_TOP - 0.5, z: (elevatorCz + GS.z0) / 2, w: 6, h: 1, d: Math.abs(elevatorCz - GS.z0) + 2, material: MATS.wallDark, wall: false, name: 'floor', castShadow: false });
  addFloorAndCeiling(gsCx, gsCz, GS.x1 - GS.x0, GS.z0 - GS.z1, ELEVATOR_TOP, BIG_WALL_H, MATS.wallDark);
  wallSeg(GS.x0, gsCz, WALL_T, GS.z0 - GS.z1, ELEVATOR_TOP, BIG_WALL_H);
  wallSeg(GS.x1, gsCz, WALL_T, GS.z0 - GS.z1, ELEVATOR_TOP, BIG_WALL_H);
  // Mur nord : ouverture de 6m centrée sur gsCx (= elevatorCx, la plateforme fait 4.4m).
  wallSeg((GS.x0 + gsCx - 3) / 2, GS.z0, (gsCx - 3) - GS.x0, WALL_T, ELEVATOR_TOP, BIG_WALL_H);
  wallSeg((gsCx + 3 + GS.x1) / 2, GS.z0, GS.x1 - (gsCx + 3), WALL_T, ELEVATOR_TOP, BIG_WALL_H);
  // Mur sud : ouverture de 5m centrée sur gsCx, comblée exactement par la porte bleue
  // (w:5, voir plus bas) une fois celle-ci placée.
  wallSeg((GS.x0 + gsCx - 2.5) / 2, GS.z1, (gsCx - 2.5) - GS.x0, WALL_T, ELEVATOR_TOP, BIG_WALL_H);
  wallSeg((gsCx + 2.5 + GS.x1) / 2, GS.z1, GS.x1 - (gsCx + 2.5), WALL_T, ELEVATOR_TOP, BIG_WALL_H);

  addSolid(scene, group, solids, occluders, { x: gsCx - 6, y: ELEVATOR_TOP, z: gsCz + 4, w: 1.8, h: BIG_WALL_H, d: 1.8, material: MATS.pillar, wall: true, name: 'pillar' });
  addSolid(scene, group, solids, occluders, { x: gsCx + 6, y: ELEVATOR_TOP, z: gsCz + 4, w: 1.8, h: BIG_WALL_H, d: 1.8, material: MATS.pillar, wall: true, name: 'pillar' });
  addSolid(scene, group, solids, occluders, { x: gsCx - 6, y: ELEVATOR_TOP, z: gsCz - 6, w: 1.8, h: BIG_WALL_H, d: 1.8, material: MATS.pillar, wall: true, name: 'pillar' });
  addSolid(scene, group, solids, occluders, { x: gsCx + 6, y: ELEVATOR_TOP, z: gsCz - 6, w: 1.8, h: BIG_WALL_H, d: 1.8, material: MATS.pillar, wall: true, name: 'pillar' });
  addLight(group, 0xffe8b0, gsCx, ELEVATOR_TOP + 4.5, gsCz, 1.5, 20);
  addLight(group, 0x4060ff, gsCx, ELEVATOR_TOP + 2, GS.z1 + 4, 1.1, 10);

  keyPickups.push({ id: 'blue', color: 'blue', position: new THREE.Vector3(gsCx, ELEVATOR_TOP + 1, gsCz + 8), radius: 0.9, collected: false, mesh: null });
  enemySpawns.push({ type: 'heavy', position: new THREE.Vector3(gsCx, ELEVATOR_TOP, gsCz - 8) });
  powerups.push({ type: 'ammo', position: new THREE.Vector3(gsCx - 7, ELEVATOR_TOP + 1, gsCz - 2), radius: 0.9, collected: false, mesh: null });
  powerups.push({ type: 'ammo', position: new THREE.Vector3(gsCx + 7, ELEVATOR_TOP + 1, gsCz - 2), radius: 0.9, collected: false, mesh: null });

  // ==========================================================================
  // PORTE BLEUE + FIN
  // ==========================================================================
  const doorBlueZ = GS.z1 - 0.5;
  const doorBlueEntry = addSolid(scene, group, solids, occluders, { x: gsCx, y: ELEVATOR_TOP, z: doorBlueZ, w: 5, h: BIG_WALL_H, d: WALL_T, material: MATS.doorBlue, wall: true, name: 'door-blue', castShadow: false });
  doors.push({ id: 'blue', entry: doorBlueEntry, locked: 'blue', open: false, timer: 0, closedY: ELEVATOR_TOP, openY: ELEVATOR_TOP + BIG_WALL_H - 0.2 });
  // Dalle de raccord sous le seuil de la porte bleue (même précaution que les deux autres
  // raccords ci-dessus).
  addSolid(scene, group, solids, occluders, { x: gsCx, y: ELEVATOR_TOP - 0.5, z: doorBlueZ, w: 6, h: 1, d: 2, material: MATS.wallDark, wall: false, name: 'floor', castShadow: false });

  // Cette salle est aussi l'arène du boss (voir Boss.js/FPSMode._updateBoss) : on garde sa
  // géométrie (10x10, déjà généreuse pour un combat) intentionnellement inchangée plutôt
  // que de l'agrandir, pour ne pas risquer de rouvrir un des raccords de sol/mur déjà
  // validés par simulation de traversée complète (voir docs/architecture.md et CLAUDE.md,
  // "Pièges connus") pour un simple gain cosmétique de superficie.
  const END = { x0: gsCx - 5, x1: gsCx + 5, z0: doorBlueZ - 0.5, z1: doorBlueZ - 11 };
  addFloorAndCeiling(gsCx, (END.z0 + END.z1) / 2, 10, END.z0 - END.z1, ELEVATOR_TOP, BIG_WALL_H, MATS.wallDark);
  wallSeg(END.x0, (END.z0 + END.z1) / 2, WALL_T, END.z0 - END.z1, ELEVATOR_TOP, BIG_WALL_H);
  wallSeg(END.x1, (END.z0 + END.z1) / 2, WALL_T, END.z0 - END.z1, ELEVATOR_TOP, BIG_WALL_H);
  wallSeg(gsCx, END.z1, 10, WALL_T, ELEVATOR_TOP, BIG_WALL_H);
  addLight(group, 0x8affb0, gsCx, ELEVATOR_TOP + 3.5, (END.z0 + END.z1) / 2, 1.4, 12);
  addLight(group, 0xff3020, END.x0 + 1.5, ELEVATOR_TOP + 2, END.z1 + 1.5, 1.1, 9);
  addLight(group, 0xff3020, END.x1 - 1.5, ELEVATOR_TOP + 2, END.z1 + 1.5, 1.1, 9);
  // `endZone` n'est plus ce qui déclenche la victoire (voir bossTriggerZ/bossSpawn plus bas et
  // FPSMode._updateBoss) — la victoire dépend de la mort du boss, pas d'une position atteinte.
  // Gardé tel quel (position repère du fond de la salle finale) plutôt que retiré : aucun risque
  // à le laisser, et un futur mode/variante pourrait vouloir un point de repère générique de fin
  // de niveau sans dépendre du boss.
  const endZone = { position: new THREE.Vector3(gsCx, ELEVATOR_TOP, END.z1 + 2), radius: 3 };
  // Le boss apparaît au fond de la salle (loin de la porte bleue) ; l'arène se déclenche
  // quand le joueur a franchi la porte et est réellement entré dans la pièce (pas au seuil,
  // pour laisser le temps de voir la porte se refermer visuellement derrière soi).
  const bossSpawn = new THREE.Vector3(gsCx, ELEVATOR_TOP, END.z1 + 2.5);
  const bossTriggerZ = doorBlueZ - 3;

  // --- Meshes des clés et power-ups (les .push() ci-dessus ne posent que les données) ---
  for (const key of keyPickups) {
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.4, 0), MATS.key[key.color]);
    m.position.copy(key.position);
    m.castShadow = true;
    group.add(m);
    key.mesh = m;
    addLight(group, key.color === 'red' ? 0xff5050 : 0x5090ff, key.position.x, key.position.y + 0.6, key.position.z, 0.7, 4);
  }
  for (const p of powerups) {
    p.mesh = buildPowerupMesh(group, p.type, p.position);
  }

  return {
    group,
    solids,
    occluders,
    doors,
    keyPickups,
    powerups,
    hazards,
    enemySpawns,
    elevator,
    secretTrigger,
    startPosition,
    startYaw,
    endZone,
    bossSpawn,
    bossTriggerZ,
  };
}

// Anime portes (ouverture/fermeture verticale une fois déverrouillées) et ascenseur —
// même patron que `updateLevelAnimations` dans Level.js (plateformes mobiles/qui tombent).
export function updateFPSLevel(level, dt, playerPosition) {
  const elapsed = performance.now() / 1000;
  // Pulsation "bouillonnante" de la mare toxique — matériau singleton (voir MATS), anime
  // toutes les instances de mare du niveau d'un coup, cohérent avec le reste du fichier.
  MATS.hazard.emissiveIntensity = 0.65 + Math.sin(elapsed * 3) * 0.3;

  for (const key of level.keyPickups) {
    if (key.collected) continue;
    key.mesh.rotation.y += dt * 1.8;
    key.mesh.position.y = key.position.y + Math.sin(elapsed * 2 + key.position.x) * 0.12;
  }
  for (const p of level.powerups) {
    if (p.collected) continue;
    p.mesh.rotation.y += dt * 1.4;
    p.mesh.position.y = p.position.y + Math.sin(elapsed * 2 + p.position.x) * 0.1;
  }

  for (const door of level.doors) {
    if (door.open) {
      door.timer = Math.min(1, door.timer + dt * 1.2);
    } else if (door.timer > 0 && !door.forceClosed) {
      door.timer = Math.max(0, door.timer - dt * 1.2);
    }
    const y = THREE.MathUtils.lerp(door.closedY, door.openY, door.timer);
    door.entry.box.y = y;
    door.entry.mesh.position.y = y + door.entry.box.h / 2;
    door.entry.solid = door.timer < 0.98; // quasi ouverte -> ne bloque plus le passage
  }

  const el = level.elevator;
  if (el.state === 'idle') {
    if (el.box.containsXZ(playerPosition.x, playerPosition.z) && Math.abs(playerPosition.y - el.box.y) < 1.2) {
      el.timer += dt;
      if (el.timer > 0.6) { el.state = 'rising'; el.timer = 0; }
    } else {
      el.timer = 0;
    }
  } else if (el.state === 'rising') {
    const y = THREE.MathUtils.lerp(el.restY, el.topY, Math.min(1, el.timer / 6));
    el.box.y = y;
    el.mesh.position.y = y + el.box.h / 2;
    el.timer += dt;
    if (el.timer >= 6) el.state = 'top';
  }

  if (!level.secretTrigger.revealed) {
    const t = level.secretTrigger.box;
    if (Math.abs(playerPosition.x - t.x) < t.w / 2 + 0.6 && Math.abs(playerPosition.z - t.z) < t.d / 2) {
      level.secretTrigger.revealed = true;
    }
  }
}
