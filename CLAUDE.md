# CLAUDE.md

Contexte permanent pour Claude Code sur ce projet. À lire avant toute modification importante.

## Contexte et objectif

**Retro Adventure** contient cinq jeux 3D en un, avec une direction artistique low-poly inspirée
des jeux PS1/N64 (formes simples, flat shading, brouillard, ombres simples, pas de textures haute
résolution — sauf les exceptions documentées du mode FPS et du mode Karting, voir "Vue et tir
(FPS)" et "Système de course (karting)" plus bas) :

- **Mode Aventure** : petite campagne platformer 3e personne à 4 niveaux (JUNGLE → ÉGOUTS →
  ESPACE → TEMPLE FINAL), un héros original façon "bandicoot cartoon" (plateformes, précipices,
  ennemis, collectibles, checkpoints en totems de ruine), progression sauvegardée et cristaux à
  collecter — voir "Mode Aventure (campagne)".
- **Mode Karting** : jeu de course arcade complet façon PS1 — 3 circuits distincts (urbain,
  montagne, nocturne), mode CHAMPIONNAT à 3 courses, 8 karts par course (joueur + 7 rivaux IA à
  personnalité), voir "Système de course (karting)".
- **Mode Super-héros** : vol 3D arcade au-dessus d'une petite ville, inspiré des jeux de
  super-héros volants N64 (Superman 64 en référence de gameplay, pas de copie — voir ASSETS.md),
  avec un parcours d'anneaux puis une mission de secours.
- **Mode FPS** : tir à la première personne old-school inspiré de Quake/Doom/Quake II (ambiance et
  gameplay, pas de copie — voir ASSETS.md), un niveau en couloirs/salles à parcourir jusqu'à la
  sortie (clés/portes, secret, ascenseur, 3 armes, 3 types d'ennemis).
- **Mode Rythme** : jeu de rythme arcade néon à 4 lanes (Q/S/D/F en AZERTY), notes synchronisées
  sur l'horloge `AudioContext`, jugements PERFECT/GREAT/GOOD/MISS, 3 morceaux intégrés (audio
  100% synthétisé) + support de mp3 personnels ajoutés par le joueur, voir "Mode Rythme" plus bas
  et `docs/rhythm.md`.

Le jeu reste **100% jouable dans le navigateur sans rien d'autre** : aucun backend n'est requis
pour lancer/terminer une partie dans n'importe lequel des 5 modes. Un serveur Node/Express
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
npm run test:rhythm  # vérification headless du mode Rythme (scripts/verify-rhythm.mjs)

npm install --prefix server   # une seule fois, backend optionnel — voir "Backend optionnel"
npm run server                 # lance le backend optionnel (http://localhost:3001)
# ADMIN_PASSWORD=xxx npm run server   # + active le panel admin (/admin) — voir "Panel admin"
```

## Backend optionnel

Un serveur Node/Express **optionnel** vit dans `server/` (package.json isolé, dépendances
jamais dans le bundle client). Voir `docs/backend.md` pour la vue d'ensemble complète
(pourquoi, structure, déploiement) — invariants durs à respecter pour tout code qui y touche :

- **Jamais bloquant, jamais visible s'il est éteint/injoignable** : `src/net/LeaderboardSync.js`
  et `src/net/CityClient.js` ont chacun un timeout court (`AbortController`, ~2.5s) et un repli
  silencieux (aucune exception propagée, aucun message d'erreur affiché au joueur).
- **`src/net/apiBase.js`** : URL de base de l'API, vide par défaut (chemins relatifs, même
  origine que le client — comportement historique). Surchargeable au BUILD via
  `VITE_API_BASE_URL` pour un déploiement à origines séparées (client statique sur un hébergeur
  sans process persistant type Vercel, backend ailleurs) — voir `docs/backend.md`, "Déploiement
  à origines séparées". Toujours passer par cette constante pour un nouvel appel réseau côté
  client, jamais un chemin `/api/...` en dur.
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
(`App.MENU/ADVENTURE/KARTING/SUPERHERO/FPS/RHYTHM/OPTIONS/CONTROLS/AUDIO/PAUSE`). Chaque mode de
jeu (`AdventureMode`, `KartingMode`, `SuperHeroMode`, `FPSMode`, `RhythmMode`) est une classe
autonome avec sa **propre** `THREE.Scene`, mais partage la même caméra Three.js physique, le même
`InputManager`/`KeyBindingsStore`, le même `AudioManager`. Les trois premiers ont chacun leur
**propre** instance de `ThirdPersonCamera` ; `FPSMode` n'en a pas (vue à la première personne
directe via `FirstPersonCamera.js`, voir section "Vue et tir (FPS)" plus bas) ; `RhythmMode` non
plus (caméra scriptée, non pilotée par le joueur — voir section "Mode Rythme" plus bas). Interface
commune (duck-typing, pas de classe abstraite formelle vu la taille du projet) :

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
`startAdventure()`/`startKarting()`/`startSuperHero()`/`startFPS()`/`startRhythm()`. **Le mode ne joue vraiment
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
index.html                menu principal, écrans (options/contrôles/audio/pause/résultats), HUD des 5 modes, canvas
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
  Player.js, Enemies.js, GameState.js   --- spécifiques au gameplay du mode aventure (personnage
                                 commun aux 4 niveaux) ---
  Level.js, SewersLevel.js, SpaceLevel.js, TempleLevel.js   --- un fichier par niveau de la
                                 campagne aventure (contrat de retour commun), voir "Mode Aventure
                                 (campagne)" — les 4 niveaux sont réellement finis/jouables
  AdventureBoss.js                boss du Temple final (FSM dormant/intro/chase/attack/charge/
                                 staggered/dead, combat 3e personne), voir "Mode Aventure (campagne)"
  JungleTextures.js, SewersTextures.js   --- CanvasTexture procédurales par niveau, même patron
                                 que RetroTextures.js (karting), voir "Conventions de code"
  AmbientMotes.js                lucioles/poussière ambiantes (aventure, Jungle uniquement) : InstancedMesh
                                 persistant, séparé de Particles.js (bursts) — voir "Mode Aventure (campagne)"
  AdventureSave.js               persistance de la progression de campagne aventure (localStorage,
                                 voir "Mode Aventure (campagne)") — seule sauvegarde de tout le projet
src/modes/                    --- un dossier par jeu ("games") ---
  adventure/AdventureMode.js    encapsule le mode aventure (scène, boucle, transitions) — reçoit
                                 `levelId`/`campaignContext`, ne connaît pas la progression elle-même
  adventure/LevelManager.js       registre des 4 niveaux de la campagne (patron = TrackManager.js)
  adventure/CampaignManager.js    séquence des niveaux + résumé de fin de niveau (patron =
                                 ChampionshipManager.js) — vit dans main.js, PAS dans AdventureMode
                                 (recréé à chaque niveau), voir "Mode Aventure (campagne)"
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
  rhythm/                          --- mode Rythme (4 lanes, voir section "Mode Rythme") ---
    RhythmMode.js                    orchestration du mode (scène "tunnel néon", caméra scriptée, HUD state,
                                      phase loading/countdown/playing/complete/gameover)
    RhythmClock.js                    horloge de lecture basée sur AudioContext.currentTime (jamais un timer),
                                       charge un AudioBuffer synthétisé (morceau intégré) ou décodé (mp3)
    RhythmInput.js                     listeners keydown/pointerdown DÉDIÉS (horodatage précis, pas un sondage
                                        par frame comme InputManager) — résout code -> lane via KeyBindingsStore
    RhythmEngine.js                     jugement PERFECT/GREAT/GOOD/MISS + vie, ne dépend jamais de `dt`
    ChartManager.js                      fetch + validation défensive d'un chart JSON (public/charts/**)
    SongManager.js                        résout shared/rhythmSongs.js -> URLs de chart pour le client
    ScoreManager.js                        score/combo/précision/rang, formules simples
    NoteManager.js                          notes 3D (InstancedMesh par lane, jamais recréées par frame)
    ProceduralTrack.js                       synthé (OfflineAudioContext) + grille rythmique des 3 morceaux
                                              intégrés — SEULE source des évènements utilisée à la fois pour
                                              synthétiser l'audio et pour générer les charts (garantit la sync)
    RhythmSettings.js                         calibration AUDIO OFFSET / INPUT OFFSET (localStorage)
src/ui/HUD.js, KartingHUD.js, SuperHeroHUD.js, FPSHUD.js, RhythmHUD.js, ControlsMenu.js, AudioMenu.js, InputDebug.js, LeaderboardUI.js   HUD/menus DOM
src/ui/RhythmSongSelect.js      écran RHYTHM SELECT (cartes chanson + boutons de difficulté), DOM pur
src/ui/SpeedOverlay.js          vignette/traits de vitesse en DOM/CSS (karting) — pas de post-processing
                                  Three.js, opacité pilotée par une variable CSS (`--speed-ratio`)
src/ui/mobile/                  --- contrôles tactiles, voir "Support mobile / tactile" ---
  VirtualJoystick.js               joystick tactile flottant (Pointer Events), axisLock optionnel (karting)
  TouchButton.js                    bouton tactile <-> action(s) InputManager, multi-doigt — callbacks
                                     `onDown`/`onUp` optionnels (mode Rythme, voir "Mode Rythme")
  CameraTouchArea.js                zone de drag dédiée (regard/orbite caméra), callbacks purs (pas de Three.js)
  MobileControls.js                 orchestrateur : layout par mode (MODE_LAYOUTS), bouton pause universel,
                                     zones joystick/caméra désactivables (mode Rythme, voir "Mode Rythme")
src/audio/
  AudioManager.js                 SFX procéduraux, bus de volume musique/effets, persistance localStorage —
                                   `getContext()` expose l'AudioContext partagé (mode Rythme uniquement)
  MusicEngine.js                  musique "house piano" générée en direct (voir section Musique) — PAS
                                   utilisé par le mode Rythme (chaque chanson EST la musique du mode)
scripts/verify-input.mjs    vérification headless permanente du pipeline clavier -> action -> mouvement
                              dans les 3 modes à caméra 3e personne (`npm run test:input`) — ne couvre PAS
                              le mode FPS (souris/pointer lock, pas de résonance caméra/joueur possible par
                              construction, voir "Vue et tir (FPS)") ni le mode Rythme (voir
                              verify-rhythm.mjs) — voir "Procédure de test" et "Pièges connus"
scripts/verify-city-generator.mjs   idem pour shared/cityGenerator.js (`npm run test:city`) — voir "Backend optionnel"
scripts/verify-server.mjs            idem pour server/app.js (`npm run test:server`) — voir "Backend optionnel"
scripts/verify-tracks.mjs            idem pour les 3 circuits de karting (`npm run test:tracks`) : absence
                                       d'auto-intersection, grille de départ à 8, tour complet pour chaque
                                       profil d'IA — voir "Système de course (karting)" et "Pièges connus"
scripts/verify-touch-input.mjs       idem pour le pont tactile InputManager + isMobileDevice() (`npm run
                                       test:touch`) — voir "Support mobile / tactile"
scripts/verify-rhythm.mjs            idem pour le mode Rythme (`npm run test:rhythm`) : touches Q/S/D/F,
                                       validité des 9 charts intégrés, jugement aux limites exactes,
                                       indépendance au framerate — voir "Mode Rythme"
scripts/generate-rhythm-charts.mjs   régénère les 9 charts JSON des 3 morceaux intégrés depuis
                                       ProceduralTrack.js (voir "Mode Rythme") — à relancer si sa grille change
shared/                     --- ESM pur, partagé entre le client et le serveur optionnel, voir "Backend optionnel" ---
  leaderboardSchema.js         validation du leaderboard (GAME_IDS/normalizeEntry/normalizeList...), extraite
                                depuis src/game/Leaderboard.js pour que le serveur applique les mêmes règles —
                                GAME_IDS inclut désormais un id par (chanson, difficulté) du mode Rythme,
                                généré depuis rhythmSongs.js (voir "Mode Rythme")
  cityGenerator.js              generateCityData(seed) : données de ville du mode super-héros (aucun THREE.*)
  rhythmSongs.js                  SONGS/DIFFICULTIES/rhythmGameId : registre des chansons du mode Rythme,
                                   partagé par le client (SongManager.js) ET leaderboardSchema.js
public/music/                --- mp3 personnels du mode Rythme (voir "Mode Rythme"), vide par défaut ---
public/charts/<id>/{easy,normal,hard}.json   --- charts JSON par chanson+difficulté (voir "Mode Rythme") ---
src/net/                    --- couche réseau côté client, backend optionnel ---
  apiBase.js                     API_BASE_URL : chemins relatifs par défaut, surchargeable au
                                  build (`VITE_API_BASE_URL`) pour un déploiement à origines
                                  séparées — voir docs/backend.md, seule source de vérité,
                                  réutilisée par les 2 fichiers ci-dessous ET AdminApp.js
  LeaderboardSync.js            décore LeaderboardStore avec une synchro serveur (API restée 100% synchrone)
  CityClient.js                  fetchCityData() : ville serveur ou repli local silencieux
admin.html, src/admin/       --- panel admin, voir "Panel admin" — POINT D'ENTRÉE VITE SÉPARÉ ---
  AdminApp.js                    login + gestion des scores (recherche/filtres/tri/stats/CSV/reset),
                                  n'importe jamais src/main.js ni l'inverse (voir vite.config.js)
  admin.css                      réutilise la palette/les boutons de src/style.css via @import
server/                     --- backend optionnel (package.json isolé), voir "Backend optionnel" et docs/backend.md ---
  app.js, index.js, routes/leaderboard.js, routes/levels.js, routes/admin.js (voir "Panel admin"),
  data/, middleware/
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
  élément visuel dans le super-héros et le mode Rythme (dont l'ambiance "néon" vient
  d'`emissive`/`emissiveIntensity`, pas d'une texture — voir "Mode Rythme"). Trois exceptions,
  toutes via de petits `CanvasTexture` dessinés en JS et échantillonnés en `NearestFilter` (aucun
  fichier image, voir ASSETS.md : toujours 100% généré par code, jamais un vrai asset externe) :
  - `FPSLevel.js` (`blockyTexture()`/`warningSignTexture()`/`hazardStripeTexture()`) sur les
    murs/sols/signalétique, pour le rendu "textures basse résolution" typique des FPS PS1.
  - `RetroTextures.js` (asphalte, terre, herbe, façades, tôle des barrières, roche, écorce,
    pastilles numérotées des karts), utilisé par tout le mode Karting (`Circuit.js`/
    `CircuitDecor.js`/`CircuitStructures.js`/`Kart.js`) depuis la refonte visuelle — voir
    "Système de course (karting)".
  - `JungleTextures.js` (écorce, pierre moussue, planches) et `SewersTextures.js` (métal
    rouillé, boue toxique, grille), utilisés par le mode Aventure (`Level.js`/`Vegetation.js`
    pour la Jungle, `SewersLevel.js` pour les Égouts) — voir "Mode Aventure (campagne)". 3e/4e
    exceptions, ajoutées délibérément pour amener l'Aventure au même niveau d'ambition visuelle
    que le Karting (même technique, même raisonnement) — vivent dans `src/game/` (pas
    `src/modes/adventure/`) car les fichiers qui les consomment sont déjà dans `src/game/`
    (`Level.js`/`Vegetation.js`/`SewersLevel.js`) : importer depuis un dossier `modes/` aurait
    inversé la dépendance "core -> mode" établie partout ailleurs dans le projet.
  La plupart de ces textures ont une base **volontairement claire/neutre**, teintée via
  `material.color` plutôt que la couleur finale déjà cuite dedans (exception :
  `rockTexture()`/`barkTexture()` de `RetroTextures.js`, les trois fonctions de
  `JungleTextures.js`, et `toxicSludgeTexture()` de `SewersTextures.js` — celle-ci sans
  paramètre `base` du tout, contrairement à `rustyMetalTexture(base)`/`gratePatternTexture
  (base)` du même fichier, précisément parce que sa teinte vert-toxique doit rester fixe quel
  que soit l'élément qui l'utilise (sol de fosse, flaque, mur du fond) — dans tous ces cas le
  matériau garde `color: 0xffffff` pour ne pas multiplier la couleur déjà cuite deux fois,
  piège déjà rencontré en écrivant la refonte karting : une base de texture sombre multipliée
  par une couleur déjà sombre assombrit le résultat à l'excès).
  Ne pas étendre ces exceptions au super-héros ni au mode Rythme (aplats de couleur unie voulus).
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
- **Contrôles multi-modes** : les cinq modes réutilisent le **même** jeu d'actions (`ACTIONS`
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
  - `rhythmLane1`/`rhythmLane2`/`rhythmLane3`/`rhythmLane4` (Q/S/D/F en AZERTY, A/S/D/F en
    QWERTY) : les 4 lanes du mode Rythme — seul mode à les utiliser. Cas particulier documenté
    dans "Mode Rythme" : ces 4 actions restent dans `ACTIONS`/`KeyBindingsStore` (rebindables
    comme les autres, résolues via la même `KeyBindingsStore`), mais ne sont **jamais** lues
    par `input.isDown()`/`consume()` pendant le jeu — `RhythmInput.js` pose ses propres
    listeners pour un horodatage plus précis qu'un sondage par frame (voir "Mode Rythme").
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

## Mode Aventure (campagne)

Platformer 3e personne façon petite campagne PS1, avec un héros original "bandicoot cartoon" —
pas une copie d'un personnage/jeu existant (voir ASSETS.md) — commun aux 4 mondes traversés dans
l'ordre : **JUNGLE → ÉGOUTS → ESPACE → TEMPLE FINAL** (`LEVEL_ORDER` dans
`src/modes/adventure/LevelManager.js`). Refonte visuelle complète (personnage + Jungle), même
esprit/ambition que la refonte karting (voir "Système de course (karting)") : **100%
procédural**, aucun asset externe téléchargé (décision explicite, voir ASSETS.md) — même playbook
(primitives Three.js assemblées + `CanvasTexture` procédurales) réutilisé pour ce mode plutôt
qu'un nouveau pipeline d'asset/`GLTFLoader`. Les 4 niveaux sont désormais réellement finis et
jouables — construits en deux passes : une première a posé **toute l'architecture de campagne**
(carte, sauvegarde, verrouillage, leaderboard par niveau, chrono de campagne) et le niveau
ÉGOUTS complet, en laissant Espace/Temple+Boss en stubs courts délibérément hors périmètre (voir
AskUserQuestion citée plus bas) ; une seconde, déclenchée par un retour utilisateur détaillé sur
3 problèmes concrets (lisibilité des dangers des Égouts, niveau Espace trop court, aucun accès
réel au Temple/boss malgré les 3 cristaux), a corrigé ces 3 points en profondeur plutôt que par
du polish cosmétique — voir "Niveau Espace"/"Niveau Temple final + Boss" plus bas pour le détail
des corrections trouvées et de leur raisonnement.

- **Architecture de campagne — patron EXACT de `ChampionshipManager.js`/`TrackManager.js`
  (karting), voir "Système de course (karting)"** : `AdventureMode` est recréé entièrement à
  chaque niveau (comme `KartingMode` à chaque course), donc l'état qui doit survivre au-delà
  d'un seul niveau ne peut pas lui appartenir.
  - `src/modes/adventure/LevelManager.js` : registre `LEVEL_ORDER` + `LEVELS` (une entrée par
    niveau : `id`/`label`/`icon`/`build`/`theme`, plus `requiresAllCrystals`/`hasBoss`/`stub`
    pour `temple`). `theme` (couleur/distances de brouillard, intensités ambiante/soleil) est
    passé tel quel à `createSceneWithFog(...)` par `AdventureMode` — généralise ce qui était
    codé en dur dans son constructeur avant cette campagne. Un niveau de plus n'est qu'une
    entrée ici + un fichier `build...Level(scene)` de plus dans `src/game/` (même contrat de
    retour que `buildLevel()`), aucune autre logique à dupliquer — comme un 4e circuit karting.
  - `src/game/AdventureSave.js` : **première vraie persistance de ce mode** (`GameState.js`
    n'a jamais rien sauvegardé — vies/gemmes/checkpoint 100% en mémoire). Clé `localStorage`
    versionnée `retro-adventure-campaign-v1` (même convention que
    `retro-adventure-controls-v2`/`retro-adventure-leaderboard-v1`), chargement défensif (forme
    invalide → progression par défaut, jamais d'exception), écriture silencieuse si le stockage
    est indisponible. Forme : `{ unlockedLevels, completedLevels, crystals, bossDefeated }`.
    Ignore volontairement `LEVEL_ORDER` (pas d'import de `LevelManager.js`) : "quel niveau
    débloquer ensuite" est fourni par l'appelant (`markLevelComplete(levelId, { nextLevelId,
    hasCrystalReward })`), pas décidé ici — évite un cycle d'imports et garde cette brique de
    stockage testable en isolation, même séparation que `LeaderboardStore` (ne connaît pas les
    modes de jeu) vs `main.js` (calcule quel id utiliser).
  - `src/modes/adventure/CampaignManager.js` : `recordLevelComplete(levelId, {gems, totalGems,
    time, hasCrystalReward})` délègue directement à `AdventureSave.markLevelComplete` (résout
    `nextLevelId` via `LevelManager.nextLevelId`) et retourne un résumé pour l'écran de fin.
    `campaignElapsedSeconds` (depuis `Date.now()` au premier niveau lancé) alimente le
    leaderboard Any% en option — voir plus bas. **Contrairement à `ChampionshipManager`,
    JAMAIS persisté lui-même** : la progression (verrouillage/cristaux) doit survivre à un
    rechargement de page (via `AdventureSave`), mais le chrono Any% de la traversée EN COURS,
    lui, non — perdu si la page recharge, comme le championnat karting.
  - `main.js` : `currentAdventureLevelId`/`currentCampaign` au niveau module (même rôle exact
    que `currentKartingTrackId`/`currentChampionship`) — `restartCurrentMode()` continue
    d'appeler `startAdventure()` sans argument et relance donc toujours le BON niveau, aucun
    changement nécessaire dans cette fonction. `startAdventure(levelId =
    currentAdventureLevelId, campaign = currentCampaign)` : mêmes défauts que
    `startKarting(trackId, championship)`. **Bug trouvé en donnant des paramètres par défaut à
    `startAdventure`** : `document.getElementById('btn-retry').addEventListener('click',
    startAdventure)` (préexistant, jamais un problème tant que `startAdventure` ne prenait
    aucun paramètre) passerait désormais l'`Event` du clic comme `levelId`
    (`addEventListener` fournit toujours l'event en 1er argument) — corrigé en `() =>
    startAdventure()`. **Règle pour toute future fonction `startXxx()` qui gagne des
    paramètres par défaut** : vérifier tous ses sites d'appel `addEventListener(..., fnName)`
    directs (référence de fonction nue) et les passer par une lambda, sous peine de casser
    silencieusement le défaut sur un simple clic.
  - **Carte de sélection** (`#screen-adventure-map`, `openAdventureMap()`/`renderAdventureMap()`
    dans `main.js`) : `btn-mode-adventure` ouvre désormais cette carte plutôt que de lancer
    `startAdventure()` directement (même changement que `btn-mode-karting` → sous-menu
    COURSE RAPIDE/CHAMPIONNAT). Une carte par niveau de `LEVEL_ORDER`, état lu depuis
    `AdventureSave.loadProgress()` à CHAQUE ouverture (jamais mis en cache) : ✓ terminé /
    cliquable / 🔒 verrouillé. Cliquer un niveau débloqué crée implicitement une
    `CampaignManager` si aucune n'est déjà active (`currentCampaign || (currentCampaign = new
    CampaignManager())`) — même logique que le clic CHAMPIONNAT en karting.
  - **Déverrouillage à DEUX règles différentes selon le niveau, assumé** (tension explicite
    du brief produit — progression séquentielle §1 vs déblocage par cristaux §9 — résolue en
    implémentant les deux) : Jungle→Égouts→Espace se débloquent en séquence sur simple
    complétion (`progress.unlockedLevels.includes(levelId)`) ; **Temple, lui, ne dépend PAS de
    `unlockedLevels`** mais de `progress.crystals.length >= 3` (`LEVELS.temple.
    requiresAllCrystals`) — un joueur qui a fini Espace sans les 3 cristaux voit Temple encore
    verrouillé, avec le compte exact affiché (`🔒 Nécessite les 3 cristaux (${n}/3)`). Vérifié
    visuellement (capture d'écran, pas seulement lu dans le code) avec une progression injectée
    à 1 cristal/3.
  - **Rejouabilité** : relancer un niveau déjà terminé depuis la carte fonctionne à l'identique
    (idempotent — `markLevelComplete` ne duplique/régresse rien) et soumet toujours un score au
    bon id de leaderboard (`adventure-${levelId}`, voir "Score et leaderboard arcade").

- **Personnage** (`src/game/Player.js`, `buildCharacterMesh()`) : silhouette bandicoot cartoon
  exagérée (grosse tête, corps court) plutôt que l'ancien humanoïde générique — crâne
  (icosahèdre subdivisé, pas un simple cube), museau + nez, grandes oreilles, sourcils
  (animables), touffe de poils dynamique (pas une "coiffure"), queue (chaîne de segments
  imbriqués, absente du brief initial mais ajoutée délibérément — signal de silhouette animale
  le plus fort et le moins cher), gilet vert d'explorateur, chaussures bicolores. Palette
  **originale**, délibérément différente de toute franchise existante (fourrure cuivrée + gilet
  vert plutôt que fourrure rousse + torse nu).
  - **Hiérarchie corrigée** : dans l'ancienne version, `leftHand`/`rightHand` et
    `leftShoe`/`rightShoe` étaient des FRÈRES de `leftArm`/`rightArm`/`leftLeg`/`rightLeg` (pas
    leurs enfants) — donc faire tourner un bras ne bougeait PAS la main. La reconstruction
    imbrique correctement main→bras et chaussure→jambe (positions exprimées dans l'espace LOCAL
    du parent) : un membre qui tourne entraîne désormais réellement tout ce qu'il porte.
  - Collision/gameplay totalement DÉCOUPLÉS du mesh (confirmé avant de reconstruire le
    personnage) : `PLAYER_RADIUS` (0.45) n'est en fait jamais lu ailleurs dans le code
    (mort/inutilisée), `Enemies.js` utilise son propre littéral `0.4`, `AdventureMode.js` son
    propre littéral `0.5` pour gemmes/checkpoints/zone de fin — trois rayons différents et
    indépendants de la géométrie visuelle. Reconstruire le personnage ne touche donc à AUCUNE
    mécanique de jeu (`update(dt, input, cameraYaw, platforms)` inchangé pour tout ce qui est
    position/vitesse/collision — seuls les `this.parts.*` lus pour l'animation ont changé).
- **Animations** : toujours procédurales par frame (rotation/position/scale des parts à la
  main), **aucun squelette/`AnimationMixer`** — cohérent avec le reste du projet (aucun mode n'en
  utilise, voir `.claude/skills/threejs/SKILL.md`).
  - **Attaque** : structure à 4 phases déjà en place (anticipation/frappe/extension/récupération)
    conservée telle quelle — amélioration (easing `easeOutQuad`/`easeOutBack` au lieu de lerps
    linéaires, queue qui se redresse, sourcils froncés) plutôt qu'une refonte. Le mécanisme reste
    une rotation de 360°+ du corps ENTIER (`mesh.rotation.y`), pas un membre isolé.
  - **Marche/course** : inclinaison avant du corps (`mesh.rotation.x`) proportionnelle à la
    vitesse RÉELLE (`horizSpeed / RUN_SPEED`), pas un angle fixe — synchronisée par construction
    avec `WALK_SPEED`/`RUN_SPEED`. Amplitude/fréquence de balancement des membres plus marquées
    en course qu'en marche.
  - **Saut vs Chute**, désormais distingués (avant : une seule pose aérienne pour les deux) : le
    signe de `velocity.y` pilote des poses différentes (bras levés en montée, écartés en chute).
  - **Land (nouveau)** : squash-and-stretch bref (`_landSquash`, `mesh.scale`) déclenché sur la
    transition `onGround: false→true` — même transition que celle déjà utilisée par
    `AdventureMode.js` pour son burst de poussière, aucun nouveau point de détection.
  - **Hit (nouveau) — résolu SANS changer le gameplay** : un contact ennemi tuait déjà
    instantanément (`AdventureMode._killPlayer`), sans état "touché mais vivant" — ajouter un
    vrai système de dégâts/invulnérabilité aurait changé cette règle. À la place : `Player.die
    (reason)` (remplace une écriture directe de `isDead = true`) mémorise la raison
    (`'enemy'`/`'fall'`) et joue un bref flinch (recul + secousse, `_flinchTimer`,
    `FLINCH_DURATION` = 0.18s) EN TOUT DÉBUT de la séquence de mort déjà existante, uniquement si
    `reason === 'enemy'` (jamais pour une chute dans le vide, qui n'a rien à "esquiver") — lit
    comme "touché → tombe" sans ajouter le moindre état de jeu, la règle "un contact = mort"
    reste strictement identique.
- **Niveau Jungle** (`src/game/Level.js`/`Vegetation.js`/`JungleTextures.js`) :
  - **Reskin du niveau EXISTANT, jamais un relayout** : les 19 `addPlatform` (positions/tailles/
    collisions) sont restées **strictement identiques** — seuls les matériaux/textures et le
    décor autour ont changé (plateformes pierre → pierre moussue de ruine, pont bois → planches,
    checkpoints (cônes) → totems de pierre moussue avec pierre-gemme émissive au sommet
    (`buildCheckpointTotem`, réutilise `addRuinPillar`), monument de fin → cœur de temple à 3
    colonnes). Garantit un gameplay strictement inchangé (checklist "Procédure de test" #4
    rejouable à l'identique) tout en couvrant visuellement une bonne partie de la demande
    "temples/ruines" sans le risque d'un relayout complet.
  - **`JungleTextures.js`** (voir "Conventions de code", 3e exception à la règle "aplats de
    couleur") : `barkTexture`/`mossyStoneTexture`/`plankTexture`, même patron que
    `RetroTextures.js` (base colorée directement, `color: 0xffffff` sur le matériau pour ne pas
    la multiplier deux fois). Un seul jeu de textures construit UNE fois en tête de
    `buildLevel()` et réutilisé par tous les éléments d'un même type (pas régénéré par instance).
  - **`Vegetation.js` étendu** (nouvelles fonctions : `scatterFerns`, `addPalmTree`,
    `addJungleTree`, `addLiana`, `addFallenLog`, `addRuinPillar` — voir le fichier) : même
    patron que l'existant (`InstancedMesh` pour le répété en masse, mesh individuel sinon), mais
    ces nouvelles fonctions acceptent un `material` déjà construit (pas une couleur brute) pour
    que les textures procédurales, coûteuses à regénérer, soient partagées entre tous les
    exemplaires d'un prop plutôt que reconstruites à chaque appel — contrairement aux fonctions
    préexistantes (`scatterGrass`/`scatterFlowers`/...), dont la signature à base de couleur
    reste inchangée car déjà utilisée par Karting/Super-héros (voir plus bas).
  - **Profondeur en 3 plans** : premier plan (herbe/fougères/fleurs, dispersion densifiée),
    plan moyen (plateformes/arbres/rochers/ruines, existant + nouvelles variantes), arrière-plan
    (`buildJungleBackdrop`, anneau de petites collines lointaines).
  - **Piège trouvé EN ÉCRIVANT ce fichier** (vérifié par capture d'écran en jeu, PAS par calcul
    seul — voir méthode Playwright déjà établie pour ce projet, `.claude/skills/testing/`) :
    un premier rayon d'arrière-plan (82) semblait largement au-delà de la demi-diagonale du
    niveau (~50 unités) mais s'est révélé insuffisant à l'écran — la marge utile n'est pas
    "rayon moins demi-diagonale > 0", il faut que cette marge dépasse confortablement `fogFar`
    lui-même. Corrigé sur deux leviers (rayon relevé à 115 ET collines individuellement bien
    plus petites, rayon 4-8 contre 9-17 — voir le commentaire de `buildJungleBackdrop` dans
    `Level.js` pour le détail chiffré) — même famille de piège que celui déjà documenté pour le
    karting (voir "Système de course (karting)"), mais qui ne s'est PAS révélé par le même calcul
    a priori, seulement par la vérification visuelle réelle. **Règle** : pour tout futur
    ajustement de rayon d'arrière-plan (quel que soit le mode), revalider par capture d'écran à
    plusieurs endroits du niveau, pas seulement par le calcul, même quand le calcul "semble"
    suffisant.
  - Éclairage/brouillard retenus vers une brume verte de jungle (`createSceneWithFog(0x9ecf8a,
    14, 54, { sunIntensity: 1.0 })` dans `AdventureMode.js`, contre `0x6ec6ff, 18, 55` à
    l'origine) — `fogFar` doit rester cohérent avec le rayon de `buildJungleBackdrop` (voir
    piège ci-dessus), ne pas le modifier sans revalider les deux ensemble.
- **Niveau Égouts** (`src/game/SewersLevel.js`/`SewersTextures.js`) : construit en entier cette
  passe, même méthode de vérification que la Jungle (Playwright temporaire, `--no-save`,
  vérification visuelle réelle des nouvelles mécaniques — pas seulement une relecture de code).
  - **Contrat de retour identique à `buildLevel()`** (`{platforms, collectibles, checkpoints,
    movingPlatforms, fallingPlatforms, enemySpawns, hazards, gates, crystal, startPosition,
    endZone, totalGems}`) — première fois que `hazards`/`gates` sont réellement peuplés (vides
    en Jungle). `TrackManager`-style : aucune logique propre à ce niveau ne fuit vers
    `AdventureMode.js`/`Level.js`, tout vit dans ce fichier + les deux contrats génériques
    ci-dessous.
  - **Palette** : `SewersTextures.js` (métal rouillé, boue toxique, grille — même patron
    `CanvasTexture`+`NearestFilter` que `JungleTextures.js`/`RetroTextures.js`) sur un thème
    sombre/industriel avec touches toxiques vert-fluo en `emissive`, pour rester "cartoon"
    plutôt que photoréaliste-glauque (voir `LEVELS.sewers.theme` dans `LevelManager.js`).
  - **`wall: true` — première utilisation réelle de ce champ dans les niveaux Aventure**
    (capacité dormante de `Collision.js`/`isWallBlocked`, jamais exploitée par la Jungle) :
    les tunnels des Égouts posent deux murs latéraux (`addPlatform(..., { wall: true })`) qui
    bloquent le déplacement horizontal sans bloquer la chute — premier vrai couloir muré du
    mode, vérifié à l'écran (corridor lisible, pas de traversée fantôme).
  - **Contrat générique `hazards`, ajouté à `updateLevelAnimations` (`Level.js`), valable pour
    TOUS les niveaux, pas seulement les Égouts** : un hazard expose optionnellement
    `isActive(elapsed)` (sinon toujours actif), `getPosition(elapsed)` (sinon sa position fixe
    `{x,y,z}`), `update(elapsed)` (effet visuel, ex. rotation) — lu génériquement par
    `AdventureMode.update()` (test `circleOverlap` + tolérance verticale `yTolerance`, mort
    immédiate au contact via `_killPlayer('hazard')`, message "Zone dangereuse !"), avec un
    signal de bulles de particules périodique **indépendant de la présence du joueur** (même
    raisonnement que les bulles du sol toxique FPS, voir "Vue et tir (FPS)" — un danger doit se
    voir de loin). Trois `kind` utilisés (valeur lue seulement pour le debug/lisibilité, le
    comportement vient des callbacks, pas d'un `switch` sur `kind`) :
    - `'rotating'` : obstacle en rotation continue autour d'un pivot (`getPosition` recalcule
      x/z sur un cercle, `update` fait tourner le mesh) — le joueur doit synchroniser son
      passage.
    - `'steam'` : jet temporisé, `isActive` fenêtré dans le temps, `windup(elapsed)` monte de 0
      à 1 juste avant la fenêtre active — réellement LU par `AdventureMode.js` depuis la passe
      de lisibilité (voir "Pièges connus" : ce hook existait déjà mais n'était jamais consulté).
    - `'toxic'` : zone au sol toujours active (fosse de précipice OU flaque sur une plateforme
      large — 2 usages du même `kind`, voir le commentaire dans `SewersLevel.js`).
  - **Contrat générique `gates`, même fichier/même fonction partagée** : un gate expose
    `triggerPosition`/`triggerRadius` (zone qui déclenche l'ouverture au contact), `gateEntry`
    (la plateforme-porte, retirée de la collision via `solid = false` puis animée en
    enfoncement), et des callbacks optionnels `onOpen()`/`onUpdate(dt)` — c'est CE canal, pas
    une connaissance de matériaux/noms spécifiques aux Égouts dans le code générique, qui
    permet à la vanne de changer de matériau (`valveOn`) et de tourner en continu une fois
    ouverte, sans que `Level.js` sache quoi que ce soit sur les vannes. **Erreur de conception
    faite puis corrigée pendant cette passe** : une première version écrivait une fonction
    d'animation dupliquée (`updateSewersLevelAnimations`) directement dans `SewersLevel.js` —
    cassait la garantie "`AdventureMode` appelle UNE seule fonction générique quel que soit le
    niveau" tenue depuis la Jungle. Corrigé avant tout test en déplaçant la logique
    hazards/gates dans la fonction partagée de `Level.js`, avec les callbacks `onOpen`/
    `onUpdate` ci-dessus comme seul point d'extension par niveau.
  - **Nouveaux ennemis, ZÉRO nouvelle classe de comportement** (même idée que `Kart.js`
    `variant: 'aggressive'/'balanced'/'steady'`) : `buildEnemyMesh(color, {spikes, emissive,
    variant})` (`Enemies.js`) gagne 2 silhouettes (`'rat'` bas/allongé + oreilles coniques +
    queue cylindrique, `'robot'` anguleux + casque + antenne), branchées via `spawn.variant`
    sur les classes `PatrolEnemy`/`ChaserEnemy` **existantes** — `spawn.variant` absent retombe
    sur `'vine'`/`'wisp'` (silhouette jungle historique inchangée, non-régression garantie par
    construction plutôt que par test).
  - **Tracé** (z croissant en profondeur, `z:0` au départ) : départ (métal + tuyaux + panneau)
    → tunnel muré → fosse toxique en précipice (`sludgePit`, plateformes à sauter, panneau
    d'avertissement AVANT le bord) → obstacle rotatif → vanne/porte → checkpoint 1 (près d'un
    jet de vapeur) → plateforme mobile/qui s'effondre (RÉUTILISE le système `movingPlatforms`/
    `fallingPlatforms` de `Level.js`, aucun nouveau système) → arène à 2 ennemis (rat + robot)
    + chemin secret (gemme rare) → flaque toxique sur plateforme large → checkpoint 2 →
    plateforme bonus verticale (gemme rare) + robot → zone de fin avec cristal. Mécaniques
    introduites progressivement (une nouveauté à la fois), pas toutes en même temps.
  - **Passe de lisibilité des hazards (correction, pas juste du polish visuel)** : demande
    utilisateur explicite après un premier retour terrain ("les dangers ne sont pas assez
    lisibles") — 4 corrections FONCTIONNELLES trouvées en auditant `AdventureMode.js`/
    `SewersLevel.js`, pas seulement des ajouts de décor :
    - **Couleur de particule identique pour tous les hazards, corrigée** : avant cette passe,
      `AdventureMode.js` émettait des bulles **vert toxique codées en dur** pour n'importe quel
      `kind` — un obstacle rotatif (mécanique, pas toxique) ou un jet de vapeur (blanc/gris)
      "glowaient" donc vert comme la boue, un vrai mensonge visuel plutôt qu'un simple manque de
      variété. `HAZARD_COLORS` (`AdventureMode.js`) mappe désormais `kind -> couleur` (`toxic`
      vert, `steam` blanc-bleuté, `rotating` rouge-orangé, `laser`/`electric` réservés à Espace).
    - **`windup()` défini mais jamais lu, corrigé** : le hook de télégraphie progressive
      (`isActive`/`windup` sur un hazard) existait déjà dans `SewersLevel.js` mais
      `AdventureMode.js` ne l'appelait nulle part — la "montée en intensité avant la fenêtre
      active" documentée n'était donc qu'un binaire actif/inactif en pratique. La boucle hazards
      lit maintenant `windup(elapsed)` pour faire varier fréquence/nombre/vitesse des particules
      en continu, pas seulement au moment où le danger devient réellement actif.
    - **Hitbox de l'obstacle rotatif plus large que le bras visible, corrigée** : le bras
      (`BoxGeometry` longueur 3.4, donc chaque extrémité à 1.7 du pivot) avait une zone létale
      suivie (`getPosition`, rayon 1.55 ± 0.5 → 1.05-2.05) qui débordait de 0.35u au-delà du bout
      visible du bras — un joueur pouvait être touché par une hitbox invisible. Resserré à
      1.3 ± 0.4 (0.9-1.7, exactement la portée du bras) + un anneau peint au sol
      (`RingGeometry`, rayon 0.9-1.7) qui matérialise la zone balayée même quand le bras n'y est
      pas au moment précis où on regarde, + 2 `PointLight` clignotantes aux extrémités.
    - **Source de la vapeur invisible, corrigée** : seuls un panneau + des particules
      signalaient le jet — aucun objet ("ceci va cracher de la vapeur") n'existait. Une buse
      (grille au sol + tuyau court) posée à la position exacte du hazard, avec sa PROPRE
      `PointLight` (quasi éteinte au repos, monte avec le windup, flash pendant la fenêtre
      active) rend la source identifiable même avant que les particules ne soient visibles.
    - **Fosse toxique totalement silencieuse, corrigée** : la grande fosse (`sludgePit`) tue déjà
      via la chute générique (`FALL_DEATH_Y`, largement sous son fond) mais n'émettait AUCUN
      signal — seul le panneau statique existait. Nouveau flag générique `hazard.visualOnly`
      (lu par `AdventureMode.js`) : le hazard émet son burst de particules périodique comme
      n'importe quel autre mais ne tue JAMAIS par overlap (le vrai mécanisme de mort reste la
      chute) — la fosse a maintenant son rappel de danger visible de loin, sans dupliquer la
      règle de mort. Boue toxique (fosse ET flaque, même matériau `MATS.sludgeFloor` partagé)
      pulse désormais aussi son `emissiveIntensity` (`hazard.update(elapsed)`) au lieu d'un aplat
      statique.
    - **Checkpoint 1 trop proche du hazard vapeur, corrigée (bug le plus sévère des deux
      passes de lisibilité, trouvé sur un retour utilisateur suivant)** : le marqueur
      (`position`, donc aussi le point de RESPAWN — `GameState.checkpointPosition` en est une
      copie directe) était à `(0,-43)`, à seulement ~1.3u du centre du hazard vapeur
      `(0.8,-44)` — un joueur qui mourait n'importe où après ce checkpoint respawnait donc à
      quelques dizièmes de mètre de la zone dangereuse, avec un risque réel de se faire
      retoucher avant d'avoir pu réagir (boucle "respawn → mort → respawn au même endroit").
      Reculé à `(0,-40.5)` (avant du même plateau, juste après la porte/vanne), ~3.6u du
      hazard — vérifié après coup EN JEU (pas seulement par calcul) : le checkpoint se
      déclenche désormais sans jamais afficher le message de mort par hazard juste après (voir
      "Procédure de test"). **Règle pour tout futur placement de checkpoint** : ne jamais
      positionner un point de respawn à portée (même de justesse) d'un hazard actif ou
      potentiellement actif au moment du respawn — le respawn doit toujours laisser un vrai
      temps de réaction, mesuré en mètres de marge réelle, pas juste "techniquement hors du
      rayon de collision".
  - **Vérifié visuellement** (Playwright temporaire) : thème sombre/industriel bien distinct de
    la Jungle, textures rouillée/grille lisibles (pas d'aplat), corridor muré traversable sans
    collision fantôme, panneau d'avertissement visible avant la fosse, message "Zone
    dangereuse !" au contact d'un hazard, personnage cohérent avec la Jungle, HUD cristal dans
    le bon état. Aucun bug réel trouvé dans le niveau lui-même pendant CETTE construction
    initiale — les seules morts observées en testant (script Playwright, timing de saut
    approximatif contre un vrai gap de ~4m) reproduisent le même faux-positif "script mal timé,
    pas un bug de niveau" déjà rencontré pendant la vérification Jungle (voir "Pièges connus").
    La passe de lisibilité SUIVANTE (ci-dessus), elle, a bien trouvé 4 vrais bugs fonctionnels
    (couleur de hazard codée en dur, `windup()` jamais lu, hitbox de l'obstacle rotatif trop
    grande, fosse toxique sans aucun signal) — deux audits différents, deux résultats différents,
    ne pas conclure "ce fichier est déjà propre" d'un seul passage.
- **Cristaux + indicateur HUD** : collectible dédié, séparé des gemmes (`GameState.hasCrystal`,
  jamais compté dans `gems`/`totalGems`) — `makeCrystal(scene, x, y, z, color)` (exporté par
  `Level.js`, réutilisé tel quel par `SewersLevel.js`) : octaèdre subdivisé, `PointLight`
  dédiée, `emissiveIntensity` marquée, léger effet de particules à la récupération
  (`circleOverlap`, tolérance verticale, même patron que gemmes/checkpoints). `HUD.js` affiche
  `🔷 CRISTAL` (icône différente de `💎` déjà pris par le compteur de gemmes, pour éviter toute
  ambiguïté à l'écran) en deux classes CSS (`hud-crystal-off` grisé / `hud-crystal-on`
  émissif) — un cristal ramassé alimente `CampaignManager.recordLevelComplete(...,
  {hasCrystalReward: true})` à la fin du niveau, PAS au moment du ramassage (cohérent avec
  "cristal = résultat du niveau", comme le nombre de gemmes).
  - **Placement : repositionné au MILIEU de chaque niveau (Jungle/Égouts/Espace), suite à un
    retour utilisateur explicite** — les 3 cristaux étaient initialement posés sur/juste avant
    la zone de fin de leur niveau (un choix de commodité de la passe initiale, pas un design
    voulu) : un joueur pouvait terminer un niveau sans avoir eu l'impression de l'avoir
    "cherché", et le cristal, nécessaire pour débloquer le Temple, se lisait comme un simple
    bonus de fin plutôt qu'un vrai objectif de niveau. Chaque niveau gagne désormais un petit
    détour dédié (2 plateformes AJOUTÉES, jamais un déplacement des plateformes existantes —
    voir CLAUDE.md, "ne pas dégrader ce qui fonctionne déjà") : Jungle ~z=-53 (juste après la
    plateforme mobile), Égouts ~z=-61 (idem), Espace ~z=-38 (juste après le checkpoint 1) —
    dans les trois cas un détour COURT (2 sauts faciles, 0.65-1.5m d'écart, largement sous les
    écarts déjà exigés ailleurs dans ces mêmes niveaux), visible dès l'arrivée sur la
    plateforme d'où il part, JAMAIS un chemin "secret" (contrairement au passage caché qui
    garde sa gemme rare cachée dans les Égouts/la Jungle — un cristal doit être vu et
    compris par un joueur normal, pas découvert par hasard). Retour vers le chemin principal
    par le même trajet (backtrack), pas de mécanique de retour dédiée.
  - **Vérifié par simulation physique headless RÉELLE, pas seulement par calcul de distance**
    (voir "Vérification de traversabilité" du niveau Espace plus haut pour l'audit géométrique
    complémentaire) : un script jetable pilote un VRAI `Player`/`ThirdPersonCamera` (les mêmes
    classes que le jeu, aucun raccourci de test) vers le détour via un suivi de points de
    passage — calcule chaque frame le `moveX`/`moveY` camera-relatif qui dirige vers le
    waypoint courant en espace MONDE (voir le commentaire du script pour la formule), saute
    seulement quand `findGroundY` détecte que le sol disparaît devant (pas un saut aveugle
    périodique — un saut à pleine puissance déclenché n'importe où survole/loupe
    systématiquement les petites plateformes de connexion de ces niveaux). Les 3 détours
    (Jungle/Égouts/Espace) collectent bien leur cristal puis reviennent au chemin principal,
    sans jamais tomber. **Piège rencontré en écrivant CE script de diagnostic (pas un bug du
    jeu)** : ne pas appeler `updateLevelAnimations()` à chaque frame simulée gèle les
    plateformes mobiles à leur position de départ — le script "voyait" alors un sol qui ne
    bougeait jamais, menant à une chute qui n'aurait pas eu lieu en jeu réel ; et faire avancer
    le point de passage suivant dès qu'il est proche en XZ, MÊME en l'air, redirige le joueur
    latéralement en pleine trajectoire de saut (un joueur réel ne "décide" sa direction
    suivante qu'une fois les pieds au sol) — corrigé en n'avançant le waypoint que si
    `player.onGround`. **Règle pour tout futur script de ce genre** : reproduire fidèlement
    CES DEUX comportements (animation du niveau appelée à chaque frame, décision de direction
    seulement au sol), sous peine de faux échecs qui ressemblent à un bug de niveau alors que
    le script lui-même est en cause — même famille de piège que les scripts Playwright à
    touches figées déjà documentés (voir "Pièges connus"), en pire : ici le symptôme (chute)
    est identique à un vrai bug de level design, donc plus trompeur.
- **Leaderboard par niveau** : id `adventure-${levelId}` (`adventure-jungle`/`adventure-sewers`/
  `adventure-space`/`adventure-temple`), calculé par `main.js` comme `karting-${trackId}` — pas
  une table statique `APP_STATE_TO_GAME_ID` comme les modes à un seul id (voir "Score et
  leaderboard arcade"). `adventure-any` (Any%, optionnel dans la demande d'origine) : soumis
  uniquement quand `CampaignManager.isComplete` devient vrai, score dérivé du chrono cumulé de
  campagne (`computeAdventureAnyScore`, même formule simple `100000/(temps+1)` que les autres
  scores calculés côté `main.js`). Migration silencieuse identique au précédent karting :
  l'ancien id plat `'adventure'` reste orphelin en `localStorage`, plus jamais lu/écrit.
- **Lucioles ambiantes** (`src/game/AmbientMotes.js`) : système **séparé** de
  `Particles.js`/`ParticleSystem` — celui-ci est pensé pour des bursts (spawn/despawn avec durée
  de vie), alors qu'ici il faut un nombre FIXE d'instances qui dérivent en continu tant que le
  mode tourne (un seul `InstancedMesh` mis à jour en place, jamais recréé). Placé en petits
  groupes autour d'un sous-ensemble de `grassSpots` (voir `level.moteSpots`, retourné par
  `buildLevel`) plutôt qu'uniformément sur tout le niveau. Son propre `update(dt)`/`dispose()`,
  câblés dans `AdventureMode.update()`/`dispose()` à côté de `this.particles` — comme
  `ParticleSystem`/`PowerUpSystem`, `dispose()` doit disposer ses propres geometry/material
  puisqu'il détache lui-même son mesh de la scène (voir "Points importants Three.js").
  Spécifique à la Jungle : `SewersLevel.js` retourne `moteSpots: []` (tableau vide, pas absent)
  — `new AmbientMotes(scene, [])` construit sans effet plutôt que de planter, donc AUCUNE garde
  `if (levelId === 'jungle')` n'est nécessaire dans `AdventureMode.js` pour ce système ; un
  niveau futur qui veut des lucioles n'a qu'à peupler son propre `moteSpots`.
- **Ennemis** (`src/game/Enemies.js`) : passe visuelle LÉGÈRE dans la Jungle (dernière priorité
  de ce chantier, comme demandé) — corps icosahédrique low-poly conservé, patrouilleur habillé
  de quelques pointes ("gousse épineuse de vigne", `buildEnemyMesh(..., { spikes: true })`),
  poursuiveur rendu émissif ("esprit/wisp de jungle", `{ emissive: ... }`). Comportement
  (patrol/chase) strictement inchangé — voir "Niveau Égouts" plus haut pour les 2 silhouettes
  ajoutées ensuite (`'rat'`/`'robot'`) sur ces mêmes classes de comportement.
- **Hors périmètre de la refonte Jungle** (décision assumée à l'époque) : relayout complet du
  niveau (le reskin en place couvre déjà "temples/ruines" visuellement sans ce risque) et
  ambiance sonore jungle (oiseaux/insectes/eau en WebAudio) — faisable avec `AudioManager.js`
  existant si demandé plus tard.
- **Niveau Espace** (`src/game/SpaceLevel.js`) : construit en entier dans une passe de
  correction ultérieure (le niveau initial — 3 plateformes en ligne droite — se terminait en
  ~2 secondes, retour utilisateur explicite : "beaucoup trop court"). Reconstruit en 7 zones
  avec une vraie progression ENTRÉE → APPRENTISSAGE → COMBINAISON → DIFFICULTÉ → SORTIE (même
  philosophie que le Tracé des Égouts, une nouveauté à la fois) plutôt qu'un simple
  rallongement de la distance (explicitement évité — voir "Règle" plus bas) :
  1. **Entrée de la station** : premiers sauts simples, décor de coursive (panneaux latéraux).
  2. **Plateformes et obstacles** : 1re plateforme mobile, 1er ennemi (`'drone'`, patrouille),
     1re plateforme qui s'effondre, checkpoint 1.
  3. **Lasers/dangers** : 2 hazards `kind: 'laser'` dans un couloir muré (garantit que le joueur
     passe bien par le point médian du faisceau, voir `addLaser` dans `SpaceLevel.js`), chemin
     secret (gemme rare), 1 ennemi `'sentinel'` (poursuiveur).
  4. **Section verticale, gravité réduite** : voir `gravityZones` ci-dessous — 4 plateformes en
     spirale ascendante (12u de dénivelé), checkpoint 2 au sommet.
  5. **Zone technique** : redescend, console/interrupteur (réutilise le contrat `gates` des
     Égouts, re-skinné en pupitre sci-fi plutôt qu'une vanne), 1 hazard `kind: 'electric'`
     (patch au sol, toujours actif — pas de fenêtre temporisée contrairement au laser/à la
     vapeur), 1 drone gardant l'accès.
  6. **Section finale** : combine ce qui a été enseigné séparément (2 lasers + plateforme
     mobile + sentinelle), checkpoint 3.
  7. **Sortie** : plateforme de fin, cristal.
  - **`gravityZones` (nouveau contrat générique, valable pour TOUS les niveaux, `[]` sur les 3
    autres)** : `{x, z, radius, scale}`, test XZ circulaire (même patron que hazards/
    checkpoints), lu par `AdventureMode.update()` — la première zone dont le joueur est dans le
    rayon fixe `gravityScale` (1 par défaut, une seule zone active à la fois, pas de cumul).
    `Player.update(dt, input, cameraYaw, platforms, gravityScale = 1)` gagne un 5e paramètre
    optionnel qui multiplie **`GRAVITY` seul, jamais `JUMP_FORCE`** — un saut sous gravité
    réduite monte donc plus haut ET dure plus longtemps avec la MÊME impulsion de départ (vrai
    en physique réelle aussi), sans toucher la sensation de saut des 3 autres niveaux (défaut 1
    partout ailleurs, zéro changement de comportement). Zone matérialisée visuellement
    (cylindre translucide + halo lumineux, `addGravityZoneVisual`) — jamais une mécanique
    invisible. Vérifiée par audit géométrique headless (voir plus bas) : à `scale: 0.42`, la
    section verticale a un dénivelé/écart largement au-delà de ce qu'une gravité normale
    permettrait, prouvant que la zone est réellement NÉCESSAIRE au level design, pas cosmétique.
  - **Hazards `'laser'`/`'electric'`** : mêmes contrats génériques `isActive`/`getPosition`/
    `windup`/`update` que les Égouts (voir plus haut) — `kind` reste une étiquette de
    couleur/debug pour `HAZARD_COLORS`, AUCUNE logique dédiée dans le code générique. Le laser a
    des émetteurs fixes TOUJOURS visibles aux deux bouts (source jamais invisible, même principe
    que la buse de vapeur des Égouts) et un faisceau qui s'épaissit/s'illumine avec le windup
    puis la fenêtre active. Le patch électrique a un crépitement de lumière irrégulier
    (`Math.random() < 0.15`) plutôt qu'un pulse lisse, pour une lecture "électrique" instinctive.
  - **Ennemis `'drone'`/`'sentinel'`** (`Enemies.js`, même patron ZÉRO nouvelle classe de
    comportement que `'rat'`/`'robot'`) : `'drone'` = sphère aplatie + anneau incliné + 3
    propulseurs (silhouette clairement aérienne), `'sentinel'` = corps conique haut + un seul
    œil central proéminent (silhouette "gardien", pas une paire d'yeux comme les autres
    variantes) — branchés sur `PatrolEnemy`/`ChaserEnemy` existantes via `spawn.variant`.
  - **Vérification de traversabilité — audit géométrique headless plutôt qu'un script
    Playwright de plus** : un script jetable (voir CLAUDE.md, méthode déjà établie) important
    directement `buildSpaceLevel()` (scène factice, juste `.add()` no-op) a calculé, pour
    CHAQUE plateforme, la distance XZ bord-à-bord et le dénivelé vers chaque autre plateforme,
    et vérifié qu'il existe un voisin "à portée de saut" compte tenu de l'enveloppe réelle
    (`JUMP_FORCE`/`GRAVITY`/`RUN_SPEED` de `Player.js`, réduite dans les `gravityZones`) —
    32 plateformes solides, 0 isolée. Les échecs de traversée observés en testant au clavier
    scripté (Playwright, sauts mal timés) sont donc bien le même faux-positif "script mal timé,
    pas un bug de niveau" déjà rencontré pour la Jungle/les Égouts — mais cette fois confirmé
    par un calcul exhaustif plutôt que par une nouvelle tentative de script mieux timé, plus
    fiable pour un niveau à embranchements/dénivelés multiples qu'un simple couloir.
  - **Règle explicitement respectée (demande utilisateur)** : "ne pas rallonger artificiellement
    avec un long couloir, des zones vides, des plateformes répétées" — chaque mètre de
    profondeur (z: 0 à -122, plus 12u de dénivelé vertical) porte au moins un élément de
    gameplay (saut, plateforme mobile/qui tombe, hazard, ennemi, embranchement secret), jamais
    un couloir de remplissage.

- **Niveau Temple final + Boss** (`src/game/TempleLevel.js`/`src/game/AdventureBoss.js`) :
  construits dans la même passe de correction que l'Espace, suite à un bug de progression
  signalé ("j'ai les 3 cristaux mais aucun accès au niveau/boss final") — le déverrouillage sur
  la carte fonctionnait déjà correctement (`progress.crystals.length >= 3`, vérifié en
  injectant une progression à 3/3 : le Temple passe bien de 🔒 à "Disponible"), le VRAI bug
  était ailleurs : le stub d'alors avait une `endZone` (rayon 4) à ~0.7u du point de spawn — un
  joueur qui cliquait Temple bascule en écran de victoire en **moins d'une frame**, sans avoir
  rien vu ni combattu (confirmé par script Playwright : `screen-victory` actif dès le clic,
  aucun autre écran entre les deux). "Aucun accès au boss" décrivait donc un accès qui EXISTAIT
  mais menait instantanément à une fin vide plutôt qu'à un vrai niveau.
  - **Corrigé à la racine, pas par un simple déplacement de la zone de fin** : un niveau qui
    possède `level.boss` n'a désormais **plus de `endZone` franchissable du tout** —
    `AdventureMode.update()` bascule sur un branchement dédié (`if (this.level.boss) {...} else
    { <ancien test endZone> }`) qui ne déclenche JAMAIS la victoire par position, uniquement par
    la MORT du boss (avec un court délai, `BOSS_VICTORY_DELAY` = 1400ms, pour laisser voir/
    entendre l'explosion — même patron que le boss du FPS, voir "Vue et tir (FPS)"). `endZone`
    reste dans le contrat de retour de `TempleLevel.js` (position/rayon nominaux, jamais lus en
    pratique) uniquement pour respecter la forme commune à tous les niveaux.
  - **`AdventureBoss.js`, adapté de `src/modes/fps/Boss.js`** (FSM volontairement SIMPLE — même
    choix de projet assumé, "un boss fiable plutôt qu'une machine à états complexe et fragile")
    mais pour un combat 3e personne : hit-detection par `circleOverlap`/`player.attackHitbox`
    (réutilise EXACTEMENT le système déjà utilisé contre les ennemis normaux, voir Enemies.js —
    pas de raycast, le FPS n'a pas de caméra 1re personne ici). FSM : `dormant → intro → chase ↔
    attack(slam) / charge(phase≥2) → staggered(phase≥2) → dead`. `phase` dérivée du `%` de vie
    restant (`get phase()`, pas un état dupliqué, même règle que le boss FPS).
  - **Silhouette originale, pas une copie** (voir ASSETS.md) : un golem de pierre ancienne avec
    un **cœur-cristal** comme point faible visuel — écho DÉLIBÉRÉ du motif des cristaux
    collectés dans les 3 premiers niveaux ("briser son cœur de cristal" fait sens narrativement
    dans CETTE campagne précise, pas un trope générique repris tel quel). Nom `GARDIEN DE
    PIERRE` (distinct du `LE GARDIEN` du FPS, même s'ils partagent la même famille conceptuelle
    "gardien final").
  - **Fenêtre de vulnérabilité téléographiée en phase finale** (prévue dès la passe précédente,
    voir CLAUDE.md) : après CHAQUE charge (touchée, bloquée par un mur, ou expirée), le boss
    entre en `staggered` (1.4s, phase≥2 uniquement) — immobile, cœur-cristal très lumineux
    (pulse rapide), dégâts du joueur DOUBLÉS pendant cette fenêtre (`takeDamage` teste
    `this.state === State.STAGGERED`). Récompense le joueur d'avoir survécu/esquivé la charge,
    pas seulement de l'avoir "bloquée" par hasard.
  - **Dangereux pour le joueur UNIQUEMENT pendant une fenêtre d'attaque active**
    (`checkPlayerHit`, testé sur `_attackActive`) — contrairement à un ennemi normal
    (`Enemies.js`, dangereux au moindre contact). Un boss est censé durer plusieurs échanges ;
    le rendre létal au simple contact (en le poursuivant/l'esquivant) aurait été injustement
    punitif pour un combat pensé pour durer, pas pour une esquive parfaite obligatoire.
  - **Déclenchement** : `level.bossTrigger` ({x,z,radius}) — le boss dort au fond de l'arène
    jusqu'à ce que le joueur le franchisse (`boss.activate()` + `audio.bossRoar()` + message
    HUD), même patron que `bossTriggerZ` du FPS — pas de combat "dans le dos" du joueur pendant
    qu'il traverse l'approche.
  - **Détection de la mort AU POINT EXACT où le dégât est appliqué**, pas par une comparaison
    avant/après ailleurs dans `update()` — même piège déjà documenté pour le boss du FPS (voir
    "Pièges connus") appliqué préventivement ici dès la première version, pas retrouvé après
    coup : le bloc "joueur touche le boss" (`AdventureMode.update()`) teste `!boss.alive`
    IMMÉDIATEMENT après `boss.takeDamage(1)`, dans le MÊME bloc qui vient d'infliger le dégât.
  - **Barre de vie HUD** (`#adventure-boss-bar`, même patron DOM/CSS que `#fps-boss-bar`, voir
    "Vue et tir (FPS)") : `GameState.boss` (`{name, health, maxHealth}` ou `null`), mis à jour
    directement par `AdventureMode.js` chaque frame pendant que le combat est actif — même
    patron que `hasCrystal` (pas de méthode dédiée). `null` tant qu'il est dormant ou déjà
    vaincu (barre masquée).
  - **Piège trouvé et corrigé PENDANT cette construction, avant tout playtest** (pas après coup)
    : `AdventureBoss` n'a AUCUNE physique de sol (contrairement à `Player.js`, qui corrige sa
    position Y par gravité) — sa position Y reste exactement celle donnée au spawn tant qu'il ne
    saute pas. Un premier essai l'avait spawné à `y: 0` alors que le sol de l'arène (`addPlatform
    (..., y: 0, h: 1, ...)`) a son sommet réel à `y: 1` (`Box.maxY = y + h`, voir
    `Collision.js`) — le boss se serait retrouvé avec les pieds sous le sol visible. Corrigé
    avant le premier lancement (`y: 1`, commentaire dédié dans `TempleLevel.js` pour éviter la
    même erreur sur un futur spawn).
  - **Déséquilibre trouvé PAR SIMULATION en jeu réelle, corrigé en 2 leviers** : un premier
    combat scripté (Playwright, approche continue + spam d'attaque, sans esquive) s'est terminé
    en GAME OVER après seulement ~8s malgré 2 coups portés au boss — le vrai problème n'était
    pas un bug mais un DÉSÉQUILIBRE : la règle "un contact = mort" (héritée du reste du jeu,
    volontairement conservée pour rester cohérente) donne 3 vies pour un combat qui exige ~9
    coups réussis pendant que le boss attaque en quasi-continu si le joueur ne recule jamais.
    Corrigé sans introduire de 2e système de dégâts (qui aurait cassé la cohérence "un contact =
    mort" partout ailleurs) :
    1. `SLAM_COOLDOWN` (1.5s, nouveau) : avant cette passe, le boss pouvait ré-enchaîner un slam
       quasi immédiatement si le joueur restait à portée sans reculer pendant la récupération
       (0.4s) — ajoute une vraie fenêtre de riposte après CHAQUE slam, condition du "on meurt
       d'une erreur, pas d'une impossibilité à réagir" (demande explicite du brief).
    2. `SLAM_WINDUP` relevé (0.6s → 0.8s) : plus de temps de réaction visuelle avant l'impact.
    3. `GameState.reset(startPosition, totalGems, startingLives = 3)` gagne un 3e paramètre
       optionnel — `TempleLevel.js` retourne `startingLives: 5` (les 3 autres niveaux restent à
       3, valeur par défaut). Un combat SOUTENU mérite un budget de vies plus généreux qu'un
       ennemi normal évitable en un instant, sur la MÊME règle de mort — pas une exception à la
       règle, un budget différent pour un design différent.
    Revérifié après ces 3 changements : le MÊME script (toujours sans esquive) gagne désormais
    le combat (santé du boss 100% → 88,9% → 55,6% → 11,1% → mort, écran "ADVENTURE COMPLETE !"),
    confirmant qu'un joueur qui recule ne serait-ce que partiellement pendant les fenêtres de
    windup aurait une marge confortable. **Règle pour tout futur ajustement de boss** : un
    combat scripté SANS esquive qui perd est un signal de déséquilibre réel à corriger, pas un
    faux-positif à ignorer comme un simple saut mal timé — contrairement à un gap de plateforme
    (où la solution attendue est un timing précis), un combat est censé rester gagnable même
    par un joueur qui ne joue pas parfaitement.
  - **Arène** : sol 22×24, 4 piliers de ruine aux coins (`addRuinPillar`, réutilisé tel quel) +
    2 piliers brisés supplémentaires, torches murales (`addTorch`, flamme + `PointLight`),
    anneau de colonnes lointaines en arrière-plan (décor pur, aucun coût de collision) pour
    suggérer un temple bien plus vaste que la seule arène jouable — répond à la demande "décor/
    arrière-plan spectaculaire". Checkpoint avant le déclencheur du boss (le joueur ne repart
    jamais du tout début de l'approche après une mort en combat).
  - **Écran "ADVENTURE COMPLETE !"** : déjà câblé (titre dynamique via `summary.nextLevelId ===
    null`, voir "Score et leaderboard arcade") — déclenché par la mort du boss comme n'importe
    quelle autre victoire de niveau, `AdventureSave.markBossDefeated()` + score `adventure-any`
    soumis au même moment (aucun changement nécessaire côté `main.js` pour ce chemin, seul
    `_endGame(true)` étant désormais appelé par le boss plutôt que par `endZone`). Nouveau :
    `main.js` détecte la transition EXACTE "2 → 3 cristaux" (capturée AVANT
    `campaign.recordLevelComplete`, qui persiste immédiatement) pour afficher "🔓 TOUS LES
    CRISTAUX RÉUNIS : LE TEMPLE FINAL EST OUVERT !" sur l'écran de victoire du niveau qui vient
    de donner le 3e cristal — une seule fois, jamais réaffiché en rejouant un niveau déjà
    terminé (sans quoi `summary.allCrystals` resterait vrai pour toujours après coup).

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

## Mode Rythme

Jeu de rythme arcade PS1/néon à 4 lanes (esprit arcade fin 90s/2000, pas une copie d'un jeu
particulier — géométrie et identité (chansons, décor) 100% originales, voir ASSETS.md). Priorité
produit explicite, respectée dans l'implémentation : **la synchronisation audio passe avant
tout le reste** — mieux vaut un jeu visuellement simple mais parfaitement calé qu'un jeu
spectaculaire mal synchronisé.

- **Contrôles : 4 actions dédiées, pas une réinterprétation des touches de déplacement.**
  `rhythmLane1-4` dans `ACTIONS`/`KeyBindings.js` (voir "Contrôles multi-modes" plus haut),
  `code` identique dans les deux presets — `KeyA`/`KeyS`/`KeyD`/`KeyF`. Sur un clavier AZERTY,
  la touche affichant "Q" est physiquement `code:'KeyA'` (même règle que `moveLeft`, voir
  `KeyBindings.js` en-tête de fichier) : ce mapping donne donc exactement **Q/S/D/F en AZERTY**
  (demande explicite) et, sans effort supplémentaire, **A/S/D/F en QWERTY** (le schéma "maison"
  standard des jeux de rythme sur ce layout). `code:'KeyA'` est aussi celui de `moveLeft` — un
  chevauchement de touche physique sans conséquence pratique puisque les deux actions ne sont
  jamais lues par le même mode en même temps (voir le commentaire dans `KeyBindings.js`).
  Rebindables comme n'importe quelle action existante depuis OPTIONS → CONTRÔLES — satisfait
  "architecture pour changer les touches plus tard" sans rien construire de spécial.
- **Timing : jamais `input.isDown()`/`consume()` pour juger une note.** Le sondage par frame de
  `InputManager` (jusqu'à ~16ms de gigue à 60 FPS, une fraction non négligeable de la fenêtre
  PERFECT de ±50ms) ne suffit pas à la précision recherchée. `RhythmInput.js` pose ses **propres**
  listeners `keydown`/`pointerdown` (actifs seulement pendant la durée de vie du mode, retirés
  dans `dispose()` — même cycle de vie que les listeners `window` de `ThirdPersonCamera`),
  résout `code`/lane via `keyBindings.bindings` (donc respecte tout rebinding), et lit
  `clock.getSongTime()` **de façon synchrone à l'intérieur même du gestionnaire d'évènement**
  (pas au prochain frame de rendu) — c'est ce qui donne la précision, pas un timestamp
  `event.timeStamp` relu après coup (voir piège ci-dessous). Ce n'est PAS un deuxième système de
  contrôle : `KeyBindingsStore` reste l'unique source de vérité "touche physique -> action", ce
  qui change est seulement QUAND l'horodatage est capturé.
- **Horloge audio, jamais de timer.** `RhythmClock.js` joue l'audio d'une chanson via un
  `AudioBufferSourceNode` démarré à un instant précis du `AudioContext` **partagé** (le même
  que la musique/les SFX du reste du jeu, voir `AudioManager.getContext()` — un seul
  `AudioContext` pour toute la page, inchangé) et expose `getSongTime()` = `ctx.currentTime -
  startedAt + audioOffset`, jamais dérivé de `dt`/du framerate. `RhythmEngine.update()` (appelé
  une fois par frame par `RhythmMode.update()`) ne fait QUE comparer cette horloge au temps de
  chaque note du chart — vérifié par simulation headless avec un nombre de frames et un
  espacement volontairement irréguliers, prouvant que le résultat ne dépend jamais du nombre
  d'appels à `update()` (voir `scripts/verify-rhythm.mjs`, partie E, et "Procédure de test").
  Pas de `pause()`/`resume()` dédiés dans `RhythmClock` : la pause du jeu (voir section "Pause")
  suspend déjà l'AudioContext PARTAGÉ via `audio.pauseMusic()` (appelé génériquement pour tout
  mode actif), ce qui gèle déjà `ctx.currentTime` — et `RhythmMode.update()` n'est de toute
  façon plus appelé pendant la pause. Ajouter une pause locale dupliquerait cette garantie sans
  rien changer.
- **Jugement** (`RhythmEngine.js`) : PERFECT ±50ms, GREAT ±100ms, GOOD ±160ms (bornes incluses),
  au-delà = ignoré (pas de pénalité pour un appui isolé mal placé — seule l'expiration d'une
  note SANS aucune frappe dans sa fenêtre GOOD déclenche un MISS automatique). Une MISS entame
  la vie (8 points sur 100, rien d'autre n'en régénère) ; à 0, `failed` devient vrai et
  `RhythmEngine.update()` s'arrête net (y compris au milieu d'un même appel si un gros saut
  d'horloge fait expirer plusieurs notes d'un coup — voir "Pièges connus" pour pourquoi ce n'est
  pas automatique par construction). Fin de chanson : soit toutes les notes sont jugées, soit
  l'audio a dépassé sa durée depuis largement plus que la fenêtre GOOD (filet de sécurité pour
  un chart mal formé, voir `ChartManager.js`).
- **Score/combo** (`ScoreManager.js`) : PERFECT=1000/GREAT=700/GOOD=300/MISS=0, petit bonus de
  combo plafonné (+10%/palier de 10 combo, max +50% — récompense les séries sans faire exploser
  le score, formules volontairement simples comme le reste du projet, voir "Score et leaderboard
  arcade"). Précision affichée = moyenne pondérée (PERFECT=100%, GREAT=70%, GOOD=30%, MISS=0%),
  pas un simple ratio notes-touchées/total. Rang S/A/B/C/D dérivé de la précision (S exige aussi
  zéro MISS).
- **Chart = données pures, système générique** (même philosophie que `TrackManager`/`Circuit.js`
  pour le karting) : un chart est un tableau JSON `{time (s), lane (0-3)}[]`, chargé et validé
  défensivement par `ChartManager.js` (entrée malformée écartée, jamais d'exception — même
  esprit que `normalizeList` dans `leaderboardSchema.js`). `shared/rhythmSongs.js` (ESM pur,
  aucune dépendance DOM/Three.js — même contrat que `shared/cityGenerator.js`) déclare `SONGS`
  (id/title/artist/bpm/audioOffset/difficulties/chemin audio) ; `SongManager.js` résout une
  chanson+difficulté vers l'URL de son chart (`public/charts/<id>/<difficulté>.json`).
  **`RhythmEngine.js` ne connaît jamais `SONGS`** : ajouter une chanson (mp3 + charts +
  entrée `SONGS`, voir `docs/rhythm.md`) ne touche jamais un fichier moteur.
- **3 morceaux intégrés, audio synthétisé** (`ProceduralTrack.js`) : le jeu doit rester jouable
  sans qu'aucun mp3 n'existe encore (règle dure du projet, voir "Règles concernant les assets").
  `buildLeadEvents(song)` (pure, sans API Web Audio — exécutable sous Node comme dans le
  navigateur) est la **seule source de vérité** des instants où le "lead" joue une note, utilisée
  à la fois pour synthétiser l'audio (`renderTrackBuffer`, `OfflineAudioContext`, navigateur
  uniquement) ET pour dériver les 3 charts (`generateChart`, easy ⊆ normal ⊆ hard par palier de
  densité croissant) — une note de chart désigne donc TOUJOURS un instant réellement audible,
  par construction. Les 9 fichiers JSON committés dans `public/charts/` sont **générés** (pas
  écrits/calés à l'oreille) par `scripts/generate-rhythm-charts.mjs`, à relancer si la grille de
  `ProceduralTrack.js` change. Le pipeline mp3 (`RhythmClock._decodeFile`, `fetch` +
  `decodeAudioData`) est testé avec exactement le même code aval (`RhythmEngine`, `NoteManager`)
  — `RhythmClock`/`RhythmEngine` ne font jamais la différence entre un `AudioBuffer` synthétisé
  et un `AudioBuffer` décodé d'un vrai fichier.
- **Calibration** (`RhythmSettings.js`, écran RHYTHM SELECT) : AUDIO OFFSET (décale l'horloge de
  lecture, compense une latence audio perçue) et INPUT OFFSET (décale l'horodatage de chaque
  frappe, compense un biais de réaction du joueur) — deux réglages globaux en millisecondes,
  persistés en `localStorage`, qui s'ajoutent par-dessus le `audioOffset` PAR CHANSON de
  `shared/rhythmSongs.js` (celui-ci corrige le fichier une fois pour toutes, la calibration
  corrige la perception du joueur à chaque partie — voir `docs/rhythm.md`).
- **Visuels** (`RhythmMode.js`/`NoteManager.js`) : scène "tunnel néon" dédiée (piste sombre,
  rails de lane, ligne de jugement, arches d'arrière-plan qui reculent dans le brouillard),
  aplats de couleur + `emissive` (pas de texture, voir "Conventions de code"). Notes = une
  `THREE.InstancedMesh` par lane (un slot d'instance par note du chart, jamais recréée — voir
  "Conventions de code", éléments répétés = `InstancedMesh`), positionnées sur l'axe Z selon
  `note.time - songTime` (approchent depuis le fond de la piste vers la ligne de jugement à
  Z=0 — pas une chute verticale 2D, cohérent avec une vraie scène 3D). Caméra **scriptée**, PAS
  pilotée par le joueur (pas de `ThirdPersonCamera`, repositionnement direct de la caméra Three.js
  partagée chaque frame) : léger balancement/pulse de FOV au rythme du morceau, borné strictement
  pour ne jamais gêner la lecture des notes (priorité produit explicite — voir aussi "Vue et tir
  (FPS)" pour la même hiérarchie lisibilité > spectacle). `dispose()` restaure le FOV par défaut
  (même piège documenté pour karting/super-héros, voir "Points importants Three.js").
- **Navigation/écrans** (`main.js`) : bouton `RHYTHM` (menu principal) → `screen-rhythm-select`
  (une carte par chanson, 3 boutons de difficulté chacune, meilleur score affiché — voir
  `RhythmSongSelect.js`) → cliquer une difficulté lance `startRhythm(songId, difficulty)`
  directement (pas d'écran intermédiaire de plus, contrairement au karting qui a une étape
  "sélection du circuit" séparée du lancement). Fin de chanson : `screen-rhythm-results` (succès,
  RETRY/NEXT SONG/LEADERBOARD/SONG SELECT/MAIN MENU) ou `screen-rhythm-gameover` (vie à 0, pas de
  NEXT SONG). `currentRhythmSongId`/`currentRhythmDifficulty` tenus au niveau du module
  `main.js` (même patron que `currentKartingTrackId`) : c'est ce qui permet à RESTART/RETRY/pause
  de relancer exactement la même chanson+difficulté. Contrairement au karting, aucun
  `ChampionshipManager` équivalent n'est nécessaire : chaque chanson est une "partie" indépendante,
  rien à faire persister au-delà d'une seule lecture. **Piège évité en écrivant `openRhythmSelect()`** :
  après une chanson terminée, `appState` reste `App.RHYTHM` avec `activeMode` non détruit (même
  patron que les 4 autres modes — l'écran de fin ne dispose jamais le mode, voir "Architecture
  multi-mode") ; le bouton SONG SELECT appelle `openRhythmSelect()`, qui doit donc appeler
  `disposeActiveMode()` lui-même en entrée (sans effet si on arrive du menu principal) sous
  peine de laisser la scène/les ressources GPU de la chanson terminée orphelines si le joueur
  fait ensuite "← RETOUR" vers le menu sans jamais passer par `goToMenu()`.
- **Leaderboard : un id par (chanson, difficulté), généré dynamiquement.** Contrairement aux 3
  circuits karting (ids fixes énumérés à la main), `shared/leaderboardSchema.js` importe `SONGS`
  de `shared/rhythmSongs.js` et étend `GAME_IDS`/`GAME_LABELS` avec un id
  `rhythm-<songId>-<difficulté>` par combinaison réellement déclarée — le serveur optionnel
  n'a RIEN à changer (il importe déjà `GAME_IDS` génériquement). Ajouter une chanson dans
  `SONGS` l'ajoute donc automatiquement au leaderboard. Navigation à un niveau de plus que le
  karting (LEADERBOARD → RHYTHM → chanson → difficulté → top 10) : `screen-leaderboard-rhythm-select`
  (peuplé en JS depuis `SONGS`, pas des boutons statiques comme le karting — le nombre de
  chansons est amené à grandir) puis `screen-leaderboard-rhythm-difficulty`. `time: null` passé
  volontairement à `maybeOfferHighScore()`/au leaderboard : la durée d'une chanson est quasi
  fixe d'une tentative à l'autre (même morceau), pas une colonne TIME pertinente à comparer
  entre joueurs (contrairement au karting/FPS, speedrun).
- **Mobile : réutilise `TouchButton`/`MobileControls` tels quels, deux ajouts additifs.**
  1) `TouchButton.js` gagne un callback optionnel `onDown(pointerId)`/`onUp(pointerId)`, appelé
  de façon SYNCHRONE dans le gestionnaire pointerdown/pointerup lui-même — jamais
  `event.timeStamp` (référentiel `performance.now()`, non comparable à
  `AudioContext.currentTime` sans mapping non garanti entre les deux horloges, voir piège
  ci-dessous) : c'est en lisant `clock.getSongTime()` À CE MOMENT-LÀ, pas en relisant un
  timestamp après coup, que le tactile obtient la même précision que le clavier. 2)
  `MobileControls.MODE_LAYOUTS.rhythm` définit 4 boutons `{lane, label, slot}` (pas
  `actionId`) câblés vers `mode.rhythmInput.pressLane(lane)` plutôt que
  `input.setTouchAction()` — TouchButton suit déjà un `Set` de `pointerId` par bouton, donc 4
  `TouchButton` indépendants donnent le multitouch inter-lanes "gratuitement" (plusieurs doigts
  sur des boutons différents en même temps, vérifié en pratique — voir "Pièges connus").
  `disableJoystick`/`disableCameraZone` (flags additifs sur `MODE_LAYOUTS`, absents des 4 autres
  layouts donc aucune régression) masquent joystick/zone de drag caméra pour ce mode : ni
  déplacement ni caméra pilotable au doigt.
- **Test headless permanent** : `npm run test:rhythm` (`scripts/verify-rhythm.mjs`, même patron
  que `verify-input.mjs`/`verify-tracks.mjs`) — actions `rhythmLane1-4` (codes/labels des deux
  presets), `GAME_IDS` contient les ids attendus, validité structurelle des 9 charts committés,
  jugement aux limites exactes (±50/100/160ms), et preuve d'indépendance au framerate (mêmes
  frappes/mêmes instants d'horloge simulés via un nombre de frames très différent -> résultat
  strictement identique). À relancer si `KeyBindings.js`, `shared/rhythmSongs.js`,
  `ProceduralTrack.js`, `ChartManager.js` ou `RhythmEngine.js` changent.

## Support mobile / tactile

Les cinq modes sont jouables sur mobile/tablette (iOS/Android) en plus du clavier/souris,
détecté automatiquement (`isMobileDevice()`, `src/game/DeviceManager.js`) — **jamais une
réécriture des contrôles existants, une couche additive par-dessus** (exigence du projet).
Aucun fichier de mode gameplay (`Player.js`, `Kart.js`, `Hero.js`, `FPSPlayer.js`,
`AdventureMode.js`, `FPSMode.js`, `RhythmMode.js`) n'a changé pour le déplacement/les actions
à bouton — seuls `KartingMode.js`/`SuperHeroMode.js` ont une toute petite lecture analogique en
plus (voir "Braquage/vol analogiques" plus bas), et aucun n'a changé pour savoir qu'un doigt
existe. Le mode Rythme suit le même principe pour ses lanes tactiles (voir "Mode Rythme") :
`MobileControls.js` câble directement vers `mode.rhythmInput.pressLane(lane)` (même patron que
`mode.tpCamera`/`mode.player.fpCamera` pour le drag caméra des autres modes), `RhythmMode.js`
lui-même ne contient aucun code tactile.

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
    relâche qu'une fois tous les doigts partis. C'est aussi ce qui donne le multitouch
    INTER-boutons (deux lanes différentes pressées en même temps, mode Rythme) "gratuitement" :
    chaque `TouchButton` est indépendant, donc deux boutons différents suivent chacun leur
    propre doigt sans se gêner. Callback optionnel `onDown(pointerId)`/`onUp(pointerId)` (mode
    Rythme uniquement, voir "Mode Rythme") appelé en plus de `input.setTouchAction()`, jamais à
    la place. `setPointerCapture` est enveloppé dans un `try/catch` : lève `NotFoundError` si le
    navigateur ne reconnaît pas le `pointerId` comme un pointeur actif (jamais en usage tactile
    réel, mais possible avec des évènements synthétiques — voir "Pièges connus") ; sans ce
    filet, une exception non attrapée y interromprait le reste du gestionnaire AVANT
    `_pointers.add()`/`classList.add('pressed')`, laissant le bouton silencieusement inerte.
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
    (3 modes 3e personne), `mode.player.fpCamera` (FPS), ou rien du tout (mode Rythme, voir
    `disableCameraZone` ci-dessous — pas de caméra pilotable). Une entrée `MODE_LAYOUTS` peut
    définir un bouton via `{lane, ...}` plutôt que `{actionId, ...}` (mode Rythme uniquement) :
    câblé vers `mode.rhythmInput.pressLane(lane)` au lieu de `input.setTouchAction()`, voir
    "Mode Rythme". `disableJoystick`/`disableCameraZone` (flags optionnels par entrée de
    `MODE_LAYOUTS`, `false` par défaut donc aucune régression pour les 4 layouts existants)
    masquent joystick/zone de drag caméra pour un mode qui n'en a pas besoin — sans ça, un
    doigt posé hors des 4 boutons de lane ferait quand même apparaître le joystick flottant
    sous-jacent (voir `VirtualJoystick.js`, comportement "flottant" juste au-dessus). `hide()`
    (appelée au même endroit que les 5 HUD dans `hideAllScreens()`) cache tout ET relâche tout état actif (joystick,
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
  appliqué aux boutons tactiles, aux coins du HUD des 5 modes et aux `.screen`. **Indice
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

**Le mode Rythme n'appelle jamais `MusicEngine`/`startMusic()`** (pas de 5e preset) : la
chanson jouée EST la musique du mode — elle a besoin de sa propre horloge précise
(`AudioContext.currentTime`, voir "Mode Rythme") et non d'un fond sonore de boucle, un rôle
différent de celui que joue `MusicEngine` pour les 4 autres modes. `RhythmClock` branche sa
lecture sur `audio.musicGainNode` (même bus "Musique" que `MusicEngine`, réglable depuis
OPTIONS → AUDIO) via `audio.getContext()`, sans passer par `MusicEngine` lui-même.

## Score et leaderboard arcade

- **Générique par construction, pas N implémentations séparées** : `src/game/Leaderboard.js`
  (`LeaderboardStore`) ne connaît que des ids de chaîne (`GAME_IDS = ['adventure-jungle',
  'adventure-sewers', 'adventure-space', 'adventure-temple', 'adventure-any', 'karting-track1',
  'karting-track2', 'karting-track3', 'superhero', 'fps', ...ids rhythm]`) — ajouter un jeu (ou
  un circuit/niveau de plus) un jour ne demande qu'un id de plus dans `GAME_IDS`/`GAME_LABELS`,
  aucun autre code à toucher. `src/ui/LeaderboardUI.js` (l'overlay de saisie du pseudo + le
  rendu du tableau top 10) ne connaît pas non plus les modes de jeu, seulement
  `LeaderboardStore` — même patron que `ControlsMenu`/`AudioMenu` (DOM pur, pas de dépendance
  Three.js). **Karting a un id de classement PAR CIRCUIT, Aventure un id PAR NIVEAU** (pas un
  seul `karting`/`adventure` générique — voir "Système de course (karting)" et "Mode Aventure
  (campagne)") : des temps de circuits/niveaux de longueurs différentes n'ont pas de sens
  comparés dans le même top 10 — `main.js` calcule l'id (`karting-${trackId}` /
  `adventure-${levelId}`) au moment de soumettre le score, pas via une table statique appState ->
  gameId comme les 2 autres modes de base (`APP_STATE_TO_GAME_ID` exclut délibérément karting,
  aventure ET rhythm pour cette raison — voir "Mode Rythme" pour l'équivalent
  `rhythmGameId(songId, difficulty)`). Migration silencieuse : d'anciennes entrées sous l'id
  `karting` (avant l'introduction des 3 circuits) ou `adventure` (avant l'introduction de la
  campagne à 4 niveaux) restent en `localStorage` mais ne sont plus jamais lues/écrites. **Le
  mode Rythme pousse cette généricité un cran plus loin** : ses ids
  (`rhythm-<songId>-<difficulté>`) ne sont pas énumérés à la main dans `leaderboardSchema.js`
  mais générés depuis `shared/rhythmSongs.js` (`SONGS`) — voir "Mode Rythme". `adventure-any`
  (Any%, temps de campagne cumulé) est le seul id Aventure jamais alimenté DEPUIS un niveau
  particulier — voir "Mode Aventure (campagne)".
- **Persistance** : un seul objet `{ 'adventure-jungle': [...], 'karting-track1': [...], ...,
  superhero: [...], fps: [...] }` en `localStorage` (`retro-adventure-leaderboard-v1`, même
  convention de clé versionnée que `KeyBindings.js`/`AudioManager.js`), chaque tableau trié par
  score décroissant et tronqué à 10 entrées à chaque `submit()` — jamais plus de 10 entrées
  stockées par jeu/circuit/niveau.
  Une entrée : `{ name, score, time, date, platform }` — `platform` (`'desktop'|'ios'|'android'|
  'unknown'`, voir `shared/leaderboardSchema.js` `PLATFORMS`) est détectée automatiquement par
  `DeviceManager.detectPlatform()` au moment du `submit()` (jamais choisie par le joueur — voir
  `LeaderboardUI._confirm()`) et affichée en icône (`src/ui/PlatformIcons.js`, 🖥️/🍎/🤖/❔) dans
  la cellule PLAYER du top 10 (`ACE 🖥️`), pas en 5e colonne de grille — la grille CSS à 4
  colonnes (`.leaderboard-row`) reste inchangée, pour ne jamais serrer l'affichage sur mobile
  étroit. Une entrée créée avant l'ajout de ce champ retombe silencieusement sur `'unknown'`
  (même patron de migration que le reste de `normalizeEntry`).
- **Score calculé par mode, jamais par `main.js`** — sauf pour Aventure/Karting/Super-héros où le
  calcul vit dans `main.js` (`computeAdventureScore`/`computeKartingScore`) faute de données
  suffisantes dans les callbacks `onGameOver`/`onVictory`/`onFinish`/`onComplete` déjà existants
  de ces 3 modes (délibéré : aller chercher cet état interne aurait touché des fichiers qui
  fonctionnaient déjà, voir règle "évite les refactorings massifs"). Le FPS et le mode Rythme
  font exception et calculent leur propre score — `FPSMode._computeScore` (à partir de
  `this.stats` — kills, secret trouvé, boss vaincu, dégâts reçus) car le mode était de toute
  façon en cours de modification pour le boss ; `RhythmMode._resultPayload`/`ScoreManager.js`
  (score/combo/précision/rang) parce que le mode est neuf et que la logique de score est déjà
  intimement liée à `RhythmEngine` (aucune raison de la faire remonter jusqu'à `main.js`) — dans
  les deux cas le score est transmis dans le payload du callback
  (`onGameOver({ reason, score })`/`onVictory({ score })` pour le FPS,
  `onComplete({ score, accuracy, maxCombo, counts, rank, time })`/`onGameOver({ ... })` pour le
  Rythme) plutôt que recalculé ailleurs. Formules volontairement simples (pas de multiplicateurs
  complexes) — voir le code pour le détail exact de chaque formule plutôt que de le dupliquer ici
  (à tenir à jour à un seul endroit).
- **Flux "NEW HIGH SCORE"** : chaque écran de fin de partie appelle `maybeOfferHighScore(gameId,
  score)` juste après son calcul — si `leaderboard.isHighScore(gameId, score)` (score > 0 ET
  au-dessus du 10e actuel), l'overlay `LeaderboardUI.promptHighScore()` s'affiche par-dessus
  jusqu'à validation (bouton SUBMIT ou Entrée) ou annulation (Échap, rien enregistré). Le champ
  pseudo (`#highscore-input`) est un **vrai `<input type="text">`** (pas un `<div>` qui ne fait
  qu'afficher du texte capturé au clavier global comme dans une version précédente) — voir
  "Pièges connus" pour pourquoi ce n'est pas un détail cosmétique : c'est ce qui le rend
  focusable/tactile nativement et fait apparaître le clavier virtuel sur mobile. 3-10 caractères
  alphanumériques, majuscules (`NAME_MIN_LENGTH`/`NAME_MAX_LENGTH` dans
  `shared/leaderboardSchema.js`, importées par `LeaderboardUI.js` plutôt que redéfinies en
  littéral). Retour arrière/Entrée/la frappe elle-même passent nativement par
  l'`<input>`/le `<form>` (le `<form>` valide déjà sur Entrée sans code dédié) ; **seul Échap**
  (annulation, sans équivalent DOM natif ici) reste géré par un `keydown` dédié, comme avant. Le
  nom est filtré deux fois (à la frappe dans `LeaderboardUI._onInput`, puis à nouveau par
  `sanitizeName()` dans `LeaderboardStore.submit()` — défense en profondeur) et toujours affiché
  via `textContent`, jamais `innerHTML`, pour qu'un pseudo ne puisse jamais injecter de HTML dans
  la page.
- **Piège de timing corrigé pendant le développement** : le listener `keydown` global de
  `main.js` (gestion d'Échap pour la pause) est enregistré **avant** celui de l'overlay de saisie
  du pseudo (créé dynamiquement, bien plus tard) — sur un même `EventTarget` (`window`), les
  listeners s'exécutent dans leur ordre d'enregistrement, donc `stopPropagation()`/
  `stopImmediatePropagation()` dans le listener de l'overlay n'empêcherait PAS celui de `main.js`
  de s'exécuter en premier. Corrigé par un drapeau explicite (`leaderboardUI.isActive`), vérifié
  en tout début du listener Échap de `main.js`, plutôt que de compter sur l'ordre
  d'enregistrement — voir "Pièges connus" pour la règle générale à en tirer.
- **Navigation** : MENU PRINCIPAL → LEADERBOARD → sélection du jeu → top 10 → ← RETOUR — même
  patron que OPTIONS → CONTRÔLES. Karting et Aventure insèrent chacun un sous-écran de plus
  (`screen-leaderboard-karting-select` / `screen-leaderboard-adventure-select`, un classement
  par circuit/niveau) entre la sélection et le top 10 : le bouton KARTING/AVENTURE de l'écran de
  sélection principal (`btn-leaderboard-karting-open` / `btn-leaderboard-adventure-open`, hors
  boucle `GAME_IDS` — ce n'est pas un gameId) ouvre ce sous-écran plutôt qu'un top 10
  directement. Les 5 boutons du sous-écran Aventure (`btn-leaderboard-adventure-jungle/sewers/
  space/temple/any`) sont, comme les 3 boutons karting, des boutons STATIQUES du DOM dont l'id
  correspond exactement à `btn-leaderboard-${gameId}` — la boucle générique `for (const gameId
  of GAME_IDS)` (voir plus bas) les câble donc directement, aucun code Aventure-spécifique en
  plus. Le mode Rythme insère DEUX sous-écrans (chanson puis difficulté — voir "Mode Rythme") :
  `btn-leaderboard-rhythm-open` (également hors boucle `GAME_IDS`) ouvre `screen-leaderboard-
  rhythm-select`, peuplé dynamiquement en JS depuis `SONGS` (pas des boutons statiques comme
  Karting/Aventure — le nombre de chansons est amené à grandir). **La boucle `for (const gameId
  of GAME_IDS)`** qui câble le clic de chaque bouton `btn-leaderboard-<gameId>` **exclut
  explicitement les ids `rhythm-*`** (`if (gameId.startsWith('rhythm-')) continue;`) :
  contrairement à Karting/Aventure, ils n'ont pas de bouton statique correspondant dans le DOM
  (ils sont générés en JS) — sans cette exclusion, `getElementById(...)` renverrait `null` pour
  chacun d'eux et `.addEventListener` sur `null` ferait planter tout `main.js` au chargement.
  Plusieurs origines possibles pour l'écran "top 10" (`leaderboardListBackTarget` dans
  `main.js` : `'select'`/`'karting-select'`/`'adventure-select'`/`'rhythm-difficulty-select'`/
  `'menu'`/`'pause'`) : les boutons LEADERBOARD des écrans de fin de partie et le bouton
  LEADERBOARD du menu PAUSE sautent directement à l'étape finale (le jeu — et pour karting/
  aventure/rythme, le circuit/niveau/la chanson+difficulté — est déjà connu) ; les boutons
  `btn-leaderboard-karting-trackN`/`btn-leaderboard-adventure-<levelId>` utilisent
  `'karting-select'`/`'adventure-select'` (retour au bon sous-écran) et les boutons de
  difficulté du mode Rythme utilisent `'rhythm-difficulty-select'` (retour au sous-écran de
  difficulté de la MÊME chanson, pas à la liste des chansons) ; les écrans de fin reviennent au
  menu principal depuis la liste (via `goToMenu()`, jamais un simple changement d'écran — voir
  "Pièges connus" pour le bug de scène/musique orpheline que ça corrige), la pause ramène à
  l'écran PAUSE (`returnToPauseScreen()`) sans jamais abandonner la partie en cours.
- **Synchronisation serveur optionnelle** (`src/net/LeaderboardSync.js`, voir "Backend
  optionnel") : décore `LeaderboardStore` en gardant `getTop`/`isHighScore`/`submit`
  **synchrones** — `submit()` persiste en local d'abord (inchangé), puis pousse le score vers le
  serveur en arrière-plan (`fetch` avec timeout, échec silencieux). `pullRemote(gameId)`/
  `pullAll()` récupèrent le classement serveur et le fusionnent via
  `LeaderboardStore.mergeRemote()` (combine + déduplique par `name|score|time`, jamais
  d'écrasement). `main.js` appelle `pullAll()` au démarrage et `pullRemote(gameId)` à chaque
  ouverture de `openLeaderboardList()` — avec une garde (`leaderboardCurrentGameId`) contre une
  réponse réseau tardive qui écraserait l'écran d'un jeu ouvert entre-temps.

## Panel admin

Outil d'opérateur (pas une fonctionnalité du jeu) pour administrer le leaderboard : voir/
rechercher/filtrer/trier les scores, en supprimer un, réinitialiser un jeu ou tous les jeux,
exporter en CSV. **Nécessite le backend optionnel** (voir "Backend optionnel" ci-dessous) — sans
lui, aucune administration réelle n'est possible, et le panel l'affiche clairement plutôt que de
simuler une gestion locale non sécurisable.

- **Page totalement séparée du jeu** : `admin.html` (racine, sibling d'`index.html`) est un
  **second point d'entrée Vite** (`vite.config.js`, `build.rollupOptions.input`), avec son propre
  module (`src/admin/AdminApp.js`) et sa propre feuille de style (`src/admin/admin.css`, qui
  réutilise la palette/les boutons de `src/style.css` via `@import` plutôt que de les dupliquer).
  `src/main.js` n'importe jamais `src/admin/`, et réciproquement — le panel admin n'entre donc
  jamais dans le bundle JS du jeu (~700 Ko) et ne peut pas être atteint depuis le menu principal
  (aucun bouton/lien n'y mène nulle part dans le jeu, conforme à "pas visible comme une
  fonctionnalité normale"). En dev, atteignable directement via `http://localhost:5173/admin.html`
  (Vite build multi-page) ; en prod (déploiement à origine unique, voir "Backend optionnel"),
  `server/app.js` sert `dist/admin.html` à la fois via `express.static` (`/admin.html`) et un
  alias explicite `GET /admin` (route ajoutée AVANT le fallback SPA générique, qui servirait
  sinon `index.html` — le jeu — pour ce chemin).
- **Sécurité — analyse et modèle retenu** : aucune authentification n'existait nulle part dans le
  projet avant ce panel ; le serveur Express était entièrement ouvert. Un mot de passe comparé en
  JS **côté client** (`if (password === '...')`) serait entièrement visible/contournable — donc
  écarté d'office. `localStorage` seul ne peut par construction protéger aucune opération
  (modifiable via les devtools par n'importe qui) — donc toute suppression/reset **doit** passer
  par le serveur, seul endroit qui peut réellement refuser une requête. Mécanisme retenu
  (`server/routes/admin.js`, **seules routes protégées du projet** — `routes/leaderboard.js`/
  `routes/levels.js` restent volontairement ouvertes, cette donnée étant déjà un classement
  public) :
  - Mot de passe unique dans `process.env.ADMIN_PASSWORD` (jamais dans le code, jamais expédié au
    client). **Absent -> admin désactivé** (`/api/admin/login` renvoie 503 explicite) plutôt qu'un
    mot de passe par défaut devinable : sécurisé par défaut, jamais une fausse sécurité. En
    développement, peut vivre dans `server/.env` (chargé par un petit loader maison dans
    `server/index.js`, ~10 lignes, aucune dépendance de plus — voir le commentaire dans ce
    fichier ; `.env`/`server/.env` déjà dans `.gitignore`) plutôt que dans le shell à chaque fois.
  - `POST /api/admin/login { password }` compare via `crypto.timingSafeEqual` sur deux hachages
    SHA-256 de longueur fixe (évite une fuite par timing ET l'exception que `timingSafeEqual`
    lève sur deux buffers de tailles différentes). Succès -> jeton opaque
    (`crypto.randomBytes(24)`) gardé dans une `Map` **en mémoire serveur uniquement** (jamais
    persisté sur disque), expiration glissante 4h. **Un redémarrage du serveur invalide toutes
    les sessions admin** — attendu et documenté, pas un bug.
  - Anti-brute-force minimal en mémoire par IP (`req.ip`) : 5 échecs -> verrouillage 15 min (429),
    quelques lignes, aucune dépendance de plus.
  - `requireAdmin` (vérifie `Authorization: Bearer <token>`) protège uniquement les routes de
    **mutation** (`DELETE /api/admin/leaderboard[/:gameId[/:date]]`, `POST /api/admin/logout`).
    **Les lectures restent l'endpoint public existant** `GET /api/leaderboard/:gameId` (aucun
    nouvel endpoint de lecture/stats) : `AdminApp.js` calcule tout (compteurs, répartition par
    plateforme, tri/recherche/export CSV) **côté client** en mémoire à partir de ce même GET —
    évite d'ajouter un endpoint dédié pour un calcul trivial sur "quelques centaines d'entrées"
    (échelle déjà annoncée par `docs/backend.md`).
  - **Limite assumée, documentée plutôt que cachée** : une suppression/reset admin agit sur
    `server/data/leaderboard.json` — définitif et visible par tout le monde immédiatement. La
    seule chose qu'elle ne peut PAS faire : effacer la copie `localStorage` déjà présente dans le
    navigateur du joueur qui avait initialement soumis ce score précis — il continuera de le voir
    dans SON classement local à lui seul (jusqu'à vider les données du site), mais ce score ne
    revient jamais côté serveur ni chez les autres joueurs/le panel admin, car aucun code ne
    "re-pousse" une liste locale entière vers le serveur : `LeaderboardSync.submit()` (le seul
    chemin d'écriture réseau) n'est appelé que pour un score **nouveau**, jamais pour
    resynchroniser tout `LeaderboardStore.data[gameId]` — vérifié dans `LeaderboardSync.js`/
    `main.js`. Limite mineure/cosmétique, pas une résurrection du score supprimé.
- **Suppression d'une entrée précise** : identifiée par son `date` (timestamp `Date.now()` déjà
  posé à la soumission, voir `normalizeEntry`) plutôt qu'un `id` dédié — unique en pratique, pas
  besoin d'étendre le schéma pour ça. `DELETE /api/admin/leaderboard/:gameId/:date`.
- **Reset par jeu et reset global** (`DELETE /api/admin/leaderboard/:gameId` /
  `DELETE /api/admin/leaderboard`) : la confirmation "taper RESET ALL" (voir `AdminApp._confirm`,
  modale générique réutilisée pour les 3 actions destructrices) est une friction **côté client
  uniquement** — le serveur applique ce qui est demandé dès que l'appelant est authentifié, même
  distinction confirmation-UI/autorisation-serveur que le reste du projet.
- **`AdminApp.js` réutilise `GAME_IDS`/`GAME_LABELS` de `shared/leaderboardSchema.js`** (jamais
  une liste de jeux dupliquée) pour peupler le sélecteur — le Rythme y apparaît donc déjà séparé
  par chanson+difficulté (`rhythm-<songId>-<difficulté>`, mêmes ids/libellés que le leaderboard
  joueur), sans code spécifique. Icônes/libellés de plateforme (`PLATFORM_ICON`/`PLATFORM_LABEL`/
  `renderPlatformBadge`) réutilisés depuis `src/ui/PlatformIcons.js` — même carte que le
  leaderboard joueur, jamais dupliquée. `formatTime` réutilisé depuis `src/ui/KartingHUD.js`
  (même réutilisation cross-`ui/` déjà pratiquée par `LeaderboardUI.js`).
- **Export CSV** : généré côté client (`Blob` + lien `download`) à partir de la table
  actuellement affichée (filtrée/triée) — aucune route serveur dédiée.
- **Jeton stocké sous une clé DÉDIÉE** (`retro-adventure-admin-token`, jamais
  `retro-adventure-leaderboard-v1` — la clé du jeu) : le panel admin ne lit/n'écrit jamais les
  données de jeu du joueur qui l'ouvrirait sur le même navigateur. Un jeton restauré au chargement
  n'est PAS revalidé activement (aucune route ne le permettrait sans effet de bord) : la première
  mutation tentée avec un jeton expiré renvoie 401 et ramène proprement à l'écran de login — les
  lectures restant publiques de toute façon, ce n'est pas un risque, juste un compromis de
  simplicité assumé pour un petit outil interne.
- **Responsive** (voir "Support mobile / tactile" pour les principes réutilisés) : cibles
  tactiles/`touch-action: manipulation` sur tous les champs (même piège de double-tap-zoom/
  zoom-auto-iOS-sur-focus que la saisie du pseudo, voir "Pièges connus"), `env(safe-area-inset-*)`,
  table large dans un conteneur `overflow-x: auto` dédié plutôt qu'un débordement horizontal de
  la page.

## Règles concernant les assets

- Aucun asset externe (image, modèle, son, musique) n'est utilisé PAR DÉFAUT, dans aucun des
  cinq modes. Tout est généré par code (géométries Three.js assemblées en primitives, matériaux
  de couleur unie ou texture procédurale via `CanvasTexture` pour le FPS/le karting — voir
  "Conventions de code", WebAudio pour les sons ET la musique — y compris les 3 morceaux
  intégrés du mode Rythme, voir "Mode Rythme"). C'est un choix délibéré (pas seulement
  historique) : il élimine tout risque de droits d'auteur et garde le dépôt léger — voir
  [ASSETS.md](./ASSETS.md) pour la justification complète et le tableau de suivi. **Exception
  assumée et documentée** : le mode Rythme est conçu pour accueillir des mp3 ajoutés localement
  par le joueur (`public/music/`, jamais committés — voir `docs/rhythm.md`) ; le jeu reste
  100% jouable sans qu'aucun n'existe (voir ASSETS.md, "Exception assumée").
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
   lock, hors du champ de ce script — vérifier le FPS manuellement, point 5bis ci-dessous) ni le
   mode Rythme (voir `test:rhythm`, point 2ter ci-dessous). À lancer systématiquement si
   `KeyBindings.js`, `InputManager.js`, `Player.js`, `ThirdPersonCamera.js`, `KartingMode.js`,
   `SuperHeroMode.js`, `Kart.js` ou `Hero.js` changent.
2bis. `npm run test:tracks` doit passer (script headless permanent,
   `scripts/verify-tracks.mjs`, voir "Système de course (karting)") : absence d'auto-intersection,
   grille de départ à 8, tour complet bouclé par chaque profil d'IA — sur les 3 circuits. À lancer
   systématiquement si un `controlPoints` de `src/modes/karting/tracks/*.js` change.
2ter. `npm run test:rhythm` doit passer (script headless permanent, `scripts/verify-rhythm.mjs`,
   voir "Mode Rythme") : actions `rhythmLane1-4` (codes/labels des deux presets), `GAME_IDS`
   contient les ids rhythm attendus, validité des 9 charts intégrés, jugement PERFECT/GREAT/
   GOOD/MISS aux limites exactes, indépendance au framerate. À lancer systématiquement si
   `KeyBindings.js`, `shared/rhythmSongs.js`, `ProceduralTrack.js`, `ChartManager.js` ou
   `RhythmEngine.js` changent.
3. `npm run dev`, ouvrir le jeu : le menu principal doit afficher les 5 boutons (AVENTURE,
   KARTING, SUPER HERO, FPS, RHYTHM) + OPTIONS. KARTING ouvre un sous-menu (COURSE RAPIDE /
   CHAMPIONNAT), pas directement une course.
4. **Mode Aventure** : AVENTURE (menu principal) ouvre désormais la CARTE DE CAMPAGNE, pas
   directement une partie — voir "Mode Aventure (campagne)". Sur une progression neuve, seule
   JUNGLE doit être cliquable (ÉGOUTS/ESPACE 🔒, TEMPLE FINAL "Nécessite les 3 cristaux (0/3)").
   Dans chaque niveau lancé depuis la carte : déplacement/course/saut/attaque, un précipice, la
   plateforme mobile et celle qui tombe, un ennemi de chaque type, une chute mortelle + respawn,
   la victoire. **Critères visuels du personnage (communs aux 4 niveaux)** : il doit se lire
   immédiatement comme un animal cartoon (grosse tête, museau, oreilles, queue), jamais comme un
   humain générique ; la marche/course doit montrer une inclinaison avant + balancement de
   bras/jambes qui accélère visiblement en course ; l'atterrissage après un saut doit montrer un
   bref "squash-and-stretch" ; une mort par ennemi/hasard (pas par chute) doit montrer un flinch
   bref avant la chute. **Terminer JUNGLE** doit : afficher l'écran "NIVEAU TERMINÉ !" (pas
   "ADVENTURE COMPLETE !", réservé au dernier niveau), débloquer ÉGOUTS sur la carte — vérifier
   la persistance après un VRAI rechargement de page, pas seulement en mémoire — et proposer
   CONTINUER (niveau suivant) en plus de REJOUER/LEADERBOARD/MENU. Le cristal ramassé en fin de
   niveau doit passer l'indicateur HUD 🔷 CRISTAL de grisé à émissif dès le ramassage.
4bis. **Niveau Égouts** (voir "Mode Aventure (campagne)") : thème sombre/industriel nettement
   distinct de la Jungle (pas juste un reteinte), textures métal rouillé/grille visibles (pas un
   aplat), corridor muré traversable sans collision fantôme (premier niveau à utiliser des vrais
   murs latéraux), panneau d'avertissement visible AVANT chaque zone dangereuse (fosse toxique,
   flaque, vapeur), message "Zone dangereuse !" + mort au contact d'un hazard, obstacle rotatif
   synchronisable au timing, vanne qui change d'aspect et tourne une fois déclenchée, silhouettes
   "rat mutant"/"robot de maintenance" lisibles et distinctes des ennemis jungle, chemin secret
   avec gemme rare, cristal de fin distinct des gemmes normales (plus gros, glow marqué).
   **Lisibilité des hazards** (passe de correction) : chaque danger a sa PROPRE couleur de
   particule (vapeur blanc-bleuté, boue verte, obstacle rotatif rouge-orangé — jamais tous verts
   comme avant cette passe) ; la buse de vapeur est un vrai objet visible (pas juste des
   particules sans source) dont la lumière monte avant le jet ; l'obstacle rotatif a un anneau
   peint au sol sous son balayage + des feux clignotants aux extrémités du bras ; la fosse
   toxique émet un signal de bulles périodique visible avant même d'en approcher.
4ter. **Niveau Espace** (voir "Mode Aventure (campagne)") : un premier passage normal (pas un
   speedrun) doit prendre plusieurs minutes, pas quelques secondes — 7 zones identifiables
   (entrée → apprentissage → lasers → section verticale → zone technique → finale → sortie),
   3 checkpoints. Les lasers doivent être clairement visibles même éteints (émetteurs aux deux
   bouts) et s'illuminer/s'épaissir avant de devenir dangereux. La zone de gravité réduite doit
   être visuellement délimitée (halo/cylindre translucide) et donner une sensation de saut
   nettement plus flottante/haute que le reste du niveau — vérifier qu'un saut dans cette zone
   franchit un dénivelé qui semblerait impossible ailleurs dans le jeu. Console/interrupteur qui
   ouvre une porte technique, patch électrique avec crépitement de lumière irrégulier, drones
   (silhouette de disque volant) et sentinelles (un seul œil central) visuellement distincts des
   ennemis des 2 niveaux précédents. Cristal de fin propre à ce niveau.
4quater. **Niveau Temple final + Boss** (voir "Mode Aventure (campagne)") : injecter une
   progression à 3 cristaux (localStorage) doit rendre TEMPLE FINAL cliquable sur la carte
   ("Disponible", pas "🔒") ; entrer dans le niveau ne doit JAMAIS afficher un écran de victoire
   instantané (le joueur doit voir l'arène, ses piliers/torches, avant tout autre écran). Avancer
   jusqu'au déclencheur doit réveiller le boss (rugissement + barre de vie "GARDIEN DE PIERRE" au
   HUD). Son attaque au sol (slam) et sa charge (débloquée en dessous de 66% de vie) doivent
   toutes deux être identifiables par un temps de préparation visible AVANT de pouvoir toucher le
   joueur ; après chaque charge, le boss doit rester immobile un court instant avec son
   cœur-cristal très lumineux (fenêtre de dégâts doublés). 5 vies pour ce niveau (contre 3
   ailleurs) doivent apparaître au HUD. Le combat doit rester gagnable par un joueur qui recule
   pendant les phases de préparation (pas seulement par un score parfait) ; sa mort doit
   déclencher un court délai (particules/son) avant l'écran "ADVENTURE COMPLETE !", jamais une
   transition instantanée. Terminer la campagne pour la toute première fois (aucun niveau
   suivant) doit marquer le boss vaincu (persistant après rechargement) et soumettre un score
   `adventure-any`. Récupérer le 3e cristal (le niveau qui fait passer de 2 à 3) doit afficher
   "TOUS LES CRISTAUX RÉUNIS : LE TEMPLE FINAL EST OUVERT !" sur CET écran de victoire précis —
   rejouer ensuite un niveau déjà terminé ne doit PLUS jamais réafficher ce message.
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
5ter. **Mode Rythme** : depuis RHYTHM → une carte par chanson (3 morceaux intégrés), chaque
   difficulté (EASY/NORMAL/HARD) doit se lancer directement au clic — indicateur "CHARGEMENT..."
   visible brièvement (synthèse audio, voir "Mode Rythme") puis décompte 3-2-1, notes qui filent
   vers la ligne de jugement, Q/S/D/F (azerty) ou A/S/D/F (qwerty) déclenchent un jugement
   PERFECT/GREAT/GOOD visible + un flash/particules à la bonne lane ; une note ratée (MISS) casse
   le combo et réduit la jauge de vie ; SCORE/COMBO/ACCURACY et la barre de progression avancent
   de façon cohérente ; laisser la vie tomber à 0 affiche GAME OVER, terminer une chanson affiche
   SONG COMPLETE (rang + PERFECT/GREAT/GOOD/MISS détaillés) ; RETRY/NEXT SONG/SONG SELECT/MAIN
   MENU doivent tous fonctionner sans laisser de scène orpheline (relancer plusieurs fois de
   suite ne doit pas ralentir/planter le jeu). Le score doit rester cohérent qu'on tape
   parfaitement ou qu'on ne tape jamais (0 partout, pas d'erreur).
6. Échap doit mettre en pause dans les cinq modes et permettre de reprendre exactement où on en
   était (position, vitesse, chrono/tours/mission, vie/munitions en FPS, score/combo/vie en
   Rythme) ; en FPS, la souris doit se re-capturer automatiquement en cliquant CONTINUER (sans
   avoir à recliquer sur le canvas).
7. Maintenir R ~0.6s pendant une partie doit afficher l'indicateur de progression puis
   recommencer une fois le seuil atteint (relâcher avant annule) ; une simple pression sur R depuis
   le menu pause doit recommencer immédiatement — dans les cinq modes.
8. AZERTY (Z=avancer, S=reculer, Q=gauche, D=droite, R=recommencer) ET QWERTY doivent fonctionner
   dans les cinq modes (Rythme : Q/S/D/F azerty, A/S/D/F qwerty) ; un rebinding personnalisé dans
   OPTIONS → CONTRÔLES doit être respecté par les cinq.
9. OPTIONS → CONTRÔLES : la liste (18 actions désormais, avec les actions FPS et Rythme) doit
   défiler si besoin et le bouton ← RETOUR (en bas de la liste) doit toujours être atteignable et
   ramener à OPTIONS, lui-même ramenant au menu principal ou à la pause selon d'où OPTIONS a été
   ouvert — voir "Pièges connus" pour le bug de débordement que ça a corrigé.
10. **Leaderboard** : depuis le menu principal, LEADERBOARD → un jeu → top 10 (vide au premier
    lancement) → ← RETOUR (deux niveaux) ; pour KARTING et AVENTURE, un niveau de plus (← RETOUR
    à trois niveaux) : LEADERBOARD → KARTING → un des 3 circuits (ou LEADERBOARD → AVENTURE → un
    des 4 niveaux + ANY%) → top 10 → ← RETOUR ramène au sous-écran des circuits/niveaux, pas à la
    sélection principale. Pour RHYTHM, DEUX niveaux de plus (← RETOUR à quatre niveaux) :
    LEADERBOARD → RHYTHM → une des chansons → une des 3 difficultés → top 10 → ← RETOUR ramène au
    sous-écran de difficulté de la MÊME chanson (pas à la liste des chansons). Terminer une
    course/niveau/chanson avec un score qui entre dans le top 10 **du bon circuit/niveau/
    chanson+difficulté** doit afficher l'overlay NEW HIGH SCORE (Rythme : sans ligne TIME, voir
    "Mode Rythme") ; taper 3-10 caractères alphanumériques dans le champ (clavier physique OU
    tactile — vérifier que le clavier virtuel apparaît bien sur mobile, voir "Support mobile /
    tactile" et "Pièges connus"), Retour arrière pour corriger, bouton SUBMIT ou Entrée pour
    valider (désactivé sous 3 caractères), Échap pour annuler sans enregistrer. Le score doit
    apparaître dans le bon classement (jamais celui d'un autre jeu NI d'un autre circuit
    karting/niveau aventure/chanson+difficulté rythme), rester après un rechargement de page
    (`localStorage`), et le bouton LEADERBOARD de chaque écran de fin de partie doit ouvrir
    directement le classement du jeu (et, pour karting/rythme, du circuit/de la chanson+
    difficulté) concerné. Le bouton LEADERBOARD du menu PAUSE doit ouvrir directement le
    classement du jeu/circuit/chanson+difficulté en pause et "← RETOUR" doit ramener à la pause
    (pas au menu) sans avoir interrompu la partie.
11. **Backend optionnel** (voir "Backend optionnel", `docs/backend.md`) : `npm run test:city` et
    `npm run test:server` doivent passer. Manuellement, serveur ÉTEINT : les 5 modes se lancent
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
    le bouton pause (haut-centre) ouvre le menu PAUSE dans les 5 modes, relâcher un doigt
    n'importe où (y compris hors de son bouton/joystick d'origine) arrête bien l'action
    correspondante sans qu'elle reste "collée". **Karting** : le joystick ne pilote QUE le
    braquage (un mouvement vertical du pouce ne doit PAS accélérer/freiner), GAZ/FREIN sont des
    boutons séparés, le virage doit être visiblement progressif (pas juste 3 états gauche/
    centre/droite). **Rythme** : ni joystick ni zone de drag caméra visibles (aucun des deux
    n'a de sens pour ce mode), les 4 boutons de lane sont en rangée basse, alignés avec les
    lanes de la scène 3D en dessous ; **plusieurs lanes pressées EN MÊME TEMPS** (accord à 2
    doigts ou plus) doivent toutes les deux déclencher un jugement — c'est le cas d'usage
    multitouch le plus exigeant du projet (voir "Support mobile / tactile", multitouch
    inter-boutons). **Menus/leaderboard/OPTIONS → CONTRÔLES** : tous les boutons doivent être
    facilement atteignables au doigt ; CONTRÔLES affiche le panneau "TOUCH CONTROLS" (pas la
    liste de rebinding clavier) sur mobile. **Orientation** : tourner l'appareil en portrait
    pendant une partie doit afficher l'indice "TOURNEZ VOTRE APPAREIL" (pas sur le menu
    principal), repasser en paysage doit le faire disparaître immédiatement, sans jamais forcer
    la rotation. **Edge cases** : plusieurs doigts simultanés sur des boutons différents,
    changement d'app/onglet avec un doigt posé (le retour sur l'onglet ne doit laisser aucune
    action tactile active), mettre en pause puis reprendre ne doit laisser aucun état tactile
    résiduel de la partie interrompue.
13. **Plateforme + Panel admin** (voir "Score et leaderboard arcade" et "Panel admin") :
    `npm run test:server` doit passer (couvre le champ `platform` et l'authentification admin de
    bout en bout, headless). Manuellement : un score enregistré depuis un desktop affiche `🖥️`
    dans le classement joueur, depuis un mobile réel/émulé `🍎` (iOS) ou `🤖` (Android) —
    toujours inséré juste après le pseudo, jamais en 5e colonne. **Panel admin** : serveur
    ÉTEINT, `/admin` affiche "BACKEND INJOIGNABLE" au login (pas un panel vide qui semble
    fonctionner) ; serveur allumé SANS `ADMIN_PASSWORD` configuré, toute tentative de login
    renvoie "ADMIN DÉSACTIVÉ" ; avec `ADMIN_PASSWORD=xxx npm run server`, se connecter à `/admin`
    avec le bon mot de passe (un mauvais mot de passe doit être refusé, 5 échecs doivent
    verrouiller temporairement), sélectionner un jeu (le Rythme doit lister chaque
    chanson+difficulté séparément), vérifier les cartes stats (scores/joueurs uniques/meilleur
    score/répartition plateforme), rechercher un pseudo, filtrer par plateforme, trier par
    score/temps/date, supprimer UN score précis avec confirmation (il doit disparaître du
    classement JOUEUR après un rechargement, mais un ANCIEN classement local déjà chargé dans un
    autre onglet peut continuer à l'afficher pour son propre navigateur — limite documentée, pas
    un bug), RESET CE JEU avec confirmation (n'affecte QUE ce jeu, vérifier qu'un autre jeu/
    circuit reste intact), RESET TOUS LES LEADERBOARDS avec la saisie "RESET ALL" obligatoire
    (le bouton CONFIRMER doit rester désactivé tant que le texte ne correspond pas exactement),
    EXPORT CSV télécharge un fichier lisible. Le panel doit rester utilisable sur mobile (table
    scrollable horizontalement, boutons/champs atteignables, pas de zoom involontaire — mêmes
    précautions que la saisie du pseudo, voir "Pièges connus"). Vérifier enfin que `/admin` n'est
    lié depuis AUCUN écran du jeu (menu principal, pause, options...).

## Pièges connus

- **Un combat de boss testé par script SANS esquive qui se termine en défaite est un signal de
  déséquilibre réel, PAS le même faux-positif qu'un saut de plateforme mal timé** : toute une
  série de "morts" observées en testant les niveaux Aventure par script Playwright (Jungle,
  Égouts, Espace) se sont révélées être le script qui n'appuyait pas Espace au bon moment contre
  un vrai gap franchissable — jamais un bug de niveau, confirmé à chaque fois soit par un script
  mieux timé soit par calcul géométrique direct. Le combat contre `AdventureBoss` (Temple final)
  a d'abord semblé suivre le même patron (script mort en ~8s malgré des coups portés) — mais
  CE cas était différent : contrairement à un gap de plateforme (où la seule variable est un
  timing de saut précis, et où la solution attendue EST un timing précis), un combat de boss est
  censé rester gagnable même par un joueur qui ne joue PAS parfaitement, ne serait-ce qu'en
  reculant vaguement pendant les fenêtres de préparation. Un script qui fonce sans jamais reculer
  et perd révèle donc un vrai problème de rythme d'attaque (le boss pouvait ré-enchaîner un slam
  quasi immédiatement si le joueur restait à portée), pas une limite de la méthode de test —
  corrigé par un cooldown dédié + plus de vies pour ce niveau précis (voir "Mode Aventure
  (campagne)", "Niveau Temple final + Boss", pour le détail des 3 leviers). **Règle** : pour tout
  futur boss/combat soutenu, ne jamais classer une défaite en test scripté comme "juste un script
  mal timé" sans se demander d'abord si un joueur imparfait (pas nécessairement optimal) aurait
  dû survivre — si la réponse est non, c'est un déséquilibre à corriger, pas un artefact de test.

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
- **Mode Rythme — chargement audio asynchrone silencieux, trouvé en testant dans un vrai
  navigateur (headless Chromium), pas en relisant le code** : `RhythmMode._init()` attend
  `loadSongChart()`/`clock.load()` (synthèse `OfflineAudioContext` pour un morceau intégré)
  avant de passer `ready = true`. Une première version de `RhythmHUD.update()` faisait
  `if (!state.ready) return;` — sans aucun retour visuel, ce qui est resté invisible en
  développement rapide (le rendu local terminait en dessous de la seconde) mais s'est révélé
  bien réel en testant dans un navigateur réellement contraint (rendu logiciel, headless) : la
  synthèse a pris **jusqu'à ~10 secondes**, pendant lesquelles l'écran restait figé sur le
  décor sans le moindre signe de chargement — exactement le genre de "ça a l'air cassé/gelé"
  qu'un joueur sur un appareil modeste (notamment mobile) pourrait rencontrer. Corrigé en
  réutilisant l'élément de décompte (`#rhythm-countdown`) pour afficher "CHARGEMENT..." tant
  que `!state.ready` (même raisonnement que `#hero-loading-indicator` pour le mode
  Super-héros, voir "Backend optionnel") plutôt que d'ajouter un troisième indicateur.
  **Règle** : pour tout `_init()` asynchrone d'un mode (chargement réseau OU calcul lourd
  côté client), toujours prévoir un retour visuel immédiat dès le premier frame — ne jamais se
  fier au temps de chargement observé en développement local pour juger si c'est nécessaire.
- **`setPointerCapture` peut lever une exception qui avorte silencieusement le reste d'un
  gestionnaire `pointerdown`, trouvé en écrivant un test headless de multitouch (Playwright,
  évènements `PointerEvent` synthétiques) pour le mode Rythme** : `TouchButton._onDown`
  appelait `this.el.setPointerCapture(e.pointerId)` avant `this._pointers.add()`/
  `classList.add('pressed')`/`_setActions(true)` — en usage tactile réel, le `pointerId` vient
  toujours d'un contact matériel actif reconnu par le navigateur, donc l'appel réussit
  systématiquement (ce piège était donc resté invisible sur les 4 modes existants, testés
  uniquement à la main sur de vrais appareils). Mais un `PointerEvent` construit
  synthétiquement (`new PointerEvent('pointerdown', { pointerId: 101, ... })`, la seule façon
  de tester un scénario multitouch de façon fiable et reproductible sans dépendre d'un vrai
  écran tactile ni d'une émulation CDP peu fiable dans ce projet, voir `.claude/skills/testing/`)
  n'est PAS enregistré comme un pointeur actif côté navigateur : `setPointerCapture` lève alors
  `NotFoundError`, une exception non attrapée qui interrompt le reste de `_onDown` avant que
  l'état du bouton n'ait pu être mis à jour — le bouton restait silencieusement inerte, aucune
  action déclenchée, aucune erreur visible dans le flux normal du jeu (juste un warning navigateur
  dans la console). Corrigé en enveloppant l'appel dans un `try/catch` (la capture n'est qu'un
  confort — continuer de suivre un doigt qui dérive hors de l'élément — jamais une condition du
  reste de la logique). **Règle** : toute API navigateur qui peut lever selon l'état runtime
  (pointeur/contexte/permission...) et qui n'est pas au tout début d'un gestionnaire doit être
  protégée si son échec ne doit pas bloquer le reste du gestionnaire — un simple `try/catch`
  suffit, mais l'oubli est invisible tant que le test ne couvre que le chemin "heureux" (ici :
  un vrai doigt sur un vrai écran).

- **Double-tap-zoom navigateur sur le canvas de jeu (mobile), particulièrement visible en mode
  Rythme** : le viewport (`maximum-scale=1.0`) et tous les widgets tactiles
  (`VirtualJoystick`/`CameraTouchArea`/`TouchButton`, `touch-action: none` + `preventDefault()`
  sur `pointerdown`) bloquaient déjà le double-tap-zoom partout où ils couvrent l'écran. Mais
  `#game-canvas` lui-même n'avait aucun `touch-action` — invisible sur les 4 modes à
  `ThirdPersonCamera`/`FirstPersonCamera` car le joystick + la zone caméra (chacun
  `touch-action: none`) couvrent déjà 100% de la largeur par-dessus le canvas. Le mode Rythme
  désactive ces deux zones (`disableJoystick`/`disableCameraZone`, voir "Mode Rythme" — ni
  déplacement ni caméra pilotable), laissant une grande zone de canvas nue au-dessus des 4
  boutons de lane, exposée avec le geste de zoom natif du navigateur — exactement le cas d'usage
  (plusieurs taps rapides sur des notes) où ce mode est le plus sensible. Corrigé par
  `html[data-mobile="true"] #game-canvas { touch-action: manipulation; }` (pas `none` : autorise
  un futur pan/scroll sur le canvas si jamais nécessaire, supprime seulement le double-tap-zoom).
  **Règle** : tout élément qui peut se retrouver directement sous le doigt sans widget tactile
  par-dessus (pas seulement les boutons/zones de `src/ui/mobile/`) doit avoir son propre
  `touch-action` explicite plutôt que de compter sur la couverture des widgets voisins, qui peut
  changer d'un mode à l'autre (`MODE_LAYOUTS`).

- **Saisie du pseudo NEW HIGH SCORE totalement impossible sur mobile : le champ n'était pas un
  vrai `<input>`** — `#highscore-input` était un `<div>` affichant du texte (`textContent`),
  rempli caractère par caractère par un `window.addEventListener('keydown', ...)` global lisant
  `e.key`. Fonctionnait au clavier physique (desktop) mais un `<div>` n'est focusable/tactile
  pour AUCUN navigateur mobile : aucun clavier virtuel ne pouvait donc jamais apparaître, quel
  que soit l'endroit où le joueur touchait l'écran — un joueur mobile qui débloquait un score du
  top 10 n'avait tout simplement aucun moyen de taper son nom. Ce bug était invisible en testant
  uniquement au clavier physique (le seul chemin vérifié jusqu'ici, voir "Procédure de test").
  Corrigé en remplaçant le `<div>` par un vrai `<input type="text">` dans un `<form>` (+ un
  bouton SUBMIT, voir index.html) : le champ est nativement focusable/tactile, ce qui suffit à
  faire apparaître le clavier natif quand le joueur le sélectionne — Retour arrière/Entrée/la
  frappe passent alors nativement par l'`<input>`/le `<form>` (plus besoin de les intercepter à
  la main), seul Échap (annulation, sans équivalent DOM natif) reste un `keydown` dédié. Détails
  mobile nécessaires en plus pour que ce nouvel `<input>` soit réellement utilisable (voir
  `LeaderboardUI.js`/`style.css`) : `font-size` ≥ 16px (sous ce seuil, iOS Safari zoome
  automatiquement la page au focus d'un champ texte — piège différent mais adjacent à celui du
  double-tap-zoom ci-dessus, même symptôme final), `-webkit-appearance: none` (neutralise le
  style natif iOS qui casserait le look "borne d'arcade"), `.rebind-overlay` rendu défilable
  (`overflow-y: auto` + `justify-content: safe center`, dégrade proprement en simple `center` là
  où `safe` n'est pas supporté) pour que le bouton SUBMIT reste atteignable même quand le
  clavier virtuel réduit le viewport visuel, et `.blur()` explicite à la fermeture pour refermer
  le clavier. **Règle** : un champ de saisie custom (`<div>`/`contenteditable` stylé, capture
  clavier globale) peut sembler fonctionner parfaitement en développement/test desktop tout en
  étant strictement inutilisable sur mobile — dès qu'une saisie de texte doit marcher sur
  mobile, un vrai élément de formulaire natif (`<input>`/`<textarea>`) n'est pas une préférence
  de style, c'est la seule façon d'obtenir le clavier virtuel du système.

- **Le maintien de R (RECOMMENCER) restait actif pendant la saisie du pseudo NEW HIGH SCORE,
  capable de redémarrer la partie AVANT que le score ne soit enregistré** : `animate()` decide
  d'appeler `updateRestartHold(dt)` sur la base de `appState` seul — or `appState` reste sur le
  mode en cours (pas de `App.GAMEOVER` dédié, voir "Architecture multi-mode") pendant tout
  l'écran de fin ET l'overlay `LeaderboardUI`, qui peut rester ouvert plusieurs secondes le
  temps de taper un nom. Un pseudo contenant R maintenu quelques instants (ex. taper "RRR", ou
  simplement laisser un doigt sur la touche en réfléchissant) pouvait donc franchir le seuil de
  0.6s et déclencher `restartCurrentMode()` en pleine saisie, perdant le score qui venait
  d'être obtenu sans jamais avoir pu l'enregistrer. Corrigé par une garde explicite
  `leaderboardUI.isActive` en tête de ce bloc dans `animate()` (même flag déjà utilisé pour
  empêcher Échap d'ouvrir la pause par-dessus l'overlay, voir plus haut "Deux
  `window.addEventListener('keydown', ...)`...") — `resetRestartHold()` tant que l'overlay est
  actif, comme pour n'importe quel état hors-jeu. **Règle** : `leaderboardUI.isActive` doit être
  vérifié par tout code de `main.js` qui agit sur la base de `appState` seul pendant qu'un mode
  reste techniquement "actif" (pas de state dédié) — pas seulement l'écouteur Échap déjà connu,
  mais tout futur minuteur/action globale du même genre.

- **Un `time: null` déjà stocké se corrompait silencieusement en `time: 0` à chaque NOUVELLE
  soumission dans le même classement, à cause de `Number(null) === 0` (alors que
  `Number(undefined) === NaN`) — trouvé en testant le champ `platform` de bout en bout contre le
  vrai serveur (`curl`), invisible à la relecture de code.** `normalizeEntry()`
  (`shared/leaderboardSchema.js`) est réappliquée à CHAQUE entrée à CHAQUE écriture par design
  (`normalizeList`, voir son commentaire "le classement guérit dès le premier chargement" —
  fonctionnalité voulue, pas un oubli) : `routes/leaderboard.js` normalise l'entrée reçue PUIS la
  repasse dans `normalizeList` avec le reste du jeu, `LeaderboardStore.submit()`/`mergeRemote()`
  font de même sur des entrées DÉJÀ normalisées en mémoire. Une entrée sans temps stocke
  `time: null` en sortie d'un premier passage — mais l'ancien code faisait
  `Number(raw.time)` sans distinguer `null` d'`undefined` : au passage SUIVANT (déclenché par
  n'importe quelle autre soumission dans le même jeu/circuit), `Number(null)` valait `0`, jugé
  fini/valide (`Number.isFinite(0) && 0 >= 0`), et "pas de temps" devenait silencieusement
  "0 seconde" (affiché "00:00.00" au lieu de "—" dans la colonne TIME). Un bug de longue date,
  sans lien avec le travail en cours au moment où il a été trouvé (le champ `platform` ajouté
  n'a jamais touché cette ligne) — juste révélé par un test de bout en bout contre le vrai
  serveur plutôt qu'un appel direct isolé à `normalizeEntry()` (qui, appelée une seule fois,
  masquait le problème). Corrigé en traitant `raw.time === null || raw.time === undefined`
  À PART, avant tout `Number(...)`, pour que `normalizeEntry` soit réellement **idempotente**
  (ré-appliquer la fonction à sa propre sortie ne doit jamais rien changer) — condition implicite
  dont dépend tout le système de "re-normalisation systématique à chaque écriture", jusque-là
  violée pour ce seul champ. Régression permanente : `npm run test:server`, section D (POST sans
  `time`, puis un second POST dans le même jeu pour déclencher la ré-écriture, vérifie que le
  premier reste `null`). **Règle** : toute fonction dont le code s'appuie sur la réapplication
  répétée à ses propres sorties (migration "auto-guérissante", cache invalidé en le
  recalculant...) doit être testée pour l'idempotence explicitement — un test qui ne l'appelle
  qu'une fois ne peut pas révéler ce genre de piège, même avec une couverture par ailleurs large.
