import * as THREE from 'three';

// Petits éléments de décor réutilisables entre le mode aventure et le mode karting :
// touffes d'herbe, fleurs, champignons, panneaux, caisses/tonneaux décoratifs. Toujours
// en InstancedMesh pour les éléments répétés en nombre (herbe, fleurs) afin de garder le
// nombre de draw calls maîtrisé même avec un décor dense (voir CLAUDE.md, règle
// performance). Purement visuel — aucun de ces éléments n'a de collision.

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 1, metalness: 0, ...opts });
}

function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// Disperse des touffes d'herbe low-poly (3 fines lames en croix) autour des points
// donnés, avec un rayon et une densité de dispersion. `positions` = [{x,y,z}, ...].
export function scatterGrass(scene, positions, { seed = 1, perSpot = 4, radius = 1.4, color = 0x3fae54 } = {}) {
  const rand = seededRandom(seed);
  const bladeGeo = new THREE.ConeGeometry(0.05, 0.5, 3);
  const count = positions.length * perSpot;
  const mesh = new THREE.InstancedMesh(bladeGeo, mat(color), count);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  const dummy = new THREE.Object3D();
  let i = 0;
  for (const p of positions) {
    for (let k = 0; k < perSpot; k++) {
      const angle = rand() * Math.PI * 2;
      const dist = rand() * radius;
      dummy.position.set(p.x + Math.cos(angle) * dist, p.y + 0.25, p.z + Math.sin(angle) * dist);
      dummy.rotation.set((rand() - 0.5) * 0.3, rand() * Math.PI * 2, (rand() - 0.5) * 0.3);
      const s = 0.7 + rand() * 0.8;
      dummy.scale.set(s, s * (0.8 + rand() * 0.6), s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i++, dummy.matrix);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  scene.add(mesh);
  return mesh;
}

// Disperse des fleurs (tige + tête colorée) : deux InstancedMesh (tige commune, têtes
// avec couleur par instance pour la variété) plutôt qu'un mesh par fleur.
export function scatterFlowers(scene, positions, { seed = 2, perSpot = 2, radius = 1.2 } = {}) {
  const rand = seededRandom(seed);
  const colors = [0xff6fae, 0xffd400, 0xff8a3d, 0xffffff, 0x9d6bff];
  const stemGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.35, 4);
  const headGeo = new THREE.OctahedronGeometry(0.11, 0);
  const count = positions.length * perSpot;
  const stems = new THREE.InstancedMesh(stemGeo, mat(0x3a8a45), count);
  const heads = new THREE.InstancedMesh(headGeo, mat(0xffffff), count);
  const dummy = new THREE.Object3D();
  let i = 0;
  for (const p of positions) {
    for (let k = 0; k < perSpot; k++) {
      const angle = rand() * Math.PI * 2;
      const dist = rand() * radius;
      const x = p.x + Math.cos(angle) * dist;
      const z = p.z + Math.sin(angle) * dist;
      dummy.position.set(x, p.y + 0.17, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.setScalar(0.8 + rand() * 0.5);
      dummy.updateMatrix();
      stems.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, p.y + 0.37, z);
      dummy.updateMatrix();
      heads.setMatrixAt(i, dummy.matrix);
      heads.setColorAt(i, new THREE.Color(colors[Math.floor(rand() * colors.length)]));
      i++;
    }
  }
  stems.instanceMatrix.needsUpdate = true;
  heads.instanceMatrix.needsUpdate = true;
  if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
  scene.add(stems, heads);
  return { stems, heads };
}

// Champignon low-poly (pied + chapeau), en mesh individuel : utilisé avec parcimonie
// (quelques exemplaires), pas en grand nombre — un InstancedMesh serait superflu ici.
export function addMushroom(scene, x, y, z, scale = 1, capColor = 0xff5252) {
  const group = new THREE.Group();
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.3, 6), mat(0xf2e6d0));
  stem.position.y = 0.15;
  group.add(stem);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat(capColor));
  cap.position.y = 0.3;
  group.add(cap);
  group.position.set(x, y, z);
  group.scale.setScalar(scale);
  group.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  scene.add(group);
  return group;
}

// Panneau de bois sur pieu (élément "gameplay props" purement décoratif — signalétique).
export function addSign(scene, x, y, z, rotationY = 0, plankColor = 0xc98a4b) {
  const group = new THREE.Group();
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.4, 6), mat(0x8a5a2b));
  post.position.y = 0.7;
  group.add(post);
  const plank = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 0.08), mat(plankColor));
  plank.position.y = 1.15;
  group.add(plank);
  group.position.set(x, y, z);
  group.rotation.y = rotationY;
  group.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  scene.add(group);
  return group;
}

// Pile de pneus (typique des virages de karting), en mesh individuel — quelques
// exemplaires seulement, placés aux virages serrés pour renforcer la lisibilité.
export function addTireStack(scene, x, y, z, count = 3) {
  const group = new THREE.Group();
  const tireGeo = new THREE.TorusGeometry(0.4, 0.18, 8, 12);
  const tireMat = mat(0x1c1c1c, { roughness: 1 });
  for (let i = 0; i < count; i++) {
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.rotation.x = Math.PI / 2;
    tire.position.y = 0.2 + i * 0.4;
    tire.castShadow = true;
    tire.receiveShadow = true;
    group.add(tire);
  }
  group.position.set(x, y, z);
  scene.add(group);
  return group;
}

// Tonneau décoratif (variante visuelle des caisses).
export function addBarrel(scene, x, y, z, scale = 1) {
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.7, 10), mat(0x8a5a2b));
  barrel.position.set(x, y + 0.35 * scale, z);
  barrel.scale.setScalar(scale);
  barrel.castShadow = true;
  barrel.receiveShadow = true;
  scene.add(barrel);
  return barrel;
}

// Petite cascade stylisée : plan vertical semi-transparent bleu-blanc avec un léger
// défilement de l'UV pour suggérer le mouvement de l'eau, sans shader custom.
export function addWaterfall(scene, x, y, z, width = 2, height = 4, rotationY = 0) {
  const geo = new THREE.PlaneGeometry(width, height, 1, 8);
  const material = mat(0xbfe9ff, { transparent: true, opacity: 0.75, emissive: 0x3fa9d6, emissiveIntensity: 0.3 });
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y + height / 2, z);
  mesh.rotation.y = rotationY;
  scene.add(mesh);

  // Petit bassin en bas (disque plat) + brume légère (quelques sprites simples)
  const pool = new THREE.Mesh(new THREE.CylinderGeometry(width * 0.9, width * 0.9, 0.1, 12), mat(0x2d7dff, { transparent: true, opacity: 0.7 }));
  pool.position.set(x + Math.sin(rotationY) * (width * 0.4), y + 0.05, z + Math.cos(rotationY) * (width * 0.4));
  scene.add(pool);

  return { mesh, pool, update: (dt) => { mesh.material.emissiveIntensity = 0.25 + Math.sin(performance.now() / 300) * 0.1; } };
}

// ============================================================================
// Props "jungle" (mode Aventure, voir CLAUDE.md "Mode Aventure (jungle)") — même patron que
// ci-dessus (InstancedMesh pour le répété en masse, mesh individuel sinon), avec de la
// variation (échelle/rotation/teinte via `seed`) pour éviter l'effet copier-coller. Contrairement
// aux fonctions ci-dessus (couleur brute, réutilisées telles quelles par karting/super-héros),
// celles-ci acceptent un `material` DÉJÀ construit (texturé ou non) plutôt qu'une couleur : les
// textures procédurales (voir JungleTextures.js) sont coûteuses à regénérer, donc construites
// UNE fois par Level.js puis partagées entre tous les exemplaires d'un même prop.
// ============================================================================

// Fougères (frondes plates, contrairement aux fines lames de `scatterGrass`) — variété de sol
// supplémentaire pour le premier plan de la jungle.
export function scatterFerns(scene, positions, { seed = 3, perSpot = 3, radius = 1.6, color = 0x2f7a3a } = {}) {
  const rand = seededRandom(seed);
  const frondGeo = new THREE.ConeGeometry(0.16, 0.75, 4);
  frondGeo.scale(1, 1, 0.22); // aplatie en "fronde" plutôt qu'un cône plein
  const count = positions.length * perSpot;
  const mesh = new THREE.InstancedMesh(frondGeo, mat(color), count);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  const dummy = new THREE.Object3D();
  let i = 0;
  for (const p of positions) {
    for (let k = 0; k < perSpot; k++) {
      const angle = rand() * Math.PI * 2;
      const dist = rand() * radius;
      dummy.position.set(p.x + Math.cos(angle) * dist, p.y + 0.3, p.z + Math.sin(angle) * dist);
      // Penchée vers l'extérieur (comme une vraie fronde qui part d'un point bas) + tournée
      // pour pointer radialement plutôt que dans une direction commune.
      dummy.rotation.set(Math.PI / 2.6, 0, -angle);
      const s = 0.75 + rand() * 0.6;
      dummy.scale.set(s, s, s * (0.8 + rand() * 0.5));
      dummy.updateMatrix();
      mesh.setMatrixAt(i++, dummy.matrix);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  scene.add(mesh);
  return mesh;
}

// Palmier (silhouette distincte de `addTree`/`addJungleTree` ci-dessous) : tronc légèrement
// courbé (segments empilés avec un décalage cumulé) + éventail de frondes en haut.
export function addPalmTree(scene, x, y, z, { scale = 1, trunkMaterial, frondColor = 0x2f8f4a, lean = 0.12, seed = 11 } = {}) {
  const rand = seededRandom(seed);
  const group = new THREE.Group();
  const segCount = 5;
  const segHeight = 0.9;
  let cursor = new THREE.Vector3(0, 0, 0);
  let tilt = 0;
  const trunkMat = trunkMaterial || mat(0x8a6a3a);
  for (let s = 0; s < segCount; s++) {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.14 - s * 0.015, 0.16 - s * 0.015, segHeight, 7), trunkMat);
    seg.geometry.translate(0, segHeight / 2, 0); // pivot en bas -> les segments s'empilent proprement même courbés
    seg.position.copy(cursor);
    seg.rotation.z = tilt;
    seg.castShadow = true;
    seg.receiveShadow = true;
    group.add(seg);
    tilt += lean * (0.6 + rand() * 0.8);
    cursor = cursor.clone().add(new THREE.Vector3(Math.sin(tilt) * segHeight, Math.cos(tilt) * segHeight, 0));
  }

  const frondMat = mat(frondColor);
  const frondCount = 7;
  for (let f = 0; f < frondCount; f++) {
    const a = (f / frondCount) * Math.PI * 2;
    const frond = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.5, 3), frondMat);
    frond.scale.set(1, 1, 0.18);
    frond.position.copy(cursor);
    frond.rotation.set(Math.PI / 2 - 0.5, 0, a);
    frond.castShadow = true;
    group.add(frond);
  }

  group.position.set(x, y, z);
  group.scale.setScalar(scale);
  scene.add(group);
  return group;
}

// Arbre à large feuillage (2e silhouette d'arbre, distincte du `addTree` générique de Level.js) :
// couronne en plusieurs icosahèdres superposés plutôt qu'un seul, pour une masse plus "pleine".
export function addJungleTree(scene, x, y, z, { scale = 1, trunkMaterial, leafColor = 0x3a9450, seed = 13 } = {}) {
  const rand = seededRandom(seed);
  const group = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 1.6, 7), trunkMaterial || mat(0x7a5a38));
  trunk.position.y = 0.8;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  group.add(trunk);

  const blobCount = 3;
  for (let b = 0; b < blobCount; b++) {
    const r = 0.75 - b * 0.12;
    const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), mat(leafColor));
    blob.position.set((rand() - 0.5) * 0.5, 1.55 + b * 0.35 + r * 0.3, (rand() - 0.5) * 0.5);
    blob.castShadow = true;
    group.add(blob);
  }

  group.position.set(x, y, z);
  group.scale.setScalar(scale);
  scene.add(group);
  return group;
}

// Liane suspendue : chaîne de segments fins, chacun ENFANT du précédent (suit sa courbe),
// dérive légèrement pour un tombé naturel plutôt qu'une ligne droite.
export function addLiana(scene, x, y, z, { height = 3, seed = 17 } = {}) {
  const rand = seededRandom(seed);
  const mat2 = mat(0x2f6a35);
  const segCount = 4;
  const segLen = height / segCount;
  const root = new THREE.Group();
  root.position.set(x, y, z);
  let parent = root;
  for (let s = 0; s < segCount; s++) {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.02, segLen, 5), mat2);
    seg.geometry.translate(0, -segLen / 2, 0);
    seg.position.set(0, s === 0 ? 0 : -segLen, 0);
    seg.rotation.z = (rand() - 0.5) * 0.3;
    seg.castShadow = true;
    parent.add(seg);
    parent = seg;
  }
  scene.add(root);
  return root;
}

// Tronc couché (décor, ou réutilisable en habillage visuel d'un pont existant — voir Level.js).
export function addFallenLog(scene, x, y, z, { length = 3, radius = 0.32, rotationY = 0, material } = {}) {
  const log = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.9, length, 8), material || mat(0x7a5a38));
  log.rotation.z = Math.PI / 2;
  log.rotation.y = rotationY;
  log.position.set(x, y + radius, z);
  log.castShadow = true;
  log.receiveShadow = true;
  scene.add(log);
  return log;
}

// Colonne de ruine (pierre taillée, éventuellement "brisée" — sommet incliné) : plusieurs
// tambours empilés, comme une vraie colonne antique plutôt qu'un simple cylindre unique.
export function addRuinPillar(scene, x, y, z, { height = 2.4, radius = 0.3, broken = false, material, seed = 19 } = {}) {
  const rand = seededRandom(seed);
  const group = new THREE.Group();
  const drumCount = Math.max(2, Math.round(height / 0.6));
  const drumHeight = height / drumCount;
  const stoneMat = material || mat(0x9a9284);
  for (let d = 0; d < drumCount; d++) {
    const isTop = d === drumCount - 1;
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, drumHeight * 0.96, 8), stoneMat);
    drum.position.y = d * drumHeight + drumHeight / 2;
    if (isTop && broken) {
      drum.rotation.z = 0.25 + rand() * 0.15;
      drum.position.y -= drumHeight * 0.15;
    }
    drum.castShadow = true;
    drum.receiveShadow = true;
    group.add(drum);
  }
  group.position.set(x, y, z);
  scene.add(group);
  return group;
}
