// Vérification headless (sans navigateur) de la génération de données de ville partagée
// (shared/cityGenerator.js) — outil PERMANENT (même patron que scripts/verify-input.mjs, voir
// CLAUDE.md "Procédure de test") : garde-fou contre une régression du déterminisme (le serveur
// et le repli client DOIVENT produire des données valides/exploitables) et surtout contre le
// retour du bug "anneau piégé dans immeubles denses" documenté dans CLAUDE.md, "Pièges connus"
// — avec des données de ville qui pourraient désormais venir du serveur, pas seulement locales.
//
// Usage : npm run test:city  (ou node scripts/verify-city-generator.mjs)

import assert from 'node:assert/strict';
import { generateCityData, isValidCityData, DEFAULT_CITY_SEED, BLOCK, CITY_HALF } from '../shared/cityGenerator.js';
import { buildRingCourse, maxBuildingHeightNear, CHECK_RADIUS, CLEARANCE } from '../src/modes/superhero/MissionManager.js';

let failures = 0;
function check(label, cond, detail = '') {
  if (cond) {
    console.log(`OK   ${label}`);
  } else {
    console.log(`FAIL ${label}${detail ? ' — ' + detail : ''}`);
    failures++;
  }
}

console.log('=== A. Déterminisme / variabilité ===');
const dataA = generateCityData(42);
const dataB = generateCityData(42);
const dataC = generateCityData(43);
check('même seed -> mêmes données (déterminisme)', JSON.stringify(dataA) === JSON.stringify(dataB));
check('seeds différentes -> données différentes', JSON.stringify(dataA) !== JSON.stringify(dataC));
check('seed par défaut = seed historique 9001', DEFAULT_CITY_SEED === 9001);

console.log('\n=== B. Forme des données (isValidCityData) ===');
check('generateCityData(DEFAULT_CITY_SEED) est valide', isValidCityData(generateCityData(DEFAULT_CITY_SEED)));
check('null est rejeté', !isValidCityData(null));
check('objet tronqué (pas de buildings) est rejeté', !isValidCityData({ cityHalf: 10, blockSize: 5 }));
check('buildings avec une entrée non-finie est rejeté', !isValidCityData({ cityHalf: 1, blockSize: 1, buildings: [{ x: NaN, z: 0, w: 1, d: 1, h: 1 }] }));

console.log('\n=== C. Repère (landmark) ===');
{
  const data = generateCityData(DEFAULT_CITY_SEED);
  const landmarks = data.buildings.filter((b) => b.isLandmark);
  check('exactement un immeuble isLandmark', landmarks.length === 1, `trouvé ${landmarks.length}`);
  check('landmarkIndex pointe bien sur lui', data.landmarkIndex >= 0 && data.buildings[data.landmarkIndex]?.isLandmark === true);
}

console.log('\n=== D. Aucun immeuble sur le pâté du parc ===');
{
  const data = generateCityData(DEFAULT_CITY_SEED);
  const { parkBlock } = data;
  const parkCx = -CITY_HALF + BLOCK / 2 + parkBlock.x * BLOCK;
  const parkCz = -CITY_HALF + BLOCK / 2 + parkBlock.z * BLOCK;
  const half = BLOCK / 2;
  const overlapping = data.buildings.filter(
    (b) => Math.abs(b.x - parkCx) < half && Math.abs(b.z - parkCz) < half
  );
  check('aucun immeuble dans le pâté central (parc)', overlapping.length === 0, `${overlapping.length} immeuble(s) trouvé(s)`);
}

console.log('\n=== E. Rejeu du correctif "anneau piégé dans immeubles denses" (voir CLAUDE.md) ===');
// Plusieurs seeds, dont des valeurs limites, pour couvrir aussi bien le repli local par
// défaut que ce que le serveur pourrait renvoyer (seed aléatoire côté serveur, voir
// server/routes/levels.js) — reproductible ici via des seeds fixes.
const seedsToCheck = [DEFAULT_CITY_SEED, 1, 2, 42, 2147483646, 777, 123456];
const fakeScene = { add() {} }; // buildRingCourse fait scene.add(group) par anneau, stub suffisant
for (const seed of seedsToCheck) {
  const cityData = generateCityData(seed);
  const rings = buildRingCourse(fakeScene, cityData);
  check(`seed ${seed} : 10 anneaux générés`, rings.length === 10);
  let allClear = true;
  for (const ring of rings) {
    const nearby = maxBuildingHeightNear(cityData.buildings, ring.position.x, ring.position.z, CHECK_RADIUS);
    if (ring.position.y < nearby + CLEARANCE - 1e-6) allClear = false;
  }
  check(`seed ${seed} : tous les anneaux ont leur dégagement (>= +${CLEARANCE}m au-dessus des immeubles dans ${CHECK_RADIUS}m)`, allClear);
}

console.log(failures === 0 ? '\n✅ TOUS LES TESTS PASSENT' : `\n❌ ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
