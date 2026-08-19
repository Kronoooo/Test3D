---
name: game-development
description: Conventions générales de développement de Retro Adventure (architecture multi-mode, game loop, game state, collisions, entités, niveaux/circuits). À charger avant toute modification structurelle du jeu.
---

# Conventions de développement — Retro Adventure

## Architecture multi-mode

Le projet contient quatre modes (aventure, karting, super-héros, FPS), chacun une classe autonome
(`AdventureMode`/`KartingMode`/`SuperHeroMode`/`FPSMode`) avec sa propre `THREE.Scene`, exposant
`update(dt)`, `.scene` et `dispose()`. `main.js` est l'**orchestrateur** : il ne connaît que cette
interface, gère la machine à états de l'application (menu/mode actif/options/pause) et la
navigation entre écrans. Voir `docs/architecture.md` pour le raisonnement complet, et `CLAUDE.md`
pour le détail des fichiers. Un mode ne doit jamais avoir besoin de connaître l'existence d'un
autre mode. **Un mode nouvellement créé n'est réellement jouable qu'une fois câblé jusqu'au bout
dans `main.js`** (bouton menu, HUD, écrans de fin, pause, restart, boucle `animate()`) — voir
CLAUDE.md, "Architecture multi-mode" et "Pièges connus" pour un cas concret où `FPSMode` est resté
complet mais invisible faute de ce dernier câblage.

## Game loop

Une seule boucle dans `src/main.js` :

```
requestAnimationFrame(animate) -> dt = clock.getDelta() (plafonné à 0.05s)
  -> selon appState : activeMode.update(dt) puis HUD du mode si besoin
  -> renderer.render(activeMode.scene, camera)  // ou pausedMode.scene si en pause
```

Tout nouveau système de jeu (nouvelle mécanique, nouveau type d'entité) s'intègre dans
`update(dt)` **du mode concerné**, pas dans la boucle de `main.js`.

## Game state

- **Aventure** : `src/game/GameState.js` est la seule source de vérité pour vies/gemmes/checkpoint,
  possédée par `AdventureMode`. Le HUD (`ui/HUD.js`) ne fait que lire cet état.
- **Karting** : l'état de course (tours, checkpoints, temps, classement) vit dans les instances de
  `Kart` (progression individuelle) et `RaceManager` (classement global, chronomètre). Le HUD
  (`ui/KartingHUD.js`) lit `KartingMode.getHudState()`, une snapshot construite à la demande — ne
  pas dupliquer cet état ailleurs.
- **Super-héros** : l'état de mission (phase, anneaux, chrono) vit dans `MissionManager`. Le HUD
  (`ui/SuperHeroHUD.js`) lit `SuperHeroMode.getHudState()`, même patron snapshot que le karting.
- **FPS** : vie/armure/clés vivent dans `FPSPlayer`, munitions/arme courante dans `WeaponSystem`.
  Le HUD (`ui/FPSHUD.js`) lit `FPSMode.getHudState()`, même patron snapshot.

Ne pas partager d'état de jeu entre les modes : chacun a le sien, remis à zéro à chaque lancement
(voir "Gestion des niveaux/circuits" ci-dessous).

## Système de collision

- **Aventure** — voir `src/game/Collision.js`. Deux briques : AABB verticales (`Box`,
  `findGroundY`, `isWallBlocked`) pour le sol/plafond/murs, cercles 2D (`circleOverlap`) pour tout
  le reste (ennemis, attaque, collectibles, checkpoints).
- **Karting** — pas de collision de mesh : la position d'un kart est projetée sur la courbe du
  circuit (`getTrackProgress` dans `Circuit.js`) pour déterminer l'altitude à suivre et l'écart
  hors-piste ; les interactions (checkpoints, power-ups, projectiles) utilisent de simples tests
  de distance au carré (cercles 2D), comme en aventure.
- **Super-héros** — AABB simple contre les immeubles (pas de `Collision.js`, la ville n'a pas de
  sol/plafond au sens aventure) ; anneaux/civil/base testés par distance au carré.
- **FPS** — réutilise directement `Collision.js` (`Box`/`findGroundY`/`isWallBlocked`), même
  patron que l'aventure : le niveau (`FPSLevel.js`) pose ses murs/sols/portes comme entrées
  `{ box, solid, wall }` dans le même tableau `solids` consommé par ces fonctions.

Ne pas introduire de bibliothèque physique tierce dans aucun des modes — ces briques maison
couvrent le besoin (plateformes plates / piste à voie unique / AABB immeubles / couloirs-salles).

## Entités

Chaque entité vivante expose au minimum :

- `position: THREE.Vector3`
- `mesh: THREE.Object3D` ajouté à la scène
- `update(dt, ...)` appelée chaque frame de jeu

Les ennemis aventure (`Enemies.js`) exposent en plus `alive`, `checkPlayerHit(player)` et
`checkAttackHit(player)`. Les karts (`Kart.js`) exposent `setControls(throttle, steer, drift)` et
laissent `update(dt, circuit)` gérer physique + suivi de piste ; l'IA (`AIController`) pilote un
kart de la même façon qu'un joueur (même `setControls`), pas via une API parallèle. Les ennemis FPS
(`Enemies.js` du mode FPS, classe `FPSEnemy`) exposent `alive`, `hitbox` (mesh séparé du mesh
visuel, ciblé par le raycast des armes) et `takeDamage(amount)`, et suivent une FSM
idle/chase/attack/hurt/death plutôt que le patron patrouilleur/poursuiveur de l'aventure.

## Événements de jeu

Pas de système d'event bus : les transitions importantes (mort, checkpoint, collecte, victoire,
fin de course, échec/succès de mission) sont gérées par appel de fonction direct ou callback simple
(`onGameOver`/`onVictory` en aventure et FPS, `onFinish` en karting, `onFailed`/`onComplete` en
super-héros — exposés par les modes, appelés par `main.js`). Pour un prototype de cette taille, un
event bus ajouterait de l'indirection sans bénéfice réel.

## Gestion des niveaux / circuits

Un seul niveau aventure (`Level.js`), un seul circuit karting (`Circuit.js`), une seule ville
super-héros (`City.js`) et un seul niveau FPS (`FPSLevel.js`), tous définis entièrement en code.
Chaque mode est **recréé entièrement** à chaque lancement/relance (`new AdventureMode(...)` /
`new KartingMode(...)` / `new SuperHeroMode(...)` / `new FPSMode(...)`) plutôt que réinitialisé en
place — plus simple et sans risque d'état résiduel entre deux parties. Toujours appeler
`dispose()` sur l'instance précédente avant d'en créer une nouvelle (fait par `main.js`).

S'il faut un jour plusieurs niveaux/circuits/villes : transformer `buildLevel`/`buildCircuit`/
`buildFPSLevel` en fonction paramétrée par un id ou un petit objet de données, plutôt que dupliquer
le fichier. À documenter dans `docs/architecture.md` le jour où cette décision est prise.

**Exception — mode super-héros** : `City.js` a été scindé en deux fonctions distinctes.
`generateCityData(seed)` (dans `shared/cityGenerator.js`, ESM pur, aucun `THREE.*`) produit des
données 100% scalaires (`buildings: [{x,z,w,d,h,color,isLandmark}]`) ; `buildCityVisuals(scene,
cityData)` (dans `City.js`) construit les meshes à partir de ces données déjà résolues. C'est ce
qui a permis d'ajouter un backend optionnel qui génère `cityData` côté serveur (voir "Backend
optionnel" ci-dessous) sans dupliquer la logique de génération. Les 3 autres générateurs de
niveau (`Level.js`, `Circuit.js`, `FPSLevel.js`) n'ont **pas** ce découpage — ils mélangent
encore `Box`/mesh Three.js directement dans les structures consommées par `Collision.js` — donc
ne pas supposer que ce patron s'applique déjà partout avant de vérifier le fichier concerné.

## Backend optionnel

Un serveur Node/Express **optionnel** (`server/`, package isolé, jamais dans le bundle client)
existe pour deux usages précis : synchronisation en ligne du leaderboard, et génération de
villes côté serveur pour le mode super-héros uniquement (voir juste au-dessus). Voir `CLAUDE.md`
section "Backend optionnel" et `docs/backend.md` pour le détail. Invariant à ne jamais casser :
**le jeu doit rester 100% jouable si ce serveur est éteint ou injoignable** — tout appel réseau
côté client (`src/net/LeaderboardSync.js`/`CityClient.js`) a un timeout court et un repli local
silencieux, jamais d'exception visible ni de blocage.

## Sauvegarde

Aucune sauvegarde de progression de partie (tout redémarre à zéro à chaque lancement d'un mode).
Les **préférences de contrôles** (`KeyBindingsStore`) et les volumes (`AudioManager`) restent
persistés uniquement en `localStorage`, sans équivalent serveur. Si une sauvegarde de progression
est ajoutée un jour, suivre le même principe de repli local que le leaderboard/les villes
(`localStorage` comme source de vérité immédiate, un backend strictement optionnel en plus —
jamais un prérequis pour jouer).
