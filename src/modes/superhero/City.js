import * as THREE from 'three';
import { addSign, addTireStack } from '../../game/Vegetation.js';
import { seededRandom } from '../../../shared/cityGenerator.js';

// Petite ville rétro basse-poly pour le mode super-héros : quelques rues en grille,
// immeubles de hauteurs variées, lampadaires, voitures statiques, un parc, un immeuble
// "point de repère" plus haut que les autres. Dense mais volontairement petite (voir
// CLAUDE.md : "une petite ville dense plutôt qu'une ville immense et vide").
//
// La génération des DONNÉES (positions/tailles/couleurs des immeubles, grille, repère...) vit
// désormais dans shared/cityGenerator.js (`generateCityData`, partagée avec le serveur
// optionnel — voir CLAUDE.md "Backend optionnel"/"Vol et missions") : ce fichier ne fait plus
// QUE la construction Three.js à partir d'un `cityData` déjà résolu (local ou reçu du réseau,
// voir src/net/CityClient.js), pour que le mode reste jouable identiquement quelle que soit
// la provenance des données.

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 1, metalness: 0, ...opts });
}

// Construit la scène 3D de la ville à partir de données déjà résolues (`cityData`, forme
// `generateCityData()` de shared/cityGenerator.js). Retourne la même forme qu'avant cette
// scission ({ group, buildings, cityHalf, blockSize, landmark }) pour que SuperHeroMode.js/
// Hero.js/MissionManager.js n'aient rien d'autre à changer.
export function buildCityVisuals(scene, cityData) {
  const { buildings, cityHalf: CITY_HALF, blockSize: BLOCK, grid: GRID, roadWidth: ROAD_WIDTH, parkBlock } = cityData;

  const group = new THREE.Group();
  group.name = 'city';
  scene.add(group);

  // --- Sol / rues (une seule grande plaque asphalte + lignes de rue en grille) ---
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(GRID * BLOCK + 60, GRID * BLOCK + 60), mat(0x3a3a42));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  const roadMat = mat(0x2b2b33);
  const laneMat = mat(0xffd400, { emissive: 0x332900 });
  for (let i = 0; i <= GRID; i++) {
    const pos = -CITY_HALF + i * BLOCK;
    const roadX = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_WIDTH, GRID * BLOCK + 10), roadMat);
    roadX.rotation.x = -Math.PI / 2;
    roadX.position.set(pos, 0.01, 0);
    roadX.receiveShadow = true;
    group.add(roadX);

    const roadZ = new THREE.Mesh(new THREE.PlaneGeometry(GRID * BLOCK + 10, ROAD_WIDTH), roadMat);
    roadZ.rotation.x = -Math.PI / 2;
    roadZ.position.set(0, 0.011, pos);
    roadZ.receiveShadow = true;
    group.add(roadZ);
  }

  // --- Immeubles : un mesh par bâtiment (nombre raisonnable pour une petite ville, pas
  // besoin d'instancing ici — quelques dizaines de bâtiments seulement). Positions/tailles/
  // couleur/isLandmark déjà résolues dans `buildings` (cityData), rien à calculer ici. ---
  for (const b of buildings) {
    const { x, z, w, d, h, color, isLandmark } = b;

    const building = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
    building.position.set(x, h / 2, z);
    building.castShadow = true;
    building.receiveShadow = true;
    group.add(building);

    // Toit accessible : petite rambarde décorative + une antenne sur les tours
    const roofEdge = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 0.3, d + 0.2), mat(0x1c1c1c));
    roofEdge.position.set(x, h + 0.15, z);
    group.add(roofEdge);
    if (h > 18 || isLandmark) {
      const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 3, 5), mat(0xcccccc));
      antenna.position.set(x, h + 1.5, z);
      group.add(antenna);
    }

    // Quelques fenêtres suggérées par de fines bandes plus claires (pas de texture)
    const windowStrip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, h * 0.85, 0.05), mat(0xfff2b3, { emissive: 0x776633, emissiveIntensity: 0.4 }));
    windowStrip.position.set(x, h / 2, z + d / 2 + 0.03);
    group.add(windowStrip);
  }

  // --- Parc central : herbe + quelques arbres (réutilise Vegetation.js indirectement via
  // des primitives simples pour rester cohérent visuellement avec les autres modes). Purement
  // décoratif (jamais consommé par Collision/MissionManager) : flux de hasard séparé de celui
  // des immeubles, dérivé de `cityData.seed` mais déterministe indépendamment de la donnée
  // reçue du réseau ou générée localement. ---
  const treeRand = seededRandom(cityData.seed);
  const parkCx = -CITY_HALF + BLOCK / 2 + parkBlock.x * BLOCK;
  const parkCz = -CITY_HALF + BLOCK / 2 + parkBlock.z * BLOCK;
  const parkGrass = new THREE.Mesh(new THREE.PlaneGeometry(BLOCK - ROAD_WIDTH, BLOCK - ROAD_WIDTH), mat(0x4fd25a));
  parkGrass.rotation.x = -Math.PI / 2;
  parkGrass.position.set(parkCx, 0.02, parkCz);
  parkGrass.receiveShadow = true;
  group.add(parkGrass);
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const r = 4 + treeRand() * 3;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 2.2, 6), mat(0x8a5a2b));
    trunk.position.set(parkCx + Math.cos(angle) * r, 1.1, parkCz + Math.sin(angle) * r);
    trunk.castShadow = true;
    group.add(trunk);
    const leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(1.6, 0), mat(0x2e8b3a));
    leaves.position.set(parkCx + Math.cos(angle) * r, 3, parkCz + Math.sin(angle) * r);
    leaves.castShadow = true;
    group.add(leaves);
  }

  // --- Lampadaires aux intersections (InstancedMesh) ---
  const poleGeo = new THREE.CylinderGeometry(0.1, 0.14, 4, 6);
  const lampGeo = new THREE.SphereGeometry(0.35, 8, 8);
  const intersections = [];
  for (let i = 0; i <= GRID; i++) {
    for (let j = 0; j <= GRID; j++) {
      intersections.push(new THREE.Vector3(-CITY_HALF + i * BLOCK, 0, -CITY_HALF + j * BLOCK));
    }
  }
  const poles = new THREE.InstancedMesh(poleGeo, mat(0x555555), intersections.length);
  const lamps = new THREE.InstancedMesh(lampGeo, mat(0xffe8a3, { emissive: 0xffaa00, emissiveIntensity: 0.6 }), intersections.length);
  const dummy = new THREE.Object3D();
  intersections.forEach((p, i) => {
    const ox = p.x + ROAD_WIDTH / 2 + 1;
    const oz = p.z + ROAD_WIDTH / 2 + 1;
    dummy.position.set(ox, 2, oz);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);
    dummy.position.set(ox, 4, oz);
    dummy.updateMatrix();
    lamps.setMatrixAt(i, dummy.matrix);
  });
  poles.instanceMatrix.needsUpdate = true;
  lamps.instanceMatrix.needsUpdate = true;
  group.add(poles, lamps);

  // --- Voitures statiques garées le long de quelques rues (InstancedMesh) ---
  const carGeo = new THREE.BoxGeometry(1.8, 0.7, 3.4);
  const carColors = [0xff5252, 0x4dd2ff, 0xffd400, 0xffffff, 0x8c52ff];
  const carSpots = [];
  for (let i = 0; i < GRID; i++) {
    const pos = -CITY_HALF + BLOCK / 2 + i * BLOCK;
    carSpots.push(new THREE.Vector3(pos, 0.35, -CITY_HALF + ROAD_WIDTH / 2 + 1.2));
    carSpots.push(new THREE.Vector3(-CITY_HALF + ROAD_WIDTH / 2 + 1.2, 0.35, pos));
  }
  const cars = new THREE.InstancedMesh(carGeo, mat(0xffffff), carSpots.length);
  carSpots.forEach((p, i) => {
    dummy.position.copy(p);
    dummy.rotation.set(0, i % 2 === 0 ? 0 : Math.PI / 2, 0);
    dummy.updateMatrix();
    cars.setMatrixAt(i, dummy.matrix);
    cars.setColorAt(i, new THREE.Color(carColors[i % carColors.length]));
  });
  cars.instanceMatrix.needsUpdate = true;
  if (cars.instanceColor) cars.instanceColor.needsUpdate = true;
  cars.castShadow = true;
  group.add(cars);

  // --- Panneaux + piles de pneus (repères visuels de mission, décor urbain) ---
  addSign(scene, -CITY_HALF + 3, 0, -CITY_HALF + 3, Math.PI / 4, 0xff5252);
  addTireStack(scene, CITY_HALF - 4, 0, -CITY_HALF + 4, 2);

  // --- Ciel stylisé : dôme dégradé simple (une sphère retournée, pas de shader custom) ---
  const skyGeo = new THREE.SphereGeometry(280, 16, 12);
  const skyMat = new THREE.MeshBasicMaterial({ color: 0x6ec6ff, side: THREE.BackSide, fog: false });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  group.add(sky);

  // Quelques nuages bas-poly flottants (positions fixes, composition non-seedée — purement
  // cosmétique, inchangé par rapport à avant la scission)
  const cloudMat = mat(0xffffff, { transparent: true, opacity: 0.85 });
  const cloudSpots = [
    [40, 45, -30], [-50, 50, 20], [10, 55, 60], [-30, 48, -60], [70, 42, 40], [-70, 46, -20],
  ];
  for (const [x, y, z] of cloudSpots) {
    const cloud = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(2.5 + Math.random() * 1.5, 0), cloudMat);
      puff.position.set((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 4);
      cloud.add(puff);
    }
    cloud.position.set(x, y, z);
    group.add(cloud);
  }

  const landmark = cityData.landmarkIndex >= 0 ? buildings[cityData.landmarkIndex] : buildings[0];
  return { group, buildings, cityHalf: CITY_HALF, blockSize: BLOCK, landmark };
}
