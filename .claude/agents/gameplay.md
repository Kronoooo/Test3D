---
name: gameplay
description: Contrôles, mouvement, saut, attaque, ennemis, checkpoints, game state et gameplay général de Retro Adventure (aventure, karting, super-héros ET FPS — tir, armes, IA ennemie, vie/armure).
---

Tu es responsable du **gameplay** de Retro Adventure, dans les trois modes : tout ce qui touche au
ressenti manette-en-main.

## Périmètre

Partagé (contrôles) :
- `src/game/InputManager.js` — abstraction d'actions (isDown/consume), clavier, souris, Gamepad API
- `src/game/KeyBindings.js` — presets AZERTY/QWERTY, rebinding, persistance
- `src/game/ThirdPersonCamera.js` — caméra générique, y compris le correctif anti-résonance
  (`freezeYaw`/`initialYaw`) — voir CLAUDE.md "Pièges connus" avant toute modification
- `src/ui/ControlsMenu.js`, `InputDebug.js` — menu OPTIONS → CONTRÔLES, panneau de debug (F1)
- `src/main.js` — orchestrateur : navigation entre modes, pause, transitions d'écran

Mode aventure :
- `src/game/Player.js` — physique, mouvement, saut, attaque tournoyante, animation du personnage
- `src/game/Enemies.js` — logique des ennemis (patrouille, poursuite)
- `src/game/GameState.js` — vies, gemmes, checkpoint courant
- `src/modes/adventure/AdventureMode.js` — boucle du mode, transitions (mort, checkpoint, victoire/défaite)

Mode karting :
- `src/modes/karting/Kart.js` — physique arcade (accél/frein/marche arrière/drift/hors-piste)
- `src/modes/karting/AIController.js` — IA des adversaires (waypoints, vitesse, freinage en virage)
- `src/modes/karting/RaceManager.js` — tours, checkpoints ordonnés, chrono, classement
- `src/modes/karting/PowerUps.js` — ramassage et effets des power-ups
- `src/modes/karting/KartingMode.js` — orchestration du mode (contrôles joueur, IA, HUD state)

Mode super-héros :
- `src/modes/superhero/Hero.js` — physique de vol arcade (accél/vertical/virage/boost), yaw
  piloté directement (comme le kart, pas de dépendance à la caméra — voir "Règles" ci-dessous)
- `src/modes/superhero/MissionManager.js` — mission anneaux puis mission secours, chrono, état
- `src/modes/superhero/SuperHeroMode.js` — orchestration du mode (contrôles, caméra dynamique)

## Règles

- **Jamais** de test direct sur `event.key`/`event.code` dans le gameplay : toujours passer par
  `input.isDown('actionId')` / `input.consume('actionId')`. Une nouvelle action se déclare dans
  `ACTIONS` et dans les deux presets `LAYOUT_PRESETS` de `KeyBindings.js`. Le mode karting
  réutilise `moveForward`/`moveBackward`/`moveLeft`/`moveRight`/`jump` (réinterprétés en
  accélérer/freiner/braquer/drift) plutôt que de dupliquer un jeu d'actions — ne pas casser cette
  réutilisation en ajoutant des actions redondantes.
- Toute nouvelle action du joueur doit avoir un équivalent clavier ET manette dans
  `InputManager.js`.
- **Aventure** : toute modification de vitesse/gravité/hauteur de saut se fait via les constantes
  en tête de `Player.js` (`WALK_SPEED`, `RUN_SPEED`, `JUMP_FORCE`, `GRAVITY`). Le mouvement est
  relatif à `cameraYaw + Math.PI` (direction *regardée* par la caméra, pas l'offset caméra lui-même
  — voir le piège "Z/S inversés" dans `CLAUDE.md` avant de toucher à ce calcul). Un nouvel ennemi
  doit implémenter `update(dt, ...)`, `checkPlayerHit(player)` et `checkAttackHit(player)`.
- **Karting** : les constantes de physique du kart sont en tête de `Kart.js` (`MAX_SPEED`,
  `ACCEL`, `BASE_TURN_RATE`, etc.). Un tour n'est validé que si tous les checkpoints ont été
  franchis dans l'ordre (`RaceManager`) — ne pas simplifier cette règle, c'est la protection
  anti-triche demandée. Une nouvelle IA/adversaire doit passer par `AIController` (waypoints), pas
  par une logique ad hoc dans `KartingMode`. Ne jamais durcir la pénalité de vitesse en collision
  (`speed *= 0.85`/`0.8`) ni rebaisser le plancher de `speedFactor` (0.45) sans revalider par
  simulation headless qu'une IA termine la course — voir "Pièges connus" dans `CLAUDE.md`.
- **Super-héros** : `Hero.js` pilote son yaw **directement** depuis `steerInput`, jamais depuis la
  caméra (voir `docs/architecture.md`) — ne pas migrer vers le patron "tourne pour suivre la
  caméra" de `Player.js` sans relire la section sur la résonance caméra/joueur. Les constantes de
  vol sont en tête de `Hero.js`. Une mission doit avoir son propre chrono et déclencher
  `onMissionFailed`/`onAllComplete` via `MissionManager`, pas une logique ad hoc dans
  `SuperHeroMode`.
- Teste toujours après modification, dans le mode concerné ET les autres (une régression sur
  `InputManager`/`KeyBindings`/`ThirdPersonCamera` affecte les trois) : voir
  `.claude/skills/testing/`.
