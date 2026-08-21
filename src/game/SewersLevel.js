import * as THREE from 'three';
import { Box } from './Collision.js';
import { makeCrystal } from './Level.js';
import { scatterFerns, addLiana, addFallenLog } from './Vegetation.js';
import { rustyMetalTexture, toxicSludgeTexture, gratePatternTexture } from './SewersTextures.js';

// Niveau ÉGOUTS — 2e niveau de la campagne (voir CLAUDE.md, "Mode Aventure (campagne)").
// Même contrat de retour que `buildLevel()` (Level.js, niveau Jungle) : `AdventureMode.js`
// consomme ce niveau de façon générique, sans savoir qu'il s'agit des égouts. Introduit les
// nouvelles mécaniques du brief (eau toxique, vannes/interrupteurs, vapeur, obstacle rotatif)
// PROGRESSIVEMENT (une par section), pas toutes en même temps — voir CLAUDE.md, "ne pas
// surcharger, gameplay lisible".

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 1, metalness: 0, ...opts });
}

function texturedMat(texture, repeat, opts = {}) {
  texture.repeat.set(repeat, repeat);
  return new THREE.MeshStandardMaterial({ map: texture, color: 0xffffff, flatShading: true, roughness: 1, metalness: 0, ...opts });
}

const rustyTex = rustyMetalTexture(0x5a6068);
const grateTex = gratePatternTexture(0x3a4048);
const sludgeTex = toxicSludgeTexture();

const MATS = {
  metal: texturedMat(rustyTex, 2),
  grate: texturedMat(grateTex, 1.5),
  sludgeFloor: new THREE.MeshStandardMaterial({ map: sludgeTex, flatShading: true, roughness: 0.6, metalness: 0, emissive: 0x2a5a1a, emissiveIntensity: 0.4 }),
  pipe: mat(0x6a7078),
  pipeDark: mat(0x3a4046),
  moving: mat(0xff8fd0),
  falling: mat(0xff7043),
  secret: mat(0xb26bff),
  checkpoint: mat(0x4dffe0, { emissive: 0x1a9977, emissiveIntensity: 0.8 }),
  crate: mat(0xc98a4b),
  gate: mat(0x8a2020, { emissive: 0x3a0808, emissiveIntensity: 0.4 }),
  valveOn: mat(0x4dff6e, { emissive: 0x1a7a30, emissiveIntensity: 0.9 }),
  valveOff: mat(0xffd400, { emissive: 0x7a5c00, emissiveIntensity: 0.6 }),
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

// Tuyau décoratif (pas de collision — les murs de tunnel utilisent `addPlatform({wall:true})`
// séparément) le long d'un segment, avec quelques anneaux/vannes pour casser la monotonie.
function addPipeRun(scene, x, y, z, length, rotationY = 0, radius = 0.22) {
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 8), MATS.pipe);
  pipe.rotation.z = Math.PI / 2;
  pipe.rotation.y = rotationY;
  pipe.position.set(x, y, z);
  pipe.castShadow = true;
  scene.add(pipe);
  return pipe;
}

// Panneau d'avertissement simple (réutilise une géométrie plaque+pied, même esprit que le
// triple signal FPS pour le sol toxique — voir CLAUDE.md "Vue et tir (FPS)") : jamais solide.
function addWarningSign(scene, x, y, z, rotationY = 0) {
  const group = new THREE.Group();
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.1, 6), MATS.pipeDark);
  post.position.y = 0.55;
  group.add(post);
  const plank = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.55, 0.06), MATS.warning);
  plank.position.y = 1.05;
  group.add(plank);
  group.position.set(x, y, z);
  group.rotation.y = rotationY;
  group.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
  scene.add(group);
  return group;
}

// Vanne/interrupteur (voir mécanique "gate" plus bas) : bascule visuellement (couleur + légère
// rotation de la roue) selon `getState()`, purement décoratif — la logique d'activation vit
// dans le hazard/gate object retourné par `buildSewersLevel`, lu génériquement par
// `AdventureMode.js` (même patron que gemmes/checkpoints : `circleOverlap` contre la position).
function addValve(scene, x, y, z) {
  const group = new THREE.Group();
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.9, 6), MATS.pipeDark);
  post.position.y = 0.45;
  group.add(post);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.05, 6, 10), MATS.valveOff);
  wheel.position.y = 0.95;
  group.add(wheel);
  const spokeGeo = new THREE.BoxGeometry(0.4, 0.04, 0.04);
  for (let i = 0; i < 2; i++) {
    const spoke = new THREE.Mesh(spokeGeo, MATS.valveOff);
    spoke.position.y = 0.95;
    spoke.rotation.z = i * (Math.PI / 2);
    group.add(spoke);
  }
  group.position.set(x, y, z);
  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  scene.add(group);
  return { group, wheel, spokes: group.children.filter((c) => c !== post && c !== wheel) };
}

export function buildSewersLevel(scene) {
  const platforms = [];
  const collectibles = [];
  const checkpoints = [];
  const movingPlatforms = [];
  const fallingPlatforms = [];
  const enemySpawns = [];
  const hazards = [];
  const waterfalls = [];
  const moteSpots = [];
  const gates = []; // portes pilotées par une vanne — voir updateLevelAnimations

  const group = new THREE.Group();
  group.name = 'level-sewers';
  scene.add(group);

  const voidFloor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ map: sludgeTex, flatShading: true, emissive: 0x1a3a10, emissiveIntensity: 0.25 }));
  voidFloor.rotation.x = -Math.PI / 2;
  voidFloor.position.y = -20;
  scene.add(voidFloor);

  // --- Départ ---
  addPlatform(scene, platforms, { x: 0, y: 0, z: 0, w: 8, h: 1, d: 8, material: MATS.metal, name: 'start' });
  addPipeRun(scene, -3.8, 1.4, -1, 4, 0);
  addPipeRun(scene, 3.8, 1.6, 1, 3, 0);
  addWarningSign(scene, 2.6, 1, 3, Math.PI * 0.15);

  // --- Tunnel muré (1re vraie utilisation de `wall: true` dans un niveau Aventure — voir
  // CLAUDE.md, la capacité existait déjà dans Collision.js/isWallBlocked mais n'était jamais
  // exercée par des données de niveau) : le joueur est visuellement ET physiquement encadré,
  // largeur généreuse (3.4u) pour ne jamais gêner le déplacement/la caméra. ---
  addPlatform(scene, platforms, { x: 0, y: 0, z: -8, w: 4, h: 1, d: 6, material: MATS.grate });
  addPlatform(scene, platforms, { x: -1.9, y: 0, z: -8, w: 0.4, h: 2.4, d: 6, material: MATS.metal, wall: true, name: 'tunnel-wall' });
  addPlatform(scene, platforms, { x: 1.9, y: 0, z: -8, w: 0.4, h: 2.4, d: 6, material: MATS.metal, wall: true, name: 'tunnel-wall' });
  addPipeRun(scene, 0, 2.6, -8, 4, Math.PI / 2, 0.16);

  // --- Précipice reskinné en fosse de boue toxique : même mécanique que les précipices jungle
  // (chute = mort), juste habillé différemment. ---
  addPlatform(scene, platforms, { x: 0, y: 0.3, z: -15, w: 4, h: 1, d: 4, material: MATS.metal });
  const sludgePit = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 0.3, 12), MATS.sludgeFloor);
  sludgePit.position.set(0, -2.5, -19);
  scene.add(sludgePit);
  addWarningSign(scene, 1.6, 1.3, -15.8, -Math.PI * 0.2);
  // `visualOnly` (voir AdventureMode.js, "Mode Aventure (campagne)") : la fosse tue déjà via la
  // chute générique (FALL_DEATH_Y, largement sous son fond à y=-2.5) — l'enregistrer ici sert
  // UNIQUEMENT à faire émettre son signal de bulles toxiques périodique (comme tout hazard),
  // pour que le danger se voie de loin AVANT que le joueur n'approche du bord, pas seulement via
  // le panneau statique. Avant cette passe, ce grand précipice n'émettait AUCUN signal — corrigé.
  hazards.push({ kind: 'toxic', x: 0, y: -2.2, z: -19, radius: 3.2, yTolerance: 0.1, visualOnly: true });

  addPlatform(scene, platforms, { x: 0, y: 0.6, z: -23, w: 4, h: 1, d: 4, material: MATS.metal });

  // --- Obstacle rotatif : barre qui balaie la plateforme suivante, le joueur doit synchroniser
  // son passage (nouvelle mécanique, voir hazards ci-dessous — type 'rotating'). ---
  addPlatform(scene, platforms, { x: 0, y: 0.6, z: -29, w: 5, h: 1, d: 5, material: MATS.metal, name: 'spinner-room' });
  // Anneau au sol peint sous le balayage (voir "Mode Aventure (campagne)", lisibilité des
  // hazards) : matérialise la zone EXACTE parcourue par le bras (rayon 0.9-1.7, voir plus bas)
  // même quand le bras lui-même n'est pas encore passé à cet endroit précis — sans lui, la seule
  // façon de connaître la zone dangereuse était de regarder le bras en mouvement.
  const spinnerRing = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.7, 24), mat(0xff5030, { emissive: 0x6a1a10, emissiveIntensity: 0.6, side: THREE.DoubleSide, transparent: true, opacity: 0.55 }));
  spinnerRing.rotation.x = -Math.PI / 2;
  spinnerRing.position.set(0, 0.62, -29);
  scene.add(spinnerRing);
  const spinnerPivot = new THREE.Group();
  spinnerPivot.position.set(0, 1.4, -29);
  scene.add(spinnerPivot);
  const spinnerArm = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.22, 0.22), mat(0x8a2020, { emissive: 0x4a1010, emissiveIntensity: 0.5 }));
  spinnerPivot.add(spinnerArm);
  // Feux d'avertissement clignotants aux deux bouts du bras (voir update()) — un obstacle
  // rotatif "muet" hors de son survol immédiat était le hazard le moins lisible avant cette
  // passe (aucune lumière, aucun signal continu autre que le bras lui-même).
  const spinnerLights = [];
  for (const side of [-1, 1]) {
    const light = new THREE.PointLight(0xff4020, 1, 3.5);
    light.position.set(side * 1.7, 0, 0);
    spinnerPivot.add(light);
    spinnerLights.push(light);
  }
  hazards.push({
    kind: 'rotating',
    y: 1.4,
    // Rayon resserré à 1.3 (± 0.4 -> zone 0.9-1.7) pour correspondre EXACTEMENT à la portée
    // visuelle du bras (BoxGeometry longueur 3.4 -> chaque extrémité à 1.7 du pivot) : avant
    // cette passe, la zone létale (1.05-2.05) débordait de 0.35u au-delà du bout visible du
    // bras (1.7) — un joueur pouvait donc être touché par une hitbox invisible au-delà de ce
    // qu'il voyait réellement (voir "Mode Aventure (campagne)", vérification hitbox/visuel).
    radius: 0.4,
    yTolerance: 1.1,
    getPosition(elapsed) {
      const a = elapsed * 1.6;
      return { x: 0 + Math.cos(a) * 1.3, z: -29 + Math.sin(a) * 1.3 };
    },
    update(elapsed) {
      spinnerPivot.rotation.y = elapsed * 1.6;
      const pulse = 0.7 + Math.sin(elapsed * 10) * 0.5;
      for (const light of spinnerLights) light.intensity = Math.max(0, pulse);
      spinnerRing.material.opacity = 0.4 + Math.sin(elapsed * 6) * 0.15;
    },
  });

  // --- Vanne/interrupteur : ouvre une porte qui bloque le couloir suivant tant qu'elle n'est
  // pas actionnée (nouvelle mécanique). ---
  addPlatform(scene, platforms, { x: 0, y: 0.6, z: -35, w: 4, h: 1, d: 4, material: MATS.metal });
  const valve = addValve(scene, 1.3, 1.1, -34.3);
  const gateEntry = addPlatform(scene, platforms, { x: 0, y: 0.6, z: -38.5, w: 3.4, h: 2.2, d: 0.3, material: MATS.gate, wall: true, name: 'gate' });
  gates.push({
    triggerPosition: new THREE.Vector3(1.3, 1.1, -34.3),
    triggerRadius: 1,
    gateEntry,
    open: false,
    // Hooks purement décoratifs (roue de vanne qui change de couleur/tourne pendant que la
    // porte s'efface) — la boucle générique de `updateLevelAnimations` (Level.js, partagée par
    // tous les niveaux) ne connaît RIEN de spécifique aux égouts, juste `gateEntry`/`open`/
    // `triggerPosition`/`triggerRadius` + ces deux callbacks optionnels.
    onOpen: () => {
      valve.wheel.material = MATS.valveOn;
      for (const s of valve.spokes) s.material = MATS.valveOn;
    },
    onUpdate: (dt) => {
      valve.wheel.rotation.z += dt * 2;
    },
  });

  // --- Checkpoint 1, près d'un jet de vapeur périodique et télégraphié (nouvelle mécanique). ---
  addPlatform(scene, platforms, { x: 0, y: 0.6, z: -43, w: 4, h: 1, d: 6, material: MATS.grate, name: 'checkpoint-area' });
  addWarningSign(scene, -1.6, 1.1, -41.5, Math.PI * 0.25);
  // Buse de vapeur — SOURCE physique du jet enfin visible (avant cette passe, seul le
  // panneau + des particules génériques signalaient le danger, sans aucun objet identifiable
  // comme "ceci va cracher de la vapeur"). Grille au sol + tuyau vertical court d'où sort le
  // jet, matérialisé par un cône de particules toujours visible (voir updateLevelAnimations
  // ci-dessous) qui grossit avec le windup puis devient un vrai panache large pendant la
  // fenêtre active.
  addDecor(scene, new THREE.CylinderGeometry(0.42, 0.5, 0.12, 10), MATS.grate, 0.8, 1.06, -44);
  const steamNozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.5, 8), MATS.pipeDark);
  steamNozzle.position.set(0.8, 1.3, -44);
  steamNozzle.castShadow = true;
  scene.add(steamNozzle);
  const steamLight = new THREE.PointLight(0xe8f0ff, 0, 3);
  steamLight.position.set(0.8, 1.6, -44);
  scene.add(steamLight);
  hazards.push({
    kind: 'steam',
    x: 0.8,
    y: 1.3,
    z: -44,
    radius: 0.9,
    yTolerance: 1.3,
    // Actif seulement une fraction du cycle (fenêtre courte) — le burst de particules dans
    // AdventureMode.js monte en intensité juste avant (voir `windup`, maintenant réellement lu).
    isActive(elapsed) {
      return (elapsed % 3.2) > 2.5;
    },
    windup(elapsed) {
      const t = elapsed % 3.2;
      return t > 2.0 && t <= 2.5 ? (t - 2.0) / 0.5 : 0;
    },
    // Lumière de la buse elle-même (indépendante des particules d'AdventureMode.js) : quasi
    // éteinte au repos, monte pendant le windup, flash pendant la fenêtre active — visible même
    // avant que le joueur ne soit assez proche pour voir les particules distinctement.
    update(elapsed) {
      const t = elapsed % 3.2;
      const active = t > 2.5;
      const windup = t > 2.0 && t <= 2.5 ? (t - 2.0) / 0.5 : 0;
      steamLight.intensity = active ? 1.8 : windup * 1.2;
    },
  });
  // Checkpoint 1 déplacé à l'avant de la plateforme (voir CLAUDE.md, "Mode Aventure
  // (campagne)") : il se trouvait auparavant à (0,-43), à seulement ~1.3u du centre du hazard
  // vapeur (0.8,-44) — un joueur qui respawnait là pouvait se faire toucher par le jet avant
  // même d'avoir eu le temps de comprendre où il se trouvait, créant une boucle de mort
  // (respawn → mort → respawn au même endroit). Reculé à z=-40.5 (juste après la porte/vanne,
  // ~3.6u du hazard) : le joueur respawne maintenant sur une zone réellement sûre, avec la place
  // de voir/comprendre le jet avant de s'en approcher.
  checkpoints.push({
    id: 1,
    position: new THREE.Vector3(0, 1.6, -40.5),
    radius: 1.2,
    mesh: addDecor(scene, new THREE.ConeGeometry(0.4, 1.2, 4), MATS.checkpoint, 0, 2.1, -40.5),
  });

  // --- Plateforme mobile au-dessus d'un gouffre (réutilise le système existant, comme jungle) ---
  const moveStart = new THREE.Vector3(0, 0.6, -48);
  const moveEnd = new THREE.Vector3(0, 0.6, -56);
  const movingEntry = addPlatform(scene, platforms, { x: moveStart.x, y: moveStart.y, z: moveStart.z, w: 3, h: 0.8, d: 3, material: MATS.moving, name: 'moving' });
  movingPlatforms.push({ entry: movingEntry, a: moveStart.clone(), b: moveEnd.clone(), speed: 0.5, t: 0 });

  addPlatform(scene, platforms, { x: 0, y: 0.6, z: -61, w: 5, h: 1, d: 5, material: MATS.metal });

  // --- Détour du cristal (voir CLAUDE.md, "Mode Aventure (campagne)") — repositionné ici
  // (~milieu du niveau) suite à un retour utilisateur explicite : il était placé tout au bout
  // du niveau. AJOUTS PURS (2 nouvelles plateformes en branche latérale, jamais un chemin
  // "secret" — le cristal doit être vu et compris par un joueur normal, contrairement au
  // passage secret plus loin qui garde sa gemme rare cachée). Visible dès l'arrivée sur cette
  // plateforme (le cristal brille sur le côté), 2 sauts faciles pour l'atteindre, puis retour
  // naturel vers la plateforme qui tombe.
  addPlatform(scene, platforms, { x: 5, y: 0.8, z: -61, w: 2, h: 1, d: 2, material: MATS.metal, name: 'crystal-step' });
  addPlatform(scene, platforms, { x: 8, y: 1.2, z: -61, w: 2.3, h: 1, d: 2.3, material: MATS.metal, name: 'crystal-alcove' });
  addPipeRun(scene, 9.2, 2.6, -61, 3, Math.PI / 2, 0.16);

  // --- Plateforme qui tombe (réutilise le système existant) ---
  const fallingEntry = addPlatform(scene, platforms, { x: 0, y: 0.6, z: -67, w: 3, h: 0.8, d: 3, material: MATS.falling, name: 'falling' });
  fallingPlatforms.push({ entry: fallingEntry, triggered: false, timer: 0, originalY: 0.6 });

  // --- Salle des ennemis (arène) : robot de maintenance en patrouille + rat mutant en chasse ---
  addPlatform(scene, platforms, { x: 0, y: 0.4, z: -74, w: 8, h: 1, d: 10, material: MATS.grate, name: 'arena' });
  addPipeRun(scene, -3.6, 2, -70, 5, 0, 0.18);
  addPipeRun(scene, 3.6, 2.4, -78, 5, 0, 0.18);
  addFallenLog(scene, 2.5, 0.9, -73, { length: 2.2, radius: 0.22, material: MATS.pipeDark });
  enemySpawns.push({
    type: 'patrol',
    variant: 'robot',
    color: 0x6a7080,
    position: new THREE.Vector3(-3, 1.4, -74),
    pointA: new THREE.Vector3(-3, 1.4, -74),
    pointB: new THREE.Vector3(3, 1.4, -74),
  });
  enemySpawns.push({
    type: 'chaser',
    variant: 'rat',
    color: 0x7a6a52,
    position: new THREE.Vector3(0, 1.4, -78),
  });

  // --- Passage secret ---
  addPlatform(scene, platforms, { x: 7, y: 0.4, z: -74, w: 4, h: 1, d: 4, material: MATS.secret, name: 'secret' });
  addDecor(scene, new THREE.DodecahedronGeometry(1), MATS.pipeDark, 5.2, 1.4, -72);
  collectibles.push(makeGem(scene, 7, 1.8, -74, true));

  // --- Flaque toxique SUR le chemin (pas une fosse — un obstacle à contourner sur une
  // plateforme large, contrairement à la fosse du début) : 2e usage du hazard 'toxic', montre
  // la variante "sur le chemin" de la mécanique. ---
  addPlatform(scene, platforms, { x: 0, y: 0.4, z: -82, w: 5, h: 1, d: 6, material: MATS.grate });
  const puddle = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.06, 10), MATS.sludgeFloor);
  puddle.position.set(1.2, 0.93, -83);
  scene.add(puddle);
  addWarningSign(scene, -0.5, 0.9, -80.5, Math.PI * 0.5);
  hazards.push({
    kind: 'toxic',
    x: 1.2,
    y: 0.9,
    z: -83,
    radius: 1.1,
    yTolerance: 0.8,
    // Pulsation lente de l'émissive PARTAGÉE par toute surface toxique (`MATS.sludgeFloor` —
    // fosse ET flaque, un seul matériau réutilisé, voir en-tête de fichier) : un seul hook
    // suffit à animer les deux à la fois. Avant cette passe, la boue toxique était un aplat
    // statique — rien ne la distinguait visuellement d'un sol normal en dehors de sa couleur.
    update(elapsed) {
      MATS.sludgeFloor.emissiveIntensity = 0.4 + Math.sin(elapsed * 2.2) * 0.22;
    },
  });

  // Checkpoint 2
  checkpoints.push({
    id: 2,
    position: new THREE.Vector3(-1.5, 1.4, -85),
    radius: 1.2,
    mesh: addDecor(scene, new THREE.ConeGeometry(0.4, 1.2, 4), MATS.checkpoint, -1.5, 1.9, -85),
  });

  // --- Zone bonus surélevée ---
  addPlatform(scene, platforms, { x: -2.5, y: 1.8, z: -89, w: 2, h: 1, d: 2, material: MATS.metal });
  addPlatform(scene, platforms, { x: -2.5, y: 3.2, z: -93, w: 2.2, h: 1, d: 2.2, material: MATS.metal, name: 'bonus' });
  collectibles.push(makeGem(scene, -2.5, 4.2, -93, true));

  // --- Ligne droite finale avec ennemi ---
  addPlatform(scene, platforms, { x: 0, y: 0.4, z: -92, w: 5, h: 1, d: 5, material: MATS.metal });
  enemySpawns.push({
    type: 'patrol',
    variant: 'robot',
    color: 0x6a7080,
    position: new THREE.Vector3(0, 1.4, -92),
    pointA: new THREE.Vector3(-1.5, 1.4, -92),
    pointB: new THREE.Vector3(1.5, 1.4, -92),
  });

  // --- Fin ---
  addPlatform(scene, platforms, { x: 0, y: 0.4, z: -99, w: 7, h: 1, d: 7, material: MATS.metal, name: 'end' });
  addPipeRun(scene, -3, 2.5, -99, 5, Math.PI / 2, 0.2);
  addPipeRun(scene, 3, 2.5, -99, 5, Math.PI / 2, 0.2);
  addValve(scene, -2.8, 1.2, -96.5);
  // Le cristal lui-même vit désormais dans un détour au MILIEU du niveau (voir plus haut,
  // ~z=-61) — plus rien à ramasser ici, cette zone reste une simple sortie de niveau.
  const crystal = makeCrystal(scene, 8, 3, -61, 0x4dff6e);

  // --- Fougères/lianes clairsemées pour casser la monotonie industrielle (pas une jungle,
  // juste assez de vie végétale pour suggérer un lieu envahi/abandonné) ---
  const ferns = [{ x: 0, y: 1, z: -3 }, { x: 0, y: 0.4, z: -74 }, { x: 0, y: 0.4, z: -92 }];
  scatterFerns(scene, ferns, { seed: 61, perSpot: 3, radius: 1.8, color: 0x3a6a2a });
  addLiana(scene, -3.6, 3, -70, { height: 2, seed: 63 });

  const startPosition = new THREE.Vector3(0, 1.2, 0);
  const endZone = { position: new THREE.Vector3(0, 0.4, -99), radius: 3.5 };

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
    crystal,
    startPosition,
    endZone,
    totalGems: collectibles.length,
  };
}

function makeGem(scene, x, y, z, rare = false) {
  const geo = new THREE.OctahedronGeometry(rare ? 0.45 : 0.35, 0);
  const material = rare
    ? mat(0xffd400, { emissive: 0xffaa00, emissiveIntensity: 1.0 })
    : mat(0x4dffe0, { emissive: 0x25ffcc, emissiveIntensity: 0.85 });
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y, z);
  scene.add(mesh);
  return { mesh, position: new THREE.Vector3(x, y, z), radius: 0.6, collected: false, value: rare ? 5 : 1, baseY: y };
}

// L'animation par frame (gemmes/cristal/plateformes mobiles-qui-tombent/hazards/portes) est
// GÉNÉRIQUE, voir `updateLevelAnimations` exportée par Level.js — un seul endroit à maintenir
// pour tous les niveaux (Jungle comme Égouts), pas une fonction par niveau. Ce fichier n'a donc
// rien de plus à exporter ici que `buildSewersLevel` : tout ce qui est spécifique aux égouts
// (couleur de la vanne ouverte, etc.) reste encapsulé dans les callbacks `onOpen`/`onUpdate`
// posés sur chaque `gate` ci-dessus, jamais connu de la fonction générique elle-même.
