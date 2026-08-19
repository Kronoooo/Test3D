// Génération des DONNÉES de la ville du mode super-héros (positions/tailles/couleurs des
// immeubles, grille, repère...), PARTAGÉE entre le client (src/modes/superhero/City.js, qui ne
// garde que la construction Three.js) et le serveur optionnel (server/routes/levels.js, voir
// CLAUDE.md "Backend optionnel" et docs/backend.md). Fichier ESM pur : AUCUN `THREE.*`, aucune
// dépendance DOM/Node-only — un simple PRNG maison à seed + des scalaires.
//
// Extrait de la logique de src/modes/superhero/City.js (comportement identique à seed égale) :
// seule la construction des meshes est restée dans City.js, la génération des données vit ici.

export const DEFAULT_CITY_SEED = 9001; // seed fixe historique, utilisée comme repli offline

export const GRID = 5; // GRID x GRID pâtés -> ville ~ (GRID*BLOCK) de côté
export const BLOCK = 22; // taille d'un pâté de maisons (rue à rue)
export const ROAD_WIDTH = 7;
export const CITY_HALF = (GRID * BLOCK) / 2;
export const BUILDING_PALETTE = [0xd98b5f, 0xc9a876, 0x9db4c0, 0xb08ea2, 0xe0c68f, 0x8fa998];
export const LANDMARK_COLOR = 0xffd400;
export const LANDMARK_HEIGHT = 34;

// PRNG maison déterministe (même seed -> même suite de nombres), réutilisé tel quel depuis
// Circuit.js/City.js — pas de dépendance externe, marche identiquement côté navigateur et
// côté Node.
export function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// Génère les données pures de la ville pour une seed donnée : grille de pâtés, un pâté central
// toujours vide (parc), 1 à 3 immeubles par pâté restant (taille/hauteur/couleur aléatoires
// mais déterministes), un immeuble "repère" (le premier du pâté (1,1), plus haut, couleur
// dédiée). Déterministe : `generateCityData(seed)` appelé deux fois avec la même seed produit
// EXACTEMENT le même résultat (vérifié par scripts/verify-city-generator.mjs).
export function generateCityData(seed = DEFAULT_CITY_SEED) {
  const rand = seededRandom(seed);
  const parkBlock = { x: Math.floor(GRID / 2), z: Math.floor(GRID / 2) };
  const buildings = [];
  let landmarkPlaced = false;
  let landmarkIndex = -1;

  for (let bx = 0; bx < GRID; bx++) {
    for (let bz = 0; bz < GRID; bz++) {
      if (bx === parkBlock.x && bz === parkBlock.z) continue; // pâté central : parc, pas d'immeuble

      const cx = -CITY_HALF + BLOCK / 2 + bx * BLOCK;
      const cz = -CITY_HALF + BLOCK / 2 + bz * BLOCK;

      const count = 1 + Math.floor(rand() * 3); // 1 à 3 immeubles par pâté
      for (let i = 0; i < count; i++) {
        const isLandmark = !landmarkPlaced && bx === 1 && bz === 1 && i === 0;
        const w = 4 + rand() * 4;
        const d = 4 + rand() * 4;
        const h = isLandmark ? LANDMARK_HEIGHT : 6 + rand() * 20;
        const x = cx + (rand() - 0.5) * (BLOCK - ROAD_WIDTH - w - 2);
        const z = cz + (rand() - 0.5) * (BLOCK - ROAD_WIDTH - d - 2);
        const color = isLandmark ? LANDMARK_COLOR : BUILDING_PALETTE[Math.floor(rand() * BUILDING_PALETTE.length)];

        buildings.push({ x, z, w, d, h, color, isLandmark });
        if (isLandmark) {
          landmarkPlaced = true;
          landmarkIndex = buildings.length - 1;
        }
      }
    }
  }

  return {
    seed,
    grid: GRID,
    block: BLOCK,
    roadWidth: ROAD_WIDTH,
    cityHalf: CITY_HALF,
    blockSize: BLOCK, // alias conservé pour compatibilité avec le champ déjà consommé (Hero.js/MissionManager.js)
    parkBlock,
    buildings, // [{x, z, w, d, h, color, isLandmark}, ...] — 100% scalaire, JSON-sérialisable
    landmarkIndex, // index dans `buildings` du véritable immeuble-repère (corrige un bug latent, voir CLAUDE.md)
  };
}

// Garde de validation pour un payload reçu du réseau (src/net/CityClient.js) : accepte une
// sortie de generateCityData(), rejette null/objets tronqués/malformés — jamais d'exception
// propagée au code appelant, qui doit pouvoir se rabattre sur un repli local en toute sécurité.
export function isValidCityData(data) {
  return (
    !!data &&
    Array.isArray(data.buildings) &&
    data.buildings.length > 0 &&
    Number.isFinite(data.cityHalf) &&
    Number.isFinite(data.blockSize) &&
    data.buildings.every((b) => b && [b.x, b.z, b.w, b.d, b.h].every(Number.isFinite))
  );
}
