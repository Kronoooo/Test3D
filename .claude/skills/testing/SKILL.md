---
name: testing
description: Comment vérifier qu'une modification n'a pas cassé Retro Adventure (pas de tests automatisés — checklist manuelle). À charger avant de conclure qu'une modification est terminée.
---

# Vérifier une modification — Retro Adventure

Il n'y a pas de suite de tests automatisés pour ce prototype. La vérification est manuelle,
mais systématique.

## 1. Le build passe

```bash
npm run build
```

Doit se terminer sans erreur. Ceci attrape les imports cassés, exports manquants, erreurs de
syntaxe — la première chose à vérifier, la moins chère.

## 2. Le jeu se lance

```bash
npm run dev
```

Ouvrir l'URL affichée. Vérifier dans la console navigateur qu'il n'y a **aucune erreur** au
chargement ni pendant le jeu (les warnings Three.js sur les extensions WebGL sont normaux et
peuvent être ignorés).

## 3. Checklist de gameplay (selon ce que la modification touche)

**Toujours** (tout changement dans `src/game/` partagé ou `src/main.js`) :
- Menu principal → les 4 boutons de mode (AVENTURE, KARTING, SUPER HERO, FPS) + OPTIONS
  fonctionnent.
- Échap met en pause dans les quatre modes et CONTINUER restaure exactement l'état (position,
  vitesse, chrono/vie/munitions) — pas de téléportation ni de reset.
- AZERTY (Z=avancer, S=reculer, Q=gauche, D=droite) et QWERTY fonctionnent dans les quatre modes ;
  un rebinding dans OPTIONS → CONTRÔLES est respecté par tous.
- OPTIONS → CONTRÔLES : la liste défile si besoin (14 actions désormais) et le bouton ← RETOUR en
  bas reste atteignable et fonctionnel, dans les deux sens (depuis le menu ET depuis la pause).

**Mode aventure** (tout changement dans `src/modes/adventure/` ou les fichiers qu'il utilise) :
- MODE AVENTURE → le personnage apparaît en zone de départ.
- Les touches de déplacement avancent/reculent/tournent dans la bonne direction relative à la
  caméra (voir le piège "Z/S inversés" dans `CLAUDE.md` si un doute survient ici).
- Courir (visible : plus rapide + animation de jambes plus rapide), sauter (gravité ramène au sol
  correctement), attaquer (rotation visible + arme visible brièvement + particules).

**Si `Player.js`/`Collision.js` modifiés** :
- Le joueur reste bien sur une plateforme immobile (ne traverse pas, ne flotte pas).
- Le joueur tombe correctement dans un précipice et meurt (`FALL_DEATH_Y` dans `main.js`).
- Pas de blocage/tremblement au bord d'une plateforme.

**Si `Level.js` modifié** :
- Tous les précipices ajoutés/modifiés restent franchissables au saut (avec ou sans course).
- La plateforme mobile et la plateforme qui tombe fonctionnent (déplacement visible, chute puis
  reset après ~3.5s pour la plateforme qui tombe).
- Chaque nouvelle gemme est atteignable et incrémente bien le compteur du HUD au contact.
- Les checkpoints se déclenchent une seule fois et mettent à jour le point de respawn.

**Si `Enemies.js` modifié** :
- L'ennemi patrouilleur fait des allers-retours réguliers entre ses deux points.
- L'ennemi poursuiveur détecte le joueur dans son rayon et retourne à sa position d'origine
  sinon.
- L'attaque du joueur élimine l'ennemi (petite animation de disparition + son).
- Le contact avec un ennemi vivant fait perdre une vie et respawn le joueur au checkpoint.

**Si `ThirdPersonCamera.js` modifié** :
- La caméra suit le joueur sans à-coups ni tremblement.
- La caméra ne traverse pas les plateformes proches (raycast anti-clipping).
- L'orbite manuelle (clic droit/molette + souris) fonctionne et revient doucement derrière le
  joueur quand on relâche.

**Mode karting** (tout changement dans `src/modes/karting/`) :
- MODE KARTING → décompte 3-2-1-GO, les 4 karts sont visibles sur la grille de départ.
- Accélérer/freiner/marche arrière/braquer répondent correctement ; le frein à main (drift)
  fait glisser le kart et un mini-turbo se déclenche après un drift soutenu.
- Sortir de la piste ralentit le kart (indicateur "HORS PISTE" à l'écran).
- **Si `Circuit.js` modifié** : le tracé reste franchissable à haute vitesse (pas de virage trop
  serré pour `TRACK_WIDTH`), les barrières/décor suivent bien le nouveau tracé.
- **Si `RaceManager.js` modifié** : un tour n'est compté QUE si tous les checkpoints ont été
  franchis dans l'ordre — tester explicitement qu'un demi-tour sur la ligne de départ/arrivée ne
  compte PAS comme un tour (c'est la protection anti-triche demandée, la régression la plus facile
  à introduire silencieusement ici).
- **Si `AIController.js` modifié** : les 3 IA suivent le circuit sans se bloquer, prennent les
  virages, et au moins une IA peut terminer la course.
- **Si `PowerUps.js` modifié** : chacun des 4 power-ups (boost, bouclier, missile, piège) a un
  effet observable quand on le ramasse et l'utilise (touche `usePower`).
- La course se termine après le nombre de tours prévu, l'écran de résultats affiche un classement
  cohérent, et REJOUER relance une course fraîche.

**Mode super-héros** (tout changement dans `src/modes/superhero/`) :
- Décollage : Z/S/Q/D déplacent bien le héros dans les 4 directions (yaw direct, pas relatif à la
  caméra — pas de résonance possible ici, voir CLAUDE.md), Espace fait monter, Ctrl fait descendre.
- Shift déclenche le boost (vitesse augmentée, caméra qui recule légèrement, FOV qui s'élargit).
- Le héros ne traverse pas les immeubles (collision AABB simple) et ne descend jamais sous
  l'altitude minimale.
- **Si `MissionManager.js` ou `City.js` modifié** : le parcours d'anneaux reste franchissable sans
  collisions excessives contre les immeubles (voir "Méthode de diagnostic headless" ci-dessous) ;
  les anneaux se valident dans l'ordre ; la mission de secours s'enchaîne après le dernier anneau ;
  dépasser le temps déclenche bien l'écran d'échec.

**Mode FPS** (tout changement dans `src/modes/fps/` ou les fichiers qu'il utilise) :
- Cliquer sur le canvas capture bien la souris (pointer lock) ; la visée suit la souris sans à-coup.
- Déplacement/strafe/sprint/saut répondent correctement ; chute mortelle dans le vide (sous
  l'ascenseur par exemple).
- Tir principal (clic gauche/touche `attack`) et tir secondaire visé (clic droit/`secondaryFire`,
  dispersion réduite) touchent bien murs et ennemis ; changement d'arme (1/2/3) seulement pour une
  arme déjà trouvée.
- **Si `Enemies.js` modifié** : les 3 types (mêlée, distance, lourd) détectent/poursuivent/attaquent
  correctement ; le type `ranged` n'attaque pas à travers un mur (ligne de vue).
- **Si `FPSLevel.js` modifié** : tester une traversée complète départ → sortie (clé rouge → porte
  rouge → couloir piège → zone de combat → secret → ascenseur → clé bleue → porte bleue → salle du
  boss) sans trou de collision ni blocage — voir "Méthode de diagnostic headless" ci-dessous, un
  script de ce type a déjà servi à vérifier ce niveau précis.
- Le piège (sol toxique) doit se comprendre comme dangereux AVANT d'y marcher (panneaux + rayures
  visibles à distance, bulles émises même sans le joueur à proximité).
- Ramassage vie/armure/munitions/arme à énergie a un effet observable ; l'armure absorbe une
  majorité des dégâts tant qu'il en reste.
- **Si `Boss.js` modifié** : entrer dans la salle finale déclenche bien le boss (rugissement, barre
  de vie qui apparaît au HUD) ; ses attaques mêlée/distance/charge sont toutes identifiables avant
  de toucher (léger "tell" visuel pendant le windup) ; le tirer dessus fait bien baisser sa barre
  de vie ; sa mort affiche un feedback net (particules, son, message HUD) ET, après le court
  délai prévu, déclenche la victoire — **vérifier explicitement qu'atteindre la salle finale SANS
  vaincre le boss ne termine PAS le niveau** (c'est la garantie demandée : le boss doit être
  réellement nécessaire, pas contournable).
- Une mort (combat ET chute) affiche ÉLIMINÉ avec la bonne cause ET un score ; le boss vaincu
  affiche ZONE SÉCURISÉE avec un score cohérent (kills/secret/boss/dégâts, voir CLAUDE.md section
  Leaderboard). RÉESSAYER/REJOUER et MENU PRINCIPAL réinitialisent bien l'état (nouvelle instance
  `FPSMode`, niveau et boss reconstruits).
- Pause (Échap) puis CONTINUER re-capture la souris automatiquement, sans clic supplémentaire sur
  le canvas.

**Leaderboard** (tout changement dans `src/game/Leaderboard.js`, `src/ui/LeaderboardUI.js`,
`src/net/LeaderboardSync.js`, ou les callbacks de fin de partie dans `main.js`) :
- Terminer une partie avec un score qui entre dans le top 10 du jeu concerné affiche l'overlay
  NEW HIGH SCORE ; un score qui n'y entre pas ne l'affiche pas.
- Saisie du pseudo : lettres/chiffres seulement, majuscules à l'affichage, Retour arrière efface,
  Entrée désactivée sous 3 caractères puis valide, Échap annule sans rien enregistrer.
- Le score enregistré apparaît dans le bon classement, jamais dans celui d'un autre jeu ; recharger
  la page conserve le classement (`localStorage`).
- MENU PRINCIPAL → LEADERBOARD → un jeu → top 10 → ← RETOUR (deux niveaux) fonctionne ; le bouton
  LEADERBOARD de chaque écran de fin de partie ouvre directement le classement du bon jeu et
  ← RETOUR ramène au menu principal (pas à l'écran de fin déjà quitté) ; le bouton LEADERBOARD du
  menu **pause** ouvre directement le classement du jeu en pause et ← RETOUR ramène à la pause
  (pas au menu — la partie ne doit jamais être abandonnée par ce chemin).
- **IMPORTANT — vérifier VISUELLEMENT que l'écran s'affiche réellement**, pas seulement que le
  clic ne provoque pas d'erreur console : un bug de spécificité CSS a déjà rendu les écrans
  leaderboard invisibles (poussés hors du viewport par une règle `position` en trop) alors que
  tout l'état JS/DOM était correct — voir `CLAUDE.md`, "Pièges connus". `element.isVisible()`/
  `classList` ne suffisent pas à détecter ce genre de bug.
- Backend optionnel (`npm run server`, voir `docs/backend.md`) : **serveur éteint**, tout doit
  fonctionner comme en local pur (repli silencieux, jamais d'erreur/blocage visible) ;
  **serveur allumé**, un score soumis doit être retrouvable depuis un 2e onglet après réouverture
  de LEADERBOARD (fusion, pas d'écrasement).

## 4. Conditions de fin de partie

- **Aventure** : perdre 3 vies → écran Game Over avec le bon décompte de gemmes ; atteindre la
  zone d'arrivée → écran Victoire. RÉESSAYER et MENU PRINCIPAL fonctionnent et réinitialisent bien
  l'état (nouvelle instance `AdventureMode`, niveau reconstruit).
- **Karting** : nombre de tours prévu atteint → écran de résultats avec classement. REJOUER et
  MENU PRINCIPAL fonctionnent et réinitialisent bien l'état (nouvelle instance `KartingMode`,
  circuit reconstruit).
- **Super-héros** : les deux missions terminées → écran de victoire ; temps écoulé sur l'une des
  deux → écran d'échec. RÉESSAYER/REJOUER et MENU PRINCIPAL fonctionnent et réinitialisent bien
  l'état (nouvelle instance `SuperHeroMode`, ville et missions reconstruites).
- **FPS** : mort (combat ou chute) → écran ÉLIMINÉ avec la bonne cause et un score ; boss vaincu →
  écran ZONE SÉCURISÉE avec un score (atteindre la zone finale sans vaincre le boss ne termine PAS
  le niveau). RÉESSAYER/REJOUER et MENU PRINCIPAL fonctionnent et réinitialisent bien l'état
  (nouvelle instance `FPSMode`, niveau et boss reconstruits, vie/armure/munitions/clés remises à
  zéro).
- **Tous les modes** : un score qui entre dans le top 10 déclenche l'overlay NEW HIGH SCORE juste
  après l'écran de fin ; le classement se retrouve ensuite dans LEADERBOARD (menu principal) sous
  le bon jeu, et survit à un rechargement de la page.

## Méthode de diagnostic headless (bugs de mouvement/physique/IA)

Pour un bug qui touche au mouvement, à la physique ou à l'IA et qui est difficile à confirmer à
l'œil (ex. "les contrôles semblent bizarres", "l'IA a l'air lente"), écrire un script Node qui
importe directement les classes du jeu plutôt que de deviner depuis la lecture du code :

```js
globalThis.window = { addEventListener(){}, removeEventListener(){} };
import * as THREE from 'three';
import { Player } from './src/game/Player.js'; // ou Kart.js, Hero.js, Circuit.js, City.js...
// ... construire une scène THREE.Scene() minimale, simuler N frames avec des inputs
// synthétiques, logger position/vitesse/état à intervalles réguliers.
```

Ces classes n'ont aucune dépendance WebGL réelle (elles construisent des objets Three.js mais ne
les rendent jamais) — seul `window` (et parfois `document`/`performance`) doit être stubbé en
global. C'est ainsi qu'ont été diagnostiqués et vérifiés la résonance caméra/joueur, le blocage de
l'IA karting contre les barrières, l'anneau du mode super-héros piégé dans un pâté d'immeubles
denses, et — même méthode, côté FPS — la géométrie complète de `FPSLevel.js` (un "marcheur"
utilisant les vraies `findGroundY`/`isWallBlocked` de `Collision.js` traverse tout le niveau
départ → sortie en simulant des secondes de jeu ; `FirstPersonCamera.js` n'a pas besoin d'être
simulée pour ce genre de vérification, seule la géométrie/collision du niveau compte) (voir
CLAUDE.md, "Pièges connus", pour le détail de chacun). Supprimer le script une fois le diagnostic
terminé (ne pas le laisser traîner dans le dépôt).

## Méthode de diagnostic visuel/CSS (bug "invisible" alors que l'état JS est correct)

Un bug de rendu (écran qui ne s'affiche pas, contenu invisible, mauvais positionnement) peut
passer TOUS les contrôles habituels — `npm run build`, `npm run test:input`, aucune erreur dans
la console, `appState`/`classList` corrects — parce qu'aucun de ces contrôles ne calcule le
layout CSS réel. C'est arrivé pour de vrai : les écrans leaderboard étaient poussés hors du
viewport par une règle CSS plus spécifique (`#screen-leaderboard-select { position: relative }`)
qui écrasait silencieusement le `position: absolute` de `.screen` — voir `CLAUDE.md`, "Pièges
connus", pour le détail.

Si un bug "invisible à la lecture du code/des logs" est suspecté après plusieurs correctifs qui
n'ont rien changé au symptôme rapporté : installer Playwright **temporairement**, hors du dépôt
(`npm init -y && npm install playwright --no-save` dans un dossier scratch, jamais dans
`package.json`), et écrire un script jetable qui charge la vraie page dans un Chromium headless,
rejoue le scénario exact rapporté, et capture `page.screenshot()` + `getComputedStyle(el)` +
`document.elementFromPoint(x, y)` avant/après. Ça révèle en quelques minutes des bugs de layout
qu'aucune quantité de relecture de code ou de vérification d'état DOM ne peut trouver. Supprimer
Playwright et le script une fois le diagnostic terminé (voir "Ce qu'il ne faut pas faire"
ci-dessous — cette installation temporaire n'est pas une exception à cette règle, elle ne touche
jamais `package.json`).

## Ce qu'il ne faut pas faire

- Ne pas introduire un framework de test (Vitest, Playwright...) **comme dépendance permanente**
  pour ce prototype sans demande explicite — la checklist ci-dessus est le contrat de qualité
  actuel du projet. Une installation *temporaire* et *hors dépôt* pour diagnostiquer un bug visuel
  autrement introuvable (voir "Méthode de diagnostic visuel/CSS" ci-dessus) n'enfreint pas cette
  règle tant qu'elle ne touche jamais `package.json`/`package-lock.json` et est supprimée après
  usage.
