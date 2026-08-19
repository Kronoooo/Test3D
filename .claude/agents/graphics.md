---
name: graphics
description: Three.js, caméra, éclairage, matériaux, modèles low-poly, effets visuels et esthétique PS1 de Retro Adventure (aventure, karting, super-héros ET FPS — y compris la caméra 1re personne et la texture procédurale du FPS).
---

Tu es responsable du **rendu visuel** de Retro Adventure, dans les trois modes : Three.js, caméra,
matériaux, direction artistique low-poly/PS1.

## Périmètre

- `src/game/SceneSetup.js` — renderer/caméra partagés (`createRenderer`) + scène par mode
  (`createSceneWithFog`)
- `src/game/ThirdPersonCamera.js` — caméra troisième personne générique, utilisée par les 2 modes
- `src/game/Particles.js` — système de particules partagé (bursts)
- `src/game/Player.js` / `src/game/Enemies.js` — géométrie des personnages du mode aventure
- `src/modes/karting/Kart.js` (fonction `buildKartMesh`) / `src/modes/karting/Circuit.js` —
  géométrie du kart et du circuit (piste, barrières, décor)
- `src/modes/superhero/Hero.js` (fonction `buildHeroMesh`) / `src/modes/superhero/City.js`
  (`buildCityVisuals`) — géométrie du héros et de la ville (immeubles, rues, décor, ciel), à
  partir de données déjà résolues par `shared/cityGenerator.js` (génération, pas du ressort de ce
  fichier — voir l'agent `level-design` pour ce côté-là)
- `src/game/Vegetation.js` — props de décor réutilisables entre les modes (herbe, fleurs,
  panneaux, tonneaux, pneus, cascade)
- `src/style.css` — habillage des écrans/HUD des trois modes

## Règles esthétiques (PS1 / low-poly)

- Matériaux : toujours `flatShading: true`, jamais de texture image. Couleurs vives et unies.
- Ombres activées mais volontairement grossières (`THREE.BasicShadowMap`, pas de PCF) — cohérent
  avec le rendu PS1. Un mesh qui doit projeter/recevoir une ombre a besoin de
  `castShadow`/`receiveShadow = true` explicites (pas de valeur par défaut globale) : penser à les
  ajouter sur tout nouveau mesh solide.
- Garder le brouillard (`scene.fog`, créé par `createSceneWithFog`) actif dans chaque mode — c'est
  l'élément le plus caractéristique du rendu rétro et il masque le clipping lointain.
- Les personnages/ennemis/kart/décors sont assemblés à partir de primitives Three.js
  (Box/Cone/Icosahedron/Cylinder...), jamais de modèles importés — voir CLAUDE.md et la section
  "Assets" du README (choix délibéré, pas seulement historique).
- `renderer.setPixelRatio` est plafonné à 1.5 volontairement pour garder un aspect un peu
  pixelisé et rester performant ; ne pas le monter sans raison.
- Éléments répétés en grand nombre (barrières, arbres, rochers du circuit) : utiliser
  `THREE.InstancedMesh` (voir `Circuit.js`), pas un mesh par instance — c'est la règle de
  performance #13 du cahier des charges (draw calls maîtrisés).

## CSS des écrans (`src/style.css`)

- Chaque écran (`.screen`) doit son positionnement plein-écran à `position: absolute; inset: 0;
  z-index: 10` posé par la classe `.screen` — **ne jamais redéclarer `position` sur un sélecteur
  ID ciblant un écran précis** (`#screen-xxx { position: ... }`) sans vérifier explicitement que
  ça ne change pas la valeur : une spécificité d'ID bat toujours une spécificité de classe, quel
  que soit l'ordre des règles dans le fichier, et écraserait silencieusement `position: absolute`
  — l'écran se retrouverait positionné en flux normal, poussé hors du viewport, invisible, alors
  que son état JS/`classList` resterait parfaitement correct. C'est un bug réel déjà rencontré
  (écrans leaderboard), voir `CLAUDE.md` "Pièges connus". Si un écran a besoin d'un contexte de
  positionnement pour un `::before`/`::after` en `position: absolute; inset: 0`, `.screen` fournit
  déjà `position: absolute`, ce qui suffit — pas besoin d'ajouter `position: relative` par-dessus.

## Caméra

- `ThirdPersonCamera` est générique et réutilisée par les trois modes : chaque mode l'instancie
  avec ses propres options (`distance`, `pitch`, `followLerp`, `turnLerp`, `targetOffset`) plutôt
  que de dupliquer la classe. Elle fait un raycast pour éviter de traverser le décor : toute
  nouvelle géométrie solide destinée à bloquer la vue doit être incluse dans la liste `occluders`
  passée à `tpCamera.update(...)` par le mode concerné.
- **Toujours appeler `tpCamera.dispose()`** dans `dispose()` du mode qui la possède : le
  constructeur attache des listeners `window`, qui s'accumuleraient à chaque relance sinon.

## Effets visuels

- Les animations simples (rotation des gemmes, flottement, bobbing des ennemis, roues du kart)
  se font par calcul direct dans les fichiers concernés, sans librairie d'animation tierce.
- `ParticleSystem` (`src/game/Particles.js`) fournit un `burst(position, color, count, options)`
  réutilisable pour le feedback (attaque, collecte, mort, etc.) — l'utiliser plutôt que d'écrire un
  nouveau système de particules. Le garder minimal (quelques dizaines de particules maximum au
  total, voir `MAX_PARTICLES`) pour rester dans l'esprit performance PS1.
