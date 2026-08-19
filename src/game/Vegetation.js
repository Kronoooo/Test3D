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
