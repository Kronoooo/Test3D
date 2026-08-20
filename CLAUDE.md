# CLAUDE.md

Contexte permanent pour Claude Code sur ce projet. À lire avant toute modification importante.

## Contexte et objectif

**Retro Adventure** contient quatre jeux 3D en un, avec une direction artistique low-poly inspirée
des jeux PS1/N64 (formes simples, flat shading, brouillard, ombres simples, pas de textures haute
résolution — sauf les exceptions documentées du mode FPS et du mode Karting, voir "Vue et tir
(FPS)" et "Système de course (karting)" plus bas) :

- **Mode Aventure** : platformer 3e personne (plateformes, précipices, ennemis, collectibles).
- **Mode Karting** : jeu de course arcade complet façon PS1 — 3 circuits distincts (urbain,
  montagne, nocturne), mode CHAMPIONNAT à 3 courses, 8 karts par course (joueur + 7 rivaux IA à
  personnalité), voir "Système de course (karting)".
- **Mode Super-héros** : vol 3D arcade au-dessus d'une petite ville, inspiré des jeux de
  super-héros volants N64 (Superman 64 en référence de gameplay, pas de copie — voir ASSETS.md),
  avec un parcours d'anneaux puis une mission de secours.
- **Mode FPS** : tir à la première personne old-school inspiré de Quake/Doom/Quake II (ambiance et
  gameplay, pas de copie — voir ASSETS.md), un niveau en couloirs/salles à parcourir jusqu'à la
  sortie (clés/portes, secret, ascenseur, 3 armes, 3 types d'ennemis).

Le jeu reste **100% jouable dans le navigateur sans rien d'autre** : aucun backend n'est requis
pour lancer/terminer une partie dans n'importe lequel des 4 modes. Un serveur Node/Express
**optionnel** existe en plus (leaderboard partagé, villes procédurales du mode Super-héros) —
voir "Backend optionnel" plus bas et `docs/backend.md`. Priorité du projet : **rester jouable et
simple**, pas construire un moteur de jeu générique.

## Technologies

- Three.js (r160) pour le rendu 3D
- Vite pour le dev server / build
- JavaScript ES modules, pas de TypeScript, pas de framework UI (les HUD/menus sont du DOM/CSS brut)
- WebAudio natif pour les sons (générés procéduralement, aucun fichier audio externe)

## Commandes

```bash
npm install
npm run dev       # serveur de développement (http://localhost:5173)
npm run build     # build de production dans dist/
npm run preview   # sert le build de production
npm run test:city    # vérification headless de la génération de ville (shared/cityGenerator.js)
npm run test:server  # vérification headless du serveur optionnel (server/app.js)
npm run test:tracks  # vérification headless des 3 circuits de karting (scripts/verify-tracks.mjs)
npm run test:touch   # vérification headless du pont tactile (scripts/verify-touch-input.mjs)

npm install --prefix server   # une seule fois, backend optionnel — voir "Backend optionnel"
npm run server                 # lance le backend optionnel (http://localhost:3001)
```

## Backend optionnel

Un serveur Node/Express **optionnel** vit dans `server/` (package.json isolé, dépendances
jamais dans le bundle client). Voir `docs/backend.md` pour la vue d'ensemble complète
(pourquoi, structure, déploiement) — invariants durs à respecter pour tout code qui y touche :

- **Jamais bloquant, jamais visible s'il est éteint/injoignable** : `src/net/LeaderboardSync.js`
  et `src/net/CityClient.js` ont chacun un timeout court (`AbortController`, ~2.5s) et un repli
  silencieux (aucune exception propagée, aucun message d'erreur affiché au joueur).
- **`LeaderboardStore` (`src/game/Leaderboard.js`) reste 100% synchrone** : `LeaderboardSync` la
  décore sans changer sa forme (`getTop`/`isHighScore`/`submit` synchrones) — `LeaderboardUI.js`
  n'a jamais eu besoin d'être modifié pour cette évolution, et ne doit jamais le devenir pour
  une future évolution de ce backend non plus.
- **Un seul mode a des niveaux procéduraux serveur : le Super-héros.** Voir `docs/backend.md`
  pour la justification détaillée (seul `City.js` sépare déjà proprement données/rendu ; les 3
  autres modes mélangent `Box`/mesh dans des structures consommées par `Collision.js`, et le
  tracé du karting est validé par simulation headless contre l'auto-intersection).
- **`shared/`** (racine du dépôt, ESM pur, zéro dépendance DOM/Three.js/Node-only) contient la
  logique partagée entre client et serveur : `leaderboardSchema.js` (validation identique des
  deux côtés) et `cityGenerator.js` (génération de données de ville, aucun `THREE.*`).
- **Stockage** : fichiers JSON simples (`server/data/*.json`, écriture atomique — voir
  `server/data/fileStore.js`), pas de base de données. Jamais versionnés (voir `.gitignore`).
- **Pas de Jest** : vérification via `scripts/verify-city-generator.mjs`/`verify-server.mjs`,
  même patron headless que `scripts/verify-input.mjs` (Node `assert`, pas de framework).

## Architecture multi-mode

`main.js` est un **orchestrateur** : il possède le renderer/caméra/input/audio/HUD partagés et
une petite machine à états d'application
(`App.MENU/ADVENTURE/KARTING/SUPERHERO/FPS/OPTIONS/CONTROLS/AUDIO/PAUSE`). Chaque mode de jeu
(`AdventureMode`, `KartingMode`, `SuperHeroMode`, `FPSMode`) est une classe autonome avec sa
**propre** `THREE.Scene`, mais partage la même caméra Three.js physique, le même
`InputManager`/`KeyBindingsStore`, le même `AudioManager`. Les trois premiers ont chacun leur
**propre** instance de `ThirdPersonCamera` ; `FPSMode` n'en a pas (vue à la première personne
directe via `FirstPersonCamera.js`, voir section "Vue et tir (FPS)" plus bas). Interface commune
(duck-typing, pas de classe abstraite formelle vu la taille du projet) :

```js
new Mode({ camera, canvas, input, audio, ... }) // construit sa scène + son état, prêt à jouer
mode.update(dt[, elapsed])                       // logique d'un frame
mode.scene                                        // rendu via renderer.render(mode.scene, camera)
mode.dispose()                                    // libère les listeners (ThirdPersonCamera.dispose())
```

`main.js` recrée une instance fraîche à chaque lancement/relance d'un mode plutôt que de réutiliser
l'ancienne (plus simple, pas de risque d'état résiduel — voir `docs/architecture.md`). La pause
(Échap) met de côté l'instance active (`pausedMode`) sans la détruire, pour pouvoir reprendre
exactement où on en était.

Ajouter un mode supplémentaire : créer `src/modes/<nom>/<Nom>Mode.js` avec cette même interface, un
bouton dans `#screen-menu`, et une fonction `start<Nom>()` dans `main.js` qui suit le patron de
`startAdventure()`/`startKarting()`/`startSuperHero()`/`startFPS()`. **Le mode ne joue vraiment
qu'une fois `start<Nom>()` intégralement câblé dans `main.js`** : bouton menu, branche dans
`hideAllScreens()` (HUD du mode), écrans de fin (`onGameOver`/`onVictory` ou équivalent),
`restartCurrentMode()`, la condition de pause (`togglePause()`/`resumeFromPause()`/l'écouteur
Échap) et la branche `update()`/rendu dans `animate()` — la classe du mode elle-même
(scène/joueur/HUD state) peut être terminée bien avant cette dernière étape, sans que ça se
remarque avant de vraiment essayer de lancer le mode (`FPSMode` a existé un moment dans ce
projet sans être relié à aucun de ces points, voir "Pièges connus").

> **Note d'organisation** : `src/game/` joue le rôle d'un dossier "core" (briques partagées :
> rendu, contrôles, caméra, collisions, particules, décor) et `src/modes/` celui d'un dossier
> "games" (un sous-dossier par jeu). C'est délibérément la même séparation que
> `core/`+`games/` suggérée dans les demandes de refonte du projet, sous des noms déjà en place
> dans le code existant — renommer `src/game/` en `src/core/` n'apporterait rien de plus et
> casserait tous les imports pour un gain purement cosmétique ; voir `docs/architecture.md`.

```
index.html                menu principal, écrans (options/contrôles/audio/pause/résultats), HUD des 4 modes, canvas
src/style.css              style de tous les écrans/HUD (pas de framework CSS)
src/main.js                 orchestrateur : machine à états d'app, navigation entre modes, game loop
src/game/                     --- briques partagées par tous les modes ("core") ---
  SceneSetup.js                createRenderer() (renderer+caméra, une fois) + createSceneWithFog() (par mode)
  KeyBindings.js                presets AZERTY/QWERTY, rebinding, persistance localStorage
  InputManager.js               abstraction par actions (isDown/consume) : clavier (code), souris, Gamepad API,
                                 tactile (setTouchAxis/setTouchAction, voir "Support mobile / tactile")
  ThirdPersonCamera.js          caméra 3e personne générique (position/yaw cible + options), réutilisée par les
                                 3 modes à caméra 3e personne (pas le FPS, voir FirstPersonCamera.js) — orbite
                                 aussi au drag tactile (applyTouchOrbit, voir "Support mobile / tactile")
  FirstPersonCamera.js          caméra 1re personne du mode FPS (pointer lock, yaw/pitch direct, head bob) —
                                 regard aussi au drag tactile sur mobile (applyTouchLook, pas de pointer lock)
  DeviceManager.js               isMobileDevice() : détection centralisée mobile/tactile, voir "Support mobile / tactile"
  Collision.js                  AABB "maison" (sol/murs) + cercles 2D (utilisé par l'aventure ET le FPS)
  Particles.js                  petit système de particules (bursts) réutilisable — nombre réduit sur mobile
  Vegetation.js                  props de décor réutilisables (herbe, fleurs, champignons, panneaux, tonneaux, cascade, pneus)
  Leaderboard.js                 LeaderboardStore : top 10 par jeu, persistance localStorage (voir section Leaderboard)
  Player.js, Enemies.js, Level.js, GameState.js   --- spécifiques au gameplay du mode aventure ---
src/modes/                    --- un dossier par jeu ("games") ---
  adventure/AdventureMode.js    encapsule le mode aventure (scène, boucle, transitions)
  karting/                      --- mode karting (3 circuits + championnat, voir section Karting) ---
    KartingMode.js                 orchestration d'UNE course (scène, 8 karts, IA, power-ups, traces de
                                    pneus, caméra dynamique, moteur audio continu, HUD state) — reçoit
                                    `trackId`/`raceContext`, ne connaît PAS le championnat (voir main.js)
    TrackManager.js                registre des circuits ({track1,track2,track3} + ordre du championnat)
    tracks/track1.js, track2.js, track3.js   données pures par circuit (points de contrôle, largeur,
                                    thème visuel, tunnels/ponts) — aucune logique, voir Circuit.js
    Circuit.js                     buildCircuit(scene, trackDef) : générateur GÉNÉRIQUE (piste, barrières,
                                    checkpoints/pads auto-espacés, signalétique auto-placée aux virages
                                    détectés, grille de départ à 8) — un 4e circuit n'est qu'un fichier
                                    de données de plus dans tracks/, cette logique ne change pas
    CircuitDecor.js                 décor par thème (urbain/montagne/nocturne), dispatché depuis Circuit.js
    CircuitStructures.js            structures réutilisables entre thèmes (tunnels, ponts, tribunes,
                                    lampadaires, panneaux publicitaires, immeubles à fenêtres, voitures garées)
    Racers.js                       roster fixe des 7 rivaux IA (nom/couleur/profil de personnalité) +
                                    AI_PROFILES (aggressive/balanced/steady) — partagé par KartingMode et
                                    ChampionshipManager pour une identité de rival cohérente entre courses
    ChampionshipManager.js          séquence des 3 courses, barème de points, classement cumulé — vit dans
                                    main.js, PAS dans KartingMode (recréé à chaque course, voir plus bas)
    Kart.js                        physique arcade du kart (accél/frein/drift/hors-piste) + mesh low-poly détaillé
    AIController.js                IA à base de waypoints (lookahead) + profil de personnalité (Racers.js)
    RaceManager.js                 tours, checkpoints ordonnés (anti-triche), chrono, classement
    PowerUps.js                    pads, ramassage, effets (boost/bouclier/missile/piège)
    TireTrail.js                    traces de pneus en drift (pool de segments réutilisés, jamais recréés)
  superhero/                     --- mode super-héros ---
    SuperHeroMode.js                orchestration du mode (scène, caméra dynamique, effets de vitesse, HUD state)
    City.js                         buildCityVisuals(scene, cityData) : construction Three.js (rues, lampadaires,
                                     voitures, parc, ciel) à partir de données déjà résolues (voir shared/cityGenerator.js
                                     et "Backend optionnel" — locales par défaut ou reçues du serveur optionnel)
    Hero.js                         physique de vol arcade + mesh low-poly du héros
    MissionManager.js               mission 1 (anneaux) puis mission 2 (secours), chrono, état
  fps/                            --- mode FPS ---
    FPSMode.js                      orchestration du mode (scène, tir, dégâts, portes/clés/secret, HUD state)
    FPSLevel.js                     niveau codé en dur (solids/occluders/portes/pickups/ascenseur/hazards)
    FPSPlayer.js                    déplacement + vie/armure + chute, pilote FirstPersonCamera
    Weapons.js                      3 armes (modèles vue-caméra, hitscan + projectile), animation/recul/flash
    Enemies.js                      3 types d'ennemis, FSM idle/chase/attack/hurt/death
    Boss.js                         boss de fin (FPSBoss), FSM simple + phases dérivées de la vie restante
src/ui/HUD.js, KartingHUD.js, SuperHeroHUD.js, FPSHUD.js, ControlsMenu.js, AudioMenu.js, InputDebug.js, LeaderboardUI.js   HUD/menus DOM
src/ui/SpeedOverlay.js          vignette/traits de vitesse en DOM/CSS (karting) — pas de post-processing
                                  Three.js, opacité pilotée par une variable CSS (`--speed-ratio`)
src/ui/mobile/                  --- contrôles tactiles, voir "Support mobile / tactile" ---
  VirtualJoystick.js               joystick tactile flottant (Pointer Events), axisLock optionnel (karting)
  TouchButton.js                    bouton tactile <-> action(s) InputManager, multi-doigt
  CameraTouchArea.js                zone de drag dédiée (regard/orbite caméra), callbacks purs (pas de Three.js)
  MobileControls.js                 orchestrateur : layout par mode (MODE_LAYOUTS), bouton pause universel
src/audio/
  AudioManager.js                 SFX procéduraux, bus de volume musique/effets, persistance localStorage
  MusicEngine.js                  musique "house piano" générée en direct (voir section Musique)
scripts/verify-input.mjs    vérification headless permanente du pipeline clavier -> action -> mouvement
                              dans les 3 modes à caméra 3e personne (`npm run test:input`) — ne couvre PAS
                              le mode FPS (souris/pointer lock, pas de résonance caméra/joueur possible par
                              construction, voir "Vue et tir (FPS)") — voir "Procédure de test" et
                              "Pièges connus"
scripts/verify-city-generator.mjs   idem pour shared/cityGenerator.js (`npm run test:city`) — voir "Backend optionnel"
scripts/verify-server.mjs            idem pour server/app.js (`npm run test:server`) — voir "Backend optionnel"
scripts/verify-tracks.mjs            idem pour les 3 circuits de karting (`npm run test:tracks`) : absence
                                       d'auto-intersection, grille de départ à 8, tour complet pour chaque
                                       profil d'IA — voir "Système de course (karting)" et "Pièges connus"
scripts/verify-touch-input.mjs       idem pour le pont tactile InputManager + isMobileDevice() (`npm run
                                       test:touch`) — voir "Support mobile / tactile"
shared/                     --- ESM pur, partagé entre le client et le serveur optionnel, voir "Backend optionnel" ---
  leaderboardSchema.js         validation du leaderboard (GAME_IDS/normalizeEntry/normalizeList...), extraite
                                depuis src/game/Leaderboard.js pour que le serveur applique les mêmes règles
  cityGenerator.js              generateCityData(seed) : données de ville du mode super-héros (aucun THREE.*)
src/net/                    --- couche réseau côté client, backend optionnel ---
  LeaderboardSync.js            décore LeaderboardStore avec une synchro serveur (API restée 100% synchrone)
  CityClient.js                  fetchCityData() : ville serveur ou repli local silencieux
server/                     --- backend optionnel (package.json isolé), voir "Backend optionnel" et docs/backend.md ---
  app.js, index.js, routes/, data/, middleware/
```

Le niveau aventure, le circuit karting et le niveau FPS sont **codés en dur** dans
`Level.js`/`Circuit.js`/`FPSLevel.js` (pas de format de fichier de niveau séparé). Choix assumé
pour un prototype : voir `docs/architecture.md`.

## Conventions de code

- Commentaires en français, code (noms de variables/fonctions) en anglais.
- Pas de classe/état global implicite : tout passe par des instances explicites (les modes, leurs
  entités) construites/détruites par `main.js`.
- Les matériaux Three.js utilisent toujours `flatShading: true`. Pas de texture **sauf exception
  documentée** — c'est la direction artistique de base du projet, à respecter pour tout nouvel
  élément visuel dans l'aventure et le super-héros. Deux exceptions, toutes deux via de petits
  `CanvasTexture` dessinés en JS et échantillonnés en `NearestFilter` (aucun fichier image, voir
  ASSETS.md : toujours 100% généré par code, jamais un vrai asset externe) :
  - `FPSLevel.js` (`blockyTexture()`/`warningSignTexture()`/`hazardStripeTexture()`) sur les
    murs/sols/signalétique, pour le rendu "textures basse résolution" typique des FPS PS1.
  - `RetroTextures.js` (asphalte, terre, herbe, façades, tôle des barrières, roche, écorce,
    pastilles numérotées des karts), utilisé par tout le mode Karting (`Circuit.js`/
    `CircuitDecor.js`/`CircuitStructures.js`/`Kart.js`) depuis la refonte visuelle — voir
    "Système de course (karting)". La plupart de ces textures ont une base **volontairement
    claire/neutre**, teintée via `material.color` plutôt que la couleur finale déjà cuite dedans
    (exception : `rockTexture()`/`barkTexture()`, qui reçoivent leur couleur directement — dans
    ce cas le matériau garde `color: 0xffffff` pour ne pas la multiplier deux fois, piège déjà
    rencontré en écrivant cette refonte : une base de texture sombre multipliée par une couleur
    déjà sombre assombrit le résultat à l'excès).
  Ne pas étendre ces exceptions à l'aventure ni au super-héros (aplats de couleur unie voulus).
- Les fonctions de mise à jour prennent `dt` (delta time en secondes) en premier paramètre.
- Éléments répétés en grand nombre (barrières, arbres, rochers du circuit) : `THREE.InstancedMesh`,
  pas un mesh par instance — voir `Circuit.js`.
- Éviter d'ajouter des dépendances npm au-delà de `three` et `vite` sauf nécessité réelle.

## Règles importantes

- **Contrôles : toujours passer par l'abstraction d'actions**, y compris en karting. Le gameplay
  ne doit jamais tester `event.key`/`event.code` directement. Utiliser `input.isDown('actionId')`
  (continu) ou `input.consume('actionId')` (front montant, une fois par pression) — voir
  `InputManager.js` et la liste des actions dans `KeyBindings.js` (`ACTIONS`). Le mapping touche
  physique → action vient de `KeyBindingsStore`, rebindable en jeu et persisté en `localStorage`.
  Toute nouvelle action doit être ajoutée à `ACTIONS` et aux deux presets `LAYOUT_PRESETS`
  (`qwerty`/`azerty`) dans `KeyBindings.js`.
- **Toujours `KeyboardEvent.code`, jamais `KeyboardEvent.key`** pour détecter une touche de
  gameplay : `code` représente la position physique de la touche et reste cohérent quel que soit
  le layout clavier (AZERTY/QWERTY/...). `key` n'est utilisé que pour l'affichage du libellé d'une
  touche rebindée manuellement (voir `describeKey` dans `ControlsMenu.js`).
- **Contrôles multi-modes** : les quatre modes réutilisent le **même** jeu d'actions (`ACTIONS`
  dans `KeyBindings.js`), jamais un système clavier dédié par mode :
  - `moveForward`/`moveBackward`/`moveLeft`/`moveRight` : déplacement (aventure), accélérer/
    freiner/braquer (karting), avancer/ralentir/tourner (super-héros), avancer/reculer/strafe
    gauche-droite (FPS) — mêmes touches physiques partout.
  - `jump` : saut (aventure), frein à main/drift (karting), monter (super-héros), saut (FPS).
  - `descend` (Ctrl) : descendre (super-héros uniquement).
  - `run` : courir (aventure), — (karting, non utilisé pour l'accélération qui est sur
    `moveForward`), boost (super-héros), sprint (FPS).
  - `attack` (Q/A selon layout, ou clic gauche) : attaque tournoyante (aventure), tir principal
    (FPS) — non utilisée par le karting ni le super-héros.
  - `usePower` (E) : power-up (karting uniquement pour l'instant).
  - `secondaryFire` (F, ou clic droit) : tir secondaire visé, dispersion réduite (FPS uniquement).
  - `weaponSlot1`/`weaponSlot2`/`weaponSlot3` (1/2/3) : changement d'arme rapide (FPS uniquement,
    seulement si l'arme correspondante a déjà été trouvée — voir `WeaponSystem.ownsWeapon`).
  - `restart` (R) : recommencer la partie en cours — **globale**, gérée entièrement par
    `main.js` (pas par les modes), voir section "Recommencer (touche R)".
  En FPS, la souris pilote directement le yaw/pitch de la caméra (voir `FirstPersonCamera.js`,
  section "Vue et tir (FPS)") — ce n'est **pas** une action de `ACTIONS`/`KeyBindings.js` (pas
  rebindable, comme l'orbite caméra à la souris des 3 autres modes), seule la sensibilité serait à
  exposer si un réglage devenait nécessaire un jour.
  Ne jamais créer un deuxième jeu d'actions dupliqué pour un nouveau mode : ajouter l'action
  manquante à `ACTIONS` + aux deux presets si besoin, comme fait pour `descend`/`secondaryFire`/
  `weaponSlot1-3`.
  Le tactile (voir "Support mobile / tactile") réutilise ce **même** jeu d'actions plutôt que
  d'en inventer un séparé pour mobile : un `TouchButton` de `src/ui/mobile/` appelle
  `input.setTouchAction(actionId, down)` sur un `actionId` de cette liste, jamais un nouvel
  identifiant tactile-only.
- **Panneau de debug des inputs (F1)** : `src/ui/InputDebug.js` affiche l'état ON/OFF de chaque
  action avec la touche actuellement configurée. Utile pour diagnostiquer rapidement un problème
  de mapping clavier (le distinguer d'un bug de logique de mouvement, voir "Pièges connus"). Actif
  dans tous les modes, cliquable même en production (pas retiré du build) mais invisible tant qu'on
  n'appuie pas sur F1.
- **Ne pas** utiliser de moteur physique tiers (cannon, rapier, etc.) : les systèmes de collision
  maison (`Collision.js` pour l'aventure, calcul de progression le long de la courbe pour le
  karting, AABB simple contre les immeubles pour le super-héros) suffisent et doivent rester
  lisibles.
- **Ne pas** copier des assets, personnages, véhicules, circuits, villes ou niveaux d'un jeu
  existant (notamment Crash Bandicoot / Crash Team Racing / Superman 64 / Quake / Doom / Quake II)
  : tout est géométrie procédurale originale, inspirée du genre sans en reprendre les éléments
  protégés (pas de plan de niveau, de nom d'arme/ennemi ni de logo repris tels quels).
- Les personnages, karts, armes/ennemis FPS et le décor sont construits avec des primitives
  Three.js, pas de modèles `.glb` importés — voir "Règles concernant les assets" ci-dessous.
- Toute nouvelle plateforme (aventure) doit être ajoutée à la fois visuellement (`scene.add`) et
  dans le tableau `platforms` (via `addPlatform` dans `Level.js`) pour être prise en compte par
  les collisions.

## Points importants Three.js

- Les ombres sont activées (`renderer.shadowMap.enabled = true`, `THREE.BasicShadowMap` — ombres
  dures non filtrées, cohérent avec le rendu PS1). Un mesh qui doit projeter/recevoir une ombre
  doit avoir `castShadow`/`receiveShadow = true` explicitement (pas de valeur par défaut globale).
- Le brouillard (`THREE.Fog`, créé par `createSceneWithFog` dans `SceneSetup.js`) masque le
  clipping lointain et donne l'ambiance rétro — chaque mode choisit sa couleur/distances.
- La caméra troisième personne (`ThirdPersonCamera`) est **générique** : un mode l'instancie avec
  ses propres options (`distance`, `pitch`, `followLerp`, `turnLerp`...) mais partage la caméra
  Three.js physique créée une seule fois par `createRenderer()`. Elle fait un raycast depuis la
  cible vers la position désirée pour éviter de traverser le décor — passer la géométrie solide du
  mode en `occluders` à `tpCamera.update(...)`.
- **`ThirdPersonCamera.dispose()` doit être appelé** quand un mode se termine (voir
  `AdventureMode.dispose()`/`KartingMode.dispose()`) : le constructeur attache des listeners
  `window` (mousemove/mouseup) qui s'accumuleraient sinon à chaque relance de partie.
- Les meshes ne sont pas retirées automatiquement de la scène ; toute suppression d'entité doit
  appeler `scene.remove(mesh)` explicitement (voir `removeDeadEnemy`, `PowerUpSystem.dispose()`).
- **`scene.remove(mesh)` ne libère pas les ressources GPU** (VBO/IBO, programmes de shader
  compilés, shadow maps) — seul un appel explicite à `geometry.dispose()`/`material.dispose()` le
  fait (fuite classique Three.js, cf. la FAQ officielle "How to dispose of objects"). Chaque mode
  recrée sa `THREE.Scene` entièrement à chaque lancement/relance (niveau/circuit/ville rebâtis à
  chaque fois, voir plus haut) : `AdventureMode.dispose()`/`KartingMode.dispose()`/
  `SuperHeroMode.dispose()` appellent donc `disposeObject3D(this.scene)` (`SceneSetup.js`), qui
  traverse toute la scène et dispose géométries/matériaux/shadow maps/buffers d'`InstancedMesh` —
  sans ça, chaque RECOMMENCER ou aller-retour menu↔mode accumule indéfiniment des ressources GPU
  jamais libérées (trouvé lors de l'audit de l'architecture d'input, voir "Pièges connus"). Piège :
  un sous-système qui retire déjà ses propres meshes de la scène dans son `dispose()` (ex.
  `ParticleSystem`, `PowerUpSystem`, `MissionManager`) doit **aussi** disposer leurs
  géométries/matériaux lui-même à ce moment-là — une fois détachés de la scène, le passage
  `disposeObject3D(this.scene)` du mode ne les traversera plus. Réutiliser un matériau/une
  géométrie sur la scène **suivante** après `dispose()` reste sûr (Three.js recompile simplement
  au prochain rendu) : c'est pour ça que `Level.js` peut garder son objet `MATS` en singleton de
  module sans précaution particulière.
- **`material.dispose()` ne libère PAS les textures qu'il référence** (`material.map`,
  `emissiveMap`...) — même famille de piège que `scene.remove(mesh)` ci-dessus, juste un cran plus
  loin dans la chaîne de ressources. Resté invisible tant qu'aucun mode n'utilisait de texture ;
  `disposeObject3D` (`SceneSetup.js`) dispose désormais explicitement chaque slot de texture d'un
  matériau traversé, en plus du matériau lui-même — nécessaire depuis que le karting utilise des
  `CanvasTexture` procédurales (voir "Conventions de code" et "Système de course (karting)").
  Disposer une texture **partagée** entre plusieurs matériaux (ex. `facadeTexture()` clonée pour
  chaque immeuble d'un circuit, voir `CircuitStructures.buildBuilding`) plusieurs fois ne pose
  aucun problème : `Texture.dispose()` est idempotent côté Three.js.

## Système de course (karting)

Jeu de course arcade complet façon PS1 (esprit Ridge Racer, pas une copie — voir ASSETS.md) : 3
circuits distincts, mode CHAMPIONNAT à 3 courses, 8 karts par course (joueur + 7 rivaux IA à
personnalité), sensation de vitesse (caméra dynamique, traces de pneus, overlay de vitesse,
moteur audio continu), leaderboard par circuit.

- **`TrackManager.js` : un générateur GÉNÉRIQUE, pas 3 implémentations séparées.**
  `Circuit.js` exporte `buildCircuit(scene, trackDef)` qui ne connaît AUCUNE logique propre à un
  circuit particulier — seules les *données* (`src/modes/karting/tracks/track1.js`/`track2.js`/
  `track3.js` : points de contrôle, largeur, thème visuel, tunnels/ponts) changent d'un circuit à
  l'autre. Un 4e circuit futur n'est qu'un fichier de données de plus + une entrée dans
  `TrackManager.TRACKS`/`TRACK_ORDER`, aucune logique à dupliquer. Généralisations qui rendent ça
  possible (toutes dans `Circuit.js`) :
  - **Checkpoints et pads de power-up auto-espacés** par formule sur la longueur du tracé
    (`Math.max(MIN, Math.round(length / SPACING))`, fractions régulières) plutôt qu'un array de
    fractions authoré à la main par circuit — garde le même niveau d'anti-triche (~40-45m entre
    deux éléments, largement sous toute distance de raccourci exploitable) sans authoring x3.
  - **Signalétique (panneaux/tonneaux/piles de pneus) placée automatiquement** aux virages
    détectés par delta d'angle de tangente entre échantillons voisins (`detectSharpTurns`), pas à
    la main par circuit.
  - **Thème visuel** (`trackDef.theme` : couleurs ciel/sol/piste/barrières, brouillard,
    intensités ambiante/soleil, `decorSet`) pilote les matériaux — voir `CircuitDecor.js`
    (dispatch `urban`/`mountain`/`night`) et `CircuitStructures.js` (tunnels, ponts, tribunes,
    lampadaires, panneaux publicitaires, immeubles à fenêtres émissives, voitures garées,
    réutilisables entre les 3 thèmes).
  - **Grille de départ à 8 positions** (4 rangées de 2, décalées derrière la ligne).
- **3 circuits, progression de difficulté** (voir `tracks/*.js`) :
  - `track1` **CIRCUIT URBAIN** : reprend la forme "stade" (deux longues lignes droites reliées
    par deux complexes de virages) du tracé original du projet, déjà validée par simulation
    headless — élévation adoucie (0-7m), large (11m), un tunnel sur la grande ligne droite, décor
    `urban` (immeubles, lampadaires, voitures garées, tribunes, panneaux publicitaires).
  - `track2` **CIRCUIT DE MONTAGNE** : tracé XZ distinct, plus étroit (8m), dénivelé important
    (0 à 52m), épingles, tunnel de col au sommet, pylônes de pont sur la descente, décor
    `mountain` (pins, rochers, falaises, barrières jaune/noir façon glissière de montagne).
  - `track3` **CIRCUIT NOCTURNE** : tracé XZ distinct, le plus large (12m) et le plus long,
    ambiance nuit (brouillard/éclairage sombres, immeubles à fenêtres émissives, lampadaires
    bleutés), tunnel + échangeur surélevé **décoratif** avant la ligne d'arrivée — voir "Portée
    assumée" plus bas : le tracé reste une seule voie, l'échangeur ne fait pas partie du circuit.
  - Circuits en ordre de difficulté croissante = `TrackManager.TRACK_ORDER`, aussi l'ordre du
    championnat.
- **Validation des tracés** : `npm run test:tracks` (`scripts/verify-tracks.mjs`, permanent, même
  patron headless que `verify-input.mjs`) vérifie pour les 3 circuits l'absence
  d'auto-intersection (distance XZ minimale entre sections non adjacentes, voir piège ci-dessous),
  la grille de départ à 8, et qu'un tour complet est bouclé par chacun des 3 profils d'IA. **À
  relancer systématiquement si un `controlPoints` de `tracks/*.js` change** — ne pas juger un
  tracé au visuel seul (même règle que pour le circuit karting original, voir docs/architecture.md).
- **Piège à connaître pour tout futur tracé** : `getTrackProgress` (utilisé pour l'IA, le
  classement, le hors-piste) ne compare que X/Z, jamais Y — deux sections du tracé proches en XZ
  mais à des altitudes différentes (ex. un pont qui passerait "au-dessus" d'une autre section)
  tromperaient donc ce calcul même si elles ne se croisent pas visuellement en 3D. La marge de
  sécurité anti-auto-intersection doit rester une marge XZ pure, pas une marge 3D — c'est ce que
  vérifie `verify-tracks.mjs`.
- **Progression** : `getTrackProgress(circuit, position)` (dans `Circuit.js`) retrouve le point le
  plus proche sur les échantillons du circuit (recherche brute sur les ~320 points, uniformément
  espacés par longueur d'arc) et renvoie la distance parcourue + l'écart latéral par rapport à
  l'axe (utilisé pour la détection hors-piste).
- **Anti-triche** : un tour n'est validé que si le kart a franchi **tous les checkpoints dans
  l'ordre** (`kart.nextCheckpoint` incrémenté un par un) avant de repasser sur la ligne
  départ/arrivée — voir `RaceManager._completeLap`. Un demi-tour sur la ligne, ou un raccourci qui
  saute un ou plusieurs checkpoints, ne valident donc pas de tour.
- **Classement** : trié par distance totale parcourue (`(lap-1)*trackLength + progressDistance`),
  recalculé chaque frame dans `RaceManager.update` — inchangé par le passage à 8 racers (déjà
  générique sur la taille de `racers`).
- **IA et roster** (`Racers.js`) : 7 rivaux **fixes** (nom/couleur/profil), même ordre à chaque
  course pour qu'un rival garde son identité d'une course à l'autre au sein d'un championnat.
  `AIController` vise un point "lookahead" plus loin sur la piste (pas de pathfinding, le circuit
  est un simple anneau de points) et module l'accélérateur selon l'angle à corriger ET selon le
  `profile` du rival (`AI_PROFILES` : `aggressive` lève très peu le pied en virage et ne plafonne
  jamais l'accélérateur ; `balanced` intermédiaire ; `steady` plafonne l'accélérateur et lève
  beaucoup le pied en virage — plus lent en moyenne mais très régulier). Un `skill` individuel
  (0.94-1.10, tiré à la construction du kart) s'ajoute par-dessus le profil pour que deux IA du
  même profil ne soient jamais parfaitement identiques. Pas de dépassement stratégique — conforme
  à "pas besoin d'une IA extrêmement complexe" du brief produit.
- **Power-ups** : un seul objet détenu à la fois (`kart.heldPowerUp`), utilisé via
  `PowerUpSystem.use(kart)`. Les IA utilisent automatiquement leur objet dès qu'elles en
  ramassent un (comportement simple, voir `AIController.consumePendingPowerUpUse`) — elles ne
  visent pas stratégiquement.
- **Championnat** (`ChampionshipManager.js`) : séquence les 3 circuits dans l'ordre de
  `TRACK_ORDER`, barème de points classique (`[10,8,6,5,4,3,2,1]` du 1er au 8e, 0 au-delà,
  `POINTS_TABLE`), classement cumulé par nom de racer. **Vit dans `main.js`, PAS dans
  `KartingMode`** : `KartingMode` est recréé entièrement à chaque course (voir "Architecture
  multi-mode" — aucune instance de mode ne survit à plusieurs courses), donc l'état qui doit
  survivre au-delà d'une seule course (classement cumulé, progression dans la séquence) ne peut
  pas lui appartenir. `main.js` garde `currentKartingTrackId`/`currentChampionship` au niveau du
  module : c'est ce qui permet à RESTART/pause de relancer la BONNE course sans jamais
  réinitialiser un championnat en cours (voir "Recommencer (touche R)"). `KartingMode` reçoit
  seulement `raceContext` (`{raceNumber, totalRaces}`, facultatif) pour l'affichage HUD
  ("COURSE 2/3") — il ne connaît jamais le classement lui-même. Après chaque course, l'écran
  "RACE COMPLETE" (position/temps/points) précède soit la course suivante (CONTINUER, automatique,
  pas de re-sélection de circuit), soit l'écran final "CHAMPIONSHIP RESULTS" (classement +
  CHAMPION!/2E PLACE/...) une fois les 3 courses jouées. "MENU PRINCIPAL" (depuis la pause ou
  n'importe quel écran de fin) abandonne un championnat en cours (`goToMenu()` remet
  `currentChampionship` à `null`), comme n'importe quel autre retour au menu abandonne la partie.
- **Sensation de vitesse** : `KartingMode._updateCamera` fait varier `tpCamera.distance` et
  `camera.fov` selon la vitesse (même patron que `SuperHeroMode._updateCamera` — recul + léger
  élargissement du FOV), plus un tremblement de caméra bref au contact d'un mur (`_shakeStrength`,
  décroissance exponentielle). `dispose()` restaure le FOV d'origine (même piège que pour le
  super-héros, voir "Points importants Three.js"). `SpeedOverlay.js` (DOM/CSS, pas de
  post-processing Three.js — délibéré, voir CLAUDE.md règle "reste dans le style PS1") superpose
  une vignette + des traits radiaux dont l'opacité suit `speedRatio` du HUD via une variable CSS.
  `TireTrail.js` pose des traces de pneus derrière tout kart en drift (joueur ET IA), un pool de
  segments **réutilisés** (jamais recréés par frame, voir le piège Three.js documenté plus haut).
  `AudioManager.startEngine()/updateEngine(speedRatio)/stopEngine()` fait tourner un moteur
  continu (pitch/gain liés à la vitesse) pendant toute la course, démarré/arrêté par
  `KartingMode` (constructeur/`dispose()`/fin de course) — le seul son de ce fichier tenu vivant
  sur plusieurs frames plutôt que déclenché en un coup. `ParticleSystem` (`src/game/Particles.js`,
  déjà utilisé par les autres modes, pas un système dédié en plus) ajoute poussière hors-piste
  (bursts périodiques tant que le joueur roule hors piste à vitesse notable), étincelles au choc
  contre une barrière (tout kart, pas seulement le joueur) et un flash au déclenchement d'un
  boost. Le HUD affiche aussi un compteur de vitesse (`#kart-speed`, km/h cosmétique — voir
  `SPEED_TO_KMH` dans `KartingMode.js`, même patron que `SuperHeroMode.js`).
- **Décor texturé + profondeur** (refonte visuelle, voir "Conventions de code" pour la règle
  générale sur les textures) : asphalte/terre/herbe/façades/tôle/roche/écorce via
  `RetroTextures.js`, appliqués dans `Circuit.js` (piste, bande de transition piste→herbe,
  barrières, sol) et `CircuitDecor.js`/`CircuitStructures.js` (immeubles, rochers/falaises,
  troncs). Une **bande de terre/gravier** (`Circuit.buildShoulders`) évite la coupure brutale
  route/herbe. Un **arrière-plan lointain** (`CircuitStructures.buildMountainBackdrop`/
  `buildSkylineBackdrop`, appelé depuis `CircuitDecor.js`) ajoute un vrai plan "arrière-plan"
  (montagnes pour le circuit 2, skyline pour les circuits 1/3) au-delà du décor proche déjà posé —
  donne la profondeur "premier plan piste / plan moyen décor / arrière-plan" demandée. **Piège
  trouvé en l'écrivant** : le rayon de cet anneau d'arrière-plan doit rester au-delà de
  l'empreinte RÉELLE du tracé (`bounds`, voir `getTrackBounds`), pas seulement dans la portée du
  brouillard (`theme.fogFar`) — un grand circuit étalé (le circuit 2 notamment) peut avoir des
  points bien plus loin de son propre centre que `fogFar`, auquel cas un arrière-plan dimensionné
  seulement sur le brouillard traverserait le tracé lui-même. `CircuitDecor.backdropRadius()`
  prend toujours le plus grand des deux (hors de l'empreinte du tracé d'abord, proche de
  `fogFar` ensuite) — ne pas revenir à un rayon basé sur `fogFar` seul sans revalider par capture
  d'écran à plusieurs endroits du tracé, pas seulement à la ligne de départ.
- **Karts : silhouette liée au profil + pastille numérotée** (`Kart.js`) : `buildKartMesh(color,
  accentColor, { variant, number })` — `variant` (`aggressive`/`balanced`/`steady`, réutilise
  directement `Racers.js`/`AI_PROFILES`, pas un système de personnalisation visuelle séparé)
  ajuste légèrement largeur/hauteur/taille du becquet/de l'arceau ; `number` (joueur=1, rivaux
  2-8 dans l'ordre du roster) pose une pastille (`RetroTextures.numberDecalTexture`) sur les deux
  flancs, lisible qu'on double par la gauche ou la droite. Phares avant ajoutés (toujours
  légèrement émissifs, pas de bascule jour/nuit — voir "Portée assumée" plus bas).
- **Leaderboard par circuit** (voir "Score et leaderboard arcade") : 3 ids
  (`karting-track1`/`karting-track2`/`karting-track3`) plutôt qu'un seul `karting` générique — des
  temps de tour de circuits de longueurs différentes n'ont pas de sens comparés dans le même top
  10.
- **Portée assumée** : l'échangeur autoroutier/pont du circuit 3 est un élément **visuel**
  (pylônes, silhouette de bretelle, voir `CircuitDecor.buildOverpassSilhouette`) — le tracé reste
  une seule voie en anneau (topologie actuelle, voir `docs/architecture.md`), pas un réseau de
  routes alternatives. Les phares des karts sont toujours légèrement émissifs (pas de bascule
  jour/nuit selon le thème du circuit) : simplification volontaire, le gain visuel d'une vraie
  bascule ne justifiait pas de faire transiter l'information de thème jusqu'à `Kart.js`.

## Vol et missions (super-héros)

- **Yaw piloté directement, pas "tourne pour suivre la caméra"** : `Hero.yaw` change directement
  selon `steerInput` (comme `Kart.js`), il ne dépend jamais du yaw de la caméra. C'est un choix
  délibéré pour éviter par construction la résonance caméra/joueur documentée dans "Pièges
  connus" — ne pas migrer le héros vers le patron turn-to-move de `Player.js` sans relire cette
  section.
- **Missions séquentielles** (`MissionManager.js`) : phase `rings` (parcours de 10 anneaux dans
  l'ordre, `nextRingIndex` incrémenté un par un comme les checkpoints du karting) puis phase
  `rescue` (voler jusqu'au civil, le récupérer, le ramener à la base — l'immeuble le plus haut de
  la ville) puis `complete`. Chaque phase a son propre chrono (`RING_TIME_LIMIT`/
  `RESCUE_TIME_LIMIT`) ; dépasser le temps déclenche `onMissionFailed`.
- **Hauteur des anneaux ajustée automatiquement** (`maxBuildingHeightNear` dans
  `MissionManager.js`) : chaque anneau est relevé pour garder au moins `CLEARANCE` (6m) de
  dégagement au-dessus des immeubles dans un rayon `CHECK_RADIUS` (12m), pour garantir un
  couloir de vol franchissable — voir "Pièges connus" pour le bug que ça corrige.
  `maxBuildingHeightNear`/`buildRingCourse`/`CHECK_RADIUS`/`CLEARANCE` sont exportés (constantes
  de module, pas locales à `buildRingCourse`) pour que
  `scripts/verify-city-generator.mjs` puisse rejouer ce correctif contre des données de ville
  générées côté serveur, pas seulement locales — voir "Backend optionnel".
- **Données de ville vs rendu, scindés** : `City.js` ne fait plus QUE la construction Three.js
  (`buildCityVisuals(scene, cityData)`) ; la génération des données (immeubles/positions/
  couleurs) vit dans `shared/cityGenerator.js` (`generateCityData(seed)`, partagée avec le
  serveur optionnel) et est résolue par `main.js` (`startSuperHero()`, via
  `src/net/CityClient.js`) **avant** de construire `SuperHeroMode` — le constructeur du mode
  reste 100% synchrone, `this.city.buildings` garde exactement la forme `{x,z,w,d,h}` déjà
  consommée par `Hero.js`/`MissionManager.js`, quelle que soit la provenance des données (locale
  ou serveur). Voir "Backend optionnel" et `docs/backend.md`.
- **Caméra dynamique** : `SuperHeroMode._updateCamera` fait varier `tpCamera.distance` et
  `camera.fov` selon la vitesse/le boost (recul + léger élargissement du FOV), en plus du suivi
  standard de `ThirdPersonCamera`. `dispose()` restaure le FOV d'origine de la caméra partagée —
  ne pas oublier ça si un autre mode ajoute lui aussi une modulation de FOV.

## Vue et tir (FPS)

- **Caméra pilotée directement par la souris, pas de résonance possible par construction** :
  `FirstPersonCamera.js` change `yaw`/`pitch` directement à partir de `movementX`/`movementY`
  (Pointer Lock API), et `FPSPlayer.update` déplace le joueur dans le référentiel de cette caméra
  (`fpCamera.forward`/`fpCamera.right`). Contrairement au patron "tourne pour avancer" de
  `Player.js` (aventure) — voir "Pièges connus" pour la boucle de rétroaction que ce patron peut
  créer — rien ici ne fait dépendre le yaw du joueur d'une cible dérivée elle-même du mouvement :
  même famille de choix que `Kart.js`/`Hero.js` (yaw piloté directement), pas une coïncidence.
- **Convention de cap différente de `Player.js`/`Kart.js`/`Hero.js`** : `FirstPersonCamera` pilote
  `camera.rotation` (ordre `'YXZ'`) directement plutôt que via `lookAt()`, donc la formule
  `forward(yaw) = (sin(yaw), cos(yaw))` des 3 autres modes ne s'applique **pas** telle quelle ici —
  voir les commentaires de `forward`/`right` dans `FirstPersonCamera.js` (dérivées et vérifiées
  séparément contre `camera.matrixWorld`). Ne pas "harmoniser" ces formules avec les 3 autres modes
  par réflexe sans revalider de la même façon (voir "Pièges connus", méthode de simulation
  headless) — c'est pour cette même raison que `scripts/verify-input.mjs` ne couvre pas le FPS
  (partie E, spécifique aux modes à `ThirdPersonCamera`/`lookAt()`).
- **Niveau** (`FPSLevel.js`) : couloirs/salles codés en dur comme boîtes (`solids`/`occluders`),
  réutilisant directement `findGroundY`/`isWallBlocked` de `Collision.js` (même patron de
  résolution X/Z séparée que `Player.js`/`FPSPlayer.js`, pour glisser le long des murs). Tracé :
  départ → couloir → salle A (clé rouge, 1er ennemi) → porte rouge → couloir piège (sol toxique,
  coude en L) → zone de combat (+ branche secrète non solide, "mur loyal") → ascenseur → mezzanine
  (clé bleue, ennemi lourd) → porte bleue → fin. Pas de collision de plafond (même simplification
  assumée que le reste du projet) : plafonds posés assez haut pour ne jamais se sentir. Les dalles
  de raccord entre segments de sol bornés indépendamment sont volontairement larges (`PAD`) —
  géométrie validée par simulation headless de traversée complète (méthode identique à celle des
  "Pièges connus" du karting/super-héros, script jetable supprimé une fois vérifié).
- **Portes/clés** : `door.open` ne devient vrai que si `player.hasKey(door.locked)` à portée (voir
  `FPSMode._updateDoors`) ; l'animation d'ouverture (translation verticale, `door.timer`) est gérée
  par `updateFPSLevel`, même patron que les plateformes mobiles de `Level.js`.
- **Armes** (`Weapons.js`) : 3 armes bien distinctes (silhouette, pas 3 variantes repeintes) —
  pistolet et shotgun en hitscan (`THREE.Raycaster` contre occluders + hitboxes ennemies), arme à
  énergie (trouvée dans le secret) en projectile réel mis à jour comme les missiles de karting
  (`PowerUps.js`). Modèles attachés directement à la caméra partagée (`camera.add`) : comme
  `FirstPersonCamera` pilote `camera.rotation` chaque frame, un enfant de la caméra suit
  automatiquement, aucun code d'orientation supplémentaire nécessaire.
- **Ennemis** (`Enemies.js`) : FSM partagée par les 3 types (mêlée/distance/lourd) —
  `idle → chase → attack → hurt → death`, pas de pathfinding (poursuite directe avec glissement le
  long des murs via `isWallBlocked`, même patron que le joueur). Seul le type `ranged` vérifie la
  ligne de vue (`_hasLineOfSight`, raycast) avant d'attaquer, vu sa portée qui traverserait
  plusieurs salles sans ça ; mêlée/lourd n'attaquent qu'au contact. `ranged` est le seul des trois
  à ne PAS infliger ses dégâts au moment du windup : il tire un vrai bolt visible
  (`_fireProjectile`/`_updateProjectiles`, même patron mesh+PointLight mis à jour à la main que
  `FPSBoss` — voir plus bas) qui vole jusqu'au joueur et n'inflige de dégâts qu'à l'impact réel ;
  mêlée/lourd restent un contact instantané (`attackLanded`), leur portée (1.5-2.1m) ne justifiant
  pas de projectile. Le windup (déjà commun aux 3 types, pulse d'échelle du mesh) est renforcé
  pour `ranged` par une `PointLight` sur l'oeil qui monte en intensité pendant la charge — un
  ennemi "invisible dans le noir qui inflige des dégâts sans prévenir" a été un bug trouvé et
  corrigé, voir "Pièges connus".
- **Dégâts/armure** : `FPSPlayer.takeDamage` fait absorber ~66% des dégâts par l'armure tant qu'il
  en reste (convention FPS classique), le reste réduit la vie. Chute mortelle : dégâts si vitesse
  verticale à l'atterrissage sous `FALL_DAMAGE_THRESHOLD`, mort immédiate sous `VOID_DEATH_Y`
  (tomber hors du niveau, ex. sous l'ascenseur). `deathReason` (`'combat'`/`'fall'`) distingue les
  deux pour l'écran de fin.
- **Signalétique du danger (sol toxique, `FPSLevel.js`)** : un seul signal (juste la couleur du
  sol) ne suffisait pas à se lire comme "danger" avant d'y marcher — trois signaux redondants
  combinés : bande de rayures jaune/noir (texture procédurale `hazardStripeTexture`) le long des
  bords, 2 panneaux d'avertissement (`buildWarningSign`, texture `warningSignTexture`) plantés
  avant le bord d'approche, et pulsation + bulles de particules émises en continu
  (`MATS.hazard.emissiveIntensity` dans `updateFPSLevel`, bulles dans `FPSMode._updateHazards`) —
  ces bulles sont émises **indépendamment de la présence du joueur dedans**, pour que le danger se
  voie de loin, pas seulement une fois dessus. Ni les rayures ni les panneaux ne sont ajoutés à
  `solids`/`occluders` (purement décoratifs, pas de risque de bloquer le passage ou le tir).
- **Arme vue-caméra agrandie + flash de tir** (`Weapons.js`) : `VIEWMODEL_SCALE` (1.6) et
  `restPosition` rapproché de la caméra font que l'arme occupe une vraie portion du cadre (look
  Doom/Quake), pas juste une silhouette discrète en coin d'écran. Chaque modèle porte une
  `PointLight` au museau dont l'intensité suit directement `recoilAmount` dans `update()` — un
  flash de tir "gratuit", synchronisé avec le recul/le kick de caméra sans minuteur séparé.
- **Boss de fin** (`Boss.js`, classe `FPSBoss`) : dort (`state: 'dormant'`) à son point d'apparition
  (fond de la salle finale) jusqu'à ce que le joueur franchisse `level.bossTriggerZ` (juste après
  la porte bleue) — `FPSMode._updateBoss` appelle alors `boss.activate()`. FSM volontairement plus
  simple que celle des 3 ennemis normaux malgré sa taille/ses dégâts supérieurs (demande explicite
  du projet : un boss fiable plutôt qu'une machine à états complexe et fragile) :
  `dormant → intro → chase ↔ attack(mêlée|distance) / charge → dead`. Phase dérivée directement du
  % de vie restant (`get phase()`, pas un état séparé à faire dériver) : phase 2 (≤66% de vie)
  débloque une charge (dash direct, dégâts élevés, cooldown long) réservée à moyenne portée ; phase
  3 (≤33%) accélère déplacement et cadence de tir. Chaque attaque a un "tell" visuel (léger pulse
  d'échelle du mesh pendant le windup, même patron que `Enemies.js`) pour rester lisible. Même
  patron de hitbox séparée du mesh que `FPSEnemy` (`userData.enemy` lu par `Weapons.js`) — le boss
  est donc automatiquement ciblable par les armes sans code de tir dédié, voir
  `FPSMode._targetableHitboxes()`. **La victoire est déclenchée par la mort du boss, pas par la
  position du joueur** (`update()` teste `!this.boss.alive`, avec un court délai avant la
  transition de phase pour laisser voir/entendre l'explosion) : le boss est donc réellement
  nécessaire pour terminer le niveau, il ne peut pas être contourné.
  - **Piège trouvé en écrivant cette fonctionnalité (voir aussi "Pièges connus")** : détecter la
    mort du boss en comparant `boss.alive` avant/après l'appel à `boss.update()` DANS
    `_updateBoss()` ne se déclenche jamais en pratique, parce que `_updateWeapons()` (appelée plus
    tôt dans le même frame par `update()`) tue déjà le boss de façon synchrone via
    `_damageEnemy()` — au moment où `_updateBoss()` s'exécute à son tour, `boss.alive` est donc
    déjà `false` avant même le premier appel de ce frame, jamais pendant. Le feedback de mort
    (`stats.bossKilled`, son, particules, message HUD) est géré directement dans `_damageEnemy()`,
    à l'endroit où la transition vivant → mort est réellement observée — trouvé par un test
    headless qui simulait tuer le boss puis vérifiait `stats.bossKilled`/le score final (voir
    "Procédure de test").
- **Chronomètre speedrun** (`FPSMode.elapsedTime`) : incrémenté de `dt` en tout début
  d'`update()`, qui commence lui-même par `if (this.phase !== 'playing') return;` — le
  chronomètre n'avance donc jamais avant le lancement (le mode n'existe pas encore), jamais
  après la mort/victoire (le garde coupe court), et jamais pendant la pause SANS code dédié
  : `main.js` n'appelle simplement pas `update()` tant que `App.PAUSE` est actif (voir
  "Pause"), donc rien n'incrémente `elapsedTime` — la pause exclut le temps par construction,
  pas par soustraction après coup. `_finalTime` fige la valeur exacte au moment où le coup
  fatal tue le boss (dans `_damageEnemy`, PAS dans le délai de transition d'écran de ~1.3s qui
  suit — voir le piège boss juste au-dessus, même famille de bug) : c'est cette valeur, pas
  `elapsedTime` au moment de l'écran de victoire, qui est utilisée pour le score et transmise
  au leaderboard via `onVictory({ score, time })`. Voir "Score et leaderboard arcade" pour la
  pondération du temps dans le score.
- **HUD/son/musique** : `FPSHUD.js` (vie/armure/munitions/arme/clés/messages/crosshair réactif, +
  chronomètre (`#fps-time`, format MM:SS.CC — voir `formatTime` dans `KartingHUD.js`,
  réutilisé plutôt que dupliqué) + barre de vie du boss affichée uniquement pendant le combat — `state.boss` dans
  `getHudState()`, `null` tant qu'il est dormant ou déjà vaincu), SFX dédiés dans
  `AudioManager.js` (sections "SFX FPS" et "SFX boss"), musique `MusicEngine.start('fps')` —
  preset le plus sombre/nerveux des quatre (voir section Musique). **Le combat de boss réutilise
  cette même musique plutôt que d'en ajouter une 5e** (choix délibéré, pas un oubli : un preset
  dédié aurait touché `MusicEngine.js` pour un gain d'ambiance marginal — le rugissement
  d'activation, la lumière rouge de l'arène et la barre de vie suffisent à signaler le combat) ;
  le pointer lock est relâché automatiquement par le navigateur pendant les menus/la pause ;
  `main.js` le redemande explicitement (`fpCamera.requestLock()`) au moment de reprendre depuis la
  pause, dans le même geste utilisateur que le clic sur CONTINUER.

## Support mobile / tactile

Les quatre modes sont jouables sur mobile/tablette (iOS/Android) en plus du clavier/souris,
détecté automatiquement (`isMobileDevice()`, `src/game/DeviceManager.js`) — **jamais une
réécriture des contrôles existants, une couche additive par-dessus** (exigence du projet).
Aucun fichier de mode gameplay (`Player.js`, `Kart.js`, `Hero.js`, `FPSPlayer.js`,
`AdventureMode.js`, `FPSMode.js`) n'a changé pour le déplacement/les actions à bouton —
seuls `KartingMode.js`/`SuperHeroMode.js` ont une toute petite lecture analogique en plus
(voir "Braquage/vol analogiques" plus bas), et aucun n'a changé pour savoir qu'un doigt
existe.

- **Détection (`DeviceManager.isMobileDevice()`)** : ne se fie jamais à un seul signal. Exige
  la présence de points de contact (`navigator.maxTouchPoints`/`'ontouchstart' in window`)
  **ET** que le pointeur PRINCIPAL du navigateur soit grossier/sans hover
  (`matchMedia('(pointer: coarse)')`/`(hover: none)`) **OU** un user-agent mobile connu — la
  combinaison exacte (pas juste "un écran tactile existe") exclut un PC portable à écran
  tactile piloté à la souris (pointeur fin, hover disponible) tout en incluant un vrai
  téléphone/tablette. Cas particulier : iPadOS 13+ se présente en UA comme "Macintosh"
  (masquant son origine iPad), distingué d'un vrai Mac via `maxTouchPoints > 1` (un Mac n'a
  pas de points de contact). Calculé une fois au démarrage par `main.js`, posé sur
  `document.documentElement.dataset.mobile` pour piloter tout le CSS scopé (voir plus bas) —
  jamais réévalué par frame. Vérifié par simulation headless (`npm run test:touch`, voir
  "Procédure de test") plutôt qu'à la relecture seule (même raisonnement que
  `scripts/verify-input.mjs` pour le clavier).
- **Le tactile est une 4e source dans `InputManager`, pas un pipeline séparé** — c'est le
  choix qui fait que Karting/Super-héros/FPS/Aventure n'ont (presque) rien eu à changer.
  `setTouchAxis(x, y)` (joystick, -1..1) et `setTouchAction(actionId, down)` (bouton) sont
  appelés uniquement par `src/ui/mobile/`, jamais par le gameplay. `_actionDownRaw()` (donc
  `isDown()`/`consume()`) consulte le tactile en plus du clavier/souris/manette : un bouton
  tactile déclenche directement l'action liée, et l'axe du joystick est dérivé en 4 actions
  directionnelles discrètes via un seuil de zone morte (`TOUCH_MOVE_DEADZONE = 0.35`) — c'est
  ce qui fait fonctionner Karting/Super-héros/FPS (qui lisent `isDown('moveForward')` etc.
  directement, pas `moveX`/`moveY`) au joystick sans le moindre changement de leur côté.
  `moveX`/`moveY` (utilisés par `Player.js`) et les nouveaux `touchAxisX`/`touchAxisY` (bruts,
  sans seuil) donnent la PRIORITÉ au signal analogique tant qu'il est réellement actif
  (`Math.abs(axis) > 0.02`) plutôt que de l'additionner à la contribution clavier dérivée
  ci-dessus — un piège trouvé en l'écrivant : additionner les deux comptait le tactile deux
  fois (une fois via le seuil discret déjà inclus dans `isDown()`, une fois via l'axe brut) et
  écrasait toute nuance analogique dès que le seuil était franchi (tout plafonnait à ±1). Un
  changement d'app/onglet pendant qu'un doigt est posé (`window.blur`) et `clearTouch()`
  (changement d'écran/mode) remettent tout à zéro d'un coup, en plus du relâchement individuel
  de chaque widget — voir plus bas, "un doigt qui quitte l'écran ne doit pas laisser une
  action collée" (demande explicite).
- **Caméra : la seule chose qui n'est PAS déjà unifiée dans `InputManager`.**
  `ThirdPersonCamera`/`FirstPersonCamera` gèrent l'orbite/le regard via leurs propres
  listeners `window` (souris), pas via des actions — chacune reçoit donc une petite méthode
  publique additive :
  - `ThirdPersonCamera.applyTouchOrbit(dx, dy)` (+ `beginTouchOrbit()`/`endTouchOrbit()`, qui
    togglent le même `_dragging` interne que le clic droit souris) reprend EXACTEMENT la
    formule de `_onMouseMove` — pas une formule dupliquée à revalider séparément.
  - `FirstPersonCamera.applyTouchLook(dx, dy)` reprend la formule de `_onMouseMove` mais
    **indépendante de `this.locked`** : le pointer lock n'a aucun sens au doigt (pas de
    curseur à capturer). `_onClick` (qui tenterait `requestPointerLock()`) est gardé par
    `!isMobileDevice()` ; `main.js` (`resumeFromPause()`) garde de même l'appel à
    `fpCamera.requestLock()` après la pause — sur mobile le regard passe uniquement par
    `applyTouchLook`. `touchSensitivity` (option, défaut `sensitivity * 1.6`) est une
    sensibilité DÉDIÉE au tactile, pas celle de la souris (un swipe parcourt moins de pixels
    qu'un mouvement souris pour la même rotation voulue).
- **`src/ui/mobile/` : composants réutilisables, Pointer Events partout** (down/move/up/
  cancel — jamais de pipeline touch/mouse séparé) :
  - `VirtualJoystick.js` — "flottant" : le `pointerdown` initial repositionne la base sous le
    doigt (clampée pour rester dans sa zone) plutôt qu'une position strictement fixe qui
    punirait un doigt posé légèrement à côté ; le stick reste ensuite clampé à un rayon max
    (le rayon RENDU de la base, lu via `getBoundingClientRect()`, jamais une constante dupliquée
    de la taille CSS `clamp()`). `axisLock` (`'both'`/`'x'`/`'y'`) : le karting verrouille
    l'axe à l'horizontal — voir "Braquage/vol analogiques" plus bas pour pourquoi c'est
    nécessaire, pas juste cosmétique. `setPointerCapture` + gestion de `pointercancel`
    garantissent qu'un doigt qui dérive hors de l'élément ou quitte l'écran continue d'être
    suivi jusqu'au relâchement réel (pas de joystick "collé").
  - `TouchButton.js` — un `Set` de `pointerId` par bouton (pas juste un booléen) : si deux
    doigts touchent puis relâchent le même bouton dans un ordre quelconque, l'action ne se
    relâche qu'une fois tous les doigts partis.
  - `CameraTouchArea.js` — la zone de drag DÉDIÉE au regard/orbite (moitié droite de l'écran)
    demandée explicitement plutôt que "tout l'écran tourne la caméra" : ne connaît rien de
    Three.js, expose seulement `onDragStart`/`onDrag(dx,dy)`/`onDragEnd`, câblés par
    `MobileControls` vers la bonne caméra selon le mode. Un bouton d'action (TIR...) est un
    élément DOM peint AU-DESSUS de cette zone (`buttonsLayer` ajouté en dernier dans le DOM,
    voir `MobileControls`) : le hit-test du navigateur route donc un appui sur un bouton vers
    le bouton lui-même, jamais vers la zone en dessous — pas besoin que le bouton soit un
    descendant DOM de la zone pour ça (`stopPropagation()` reste posé en défense en
    profondeur, mais l'isolation vient d'abord du hit-test/de l'empilement visuel).
  - `MobileControls.js` — orchestrateur unique construit une fois par `main.js`.
    `this.enabled = isMobileDevice()` : toutes les méthodes publiques sont des no-op sur PC,
    `main.js` n'a donc jamais besoin de re-tester la détection à ses sites d'appel. Table
    `MODE_LAYOUTS` (une entrée par mode) ne liste QUE les boutons correspondant à une action
    RÉELLEMENT utilisée par ce mode (même table que "Contrôles multi-modes" plus haut) —
    **aucun bouton RECHARGER** par exemple (`Weapons.js` n'a pas de mécanique de
    rechargement, l'arme tire tant que `ammo > 0`, rechargée par pickups). `showForMode(kind,
    mode)` reconstruit les boutons du mode et câble le drag caméra vers `mode.tpCamera`
    (3 modes 3e personne) ou `mode.player.fpCamera` (FPS). `hide()` (appelée au même endroit
    que les 4 HUD dans `hideAllScreens()`) cache tout ET relâche tout état actif (joystick,
    boutons, drag en cours, `input.clearTouch()`) — jamais d'action tactile qui survit à un
    changement d'écran.
  - **Bouton pause universel** (`MobileControls.pauseButton`, top-centre, visible dans les 4
    modes) : sans lui, une partie mobile serait tout simplement impossible à mettre en pause
    (pas de touche Échap au doigt) — piège trouvé en concevant cette fonctionnalité, pas dans
    la demande initiale mais nécessaire pour qu'elle soit réellement utilisable. Un simple
    `click` (pas de logique `pointerId` continue, contrairement à `TouchButton`) appelle
    `mobileControls.onPauseRequested`, câblé par `main.js` vers **exactement** le même
    `togglePause()` que la touche Échap — jamais une logique de pause dupliquée.
- **Braquage/vol analogiques (Karting/Super-héros)** : `Kart.js`/`Hero.js` acceptent déjà un
  `steerInput`/`throttleInput` analogique (taux de braquage proportionnel, voir "Système de
  course (karting)") — seul le clavier/la manette les pilotaient jusqu'ici en digital pur
  (±1). `KartingMode.js`/`SuperHeroMode.js` lisent maintenant `input.touchAxisX`/`touchAxisY`
  en PRIORITÉ sur le calcul clavier digital dès qu'ils sont réellement actifs (même patron
  "priorité, pas addition" que `moveX`/`moveY` ci-dessus) — un doigt donne donc un virage/vol
  réellement progressif, pas une simulation de touches (demande explicite du projet : "je veux
  que le Karting soit réellement jouable au tactile, pas simplement que les touches clavier
  soient simulées"). **Karting a une contrainte de plus** : l'accélérateur/frein ne viennent
  PAS du joystick (poussé haut/bas) mais de deux boutons dédiés (`GAZ`/`FREIN`, actions
  `moveForward`/`moveBackward`) — le joystick karting est donc verrouillé à l'horizontal
  (`axisLock: 'x'`, voir `VirtualJoystick.js`) : sans ce verrouillage, un simple tremblement
  vertical du pouce en steering aurait pu déclencher `moveForward`/`moveBackward` malgré tout
  (dérivés du seuil de zone morte de l'axe, voir plus haut) alors que ces deux actions sont
  censées être piloté par les boutons uniquement en karting. Super-héros n'a pas cette
  contrainte : le joystick pilote librement les deux axes (steer + throttle/vol).
- **Perf mobile : centralisée dans `SceneSetup.js`/`Particles.js`, aucun fichier de mode
  touché.** `createRenderer`/`createSceneWithFog` prennent un flag `mobile` qui vaut PAR
  DÉFAUT `isMobileDevice()` (pas besoin que les 4 modes le passent explicitement à leurs
  propres appels) : pixel ratio plafonné à 1 (au lieu de 1.5), shadow map 512 (au lieu de
  1024), brouillard légèrement resserré (`fogFar *= 0.8`). `ParticleSystem` (`Particles.js`)
  lit `isMobileDevice()` une fois au constructeur et réduit le `count` demandé par `burst()`
  de moitié — un seul point plutôt que de toucher les dizaines d'appels `particles.burst(...)`
  dispersés dans les 4 modes. Ne dégrade rien sur desktop (comportement par défaut inchangé).
- **Responsive / safe-areas / orientation** : tout le CSS mobile est scopé sous
  `html[data-mobile="true"]` (`src/style.css`) — zéro impact visuel/comportemental sur
  desktop. Cibles tactiles agrandies (`min-height`, sauf `.mobile-touch-btn`/
  `.mobile-pause-btn` qui gèrent leur propre taille — un `min-height` générique les aurait
  déformées en rectangles arrondis au lieu de cercles, piège trouvé en l'écrivant),
  `touch-action: manipulation` (supprime le délai ~300ms avant `click`/le double-tap-zoom),
  `overscroll-behavior: none`. `env(safe-area-inset-*)` (encoche/Dynamic Island/barre système)
  appliqué aux boutons tactiles, aux coins du HUD des 4 modes et aux `.screen`. **Indice
  paysage** (`#mobile-rotate-hint`) : CSS pur (`@media (orientation: portrait)`), pas de JS de
  détection de rotation à maintenir — scopé à `html[data-mobile="true"][data-in-game="true"]`,
  `data-in-game` posé par `main.js` au tout début de chaque `startXxx()` et remis à `"false"`
  dans `goToMenu()`, donc l'indice n'apparaît jamais sur le menu principal (portrait y reste
  utilisable) mais reste actif sur les écrans de fin de partie (jusqu'au retour au menu,
  cohérent avec `currentChampionship` qui suit la même logique de reset). Pas de verrouillage
  forcé de l'orientation (Screen Orientation API volontairement pas utilisée, comme demandé).
- **Menu CONTRÔLES (`ControlsMenu.js`)** : rebinder une touche clavier n'a pas de sens au
  doigt — sur mobile, `.layout-select`/`#controls-rows`/RESTAURER PAR DÉFAUT sont masqués et
  un panneau `#controls-touch-panel` générique (joystick/zone de regard + liste des boutons
  d'action réellement disponibles) les remplace. Générique plutôt que 4 schémas différents par
  mode — les contrôles disponibles varient déjà par mode via `MobileControls.MODE_LAYOUTS`,
  ce panneau ne fait que rappeler les actions existantes. Le bouton "← RETOUR" reste
  strictement inchangé (câblé depuis `main.js` comme sur PC).
- **Audio : aucun changement nécessaire.** `AudioManager._ensureContext()` reprend déjà
  l'`AudioContext` s'il est suspendu et est déjà invoqué au premier geste utilisateur (chaque
  `<button>` du menu joue déjà `audio.menuSelect()` au clic, voir `main.js`) — le premier tap
  sur un bouton de menu mobile satisfait donc déjà la politique autoplay des navigateurs
  mobiles.

## Pause

`main.js` gère la pause de façon centrale : Échap met de côté l'instance de mode active
(`pausedMode`) sans appeler `update()` dessus tant que `App.PAUSE` est actif — c'est une pause
réelle (aucune logique gameplay, aucune IA, aucun timer de course n'avance), pas un simple voile
visuel. `AudioManager.pauseMusic()`/`resumeMusic()` suspendent/reprennent le `AudioContext` en même
temps (voir section Musique) pour que la musique se fige aussi, sans coupure au réveil. Le menu
pause propose RECOMMENCER (`restartCurrentMode()`, relance le mode courant via
`startAdventure()`/`startKarting()`/`startSuperHero()`/`startFPS()`, recréant une instance fraîche
comme un lancement normal) en plus de CONTINUER / OPTIONS / RETOUR AU MENU. Cas particulier FPS :
le pointer lock (souris capturée) est relâché automatiquement par le navigateur dès que la pause
s'affiche ; `resumeFromPause()` le redemande explicitement (`fpCamera.requestLock()`) pour reprendre
sans clic supplémentaire sur le canvas — voir "Vue et tir (FPS)".

Sur mobile, il n'y a pas de touche Échap : `togglePause()` est appelée à l'identique depuis le
bouton pause tactile universel (`mobileControls.onPauseRequested`, voir "Support mobile /
tactile") — même fonction, même comportement, pas de logique de pause dupliquée. `hideAllScreens()`
(appelée par `togglePause()`) cache aussi les contrôles tactiles et relâche tout état actif ;
`resumeFromPause()` les réaffiche pour le bon mode (`mobileControls.showForMode(...)`), comme elle
réaffiche déjà le bon HUD.

## Recommencer (touche R)

Action globale `restart` (voir `ACTIONS` dans `KeyBindings.js`, touche R physique dans les deux
presets), entièrement gérée par `main.js` — les modes ne savent pas qu'elle existe. Deux
comportements selon le contexte, pour équilibrer sécurité (éviter une perte de partie accidentelle)
et rapidité :

- **Pendant une partie** (`App.ADVENTURE`/`KARTING`/`SUPERHERO`/`FPS`) : il faut **maintenir** R pendant
  `RESTART_HOLD_DURATION` (0.6s) — `updateRestartHold(dt)`, appelée chaque frame depuis
  `animate()`, accumule la durée de maintien via `input.isDown('restart')` et affiche un
  indicateur partagé (`#restart-hold-indicator`, une seule fois dans `index.html`/`style.css`, pas
  dupliqué par mode) avec une barre de progression. Relâcher avant le seuil annule sans effet. Un
  garde-fou (`restartArmed`) empêche de redéclencher en boucle tant que la touche reste maintenue
  après un déclenchement — il faut relâcher puis ré-appuyer pour recommencer une seconde fois.
- **Depuis le menu pause** (`App.PAUSE`) : effet **immédiat** sur une simple pression
  (`input.consume('restart')`), sans maintien — le joueur a déjà l'intention explicite d'être dans
  ce menu, comme pour le bouton RECOMMENCER qu'il duplique.

Dans les deux cas, le redémarrage passe par `restartCurrentMode(state)`, qui appelle
`startAdventure()`/`startKarting()`/`startSuperHero()`/`startFPS()` — **exactement le même chemin
qu'un lancement normal ou que RECOMMENCER en pause** : nouvelle instance de mode, ancienne disposée
via `disposeActiveMode()`. Le reset est donc réellement complet par construction (position, vies/
gemmes/ennemis, tours/checkpoints/IA/power-ups, mission/timer, vie/armure/munitions/clés/portes...
— voir "Architecture multi-mode") sans code de réinitialisation dédié à écrire ni à maintenir.
**Karting en championnat** : `startKarting()` sans argument reprend ses valeurs par défaut
(`currentKartingTrackId`/`currentChampionship`, tenues au niveau du module `main.js`), donc
RESTART relance la course EN COURS sur le MÊME circuit sans jamais réinitialiser le classement
cumulé du championnat — voir "Système de course (karting)".

Pas de geste tactile dédié (maintien) pour RESTART : le bouton RECOMMENCER du menu pause
(atteignable via le bouton pause tactile universel, voir "Support mobile / tactile") suffit sur
mobile — reproduire le maintien 0.6s au doigt aurait ajouté un geste de plus sans bénéfice réel
(le garde-fou anti-appui-accidentel a surtout du sens pour une touche facile à effleurer par
inadvertance, pas pour un bouton d'écran qu'il faut déjà atteindre et viser explicitement).

## Musique (house piano procédurale)

`MusicEngine.js` séquence en direct (scheduler "lookahead" WebAudio classique, pas de fichier
audio) un kick 4 temps, un clap, des hi-hats, une basse et des arpèges de piano en accords
(progression I-V-vi-IV). Quatre presets, même moteur, réglages différents (BPM, énergie,
registre) : `start('adventure')` (124 BPM, plus posé — aussi le défaut), `start('karting')`
(136 BPM, plus intense : kick/basse plus forts, hi-hats supplémentaires), `start('superhero')`
(tempo intermédiaire, plus aérien/héroïque, piano plus présent, moins de percussions), et
`start('fps')` (le plus sombre/industriel des quatre : tempo nerveux, kick et basse plus lourds —
voir "Vue et tir (FPS)"). Comme la musique est générée note par note en continu plutôt que lue
depuis un fichier borné, il n'y a **par construction aucune coupure audible** entre deux "tours" de
boucle — ne pas remplacer ce système par un fichier audio bouclé sans préserver cette propriété.
`AudioManager` expose `startMusic(track)`, `stopMusic()`, `pauseMusic()`/`resumeMusic()` (utilisées
par la pause), et deux bus de volume (`setMusicVolume`/`setSfxVolume`, en 0–1) persistés en
`localStorage` et pilotés depuis OPTIONS → AUDIO (`ui/AudioMenu.js`). **Les 3 circuits karting et
le championnat réutilisent ce même preset `'karting'`** plutôt que d'en ajouter un par circuit ou
un pour le championnat (choix délibéré, même raisonnement que le FPS qui réutilise sa musique pour
le combat de boss — voir "Vue et tir (FPS)") : la victoire au championnat est signalée par une
fanfare courte en un-shot (`AudioManager.championshipWin()`), pas un 5e morceau `MusicEngine`.
`AudioManager` fait aussi tourner un moteur de kart continu pendant une course
(`startEngine()`/`updateEngine(speedRatio)`/`stopEngine()`, un oscillateur tenu vivant plutôt
qu'un son déclenché par frame — voir "Système de course (karting)") : c'est un SFX, pas une piste
`MusicEngine`, il tourne EN PLUS de la musique, pas à sa place.

## Score et leaderboard arcade

- **Générique par construction, pas N implémentations séparées** : `src/game/Leaderboard.js`
  (`LeaderboardStore`) ne connaît que des ids de chaîne (`GAME_IDS = ['adventure',
  'karting-track1', 'karting-track2', 'karting-track3', 'superhero', 'fps']`) — ajouter un jeu (ou
  un circuit karting de plus) un jour ne demande qu'un id de plus dans `GAME_IDS`/`GAME_LABELS`,
  aucun autre code à toucher. `src/ui/LeaderboardUI.js` (l'overlay de saisie du pseudo + le rendu
  du tableau top 10) ne connaît pas non plus les modes de jeu, seulement `LeaderboardStore` —
  même patron que `ControlsMenu`/`AudioMenu` (DOM pur, pas de dépendance Three.js). **Karting a un
  id de classement PAR CIRCUIT** (pas un seul `karting` générique, voir "Système de course
  (karting)") : des temps de tour de circuits de longueurs différentes n'ont pas de sens comparés
  dans le même top 10 — `main.js` calcule l'id (`karting-${trackId}`) au moment de soumettre le
  score, pas via une table statique appState -> gameId comme les 3 autres modes
  (`APP_STATE_TO_GAME_ID` exclut délibérément karting pour cette raison). Migration silencieuse :
  d'anciennes entrées sous l'id `karting` (avant l'introduction des 3 circuits) restent en
  `localStorage` mais ne sont plus jamais lues/écrites.
- **Persistance** : un seul objet `{ adventure: [...], 'karting-track1': [...], ..., superhero:
  [...], fps: [...] }` en `localStorage` (`retro-adventure-leaderboard-v1`, même convention de clé
  versionnée que `KeyBindings.js`/`AudioManager.js`), chaque tableau trié par score décroissant et
  tronqué à 10 entrées à chaque `submit()` — jamais plus de 10 entrées stockées par jeu/circuit.
- **Score calculé par mode, jamais par `main.js`** — sauf pour Aventure/Karting/Super-héros où le
  calcul vit dans `main.js` (`computeAdventureScore`/`computeKartingScore`) faute de données
  suffisantes dans les callbacks `onGameOver`/`onVictory`/`onFinish`/`onComplete` déjà existants
  de ces 3 modes (délibéré : aller chercher cet état interne aurait touché des fichiers qui
  fonctionnaient déjà, voir règle "évite les refactorings massifs"). Le FPS fait exception et
  calcule son propre score (`FPSMode._computeScore`, à partir de `this.stats` — kills, secret
  trouvé, boss vaincu, dégâts reçus — incrémenté au fil du jeu déjà en cours) car le mode était de
  toute façon en cours de modification pour le boss ; le score est alors transmis dans le payload
  du callback (`onGameOver({ reason, score })`/`onVictory({ score })`) plutôt que recalculé
  ailleurs. Formules volontairement simples (pas de multiplicateurs/combo) — voir le code pour le
  détail exact de chaque formule plutôt que de le dupliquer ici (à tenir à jour à un seul endroit).
- **Flux "NEW HIGH SCORE"** : chaque écran de fin de partie appelle `maybeOfferHighScore(gameId,
  score)` juste après son calcul — si `leaderboard.isHighScore(gameId, score)` (score > 0 ET
  au-dessus du 10e actuel), l'overlay `LeaderboardUI.promptHighScore()` s'affiche par-dessus et
  capture le clavier (3-6 caractères alphanumériques, majuscules, Retour arrière, Entrée pour
  valider, Échap pour annuler sans enregistrer) jusqu'à validation/annulation. **`.key` (pas
  `.code`)** volontairement pour cette saisie : c'est du texte, pas une action de gameplay — voir
  la distinction déjà faite pour `describeKey()` dans `ControlsMenu.js`. Le nom est filtré deux
  fois (à la frappe dans `LeaderboardUI`, puis à nouveau par `sanitizeName()` dans
  `LeaderboardStore.submit()` — défense en profondeur) et toujours affiché via `textContent`,
  jamais `innerHTML`, pour qu'un pseudo ne puisse jamais injecter de HTML dans la page.
- **Piège de timing corrigé pendant le développement** : le listener `keydown` global de
  `main.js` (gestion d'Échap pour la pause) est enregistré **avant** celui de l'overlay de saisie
  du pseudo (créé dynamiquement, bien plus tard) — sur un même `EventTarget` (`window`), les
  listeners s'exécutent dans leur ordre d'enregistrement, donc `stopPropagation()`/
  `stopImmediatePropagation()` dans le listener de l'overlay n'empêcherait PAS celui de `main.js`
  de s'exécuter en premier. Corrigé par un drapeau explicite (`leaderboardUI.isActive`), vérifié
  en tout début du listener Échap de `main.js`, plutôt que de compter sur l'ordre
  d'enregistrement — voir "Pièges connus" pour la règle générale à en tirer.
- **Navigation** : MENU PRINCIPAL → LEADERBOARD → sélection du jeu → top 10 → ← RETOUR — même
  patron que OPTIONS → CONTRÔLES. Karting insère un sous-écran de plus (`screen-leaderboard-
  karting-select`, un classement par circuit) entre la sélection et le top 10 : le bouton KARTING
  de l'écran de sélection principal (`btn-leaderboard-karting-open`, hors boucle `GAME_IDS` — ce
  n'est pas un gameId) ouvre ce sous-écran plutôt qu'un top 10 directement. Quatre origines
  possibles pour l'écran "top 10" (`leaderboardListBackTarget` dans `main.js` :
  `'select'`/`'karting-select'`/`'menu'`/`'pause'`) : les boutons LEADERBOARD des 7 écrans de fin
  de partie et le bouton LEADERBOARD du menu PAUSE sautent directement à l'étape finale (le jeu —
  et pour karting, le circuit — est déjà connu) ; les 3 boutons `btn-leaderboard-karting-trackN`
  utilisent `'karting-select'` (retour au sous-écran karting, pas à la sélection principale) ; les
  écrans de fin reviennent au menu principal depuis la liste (via `goToMenu()`, jamais un simple
  changement d'écran — voir "Pièges connus" pour le bug de scène/musique orpheline que ça
  corrige), la pause ramène à l'écran PAUSE (`returnToPauseScreen()`) sans jamais abandonner la
  partie en cours.
- **Synchronisation serveur optionnelle** (`src/net/LeaderboardSync.js`, voir "Backend
  optionnel") : décore `LeaderboardStore` en gardant `getTop`/`isHighScore`/`submit`
  **synchrones** — `submit()` persiste en local d'abord (inchangé), puis pousse le score vers le
  serveur en arrière-plan (`fetch` avec timeout, échec silencieux). `pullRemote(gameId)`/
  `pullAll()` récupèrent le classement serveur et le fusionnent via
  `LeaderboardStore.mergeRemote()` (combine + déduplique par `name|score|time`, jamais
  d'écrasement). `main.js` appelle `pullAll()` au démarrage et `pullRemote(gameId)` à chaque
  ouverture de `openLeaderboardList()` — avec une garde (`leaderboardCurrentGameId`) contre une
  réponse réseau tardive qui écraserait l'écran d'un jeu ouvert entre-temps.

## Règles concernant les assets

- Aucun asset externe (image, modèle, son, musique) n'est utilisé, dans aucun des quatre modes.
  Tout est généré par code (géométries Three.js assemblées en primitives, matériaux de couleur
  unie ou texture procédurale via `CanvasTexture` pour le FPS — voir "Conventions de code",
  WebAudio pour les sons ET la musique). C'est un choix délibéré (pas seulement historique) : il
  élimine tout risque de droits d'auteur et garde le dépôt léger — voir
  [ASSETS.md](./ASSETS.md) pour la justification complète et le tableau de suivi.
- Si un vrai asset externe devient nécessaire un jour, il doit être : (1) sous une licence
  permettant explicitement la redistribution (CC0, CC-BY compatible, domaine public...), (2) placé
  dans `public/`, (3) documenté avec sa source et sa licence dans `ASSETS.md`. Ne jamais utiliser
  un asset extrait d'un jeu commercial existant.

## Procédure de test

Pas de suite de tests automatisés (voir `.claude/skills/testing/`). Vérification manuelle après
toute modification :

1. `npm run build` doit passer sans erreur (attrape les erreurs d'import/syntaxe en premier).
2. `npm run test:input` doit passer (script headless permanent, `scripts/verify-input.mjs`) :
   vérifie AZERTY (Z/S/Q/D) et QWERTY (W/S/A/D) jusqu'à l'action, la direction réelle du
   déplacement dans les 3 modes à `ThirdPersonCamera` — aventure, karting, super-héros (y compris
   l'absence de résonance caméra/joueur en aventure), et — partie E — la direction ABSOLUE
   gauche/droite contre la vraie matrice caméra Three.js (pas seulement des angles relatifs, voir
   "Pièges connus" pour pourquoi ça ne suffit pas). **Ne couvre pas le mode FPS** (souris/pointer
   lock, hors du champ de ce script — vérifier le FPS manuellement, point 5bis ci-dessous). À
   lancer systématiquement si `KeyBindings.js`, `InputManager.js`, `Player.js`,
   `ThirdPersonCamera.js`, `KartingMode.js`, `SuperHeroMode.js`, `Kart.js` ou `Hero.js`
   changent.
2bis. `npm run test:tracks` doit passer (script headless permanent,
   `scripts/verify-tracks.mjs`, voir "Système de course (karting)") : absence d'auto-intersection,
   grille de départ à 8, tour complet bouclé par chaque profil d'IA — sur les 3 circuits. À lancer
   systématiquement si un `controlPoints` de `src/modes/karting/tracks/*.js` change.
3. `npm run dev`, ouvrir le jeu : le menu principal doit afficher les 4 boutons (AVENTURE,
   KARTING, SUPER HERO, FPS) + OPTIONS. KARTING ouvre un sous-menu (COURSE RAPIDE / CHAMPIONNAT),
   pas directement une course.
4. **Mode Aventure** : déplacement/course/saut/attaque, un précipice, la plateforme mobile et
   celle qui tombe, un ennemi de chaque type, une chute mortelle + respawn, la victoire.
5. **Mode Karting** :
   - **Course rapide** : depuis KARTING → COURSE RAPIDE, lancer CHAQUE circuit (1 URBAIN, 2
     MONTAGNE, 3 NOCTURNE) au moins une fois — décompte 3-2-1-GO, accélération/frein/marche
     arrière/virage/drift, sortie de piste (ralentissement), un **tour complet** avec passage de
     tous les checkpoints dans l'ordre, les 7 IA qui bouclent aussi la course (peloton à 8 karts),
     un power-up de chaque type, la fin de course (3 tours) et l'écran de résultats — le
     classement LEADERBOARD de l'écran de résultats doit ouvrir le classement du BON circuit.
   - **Sensation de vitesse** : la caméra doit reculer/le FOV s'élargir légèrement en accélérant,
     un tremblement bref au contact d'une barrière (avec étincelles), des traces de pneus visibles
     pendant un drift prolongé (joueur et IA), de la poussière visible en roulant hors piste, un
     flash de particules au déclenchement d'un boost, un overlay de traits/vignette qui
     s'intensifie avec la vitesse, le grondement du moteur qui monte en régime, et le compteur de
     vitesse (km/h) qui varie de façon cohérente.
   - **Décor propre à chaque circuit, texturé, avec profondeur** : immeubles à façades texturées/
     tribunes/voitures garées/panneaux (circuit 1), pins/rochers/falaises texturés (circuit 2),
     skyline nocturne à fenêtres allumées + échangeur surélevé décoratif (circuit 3) ; asphalte
     grainé et bande de terre/gravier bien visible entre la piste et l'herbe sur les 3 circuits
     (pas de coupure brutale route/herbe) ; une silhouette lointaine (montagnes circuit 2, skyline
     circuits 1/3) doit être visible à l'horizon SANS jamais remplir l'écran ou "boucher" la vue
     (voir CLAUDE.md, "Système de course (karting)" — piège du rayon d'arrière-plan trop petit
     pour un grand circuit, vérifier en particulier autour de la ligne de départ du circuit 2).
     Chaque kart doit porter une pastille numérotée sur les flancs et de petits phares avant ; les
     rivaux doivent avoir une silhouette légèrement différente selon leur profil (agressif =
     trapu/becquet large, régulier = plus haut/arceau massif). Le tunnel de chaque circuit doit se
     traverser sans collision fantôme (murs/plafond correctement alignés sur la piste).
   - **Championnat** : KARTING → CHAMPIONNAT lance la course 1 (badge HUD "COURSE 1/3") ; à
     l'arrivée, l'écran RACE COMPLETE affiche position/temps/points cohérents, CONTINUER enchaîne
     automatiquement la course 2 (badge "COURSE 2/3", MÊME roster de rivaux) sans repasser par la
     sélection de circuit ; après la course 3, l'écran CHAMPIONSHIP RESULTS affiche le classement
     cumulé trié par points et CHAMPION!/2E PLACE/... cohérent avec la position finale du joueur ;
     RESTART/pause pendant une course du championnat ne doit PAS réinitialiser les points déjà
     acquis ; MENU PRINCIPAL pendant un championnat en cours doit l'abandonner proprement (un
     nouveau CHAMPIONNAT reparties à zéro).
5bis. **Mode FPS** : clic sur le canvas pour capturer la souris (pointer lock), déplacement/
   saut/sprint, viser à la souris, tir principal + tir secondaire visé, changement d'arme (1/2/3),
   les 3 types d'ennemis, le piège au sol identifiable AVANT d'y marcher (panneaux + rayures +
   bulles visibles de loin), ramassage vie/armure/munitions, clé rouge → porte rouge, la zone
   secrète (arme à énergie), l'ascenseur, clé bleue → porte bleue, l'arrivée dans la salle finale
   déclenche bien le boss (rugissement + barre de vie au HUD), ses attaques mêlée/distance/charge
   sont identifiables avant de toucher, sa mort affiche le feedback (particules/son/message) ET
   déclenche la victoire après le court délai prévu (le niveau ne doit **pas** pouvoir être fini
   sans le vaincre), une mort du joueur (combat ET chute dans le vide) affiche ÉLIMINÉ avec un
   score, et la victoire affiche ZONE SÉCURISÉE avec un score cohérent (kills/secret/boss/dégâts).
6. Échap doit mettre en pause dans les quatre modes et permettre de reprendre exactement où on en
   était (position, vitesse, chrono/tours/mission, vie/munitions en FPS) ; en FPS, la souris doit
   se re-capturer automatiquement en cliquant CONTINUER (sans avoir à recliquer sur le canvas).
7. Maintenir R ~0.6s pendant une partie doit afficher l'indicateur de progression puis
   recommencer une fois le seuil atteint (relâcher avant annule) ; une simple pression sur R depuis
   le menu pause doit recommencer immédiatement — dans les quatre modes.
8. AZERTY (Z=avancer, S=reculer, Q=gauche, D=droite, R=recommencer) ET QWERTY doivent fonctionner
   dans les quatre modes ; un rebinding personnalisé dans OPTIONS → CONTRÔLES doit être respecté
   par les quatre.
9. OPTIONS → CONTRÔLES : la liste (14 actions désormais, avec les actions FPS) doit défiler si
   besoin et le bouton ← RETOUR (en bas de la liste) doit toujours être atteignable et ramener à
   OPTIONS, lui-même ramenant au menu principal ou à la pause selon d'où OPTIONS a été ouvert —
   voir "Pièges connus" pour le bug de débordement que ça a corrigé.
10. **Leaderboard** : depuis le menu principal, LEADERBOARD → un jeu → top 10 (vide au premier
    lancement) → ← RETOUR (deux niveaux) ; pour KARTING, un niveau de plus (← RETOUR à trois
    niveaux) : LEADERBOARD → KARTING → un des 3 circuits → top 10 → ← RETOUR ramène au sous-écran
    des 3 circuits, pas à la sélection principale. Terminer une course avec un temps qui entre
    dans le top 10 **du bon circuit** doit afficher l'overlay NEW HIGH SCORE ; taper 3-6
    caractères alphanumériques, Retour arrière pour corriger, Entrée pour valider (désactivé sous
    3 caractères), Échap pour annuler sans enregistrer. Le score doit apparaître dans le bon
    classement (jamais celui d'un autre jeu NI d'un autre circuit karting), rester après un
    rechargement de page (`localStorage`), et le bouton LEADERBOARD de chaque écran de fin de
    partie doit ouvrir directement le classement du jeu (et, pour karting, du circuit) concerné.
    Le bouton LEADERBOARD du menu PAUSE doit ouvrir directement le classement du jeu/circuit en
    pause et "← RETOUR" doit ramener à la pause (pas au menu) sans avoir interrompu la partie.
11. **Backend optionnel** (voir "Backend optionnel", `docs/backend.md`) : `npm run test:city` et
    `npm run test:server` doivent passer. Manuellement, serveur ÉTEINT : les 4 modes se lancent
    normalement, Super-héros affiche brièvement "CHARGEMENT DE LA VILLE..." puis charge la ville
    de repli (seed par défaut) sans erreur visible. Serveur ALLUMÉ (`npm run server` dans un 2e
    terminal après `npm install --prefix server`) : Super-héros charge une disposition
    d'immeubles différente à chaque nouvelle partie et le parcours d'anneaux reste franchissable
    de bout en bout ; un score soumis survit à un rechargement de page ; un score soumis depuis
    un 2e onglet apparaît dans le classement du 1er onglet après réouverture de LEADERBOARD.
    Couper le serveur PENDANT une partie Super-héros déjà lancée ne doit rien casser (aucun fetch
    n'a lieu après le chargement initial).
12. **Support mobile / tactile** (voir CLAUDE.md, section dédiée) : `npm run test:touch` doit
    passer. **PC (non-régression)** : recharger la page dans un navigateur desktop normal —
    aucun contrôle tactile ne doit apparaître, `document.documentElement.dataset.mobile` doit
    valoir `"false"`, clavier/souris/manette identiques à avant ce changement. **Mobile/tactile**
    (vrai appareil, ou émulation tactile des DevTools navigateur) : le joystick apparaît sous le
    pouce gauche où qu'on touche dans sa zone (pas seulement à un endroit fixe), la caméra
    tourne UNIQUEMENT en glissant dans la zone dédiée à droite (jamais au tap sur un bouton
    d'action, jamais en touchant le joystick), les boutons d'action correspondent à ce qui est
    listé dans "Contrôles multi-modes" pour le mode en cours (aucun bouton RECHARGER en FPS),
    le bouton pause (haut-centre) ouvre le menu PAUSE dans les 4 modes, relâcher un doigt
    n'importe où (y compris hors de son bouton/joystick d'origine) arrête bien l'action
    correspondante sans qu'elle reste "collée". **Karting** : le joystick ne pilote QUE le
    braquage (un mouvement vertical du pouce ne doit PAS accélérer/freiner), GAZ/FREIN sont des
    boutons séparés, le virage doit être visiblement progressif (pas juste 3 états gauche/
    centre/droite). **Menus/leaderboard/OPTIONS → CONTRÔLES** : tous les boutons doivent être
    facilement atteignables au doigt ; CONTRÔLES affiche le panneau "TOUCH CONTROLS" (pas la
    liste de rebinding clavier) sur mobile. **Orientation** : tourner l'appareil en portrait
    pendant une partie doit afficher l'indice "TOURNEZ VOTRE APPAREIL" (pas sur le menu
    principal), repasser en paysage doit le faire disparaître immédiatement, sans jamais forcer
    la rotation. **Edge cases** : plusieurs doigts simultanés sur des boutons différents,
    changement d'app/onglet avec un doigt posé (le retour sur l'onglet ne doit laisser aucune
    action tactile active), mettre en pause puis reprendre ne doit laisser aucun état tactile
    résiduel de la partie interrompue.

## Pièges connus

- **Écrans leaderboard invisibles ("écran noir" / bloqué sur la scène du jeu précédent) à
  cause d'une règle CSS ID qui écrasait silencieusement `position: absolute`** : `.screen`
  (classe partagée par tous les écrans) pose `position: absolute; inset: 0;` pour couvrir tout
  le viewport par-dessus le canvas. Une règle plus spécifique, ciblée par ID,
  `#screen-leaderboard-select, #screen-leaderboard-list { position: relative; ... }` (ajoutée
  pour donner un contexte de positionnement au `::before` de l'effet CRT) — **une spécificité
  d'ID bat toujours une spécificité de classe, peu importe l'ordre des règles dans le
  fichier**. Résultat : ces deux écrans perdaient leur `position: absolute`/`inset: 0`, se
  retrouvaient positionnés en flux normal (donc poussés juste sous le viewport, invisibles),
  et le canvas du jeu (dernier frame rendu, ou noir si rien n'avait encore été rendu) restait
  affiché au premier plan à leur place — alors que le JS/l'état applicatif étaient corrects de
  bout en bout (`appState`, `classList` sur les bons éléments, tout vérifié) : **ce bug n'était
  pas détectable en lisant le JS ou en testant `element.classList`/`isVisible()`**, seul le
  calcul de layout CSS réel (position/`getBoundingClientRect()` après cascade) le révèle.
  Diagnostiqué en installant Playwright temporairement (hors dépôt, `--no-save`, pas une
  dépendance permanente du projet — cohérent avec "pas de Jest/pas de framework de test" du
  reste du projet) pour charger la vraie page dans un Chromium headless, cliquer les mêmes
  boutons qu'un joueur, et comparer captures d'écran + `getComputedStyle`/`elementFromPoint`
  avant/après le correctif. **Règle pour tout futur style spécifique à un écran (CRT, filtre,
  overlay...)** : ne jamais re-déclarer `position` sur un sélecteur ID plus spécifique que
  `.screen` à moins de vouloir *vraiment* le changer — `position: absolute` (déjà posé par
  `.screen`) suffit comme contexte de positionnement pour un `::before`/`::after` en
  `position: absolute; inset: 0;`, pas besoin de `position: relative` en plus. Et plus
  généralement : un test qui ne vérifie que l'état JS/DOM (`classList`, variables `appState`)
  peut passer entièrement alors que l'écran est réellement invisible à l'écran — un bug de ce
  type ne se révèle qu'en observant le rendu layout réel (capture d'écran ou
  `getBoundingClientRect()`/`elementFromPoint()` après cascade CSS complète).

- **`startSuperHero()` est `async` (backend optionnel, résolution des données de ville avant
  construction du mode) sans qu'aucune garde supplémentaire n'ait été nécessaire dans
  `animate()`** : chaque branche de rendu/`update()` de `animate()` teste déjà
  `appState === App.X && activeMode` (jamais `appState` seul), et chaque `startXxx()` pose
  `appState = App.MODE` en tout dernier, après avoir construit `activeMode`. Résultat :
  pendant l'`await fetchCityData()`, aucune branche ne matche encore, `animate()` ne fait
  simplement rien ce frame-là (dernier frame affiché reste visible) — comportement déjà sûr
  par construction. **Ne pas retirer ces gardes** `&& activeMode` en les jugeant redondantes :
  c'est précisément ce qui rend un futur `startXxx()` asynchrone sans danger pour la boucle de
  rendu. Voir "Backend optionnel" et `docs/backend.md`.

- **Super-héros — anneau piégé dans un pâté d'immeubles denses** : le tracé du parcours
  d'anneaux (`buildRingCourse` dans `MissionManager.js`) fixe des hauteurs de base "à la main",
  mais celles-ci sont ensuite systématiquement relevées via `maxBuildingHeightNear` pour rester
  au-dessus des immeubles environnants. Sans cet ajustement, un anneau placé en pleine zone dense
  (ville "petite et dense" par choix, voir `City.js`) pouvait piéger le joueur dans des collisions
  répétées avant même d'atteindre le premier anneau (confirmé par simulation headless : 70s et 26
  collisions pour rallier le 2e anneau sans l'ajustement, contre ~10s et 0 collision avec). Si le
  tracé (`points` dans `buildRingCourse`) ou la génération de la ville changent, revérifier que
  cet ajustement de hauteur reste actif plutôt que de simplement déplacer un anneau au cas par cas.
- **Super-héros / Karting — pénalité de collision trop punitive** : `Hero.js` et `Kart.js`
  réduisent la vitesse au contact d'un obstacle (immeuble / barrière) volontairement peu
  agressivement (`*0.85` et non `*0.5`), avec en plus une petite poussée verticale côté héros pour
  aider à "passer par-dessus". Une pénalité trop forte crée un blocage en boucle (vitesse tuée à
  chaque contact → plus assez de vitesse/braquage pour s'écarter → nouveau contact) — le même
  bug que celui découvert et corrigé pour l'IA karting (voir plus bas), retrouvé indépendamment
  côté vol lors du développement du mode super-héros. Ne pas durcir ces coefficients sans retester
  via simulation headless qu'un trajet automatique reste fluide.
- **Karting — IA bloquée contre les barrières** : `speedFactor` (qui pilote le taux de braquage,
  dans `Kart.update`) a un plancher minimum délibérément élevé (0.45, pas plus bas). En dessous,
  un kart ralenti par un choc contre une barrière ne peut plus braquer assez fort pour s'en
  écarter, la retape, reperd de la vitesse, etc. — boucle de rétroaction qui bloquait quasiment
  les IA en place (confirmé par simulation headless : ~9% du tour parcouru en 60s avec un plancher
  à 0.15, contre un tour complet en ~13s avec 0.45). Ne pas rebaisser ce plancher sans retester
  qu'une IA termine bien la course.
- **Karting — collision de piste** : `Kart.js` fait un vrai recalage de position (collision
  "dure") contre les barrières via `WALL_MARGIN`, qui **doit correspondre** à la position des
  barrières dans `Circuit.js` (centre à `TRACK_WIDTH/2 + 0.6`, largeur 0.4 → face intérieure à
  `TRACK_WIDTH/2 + 0.4`). Si la largeur ou la position des barrières change dans `Circuit.js`,
  mettre `WALL_MARGIN` à jour en conséquence, sinon le kart traverse visuellement la barrière
  avant de s'arrêter (ou s'arrête avant de l'atteindre).
- **Karting — décor près du départ** : `buildDecor` dans `Circuit.js` exclut explicitement toute
  végétation/rocher dans une zone de `START_CLEARANCE_AHEAD`/`START_CLEARANCE_BEHIND` mètres
  autour de la ligne de départ (devant ET derrière, car la grille de départ est placée derrière
  la ligne). Un bug précédent plaçait du décor avec une marge latérale minimale nulle
  (exactement `TRACK_WIDTH/2`), ce qui pouvait faire apparaître un arbre pile sur la trajectoire
  de départ. Si le tracé (`CONTROL_POINTS`) change et que la grille de départ se retrouve à nouveau
  trop proche d'un virage, ajuster ces constantes plutôt que déplacer un élément de décor au cas
  par cas.
- **AZERTY/QWERTY** : les touches de déplacement et l'attaque utilisent volontairement le **même
  `code` physique** dans les deux presets (`KeyW`/`KeyA`/`KeyS`/`KeyD`/`KeyQ`) — seul le `label`
  affiché change ("Z" vs "W", "A" vs "Q"). C'est normal : la touche "avancer" est toujours la même
  touche physique quel que soit le layout choisi dans le menu. Ne pas "corriger" ça en donnant des
  codes différents aux deux presets.
- Le mouvement des modes à contrôles "caméra-relatifs + tourne-pour-avancer" (aventure, et tout
  futur mode qui réutilise ce patron, ex. vol du mode super-héros) est relatif à
  `cameraYaw + PI` (la direction *regardée* par la caméra), pas à `cameraYaw` seul (qui est la
  direction de l'*offset* caméra, opposée). Un bug historique ("Z/S inversés") venait d'un oubli de
  ce `+ PI` dans `Player.js`.
- **Bug plus profond, trouvé par simulation headless (voir méthode ci-dessous) : ce même patron
  "le joueur tourne vers une cible dérivée du yaw caméra, et la caméra suit le yaw du joueur" crée
  une boucle de rétroaction qui, pour une entrée proche de 180° (reculer), n'a PAS de point fixe
  stable — elle converge vers une ROTATION PERPÉTUELLE du personnage ET de la caméra (le
  personnage tourne indéfiniment sur lui-même à vitesse constante au lieu d'avancer/reculer),
  perçu par le joueur comme des contrôles cassés ou inversés bien après la correction du simple
  `+ PI`.** Fixé par deux mesures complémentaires, toutes deux dans `ThirdPersonCamera.js`
  (génériques, donc valables pour tout mode qui réutilise cette classe) :
  1. `ThirdPersonCamera.update(..., { freezeYaw })` : le mode appelant doit geler le suivi de la
     caméra tant que la cible a un déplacement actif (`player.hasMoveInput` côté aventure) —
     casse la boucle en rendant le yaw cible du joueur constant pendant tout l'appui. La caméra ne
     recommence à suivre que lorsque la cible est immobile (convergence simple, sans boucle).
  2. `options.initialYaw` au constructeur : la caméra doit être alignée dès sa création (donc créée
     **après** le joueur/kart, avec son yaw de spawn passé en option), pas seulement lors du
     premier `update()` — sinon le tout premier calcul de mouvement (avant que `freezeYaw` ne
     verrouille l'état) lit un yaw caméra par défaut non aligné, ce qui biaisait durablement le cap
     final de chaque direction (vérifié : sans ce fix, forward/backward n'étaient pas à exactement
     180° l'un de l'autre, ni left/right à exactement 90° de forward).
  **Méthode utilisée pour diagnostiquer et vérifier ce genre de bug sans navigateur** : un script
  Node qui importe directement les classes du jeu (`Player`, `ThirdPersonCamera`, `Kart`,
  `Circuit`, etc. — elles n'ont aucune dépendance WebGL/DOM réelle, seul `window` doit être stubbé)
  et simule plusieurs secondes/minutes de jeu avec des entrées synthétiques, en loggant
  positions/yaw/vitesse frame par frame. Beaucoup plus fiable qu'une relecture du code pour ce
  type de bug dynamique (boucle de rétroaction, résonance) — à privilégier avant de conclure qu'un
  problème de contrôles est corrigé. Ce contrôle précis (mapping clavier des 3 modes + absence de
  résonance) est maintenant un script **permanent** plutôt qu'un jetable à réécrire à chaque fois :
  `npm run test:input` (`scripts/verify-input.mjs`) — voir "Procédure de test". Pour un futur bug
  de mouvement/physique/IA différent de celui-ci, continuer à écrire un script jetable ad hoc
  (supprimé une fois le diagnostic terminé, voir `.claude/skills/testing/`) plutôt que d'alourdir
  ce script permanent avec des vérifications hors-sujet.
- **Un rebind persisté en `localStorage` peut figer un mapping incorrect indéfiniment, même après
  correction du code** : `KeyBindingsStore.rebind()` réécrit et sauvegarde tout l'objet
  `bindings` (pas seulement la touche modifiée), et `_load()` fait toujours passer les données
  sauvegardées avant les presets par défaut. Un joueur ayant sauvegardé des réglages à une époque
  où le mapping ou le calcul du mouvement était encore incorrect resterait donc bloqué dessus pour
  toujours, y compris après une correction du code — un bug "données", invisible à la relecture de
  code, mais capable de reproduire à l'identique un symptôme comme "Z/S inversés" sur du code par
  ailleurs vérifié correct (trouvé lors de l'audit qui a introduit `scripts/verify-input.mjs` :
  toutes les vérifications automatisées passaient, ce qui a orienté le diagnostic vers les données
  persistées plutôt que vers la logique). D'où `STORAGE_KEY` versionnée dans `KeyBindings.js`
  (`retro-adventure-controls-v2` au moment d'écrire ceci) : **incrémenter ce suffixe** à chaque
  changement du pipeline d'input susceptible de rendre d'anciennes données incorrectes (nouveau
  preset par défaut, correction d'un calcul de mouvement...), pour que chaque joueur reparte une
  fois sur des valeurs vérifiées, sans devoir gérer de migration fine champ par champ.
- **Aucune géométrie/matériau Three.js n'était jamais libéré à la fin d'un mode** (trouvé lors du
  même audit) : chaque mode reconstruit entièrement sa scène à chaque lancement/relance (voir
  "Architecture multi-mode"), mais `AdventureMode.dispose()`/`KartingMode.dispose()`/
  `SuperHeroMode.dispose()` ne faisaient que `scene.remove(mesh)` sur quelques entités ponctuelles
  — jamais `geometry.dispose()`/`material.dispose()`. `scene.remove()` détache l'objet du graphe de
  scène mais **ne libère pas les ressources GPU** sous-jacentes (voir "Points importants
  Three.js") : chaque RECOMMENCER ou aller-retour menu↔mode accumulait donc indéfiniment des
  ressources GPU jamais libérées. Corrigé par `disposeObject3D()` (`SceneSetup.js`), appelé dans
  les trois `dispose()` de mode — voir "Points importants Three.js" pour le détail et le piège des
  sous-systèmes qui détachent déjà leurs propres meshes.
- **Bug distinct trouvé juste après le bug Z/S, même famille mais pas la même cause : Q/D
  (gauche/droite) inversés dans les 3 modes.** Contrairement au bug Z/S (résonance
  caméra/joueur), celui-ci est une pure erreur de signe, cohérente en interne (donc invisible
  à un test qui ne vérifie que "gauche et droite sont bien à 90° de part et d'autre d'avancer",
  comme le faisait `verify-input.mjs` avant cet incident — ce genre de test passe même si
  TOUT est inversé, du moment que c'est inversé de façon cohérente). **Cause racine** : la
  convention de cap du projet, `forward(yaw) = (sin(yaw), 0, cos(yaw))` (utilisée par
  `Player.js`, `Kart.js`, `Hero.js`, `ThirdPersonCamera.js`), implique que tourner vers la
  DROITE écran correspond à une **diminution** du yaw, pas une augmentation — vérifié en
  calculant la vraie "droite écran" d'une caméra Three.js après `lookAt()`
  (`new THREE.Vector3(1,0,0).transformDirection(camera.matrixWorld)`) et en comparant au
  déplacement réel. Les 3 endroits qui convertissent l'action `moveLeft`/`moveRight` en
  variation de cap avaient tous fait l'hypothèse inverse (augmentation), de façon cohérente
  entre eux (d'où le test relatif qui passait) mais incohérente avec le rendu réel : `moveAngle`
  dans `Player.js` (`Math.atan2`), `steerInput` dans `KartingMode.js`, `steer` dans
  `SuperHeroMode.js`. **Corrigé à la source de chaque conversion action -> angle** (pas un
  swap de touches) : `Math.atan2(-mx, my)` dans `Player.js`, et
  `steerInput = (moveLeft?1:0) - (moveRight?1:0)` (au lieu de `moveRight - moveLeft`) dans
  `KartingMode.js`/`SuperHeroMode.js` — en flippant le signe **à la construction de
  `steerInput`/`steer`**, pas dans `Kart.js`/`Hero.js` eux-mêmes, pour que tous les effets
  visuels dérivés de ce même signe (lean de drift, glissement latéral, angle des roues,
  roulis du héros) restent cohérents entre eux plutôt que de se retrouver désynchronisés du
  virage réel. **Règle pour tout futur mode/mécanique qui tourne un personnage/véhicule** :
  ne jamais valider un correctif gauche/droite avec seulement une vérification d'angles
  relatifs — toujours vérifier la direction ABSOLUE contre la vraie matrice caméra Three.js
  (`camera.matrixWorld` après un `lookAt()` réel), sans quoi un miroir global cohérent en
  interne passe inaperçu. `scripts/verify-input.mjs` fait maintenant les deux (partie E) —
  voir "Procédure de test".
- La détection automatique du layout (`detectLayout()` dans `KeyBindings.js`) utilise la Keyboard
  API (`navigator.keyboard.getLayoutMap`), disponible seulement sur certains navigateurs
  (Chrome/Edge) et en contexte sécurisé. Si indisponible, on ne devine pas : le preset reste
  QWERTY par défaut (labels), le joueur peut corriger via OPTIONS → CONTRÔLES.
- `findGroundY` (aventure) ignore les plateformes dont le sommet est plus haut que
  `currentY + tolerance` (0.35) : un saut qui passe "sous" une plateforme plus haute ne s'y
  accroche pas, c'est voulu.
- La plateforme qui tombe (`fallingPlatforms`) se réinitialise automatiquement après ~3.5s pour
  permettre de réessayer sans recharger le niveau.
- `Kart.boostTargetSpeed` n'est jamais remis à zéro entre deux boosts : le plafond de vitesse ne
  doit prendre `boostTargetSpeed` en compte que si `boostTimer > 0` (sinon la dernière valeur de
  boost devient un plafond permanent). Voir le commentaire dans `Kart.update`.
- `KartingMode`/`AdventureMode` sont recréés entièrement à chaque lancement/relance (pas de reset
  en place) : toujours appeler `dispose()` sur l'instance précédente avant d'en créer une nouvelle
  (fait par `main.js`), sous peine de listeners caméra dupliqués.
- **Un mode entièrement fonctionnel peut être invisible pour le joueur si `main.js` n'est pas
  câblé jusqu'au bout** : `FPSMode`/`FPSHUD`/`FPSLevel`/`Weapons`/`Enemies` ont existé complets et
  corrects (build + `npm run test:input` passaient déjà, niveau vérifié par simulation headless de
  traversée complète) alors que `main.js` les important sans jamais les utiliser — pas de
  `App.FPS`, pas de `startFPS()`, pas de branche dans `hideAllScreens()`/`animate()`/
  `togglePause()`/`resumeFromPause()`/l'écouteur Échap, bouton `#btn-mode-fps` non écouté. Le jeu
  compilait et se lançait normalement (menu, 3 autres modes) sans aucune erreur visible — rien
  dans les autres vérifications ne pouvait révéler ce trou. Trouvé en comparant, fichier par
  fichier, l'interface attendue de `main.js` (voir "Architecture multi-mode", liste des points à
  câbler) à ce qui y était réellement présent, pas en relisant `FPSMode.js` lui-même (qui était
  déjà correct). **Règle** : après avoir fini la classe d'un nouveau mode, vérifier explicitement
  chacun des points listés dans "Architecture multi-mode" ("Ajouter un mode supplémentaire") plutôt
  que de considérer le mode "terminé" dès que sa propre classe compile et se comporte bien en
  isolation.
- **Le bouton RETOUR du menu CONTRÔLES pouvait être présent dans le DOM, câblé côté JS et
  pourtant invisible/inatteignable pour le joueur** : `.screen` centre son contenu verticalement
  sans défilement (`overflow: hidden` sur `html`/`body`, pas de `overflow-y` propre à l'écran). Le
  menu CONTRÔLES liste une ligne par action de `ACTIONS` (`KeyBindings.js`) — passé de 9 à 14 avec
  l'ajout des actions FPS (`secondaryFire`, `weaponSlot1-3`) — et ce contenu dépasse la hauteur du
  viewport sur un écran courant : le titre en haut ET les boutons RESTAURER/RETOUR en bas se
  retrouvaient coupés symétriquement par le centrage, sans aucune erreur JS ni régression
  fonctionnelle (le clic aurait marché si on avait pu l'atteindre). Corrigé en rendant
  spécifiquement `#screen-controls` défilable et aligné en haut (`overflow-y: auto`,
  `justify-content: flex-start`) plutôt qu'en modifiant `.screen` globalement (les autres écrans
  sont assez courts pour ne jamais être concernés). **Règle** : tout écran dont le contenu peut
  grandir avec le nombre d'actions/entités (ici `ACTIONS`) doit être défilable dès sa création,
  pas seulement quand un débordement visible est signalé — la coupure symétrique du centrage vertical
  la rend facile à manquer en la testant seulement avec peu de contenu.
- **Détecter une transition d'état par comparaison avant/après DANS la méthode qui lit cet état
  ne marche que si rien d'autre n'a déjà changé cet état plus tôt dans le même frame** :
  `FPSMode._updateBoss` comparait `boss.alive` avant/après son propre appel à `boss.update()` pour
  détecter la mort du boss — ça ne se déclenchait jamais, parce que `_updateWeapons()` (appelée
  plus tôt dans `update()`) tue déjà le boss de façon synchrone. Corrigé en déplaçant la détection
  à l'endroit où la transition est réellement observée (`_damageEnemy()`) — voir "Vue et tir
  (FPS)", section Boss, pour le détail. Trouvé par un test headless qui tuait le boss puis
  vérifiait `stats.bossKilled`/le score final plutôt qu'à la relecture de code (le bug est
  invisible tant qu'on ne trace pas l'ordre d'exécution réel des méthodes dans `update()`).
- **Deux `window.addEventListener('keydown', ...)` sur la même cible ne peuvent pas se protéger
  l'un l'autre via `stopPropagation()`** si l'un est enregistré bien après l'autre (ex. un overlay
  créé dynamiquement, comme la saisie de pseudo du leaderboard, face à l'écouteur Échap de
  `main.js` enregistré au chargement) : l'ordre d'exécution suit l'ordre d'enregistrement, donc le
  listener le plus ancien s'exécute AVANT que le plus récent n'ait pu appeler
  `stopImmediatePropagation()`. Corrigé par un drapeau explicite vérifié en tête du listener le
  plus ancien (`leaderboardUI.isActive`) plutôt que de compter sur l'ordre d'enregistrement — voir
  "Score et leaderboard arcade" pour le détail. Règle pour tout futur overlay clavier créé
  dynamiquement par-dessus un écran existant : préférer un drapeau explicite à
  `stopPropagation()`/`stopImmediatePropagation()` dès que les deux listeners ne sont pas
  enregistrés au même moment.
- **FPS — spawn face à un mur, à cause d'une convention de cap copiée du mauvais mode** :
  `FPSLevel.js` fixait `startYaw = Math.PI` avec le commentaire "face -Z, vers le couloir" —
  raisonnement copié de la convention `forward(yaw) = (sin yaw, cos yaw)` des 3 modes à
  `ThirdPersonCamera` (où yaw=π regarde bien vers -Z). Mais `FirstPersonCamera` pilote
  `camera.rotation` directement plutôt que via `lookAt()` (voir "Vue et tir (FPS)") et a sa
  PROPRE formule, `forward(yaw) = (-sin yaw, -cos yaw)` — sous cette formule, yaw=π regarde
  vers **+Z**, pas -Z. Résultat : le joueur spawnait face au mur du fond de la salle de
  départ (à peine ~2m derrière lui), dos à l'unique couloir ouvert (~8m devant) — obligé de
  pivoter à 180° pour comprendre où aller. Corrigé en mettant `startYaw = 0` (vérifié par
  raycast headless contre la géométrie réelle du niveau après `scene.updateMatrixWorld(true)` :
  couloir ouvert sur 36m dans l'axe du regard, mur à 1.8m dans le dos — voir méthode de
  simulation headless plus haut). Piège à retenir : un commentaire qui semble juste ("face
  -Z") peut cacher un yaw numériquement faux si la formule cap->forward n'est pas celle du
  bon fichier — toujours vérifier contre la formule RÉELLE de la caméra concernée
  (`FirstPersonCamera.forward`, pas celle de `Player.js`/`Kart.js`/`Hero.js`) avant de fixer
  un yaw de spawn, ici comme pour tout futur point de spawn/checkpoint orienté en FPS.
- **FPS — l'ennemi "ranged" infligeait des dégâts sans aucun visuel de projectile** : son
  attaque à distance ne posait qu'un flag `attackLanded` (dégâts instantanés, comme le
  mêlée/lourd) sans jamais créer de mesh — le joueur perdait de la vie sans voir la source du
  coup. Corrigé en lui donnant un vrai système de projectile (`_fireProjectile`/
  `_updateProjectiles` dans `Enemies.js`), calqué sur celui de `FPSBoss` (`Boss.js`, même
  patron mesh+PointLight mis à jour à la main, purgé à l'impact/l'expiration/le mur) plutôt
  que réinventé : un bolt cylindrique (couleur de l'oeil de l'ennemi, pour que le joueur
  associe visuellement le tir à sa source), une lumière au propre du télégraphe déjà présent
  (le pulse d'échelle du windup, voir FSM partagée) renforcé par une `PointLight` sur l'oeil
  qui monte en intensité pendant le windup. Géométrie/matériau du bolt sont des singletons de
  module (pas recréés par tir, comme `MATS` dans `FPSLevel.js`) — seul le mesh est
  ajouté/retiré de la scène, donc pas de `dispose()` par tir nécessaire ; en revanche
  `removeFPSEnemy` doit explicitement retirer les bolts encore en vol d'un ennemi tué avant
  l'expiration naturelle de son tir (sinon orphelins, jamais revisités par aucune boucle
  d'update une fois l'ennemi disparu — voir "Points importants Three.js"). Vérifié par
  simulation headless (tir déclenché, bolt visible en scène, trajectoire jusqu'à l'impact à
  <0.6m de la vraie cible du hit-test, nettoyage scène après impact ET après retrait
  prématuré de l'ennemi) plutôt qu'à la relecture seule.
- **Support mobile — additionner l'axe tactile brut à la contribution clavier déjà dérivée du
  même axe compte le tactile deux fois et écrase toute nuance analogique** : `InputManager`
  dérive déjà `isDown('moveForward'/'moveLeft'/...)` de l'axe du joystick tactile via un seuil
  de zone morte (`_touchDirectionDown`, voir "Support mobile / tactile"). Une première version
  de `moveX`/`moveY` (utilisés par `Player.js`) et de `KartingMode.js`/`SuperHeroMode.js`
  (braquage/vol analogiques) ADDITIONNAIT en plus la valeur brute de l'axe à cette
  contribution déjà dérivée — dès que l'axe dépassait le seuil (0.35), la somme
  (`+1` du digital dérivé, `+jusqu'à 1` de l'analogique brut) plafonnait quasi systématiquement
  à la borne `[-1, 1]`, donnant un mouvement "tout ou rien" au lieu du braquage progressif
  recherché, alors même que le code semblait correct à la relecture (chaque terme, pris
  isolément, était juste). Corrigé en donnant la PRIORITÉ au signal analogique brut dès qu'il
  est réellement actif (`Math.abs(axis) > 0.02`) plutôt que de l'additionner — voir le
  commentaire dans `InputManager.moveX`/`moveY` et dans `KartingMode.js`/`SuperHeroMode.js`.
  Règle pour toute future lecture analogique d'un axe qui alimente AUSSI un `isDown()` discret
  ailleurs dans le même `InputManager` : vérifier si l'un des deux chemins de lecture inclut
  déjà l'autre avant de les combiner par simple addition.
- **Support mobile — un `min-height` générique posé sur tous les `<button>` mobiles déforme
  les boutons de contrôle en jeu** : la règle globale d'agrandissement des cibles tactiles
  (`html[data-mobile="true"] button { min-height: 3.2rem; ... }`, voir "Support mobile /
  tactile") s'applique à N'IMPORTE QUEL `<button>`, y compris `.mobile-touch-btn`/
  `.mobile-pause-btn` qui gèrent déjà leur propre taille (souvent plus petite, ex. les
  boutons d'arme du FPS à ~38-50px) via `width`/`height` en `clamp()` — `min-height` agit
  comme un PLANCHER indépendant de la cascade normale (il l'emporte sur `height` quel que
  soit la spécificité de la règle qui définit `height`), donc ces boutons ronds se seraient
  retrouvés étirés en rectangles arrondis. Corrigé en excluant ces deux classes de la règle
  générique (`button:not(.mobile-touch-btn):not(.mobile-pause-btn)`) plutôt qu'en essayant de
  gagner en spécificité contre elle. Règle pour tout futur bouton tactile en jeu qui gère sa
  propre taille : l'exclure explicitement de toute règle globale `min-height`/`min-width` sur
  `button`, ne pas compter sur `height`/`width` pour "gagner" contre un `min-height` d'une
  autre règle.
