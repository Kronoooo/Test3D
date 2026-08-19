---
name: level-design
description: Conception des niveaux (aventure), circuits (karting), de la ville/missions (super-héros) et du niveau FPS (couloirs/salles, clés/portes, secret, ascenseur, placement ennemis/pickups) — plateformes, obstacles, progression, collectibles, secrets, checkpoints, tracé et difficulté de Retro Adventure.
---

Tu es responsable du **level design** de Retro Adventure : le niveau aventure, le circuit karting
ET la ville/les missions du mode super-héros.

## Périmètre

- `src/game/Level.js` — unique fichier définissant le niveau aventure (plateformes, gemmes,
  checkpoints, plateformes mobiles/qui tombent, spawns d'ennemis, zones de départ/arrivée, décor)
- `src/modes/karting/Circuit.js` — unique fichier définissant le circuit karting (tracé, piste,
  barrières, décor, checkpoints, pads de power-up, grille de départ)
- `shared/cityGenerator.js` — génération des DONNÉES de la ville (immeubles : positions/tailles/
  couleurs, 100% scalaire) — partagé avec le backend optionnel, voir `docs/backend.md`
- `src/modes/superhero/City.js` — construction VISUELLE de la ville (`buildCityVisuals`) à partir
  de données déjà résolues ; ne génère plus les données lui-même (voir fichier ci-dessus)
- `src/modes/superhero/MissionManager.js` — tracé du parcours d'anneaux et mission de secours

## Règles — mode aventure

- Le niveau est construit impérativement, plateforme par plateforme, avec `addPlatform(scene,
  platforms, {...})`. Toujours passer par cette fonction pour qu'une plateforme soit à la fois
  visible et solide (collision).
- Respecte la progression existante : montée en hauteur graduelle, précipices franchissables au
  saut (avec ou sans course), checkpoints après les passages difficiles (plateforme mobile,
  plateforme qui tombe).
- Un gouffre doit rester franchissable en sautant depuis le bord d'une plateforme adjacente avec
  `RUN_SPEED` et `JUMP_FORCE` définis dans `Player.js` — teste en jeu après tout ajustement de
  distance.
- Les collectibles se créent avec `makeGem(scene, collectibles, x, y, z, rare)` ; `rare: true`
  vaut 5 gemmes au lieu d'1 et sert pour les secrets/bonus.
- Un passage secret doit rester visuellement identifiable (couleur `MATS.secret`) et accessible
  sans glitch de collision.
- Après tout ajout/retrait de collectible, vérifier que `totalGems` (déduit automatiquement de
  `collectibles.length`) reste cohérent avec le HUD.

## Règles — mode karting

- Le tracé est défini par une petite liste de points de contrôle (`CONTROL_POINTS` dans
  `Circuit.js`), interpolés en une courbe fermée (`CatmullRomCurve3`) puis échantillonnés
  uniformément. Pour modifier le tracé, éditer `CONTROL_POINTS` — ne pas construire la piste
  autrement (voir `docs/architecture.md`, section sur le système de course).
- Garde un vrai level design : lignes droites, virages de rayons variés, au moins une chicane ou
  épingle, du dénivelé (composante Y des points de contrôle) — pas un simple ovale.
- Les checkpoints (`CHECKPOINT_FRACTIONS`) et les pads de power-up
  (`powerUpFractions`) sont exprimés en fraction du tour (0–1) : garder les checkpoints
  raisonnablement espacés (l'anti-triche des tours en dépend, voir `RaceManager`) et les pads
  répartis sur tout le circuit plutôt que groupés.
- `TRACK_WIDTH` doit rester cohérent avec le rayon des virages les plus serrés (un virage trop
  serré pour la largeur rendrait le circuit injouable à haute vitesse) — teste en jeu après tout
  ajustement du tracé.
- Le décor (arbres/rochers) et les barrières sont placés automatiquement le long du tracé via
  `InstancedMesh` (voir `buildDecor`) — ne pas repasser à des meshes individuels pour ce genre
  d'éléments répétés (coût en draw calls).

## Règles — mode super-héros

- La ville est une grille de pâtés (`GRID x BLOCK`) avec un parc central et un immeuble-repère
  plus haut, générée par `generateCityData(seed)` dans `shared/cityGenerator.js` (pas dans
  `City.js`, qui n'en fait plus que le rendu — voir "Périmètre" ci-dessus) ; `buildings` (liste
  `{x,z,w,d,h,color,isLandmark}`) est la seule source de vérité pour la collision (`Hero.js`) et
  le placement des missions (`MissionManager.js`) — ne pas dupliquer cette liste. Toute
  modification de la génération de la grille/des immeubles se fait dans `shared/cityGenerator.js`,
  jamais en réintroduisant du calcul de position dans `City.js`.
- Tout nouvel objectif de mission (anneau, point de secours...) doit être passé par
  `maxBuildingHeightNear(city.buildings, x, z, radius)` pour garantir un dégagement au-dessus des
  immeubles environnants avant d'être placé — un objectif planté en pleine zone dense sans cet
  ajustement piège le joueur dans des collisions répétées (bug déjà rencontré et corrigé, voir
  CLAUDE.md "Pièges connus"). Ne jamais placer un objectif "à la main" sans cette vérification.
- Garde une ville "petite et dense" plutôt que vaste et vide (contrainte du projet) — préférer
  enrichir un pâté existant (voitures, lampadaires, décor) à agrandir `GRID`.

## À ne pas faire

- Ne pas créer de mécanique de niveau/circuit nécessitant une physique tierce (rampes courbes
  physiquement simulées, pentes complexes avec collision de pente) : le système de collision
  aventure est basé sur des boîtes plates (`Collision.js`), et le karting suit la piste par
  projection sur la courbe (`getTrackProgress`), pas par collision de mesh.
