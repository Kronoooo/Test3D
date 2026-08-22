import * as THREE from 'three';
import { facadeTexture } from './RetroTextures.js';

// Structures architecturales réutilisables par les 3 circuits (tunnels, ponts, tribunes,
// lampadaires, panneaux publicitaires, immeubles à fenêtres émissives, voitures garées,
// arrière-plan lointain) — voir CLAUDE.md, section Karting. Tout est primitives Three.js +
// InstancedMesh pour les éléments répétés (même convention perf que Circuit.js/Vegetation.js),
// `flatShading: true`, textures procédurales `CanvasTexture`/`NearestFilter` façon PS1 pour les
// surfaces les plus visibles (voir RetroTextures.js et CLAUDE.md, "Conventions de code" —
// l'exception FPS s'étend désormais au karting, pas aux 2 autres modes).

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.9, metalness: 0.05, ...opts });
}

// Indices d'échantillons correspondant à une plage [fromFraction, toFraction[ (ne doit pas
// franchir la couture 0/1 — les plages de tunnels/ponts sont choisies à l'intérieur d'une
// section du tracé, jamais à cheval sur la ligne de départ/arrivée).
export function sampleRangeIndices(samples, fromFraction, toFraction) {
  const n = samples.length;
  const from = Math.round(fromFraction * n);
  const to = Math.round(toFraction * n);
  const indices = [];
  for (let i = from; i < to; i++) indices.push(((i % n) + n) % n);
  return indices;
}

// Ruban triangulé générique (même technique que la surface de piste dans Circuit.js) sur une
// plage d'échantillons donnée, décalé verticalement — sert de plafond de tunnel.
export function buildRibbonStrip(samples, indices, up, { halfWidth, offsetY, material }) {
  const positions = [];
  const normals = [];
  const indexArr = [];
  for (let k = 0; k < indices.length; k++) {
    const s = samples[indices[k]];
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    const left = s.point.clone().addScaledVector(side, halfWidth);
    const right = s.point.clone().addScaledVector(side, -halfWidth);
    positions.push(left.x, left.y + offsetY, left.z, right.x, right.y + offsetY, right.z);
    normals.push(0, -1, 0, 0, -1, 0); // face vers le bas (plafond)
    if (k < indices.length - 1) {
      const a = k * 2, b = k * 2 + 1, c = k * 2 + 2, d = k * 2 + 3;
      // Ordre (a,c,b, b,c,d) — pas (a,b,c, b,d,c) : le winding inverse rendait le plafond FACE
      // CACHÉE (culling) vu depuis EN DESSOUS, alors que `normals` déclare (0,-1,0) et que c'est
      // précisément le point de vue à l'intérieur du tunnel — trouvé par raycast direct vertical
      // (voir CLAUDE.md "TOIT DE TUNNEL" / docs/architecture.md). Confirmé : le "trou" au-dessus
      // du tunnel signalé n'était pas une géométrie manquante mais un plafond bien présent, juste
      // invisible depuis le seul point de vue qui compte.
      indexArr.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indexArr);
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  return mesh;
}

// Tunnel : murs (InstancedMesh de panneaux verticaux chaînés) + plafond (ruban) + quelques
// lumières intérieures chaudes pour que le passage se lise comme un "vrai" tunnel plutôt qu'un
// simple assombrissement. Renvoie les indices couverts, pour que le circuit appelant puisse en
// exclure barrières/décor (un mur de tunnel remplace la barrière normale à cet endroit).
export function buildTunnel(group, samples, up, { fromFraction, toFraction, trackWidth, wallColor = 0x4a4a58, roofColor = 0x33333e, lightColor = 0xffcf8a }) {
  const indices = sampleRangeIndices(samples, fromFraction, toFraction);
  if (indices.length < 2) return indices;

  // Hauteur relevée (4.4 -> 7.5, voir CLAUDE.md "TUNNELS LISIBLES") : trouvée en vérifiant
  // visuellement (capture d'écran headless, voir skill testing) que la CAMÉRA troisième personne
  // (KartingMode : distance 9-12.5 selon la vitesse, pitch 0.32, targetOffset.y 1.4, voir
  // ThirdPersonCamera.js) se retrouve à ~4.2-5.3m de haut en jeu normal — quasiment au ras de
  // l'ancien plafond à 4.4m. La caméra n'a alors presque plus de marge sous le plafond ; son
  // raycast anti-clipping (ThirdPersonCamera.update()) part du kart et ne DÉTECTE le plafond que
  // s'il croise réellement le rayon, ce qui n'était quasiment jamais le cas ici (le rayon reste
  // tout juste SOUS 4.4 sur tout son trajet quand la route est plate) — la caméra flirtait donc en
  // permanence avec le plafond au lieu d'être clairement dessous, un vrai contributeur à
  // "je distingue très mal le tracé" en plus de l'éclairage (voir plus bas). 7.5m garde une marge
  // confortable même au zoom manuel maximal (maxDistance=15 -> caméra à ~6.1m).
  const wallHeight = 7.5;
  const wallMat = mat(wallColor, { roughness: 1 });
  const wallGeo = new THREE.BoxGeometry(0.35, wallHeight, 2.4);
  const wallMesh = new THREE.InstancedMesh(wallGeo, wallMat, indices.length * 2);
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;
  const dummy = new THREE.Object3D();
  let wi = 0;
  for (const i of indices) {
    const s = samples[i];
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    const angle = Math.atan2(s.tangent.x, s.tangent.z);
    for (const sign of [1, -1]) {
      const pos = s.point.clone().addScaledVector(side, sign * (trackWidth / 2 + 0.4));
      dummy.position.set(pos.x, pos.y + wallHeight / 2, pos.z);
      dummy.rotation.set(0, angle, 0);
      dummy.updateMatrix();
      wallMesh.setMatrixAt(wi++, dummy.matrix);
    }
  }
  wallMesh.instanceMatrix.needsUpdate = true;
  group.add(wallMesh);

  const roofMesh = buildRibbonStrip(samples, indices, up, {
    halfWidth: trackWidth / 2 + 0.5,
    offsetY: wallHeight,
    material: mat(roofColor, { roughness: 1 }),
  });
  group.add(roofMesh);

  // Éclairage intérieur (voir CLAUDE.md "TUNNELS LISIBLES") — deux mécanismes COMPLÉMENTAIRES,
  // pas redondants :
  // 1) des PointLight espacées par DISTANCE RÉELLE le long du tunnel (voir LIGHT_SPACING_METERS,
  //    pas un compte fixe divisé sur la plage comme avant cette passe — un tunnel deux fois plus
  //    long avait alors le même nombre de lumières, donc deux fois plus de vide entre elles),
  //    avec une intensité/portée recalibrées pour l'éclairage physiquement correct de Three.js
  //    (intensité en candela, chute au carré de la distance — voir docs/audit-2026-08-libs.md,
  //    "WebGLRenderer.useLegacyLights non configuré" : l'ancienne valeur 1.1 avait été calée à
  //    l'œil sous l'ancien modèle "legacy" non-physique, jamais revisitée après le passage de
  //    Three.js au défaut physique — r155+, ce qui la rendait quasi invisible au-delà de 2-3m,
  //    la cause racine du tunnel "presque noir"). Recalibrée ICI, localement à ces lumières,
  //    plutôt qu'en activant `useLegacyLights` globalement dans SceneSetup.js : l'audit avait
  //    délibérément écarté ce changement global (risque de régression sur TOUTES les PointLight
  //    du jeu — phares, lueur de boost/drift, torches... — pour un symptôme localisé aux
  //    tunnels). `decay: 2` explicite = valeur physique par défaut, volontairement PAS touchée
  //    (la doc Three.js déconseille d'y toucher pour un rendu physiquement correct) : la
  //    recalibration passe entièrement par `intensity`/`distance`, pas par le modèle de chute.
  // 2) une bande émissive au sol près de chaque mur (voir buildTunnelGuideStripes ci-dessous) en
  //    MeshBasicMaterial — ignore entièrement l'éclairage de la scène, donc TOUJOURS visible à sa
  //    pleine couleur : filet de sécurité structurel contre toute zone totalement noire (même si
  //    la calibration des PointLight ci-dessus s'avérait un jour insuffisante), et repère nette de
  //    la trajectoire dans les virages à haute vitesse ("repères visuels pour anticiper les
  //    virages", voir CLAUDE.md).
  // Un caisson + une lentille émissive (InstancedMesh, même patron que buildStreetLamps plus bas)
  // matérialisent chaque PointLight : avant cette passe, ces lumières n'avaient AUCUNE
  // représentation visuelle (des sources invisibles) — en plus d'ancrer le rythme visuel demandé
  // ("sources lumineuses espacées régulièrement"), ça donne un repère fiable même si le joueur
  // passe sous une lumière trop vite pour percevoir l'éclairement lui-même.
  const tunnelStart = samples[indices[0]].distance;
  const tunnelEnd = samples[indices[indices.length - 1]].distance;
  const tunnelLength = Math.max(1, tunnelEnd - tunnelStart);
  const LIGHT_SPACING_METERS = 9;
  const lightCount = Math.max(2, Math.round(tunnelLength / LIGHT_SPACING_METERS));
  const housingMat = mat(0x1c1c22, { roughness: 0.8 });
  const lensMat = mat(lightColor, { emissive: lightColor, emissiveIntensity: 1.4 });
  const housingGeo = new THREE.BoxGeometry(2.2, 0.22, 0.9);
  const lensGeo = new THREE.BoxGeometry(1.6, 0.06, 0.55);
  const housingMesh = new THREE.InstancedMesh(housingGeo, housingMat, lightCount);
  const lensMesh = new THREE.InstancedMesh(lensGeo, lensMat, lightCount);
  const fixtureDummy = new THREE.Object3D();
  for (let k = 0; k < lightCount; k++) {
    const f = (k + 0.5) / lightCount;
    const idx = indices[Math.min(indices.length - 1, Math.round(f * indices.length))];
    const s = samples[idx];
    const angle = Math.atan2(s.tangent.x, s.tangent.z);

    const light = new THREE.PointLight(lightColor, 70, 26, 2);
    light.castShadow = false;
    light.position.set(s.point.x, s.point.y + wallHeight - 0.35, s.point.z);
    group.add(light);

    fixtureDummy.rotation.set(0, angle, 0);
    fixtureDummy.position.set(s.point.x, s.point.y + wallHeight - 0.18, s.point.z);
    fixtureDummy.updateMatrix();
    housingMesh.setMatrixAt(k, fixtureDummy.matrix);
    fixtureDummy.position.set(s.point.x, s.point.y + wallHeight - 0.32, s.point.z);
    fixtureDummy.updateMatrix();
    lensMesh.setMatrixAt(k, fixtureDummy.matrix);
  }
  housingMesh.instanceMatrix.needsUpdate = true;
  lensMesh.instanceMatrix.needsUpdate = true;
  group.add(housingMesh, lensMesh);

  group.add(buildTunnelGuideStripes(samples, indices, up, { trackWidth, color: lightColor }));

  return indices;
}

// Bande fine émissive au ras du sol, près de chaque mur — voir buildTunnel ci-dessus, point 2.
// MeshBasicMaterial délibérément (ignore l'éclairage de scène, donc toujours visible à sa pleine
// couleur quels que soient les réglages des PointLight/l'ambiance du thème) : garantie
// structurelle contre une zone totalement noire, pas seulement un réglage d'intensité qui
// pourrait un jour redevenir insuffisant (tunnel plus long, thème encore plus sombre...).
function buildTunnelGuideStripes(samples, indices, up, { trackWidth, color }) {
  const group = new THREE.Group();
  const stripeMat = new THREE.MeshBasicMaterial({ color });
  const stripeHalfWidth = 0.12;
  const inset = trackWidth / 2 - 0.4; // juste en retrait des bordures, bien dans le regard du joueur
  for (const sign of [1, -1]) {
    const positions = [];
    const indexArr = [];
    for (let k = 0; k < indices.length; k++) {
      const s = samples[indices[k]];
      const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
      const center = s.point.clone().addScaledVector(side, sign * inset);
      const left = center.clone().addScaledVector(side, stripeHalfWidth);
      const right = center.clone().addScaledVector(side, -stripeHalfWidth);
      positions.push(left.x, left.y + 0.04, left.z, right.x, right.y + 0.04, right.z);
      if (k < indices.length - 1) {
        const a = k * 2, b = k * 2 + 1, c = k * 2 + 2, d = k * 2 + 3;
        indexArr.push(a, b, c, b, d, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indexArr);
    group.add(new THREE.Mesh(geo, stripeMat));
  }
  return group;
}

// Pont : pylônes de soutien visuels sous le tracé (le tracé lui-même reste une seule voie, pas
// de bifurcation — voir CLAUDE.md, "Portée assumée") + garde-corps renforcés sur les bords.
export function buildBridgePylons(group, samples, up, { fromFraction, toFraction, spacingSamples = 10, color = 0x8a8a92 }) {
  const indices = sampleRangeIndices(samples, fromFraction, toFraction);
  if (indices.length < 2) return;
  const pylonMat = mat(color, { roughness: 1 });
  const pylonGeo = new THREE.CylinderGeometry(0.5, 0.7, 1, 6);
  const dummy = new THREE.Object3D();
  const pylons = [];
  for (let k = 0; k < indices.length; k += spacingSamples) {
    const s = samples[indices[k]];
    if (s.point.y < 1.5) continue; // pas de pylône si le tracé est déjà proche du sol
    pylons.push(s);
  }
  if (pylons.length === 0) return;
  const mesh = new THREE.InstancedMesh(pylonGeo, pylonMat, pylons.length);
  mesh.castShadow = true;
  pylons.forEach((s, idx) => {
    const height = Math.max(1, s.point.y - 0.2);
    dummy.position.set(s.point.x, s.point.y - height / 2, s.point.z);
    dummy.scale.set(1, height, 1);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    mesh.setMatrixAt(idx, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  group.add(mesh);
}

// Lampadaires alternés le long du tracé (pas de PointLight par lampadaire — trop coûteux en
// grand nombre — juste une tête émissive, cohérent avec l'éclairage "arcade" du reste du jeu).
// `excludeIndexSets` (optionnel, voir CircuitDecor.js "Audit collisions/placements décor") :
// tunnel (déjà son propre éclairage dédié, voir buildTunnel) et raccourci (corridor élargi par
// `wallExtra` bien au-delà de `trackWidth` — un lampadaire placé selon la largeur DE BASE s'y
// retrouvait en pleine trajectoire de coupe, comme le reste du décor).
export function buildStreetLamps(group, samples, up, { everySamples = 10, trackWidth, poleColor = 0x2b2b33, headColor = 0xfff3c4, excludeIndexSets = [] }) {
  const poleMat = mat(poleColor);
  const headMat = mat(headColor, { emissive: headColor, emissiveIntensity: 0.8 });
  const poleGeo = new THREE.CylinderGeometry(0.12, 0.16, 5, 6);
  const headGeo = new THREE.SphereGeometry(0.35, 6, 5);
  const spots = [];
  for (let i = 0; i < samples.length; i += everySamples) {
    if (excludeIndexSets.some((set) => set && set.has(i))) continue;
    spots.push({ i, sign: (i / everySamples) % 2 === 0 ? 1 : -1 });
  }
  const poleMesh = new THREE.InstancedMesh(poleGeo, poleMat, spots.length);
  const headMesh = new THREE.InstancedMesh(headGeo, headMat, spots.length);
  poleMesh.castShadow = true;
  const dummy = new THREE.Object3D();
  spots.forEach((spot, idx) => {
    const s = samples[spot.i];
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    const pos = s.point.clone().addScaledVector(side, spot.sign * (trackWidth / 2 + 2.2));
    dummy.position.set(pos.x, pos.y + 2.5, pos.z);
    dummy.updateMatrix();
    poleMesh.setMatrixAt(idx, dummy.matrix);
    dummy.position.set(pos.x, pos.y + 5, pos.z);
    dummy.updateMatrix();
    headMesh.setMatrixAt(idx, dummy.matrix);
  });
  poleMesh.instanceMatrix.needsUpdate = true;
  headMesh.instanceMatrix.needsUpdate = true;
  group.add(poleMesh, headMesh);
}

// Tribunes simples (quelques gradins empilés) des deux côtés de la ligne de départ/arrivée.
export function buildTribunes(group, startSample, up, trackWidth) {
  const side = new THREE.Vector3().crossVectors(up, startSample.tangent).normalize();
  const frameMat = mat(0xd8d8dc);
  const seatColors = [0x3355aa, 0xdd3344, 0xf2c14e];
  for (const sign of [1, -1]) {
    const base = startSample.point.clone().addScaledVector(side, sign * (trackWidth / 2 + 5));
    const g = new THREE.Group();
    for (let row = 0; row < 5; row++) {
      const seatMat = mat(seatColors[row % seatColors.length]);
      const step = new THREE.Mesh(new THREE.BoxGeometry(9, 0.6, 1.4), seatMat);
      step.position.set(0, row * 0.75 + 0.3, -row * 1.3);
      step.castShadow = true;
      step.receiveShadow = true;
      g.add(step);
    }
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(9.4, 4, 0.4), frameMat);
    backWall.position.set(0, 2, -6.6);
    g.add(backWall);
    g.position.set(base.x, base.y, base.z);
    const angle = Math.atan2(startSample.tangent.x, startSample.tangent.z) + (sign > 0 ? -Math.PI / 2 : Math.PI / 2);
    g.rotation.y = angle;
    group.add(g);
  }
}

// Panneaux publicitaires fictifs : blocs de couleur unie sur poteau, jamais de texte/texture
// (voir CLAUDE.md) — juste une signature visuelle "bord de piste" bicolore.
export function buildBillboards(group, samples, up, { fractions, trackWidth, colorPairs }) {
  const poleMat = mat(0x2b2b33);
  fractions.forEach((frac, idx) => {
    const i = Math.round(frac * samples.length) % samples.length;
    const s = samples[i];
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    const sign = idx % 2 === 0 ? 1 : -1;
    const pos = s.point.clone().addScaledVector(side, sign * (trackWidth / 2 + 3));
    const [colorA, colorB] = colorPairs[idx % colorPairs.length];
    const g = new THREE.Group();
    for (const [x, color] of [[-1, 0x1a1a1a], [1, 0x1a1a1a]]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 3, 5), poleMat);
      pole.position.set(x, 1.5, 0);
      g.add(pole);
    }
    const board = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.8, 0.15), mat(colorA));
    board.position.set(0, 3, 0);
    board.castShadow = true;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.5, 0.18), mat(colorB, { emissive: colorB, emissiveIntensity: 0.3 }));
    stripe.position.set(0, 3, 0.02);
    g.add(board, stripe);
    g.position.set(pos.x, pos.y, pos.z);
    const angle = Math.atan2(s.tangent.x, s.tangent.z);
    g.rotation.y = angle + (sign > 0 ? Math.PI / 2 : -Math.PI / 2);
    group.add(g);
  });
}

// Immeuble bas-poly avec fenêtres émissives (motif façon City.js du mode super-héros, réutilisé
// ici en autonome pour ne pas coupler karting <-> superhero) : un pavé + une grille de petites
// fenêtres émissives, certaines "allumées" (couleur chaude), en InstancedMesh par immeuble.
export function buildBuilding(group, x, z, { width, depth, height, wallColor, lit = true, rand, facadeTex }) {
  const g = new THREE.Group();
  // `facadeTex` : UNE texture de trame partagée par tous les immeubles d'un circuit (voir
  // RetroTextures.facadeTexture + CircuitDecor.js qui la génère une seule fois), clonée ici
  // seulement pour régler `repeat` selon la taille de CE bâtiment (clone = pas de nouveau
  // dessin canvas, juste une nouvelle transformation UV) — jamais une texture par bâtiment.
  const bodyMat = mat(wallColor);
  if (facadeTex) {
    const tex = facadeTex.clone();
    tex.needsUpdate = true;
    tex.repeat.set(Math.max(1, Math.round(width / 3)), Math.max(1, Math.round(height / 3)));
    bodyMat.map = tex;
  }
  const body = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), bodyMat);
  body.position.y = height / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  if (lit) {
    const rows = Math.max(2, Math.floor(height / 2.4));
    const cols = Math.max(2, Math.floor(width / 2.2));
    const windowGeo = new THREE.BoxGeometry(0.7, 0.9, 0.08);
    const windowMat = mat(0xfff0b0, { emissive: 0xfff0b0, emissiveIntensity: 0.9 });
    const total = rows * cols * 2; // deux façades (avant/arrière le long de l'axe Z)
    const mesh = new THREE.InstancedMesh(windowGeo, windowMat, total);
    const dummy = new THREE.Object3D();
    let wi = 0;
    for (const faceZ of [depth / 2 + 0.05, -(depth / 2 + 0.05)]) {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (rand() < 0.35) continue; // fenêtres éteintes par endroits
          const wx = (c / (cols - 1 || 1) - 0.5) * (width - 1);
          const wy = 1.4 + r * 2.3;
          dummy.position.set(wx, wy, faceZ);
          dummy.updateMatrix();
          mesh.setMatrixAt(wi++, dummy.matrix);
        }
      }
    }
    mesh.count = wi;
    mesh.instanceMatrix.needsUpdate = true;
    g.add(mesh);
  }

  g.position.set(x, 0, z);
  group.add(g);
  return g;
}

// Voitures garées, silhouette très simplifiée (2 boîtes + 4 roues), statiques — décor low-poly,
// pas de moteur physique. Comptes modestes (dizaines par circuit), meshes individuels acceptés
// (voir CLAUDE.md, InstancedMesh réservé aux "éléments répétés en grand nombre").
export function buildParkedCar(group, x, z, angle, color) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.55, 3.4), mat(color));
  body.position.y = 0.5;
  body.castShadow = true;
  g.add(body);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.45, 1.6), mat(0x2b2b33));
  cabin.position.set(0, 0.95, -0.2);
  g.add(cabin);
  const wheelGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.25, 6);
  const wheelMat = mat(0x1a1a1a);
  for (const [wx, wz] of [[-0.9, 1.1], [0.9, 1.1], [-0.9, -1.1], [0.9, -1.1]]) {
    const wheel = new THREE.Mesh(wheelGeo, wheelMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(wx, 0.3, wz);
    g.add(wheel);
  }
  g.position.set(x, 0, z);
  g.rotation.y = angle;
  group.add(g);
}

// --- Arrière-plan lointain (profondeur) ---
// Quelques grandes formes simples disposées en anneau large autour du tracé, estompées par le
// brouillard déjà en place (`scene.fog`, voir SceneSetup.js) — donne une vraie sensation de
// "premier plan piste / plan moyen décor proche / arrière-plan" (voir CLAUDE.md, section
// Karting / Vitesse et décor) pour un coût très faible : une poignée d'instances, pas de
// nouvelle géométrie complexe. `bounds` vient de `getTrackBounds` (Circuit.js).

// Montagnes lointaines (circuit 2, silhouette de vallée encaissée). `radius` DEVRAIT être réglé
// par l'appelant relativement à `theme.fogFar` (voir CircuitDecor.js) : un arrière-plan posé
// au-delà du brouillard est un arrière-plan invisible, purement gaspillé.
// `rand` (voir "Audit collisions/placements décor") : un générateur SEEDÉ (voir `seededRandom`,
// CircuitDecor.js), jamais `Math.random()` brut — la position de cet arrière-plan participe à
// l'audit permanent de `scripts/verify-tracks.mjs` (décor vs corridor roulable réel), qui doit
// rester REPRODUCTIBLE d'une exécution à l'autre pour être un filet de sécurité fiable. `Math.random`
// reste la valeur par défaut (compat) mais CircuitDecor.js passe toujours son `rand` seedé.
export function buildMountainBackdrop(scene, bounds, { color = 0x6b7f8f, count = 20, radius, rand = Math.random } = {}) {
  const baseRadius = radius ?? Math.max(bounds.width, bounds.depth) / 2 + 55;
  const geo = new THREE.ConeGeometry(1, 1, 5);
  const mesh = new THREE.InstancedMesh(geo, mat(color, { fog: true }), count);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.2;
    const r = baseRadius + rand() * 45;
    const height = 70 + rand() * 90;
    const width = 45 + rand() * 55;
    dummy.position.set(bounds.centerX + Math.cos(angle) * r, height / 2 - 12, bounds.centerZ + Math.sin(angle) * r);
    dummy.scale.set(width, height, width);
    dummy.rotation.y = rand() * Math.PI;
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  scene.add(mesh);
  return mesh;
}

// Skyline lointaine (circuits 1/3, silhouette de ville au-delà du décor proche déjà posé).
// Même remarque sur `radius`/`rand` que `buildMountainBackdrop` ci-dessus.
export function buildSkylineBackdrop(scene, bounds, { color = 0x2b2f45, count = 16, radius, rand = Math.random } = {}) {
  const baseRadius = radius ?? Math.max(bounds.width, bounds.depth) / 2 + 45;
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mesh = new THREE.InstancedMesh(geo, mat(color, { fog: true }), count);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.15;
    const r = baseRadius + rand() * 55;
    const height = 35 + rand() * 65;
    const width = 12 + rand() * 16;
    dummy.position.set(bounds.centerX + Math.cos(angle) * r, height / 2, bounds.centerZ + Math.sin(angle) * r);
    dummy.scale.set(width, height, width);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  scene.add(mesh);
  return mesh;
}
