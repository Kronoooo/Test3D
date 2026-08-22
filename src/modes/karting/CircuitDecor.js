import * as THREE from 'three';
import { scatterGrass, scatterFlowers, addSign, addBarrel, addTireStack } from '../../game/Vegetation.js';
import {
  buildBuilding,
  buildParkedCar,
  buildStreetLamps,
  buildTribunes,
  buildBillboards,
  buildMountainBackdrop,
  buildSkylineBackdrop,
} from './CircuitStructures.js';
import { facadeTexture, rockTexture, barkTexture } from './RetroTextures.js';

// Décor par thème (urbain / montagne / nocturne) — voir CLAUDE.md, section Karting. Chaque
// circuit choisit un thème via `trackDef.theme.decorSet` ; `buildCircuitDecor` dispatche vers le
// bon constructeur. Toute la géométrie répétée en grand nombre passe par InstancedMesh (arbres,
// rochers, fenêtres, lampadaires — voir Circuit.js/CircuitStructures.js), les éléments peu
// nombreux (tribunes, panneaux, voitures garées) restent des meshes individuels.

// Distance (mètres le long du circuit) à dégager de tout décor autour de la ligne de départ, et
// marge latérale minimale au-delà des barrières — mêmes valeurs et même raison que l'ancien
// `Circuit.js` (voir CLAUDE.md, "Pièges connus" : un décor trop proche de la trajectoire de
// départ a déjà été un bug corrigé une fois, ne pas régresser en généralisant à 3 circuits).
const START_CLEARANCE_AHEAD = 20;
const START_CLEARANCE_BEHIND = 14;
// Relevée (2.4 -> 4.2, voir "Audit collisions/placements décor") : l'offset de décor est calculé
// depuis UN échantillon (celui du point d'ancrage), mais sur une courbe qui vire assez pour se
// rapprocher d'elle-même à proximité (grand virage, S-curve serrée) un objet peut malgré tout finir
// plus près d'un AUTRE échantillon voisin que de son propre point d'origine — quelques cas résiduels
// (~1-2m à l'intérieur du corridor local) subsistaient encore à 2.4m de marge après avoir corrigé le
// vrai bug (raccourcis/`wallExtra` non pris en compte, voir plus bas) ; cette marge globale plus
// généreuse les absorbe sans réduire perceptiblement la densité de décor.
const DECOR_MIN_CLEARANCE = 4.2;

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 1, metalness: 0, ...opts });
}

// Rayon de l'anneau d'arrière-plan (montagnes/skyline, voir CircuitStructures.js) : DOIT rester
// au-delà de l'empreinte réelle du tracé (`bounds`, pas juste son centre) — un rayon basé
// uniquement sur `theme.fogFar` peut se retrouver plus PETIT que la moitié de l'étendue réelle
// d'un grand circuit (ex. circuit 2, tracé en boucle de montagne très étalé), auquel cas
// l'arrière-plan traverserait le tracé lui-même près de la ligne de départ plutôt que de rester
// "au loin" — piège trouvé en testant : un mur gris remplissait l'écran au départ du circuit 2.
// Toujours prendre le plus grand des deux : sûr d'abord (hors de l'empreinte du tracé), visible
// ensuite (proche de `fogFar` si l'empreinte du tracé le permet).
function backdropRadius(bounds, theme, marginBeyondTrack = 55) {
  const halfExtent = Math.max(bounds.width, bounds.depth) / 2;
  return Math.max(halfExtent + marginBeyondTrack, theme.fogFar * 0.85);
}

// `buildBillboards`/`buildOverpassSilhouette` (CircuitStructures.js) sont positionnés par une
// liste de fractions FIXES par circuit (pas un échantillonnage filtré comme `decorSpots` — un
// panneau publicitaire est placé avec une intention précise, voir CircuitStructures.js) : les
// exclure une à une plutôt que de leur faire subir le même filtrage que le décor scatté. Retire
// simplement toute fraction qui tombe dans une plage exclue (tunnel/raccourci) — un panneau en
// moins ponctuellement est un compromis très inférieur à un panneau planté en pleine trajectoire
// de raccourci (voir "Audit collisions/placements décor").
function safeFractions(fractions, sampleCount, ...indexSets) {
  return fractions.filter((f) => {
    const i = Math.round(f * sampleCount) % sampleCount;
    return !indexSets.some((set) => set && set.has(i));
  });
}

function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// Points d'échantillonnage utilisables pour poser du décor : exclut la zone de départ/arrivée,
// toute plage couverte par un tunnel (le décor normal n'a pas sa place à l'intérieur — les murs
// de tunnel en tiennent lieu, voir CircuitStructures.buildTunnel) ET toute plage de raccourci
// (voir "Audit collisions/placements décor" — un raccourci ÉLARGIT le corridor roulable bien
// au-delà de `trackWidth` normal, voir `circuit.wallExtra`/Kart.js ; le décor placé selon la
// largeur DE BASE s'y retrouvait donc en pleine trajectoire de coupe, jusqu'à ~40m à l'intérieur
// du corridor réellement roulable pour les raccourcis les plus larges — trouvé par audit headless
// dédié, pas à l'œil : `scripts/verify-tracks.mjs`, section "Décor vs corridor roulable"). Même
// patron que `tunnelIndexSet` : le décor normal n'a simplement pas sa place à l'intérieur d'une
// plage de raccourci, exactement comme dans un tunnel.
function decorSpots(samples, length, tunnelIndexSet, shortcutIndexSet, step = 3) {
  const spots = [];
  for (let i = 0; i < samples.length; i += step) {
    const s = samples[i];
    if (s.distance < START_CLEARANCE_AHEAD || s.distance > length - START_CLEARANCE_BEHIND) continue;
    if (tunnelIndexSet && tunnelIndexSet.has(i)) continue;
    if (shortcutIndexSet && shortcutIndexSet.has(i)) continue;
    spots.push({ index: i, sample: s });
  }
  return spots;
}

export function buildCircuitDecor(scene, group, ctx) {
  const { samples, up, length, trackWidth, theme, startSample, tunnelIndexSet, shortcutIndexSet, bounds } = ctx;
  const rand = seededRandom(theme.seed || 1337);
  const decorGroup = new THREE.Group();
  decorGroup.name = 'decor';
  group.add(decorGroup);

  const args = { samples, up, length, trackWidth, rand, startSample, tunnelIndexSet, shortcutIndexSet, bounds, theme };
  if (theme.decorSet === 'urban') buildUrbanDecor(scene, decorGroup, args);
  else if (theme.decorSet === 'night') buildNightDecor(scene, decorGroup, args);
  else buildMountainDecor(scene, decorGroup, args);

  buildTribunes(decorGroup, startSample, up, trackWidth);
}

// --- MONTAGNE (circuit 2) : pins + rochers + falaises, palette minérale froide ---
function buildMountainDecor(scene, group, { samples, up, length, trackWidth, rand, tunnelIndexSet, shortcutIndexSet, bounds, theme }) {
  // `rockTexture(base)`/`barkTexture(base)` BAKENT déjà la couleur dans le canvas (voir
  // RetroTextures.js) — le matériau garde `color: 0xffffff` pour ne pas re-multiplier la même
  // teinte deux fois (sinon le résultat s'assombrit/se sursature de façon non voulue, piège déjà
  // rencontré et corrigé pour l'asphalte/l'herbe, qui suivent la convention inverse : base de
  // texture neutre + teinte via `material.color`, voir RetroTextures.js).
  const trunkColor = 0x6b4a2b;
  const rockColor = 0x84828c;
  const cliffColor = 0x736f78;
  const trunkMat = mat(0xffffff, { map: barkTexture(trunkColor) });
  const pineMat = mat(0x2f6b46);
  const rockMat = mat(0xffffff, { map: rockTexture(rockColor) });
  const cliffMat = mat(0xffffff, { roughness: 1, map: rockTexture(cliffColor) });

  const spots = decorSpots(samples, length, tunnelIndexSet, shortcutIndexSet);
  const pineSpots = [];
  const rockSpots = [];
  const cliffSpots = [];

  for (const { sample: s } of spots) {
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    const steep = Math.abs(s.tangent.y) > 0.28; // section en forte pente -> ambiance falaise
    for (const sign of [1, -1]) {
      // Seuils abaissés (0.25/0.45 -> 0.16/0.32) et profondeur de placement élargie (7 -> 10m)
      // depuis le passage à des routes bien plus larges (voir CLAUDE.md, "REFONTE VISUELLE") : le
      // dégagement minimal (DECOR_MIN_CLEARANCE + trackWidth/2) a mécaniquement grandi avec la
      // largeur de piste, sans ça le bas-côté aurait fini plus vide qu'avant plutôt que plus riche.
      if (rand() < (steep ? 0.16 : 0.32)) continue;
      const dist = trackWidth / 2 + DECOR_MIN_CLEARANCE + rand() * 10;
      const pos = s.point.clone().addScaledVector(side, sign * dist);
      pos.y = s.point.y;
      if (steep && rand() < 0.5) cliffSpots.push(pos);
      else if (rand() < 0.65) rockSpots.push(pos);
      else pineSpots.push(pos);
    }
  }

  // Pins : tronc + 3 cônes empilés (conifère), plus reconnaissable qu'un icosahèdre en zone
  // montagne et visuellement distinct de la forêt "feuillue" du circuit urbain.
  const trunkGeo = new THREE.CylinderGeometry(0.14, 0.2, 1.4, 5);
  const coneGeo = new THREE.ConeGeometry(0.9, 1.3, 6);
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, pineSpots.length);
  const coneMesh = new THREE.InstancedMesh(coneGeo, pineMat, pineSpots.length * 3);
  trunkMesh.castShadow = true;
  coneMesh.castShadow = true;
  const dummy = new THREE.Object3D();
  let ci = 0;
  pineSpots.forEach((pos, i) => {
    const scale = 0.8 + rand() * 0.6;
    dummy.position.set(pos.x, pos.y + 0.7 * scale, pos.z);
    dummy.scale.setScalar(scale);
    dummy.rotation.y = rand() * Math.PI * 2;
    dummy.updateMatrix();
    trunkMesh.setMatrixAt(i, dummy.matrix);
    for (let tier = 0; tier < 3; tier++) {
      dummy.position.set(pos.x, pos.y + (1.6 + tier * 0.85) * scale, pos.z);
      dummy.scale.setScalar(scale * (1 - tier * 0.22));
      dummy.updateMatrix();
      coneMesh.setMatrixAt(ci++, dummy.matrix);
    }
  });
  trunkMesh.instanceMatrix.needsUpdate = true;
  coneMesh.instanceMatrix.needsUpdate = true;
  group.add(trunkMesh, coneMesh);

  const rockGeo = new THREE.DodecahedronGeometry(0.8, 0);
  const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, rockSpots.length);
  rockMesh.castShadow = true;
  rockMesh.receiveShadow = true;
  rockSpots.forEach((pos, i) => {
    dummy.position.set(pos.x, pos.y + 0.4, pos.z);
    dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
    dummy.scale.setScalar(0.6 + rand() * 1.1);
    dummy.updateMatrix();
    rockMesh.setMatrixAt(i, dummy.matrix);
  });
  rockMesh.instanceMatrix.needsUpdate = true;
  group.add(rockMesh);

  const cliffGeo = new THREE.BoxGeometry(3, 6, 2.5);
  const cliffMesh = new THREE.InstancedMesh(cliffGeo, cliffMat, cliffSpots.length);
  cliffMesh.castShadow = true;
  cliffMesh.receiveShadow = true;
  cliffSpots.forEach((pos, i) => {
    dummy.position.set(pos.x, pos.y + 2, pos.z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(0.8 + rand() * 0.6, 0.8 + rand() * 1.4, 0.8 + rand() * 0.6);
    dummy.updateMatrix();
    cliffMesh.setMatrixAt(i, dummy.matrix);
  });
  cliffMesh.instanceMatrix.needsUpdate = true;
  group.add(cliffMesh);

  // Chaîne de montagnes lointaine (arrière-plan, voir CircuitStructures.buildMountainBackdrop) :
  // ajoute le "plan lointain" qui manquait pour une vraie sensation de vallée encaissée. `radius`
  // réglé relativement à `theme.fogFar` — un arrière-plan posé au-delà du brouillard existant
  // (voir SceneSetup.createSceneWithFog) serait entièrement invisible, donc gaspillé.
  if (bounds && theme) buildMountainBackdrop(scene, bounds, { color: 0x7c8fa0, radius: backdropRadius(bounds, theme), rand });
}

// --- URBAIN (circuit 1) : immeubles bas, lampadaires, voitures garées, panneaux, quelques arbres ---
function buildUrbanDecor(scene, group, { samples, up, length, trackWidth, rand, startSample, tunnelIndexSet, shortcutIndexSet, bounds, theme }) {
  const spots = decorSpots(samples, length, tunnelIndexSet, shortcutIndexSet, 5);
  const buildingPalette = [0xd8c9a3, 0xc9a888, 0xb9c4cc, 0xd9b3a3, 0xc7c7cf];
  const parkedColors = [0xe0483c, 0x3c7fe0, 0xe0d23c, 0xe0e0e0, 0x4caf6a];
  // Une seule texture de façade générée pour tout le circuit, clonée par bâtiment pour ajuster
  // `repeat` (voir CircuitStructures.buildBuilding) — jamais une texture par bâtiment.
  const facadeTex = facadeTexture();

  buildStreetLamps(group, samples, up, { everySamples: 9, trackWidth, excludeIndexSets: [tunnelIndexSet, shortcutIndexSet] });

  let carCount = 0;
  spots.forEach(({ sample: s }, idx) => {
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    for (const sign of [1, -1]) {
      // Seuil abaissé (0.55 -> 0.4) depuis le passage à des routes bien plus larges (voir
      // CLAUDE.md, "REFONTE VISUELLE") — même raison que buildMountainDecor plus haut.
      if (rand() < 0.4) continue;
      const dist = trackWidth / 2 + DECOR_MIN_CLEARANCE + 3 + rand() * 5;
      const pos = s.point.clone().addScaledVector(side, sign * dist);
      const angle = Math.atan2(s.tangent.x, s.tangent.z);
      if (rand() < 0.6) {
        buildBuilding(group, pos.x, pos.z, {
          width: 6 + rand() * 6,
          depth: 6 + rand() * 6,
          height: 6 + rand() * 12,
          wallColor: buildingPalette[Math.floor(rand() * buildingPalette.length)],
          lit: rand() < 0.7,
          rand,
          facadeTex,
        });
      } else if (rand() < 0.5 && carCount < 24) {
        const carDist = trackWidth / 2 + DECOR_MIN_CLEARANCE + 0.6;
        const carPos = s.point.clone().addScaledVector(side, sign * carDist);
        buildParkedCar(group, carPos.x, carPos.z, angle, parkedColors[carCount % parkedColors.length]);
        carCount++;
      } else if (rand() < 0.5) {
        addSign(scene, pos.x, pos.y, pos.z, angle + Math.PI / 2, 0xffd400);
      }
    }
  });

  buildBillboards(group, samples, up, {
    fractions: safeFractions([0.18, 0.42, 0.63, 0.85], samples.length, tunnelIndexSet, shortcutIndexSet),
    trackWidth,
    colorPairs: [[0xff5252, 0xffd400], [0x4dd2ff, 0x1a1a1a], [0x8c52ff, 0xffffff], [0xff9a3c, 0x1a1a1a]],
  });

  // Herbe/fleurs éparses (petits carrés de "parc" urbain) sur les bas-côtés
  const roadsideSpots = spots.filter((_, i) => i % 3 === 0).map(({ sample: s }) => {
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    return s.point.clone().addScaledVector(side, (trackWidth / 2 + 1.4) * (rand() < 0.5 ? 1 : -1));
  });
  scatterGrass(scene, roadsideSpots, { seed: 44, perSpot: 2, radius: 1.2 });
  scatterFlowers(scene, roadsideSpots.filter((_, i) => i % 4 === 0), { seed: 45, perSpot: 2, radius: 1 });

  // Skyline lointaine, plus dense/haute que les immeubles proches déjà posés au-dessus —
  // suggère que le circuit traverse un vrai quartier plutôt qu'une poignée de bâtiments isolés.
  // `radius` réglé relativement à `theme.fogFar`, voir buildMountainDecor pour la même remarque.
  if (bounds && theme) buildSkylineBackdrop(scene, bounds, { color: 0xa8a2b8, radius: backdropRadius(bounds, theme), rand });
}

// --- NOCTURNE (circuit 3) : skyline dense, lumières de ville, autoroute élevée décorative ---
function buildNightDecor(scene, group, { samples, up, length, trackWidth, rand, startSample, tunnelIndexSet, shortcutIndexSet, bounds, theme }) {
  const spots = decorSpots(samples, length, tunnelIndexSet, shortcutIndexSet, 4);
  const buildingPalette = [0x2b2f45, 0x323a52, 0x262a3d, 0x353b55];
  const facadeTex = facadeTexture();

  buildStreetLamps(group, samples, up, { everySamples: 8, trackWidth, headColor: 0x8fd0ff, excludeIndexSets: [tunnelIndexSet, shortcutIndexSet] });

  spots.forEach(({ sample: s }) => {
    const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
    for (const sign of [1, -1]) {
      // Seuil abaissé (0.4 -> 0.28) depuis le passage à des routes bien plus larges (voir
      // CLAUDE.md, "REFONTE VISUELLE") — même raison que buildMountainDecor/buildUrbanDecor.
      if (rand() < 0.28) continue;
      const dist = trackWidth / 2 + DECOR_MIN_CLEARANCE + 4 + rand() * 10;
      const pos = s.point.clone().addScaledVector(side, sign * dist);
      buildBuilding(group, pos.x, pos.z, {
        width: 7 + rand() * 8,
        depth: 7 + rand() * 8,
        height: 14 + rand() * 30,
        wallColor: buildingPalette[Math.floor(rand() * buildingPalette.length)],
        lit: true,
        rand,
        facadeTex,
      });
    }
  });

  buildBillboards(group, samples, up, {
    fractions: safeFractions([0.12, 0.3, 0.5, 0.7, 0.9], samples.length, tunnelIndexSet, shortcutIndexSet),
    trackWidth,
    colorPairs: [[0xff2d6b, 0x1a1a1a], [0x2de0ff, 0x1a1a1a], [0xffd400, 0x1a1a1a], [0x7a3cff, 0xffffff]],
  });

  // Silhouette d'échangeur autoroutier élevé, purement décorative (voir CLAUDE.md, "Portée
  // assumée" : le tracé reste une seule voie, ceci ne fait pas partie du circuit). Décalée hors
  // d'une plage exclue (tunnel/raccourci) si le point choisi par défaut (fraction 0.58) s'y trouve
  // — voir "Audit collisions/placements décor" : jamais vérifié avant cet audit, resté correct par
  // coïncidence jusqu'ici sur les 3 circuits actuels, mais pas garanti pour un futur tracé.
  buildOverpassSilhouette(group, samples, up, trackWidth, tunnelIndexSet, shortcutIndexSet);

  // Skyline lointaine, plus sombre/haute — silhouette de mégapole nocturne au-delà du quartier
  // proche déjà posé ci-dessus (voir CircuitStructures.buildSkylineBackdrop).
  if (bounds && theme) buildSkylineBackdrop(scene, bounds, { color: 0x16182a, radius: backdropRadius(bounds, theme), rand });
}

function buildOverpassSilhouette(group, samples, up, trackWidth, tunnelIndexSet, shortcutIndexSet) {
  // Choisit une portion éloignée du tracé (grande ligne droite typiquement) pour poser une
  // fausse bretelle surélevée qui traverse le champ de vision sans interférer avec la piste.
  // Fraction de départ 0.58 : décalée par pas de 1/40e de tour si elle tombe dans une plage
  // exclue (tunnel/raccourci, voir "Audit collisions/placements décor") plutôt que fixe — un
  // changement de tracé futur ne doit pas pouvoir la faire atterrir en pleine zone de raccourci
  // sans que personne ne s'en aperçoive.
  let i = Math.floor(samples.length * 0.58);
  const isExcluded = (idx) => (tunnelIndexSet && tunnelIndexSet.has(idx)) || (shortcutIndexSet && shortcutIndexSet.has(idx));
  let guard = 0;
  while (isExcluded(i) && guard++ < samples.length) i = (i + Math.round(samples.length / 40)) % samples.length;
  const s = samples[i];
  const side = new THREE.Vector3().crossVectors(up, s.tangent).normalize();
  const offset = trackWidth / 2 + 26;
  const center = s.point.clone().addScaledVector(side, offset);
  center.y = Math.max(center.y, 0) + 9;

  const deckMat = mat(0x3a3f52, { roughness: 1 });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(46, 1, 8), deckMat);
  deck.position.copy(center);
  deck.rotation.y = Math.atan2(s.tangent.x, s.tangent.z) + 0.3;
  deck.castShadow = true;
  group.add(deck);

  const railMat = mat(0xffd400, { emissive: 0xffd400, emissiveIntensity: 0.35 });
  for (const dz of [-3.9, 3.9]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(46, 0.4, 0.2), railMat);
    rail.position.set(center.x - Math.sin(deck.rotation.y) * dz, center.y + 0.9, center.z - Math.cos(deck.rotation.y) * dz);
    rail.rotation.y = deck.rotation.y;
    group.add(rail);
  }

  const pylonMat = mat(0x8a8a92, { roughness: 1 });
  const along = new THREE.Vector3(Math.cos(deck.rotation.y), 0, -Math.sin(deck.rotation.y));
  for (const d of [-18, 0, 18]) {
    const base = center.clone().addScaledVector(along, d);
    const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1, base.y, 6), pylonMat);
    pylon.position.set(base.x, base.y / 2, base.z);
    pylon.castShadow = true;
    group.add(pylon);
  }
}
