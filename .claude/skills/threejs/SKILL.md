---
name: threejs
description: Conventions Three.js utilisées dans Retro Adventure (scènes multi-mode, meshes, matériaux, lumières, caméra, animations, renderer, nettoyage). À charger avant toute modification touchant le rendu 3D.
---

# Conventions Three.js — Retro Adventure

## Création de scène (multi-mode)

Le renderer et la caméra sont créés **une seule fois**, au démarrage, par
`createRenderer(canvas)` dans `src/game/SceneSetup.js` — ne pas en recréer ailleurs, un seul
couple `renderer`/`camera` existe pour toute la durée de vie de la page, partagé par tous les
modes. Chaque mode (`AdventureMode`, `KartingMode`, `SuperHeroMode`, `FPSMode`) crée en revanche sa
**propre** `THREE.Scene` via `createSceneWithFog(color, near, far, options)` (brouillard +
éclairage inclus). Les trois premiers pilotent la caméra partagée via leur propre instance de
`ThirdPersonCamera` (orbite à distance d'une cible) ; `FPSMode` utilise à la place
`FirstPersonCamera` (`src/game/FirstPersonCamera.js`) qui pilote `camera.rotation` directement
(pointer lock souris) — pas de cible à distance, la caméra EST le joueur. Ne jamais faire pointer
deux modes vers la même `THREE.Scene`.

## Meshes

- Toujours des géométries procédurales Three.js (Box, Cone, Icosahedron, Octahedron,
  Dodecahedron, Cylinder, Sphere...), jamais de chargement `.glb`/`.gltf`/`.obj` — voir
  "Règles concernant les assets" de `CLAUDE.md`.
- Grouper les parties d'une entité complexe (personnage, ennemi, kart) dans un `THREE.Group`, avec
  chaque sous-mesh positionné relativement au groupe (voir `buildCharacterMesh` dans `Player.js`,
  `buildKartMesh` dans `Kart.js`).
- Éléments répétés en grand nombre le long d'un tracé/niveau (barrières, arbres, rochers) :
  `THREE.InstancedMesh`, pas un mesh par instance (voir `buildDecor`/barrières dans `Circuit.js`).
- Nommer les meshes importants (`mesh.name = '...'`) quand ça aide au débogage, pas
  systématiquement.

## Matériaux

- `MeshStandardMaterial` avec `flatShading: true`, `roughness: 1`, `metalness: 0` par défaut
  (voir l'objet `MATS` dans `Level.js`, l'helper `mat()` dans `Circuit.js`/`Kart.js`). C'est la
  base de l'esthétique PS1 du projet.
- Couleurs unies en hexadécimal, pas de texture image — sauf l'exception documentée du mode FPS
  (`FPSLevel.js`, `blockyTexture()`) : une texture "blocky" générée par un petit `CanvasTexture`
  (`NearestFilter`, pas de filtrage), donc toujours sans fichier image, pour le rendu FPS PS1. Ne
  pas étendre cette exception aux 3 autres modes.
- Réutiliser un matériau entre plusieurs meshes similaires plutôt que d'en instancier un par
  mesh, quand c'est possible.

## Lumières

- Une `AmbientLight` + une `DirectionalLight` + une `HemisphereLight` de contre-jour suffisent
  pour chaque scène (voir `createSceneWithFog`) — ne pas ajouter de lumières supplémentaires sans
  raison forte.
- Ombres activées globalement (`renderer.shadowMap.enabled = true`, `THREE.BasicShadowMap` —
  volontairement grossières, pas de PCF) mais **par mesh** : un objet ne projette/reçoit une
  ombre que si `castShadow`/`receiveShadow = true` est posé explicitement dessus. Penser à le
  faire sur tout nouveau mesh solide (sol, plateforme, personnage, kart, décor).

## Caméra

- Une seule `PerspectiveCamera` partagée, jamais modifiée directement — tout passe par l'instance
  de `ThirdPersonCamera` (aventure/karting/super-héros, `tpCamera.update(...)`) ou de
  `FirstPersonCamera` (FPS, `fpCamera.update(...)`) du mode actif. `ThirdPersonCamera` est
  générique et paramétrable (`distance`, `pitch`, `followLerp`, `turnLerp`, `targetOffset` en
  options du constructeur) : un mode l'instancie avec ses propres réglages plutôt que de dupliquer
  la classe.
- **`tpCamera.dispose()`/`fpCamera.dispose()` doit être appelé** dans `dispose()` du mode qui la
  possède — le constructeur attache des listeners `window`/`document` (mousemove/mouseup pour
  `ThirdPersonCamera` ; mousemove/pointerlockchange/click/contextmenu pour `FirstPersonCamera`, qui
  relâche aussi le pointer lock) qui s'accumuleraient sinon à chaque relance de mode.

## Animations

- Pas de `THREE.AnimationMixer`/clips : les animations (marche, rotation de gemme, bobbing
  d'ennemi, attaque tournoyante, roues de kart, drift) sont calculées à la main chaque frame avec
  `dt`/`elapsed` (sinus, lerp d'angle). Suffisant pour des mouvements aussi simples.

## Gestion du renderer / boucle

- Une seule boucle `requestAnimationFrame` dans `main.js` (`animate()`), commune aux quatre modes :
  elle appelle `activeMode.update(dt)` puis `renderer.render(activeMode.scene, camera)`. Ne pas
  créer de deuxième boucle de rendu dans un mode.
- Le `dt` est plafonné (`Math.min(clock.getDelta(), 0.05)`) pour éviter les gros sauts de physique
  après un changement d'onglet — conserver ce plafond dans tout code de mise à jour ajouté.

## Nettoyage des ressources

- Quand une entité est retirée définitivement (ennemi vaincu, power-up consommé), toujours
  appeler `scene.remove(mesh)` explicitement (voir `removeDeadEnemy`, `PowerUpSystem.dispose()`).
- Un mode entier est recréé à chaque lancement/relance plutôt que réinitialisé en place (voir
  `docs/architecture.md`) : sa `THREE.Scene` précédente est simplement abandonnée (GC), mais ses
  listeners externes (`ThirdPersonCamera` sur `window`) doivent être retirés explicitement via
  `dispose()` — sans quoi ils s'accumulent silencieusement à chaque partie.

## Optimisation

- Avant d'ajouter beaucoup de géométrie répétitive (forêt de décors, barrières...), utiliser
  `THREE.InstancedMesh` plutôt que des dizaines/centaines de meshes individuels (voir
  `Circuit.js`) — c'est la règle de performance du cahier des charges (draw calls maîtrisés).
