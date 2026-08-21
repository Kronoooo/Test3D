# Retro Adventure

## Description

Cinq prototypes de jeu 3D jouables dans le navigateur, avec une direction artistique low-poly
inspirée des jeux 3D PS1/N64 (brouillard, formes simples, ombres dures, pas de photoréalisme) :

- **Mode Aventure** : platformer 3e personne dans une jungle tropicale low-poly, avec un héros
  original façon "bandicoot cartoon" — plateformes, précipices, ennemis, collectibles,
  checkpoints, zones de départ/arrivée.
- **Mode Karting** : course arcade façon PS1 sur 3 circuits distincts (urbain/montagne/nocturne),
  mode championnat en 3 courses, 8 karts par course (joueur + 7 rivaux IA à personnalité), tours
  chronométrés, checkpoints anti-triche, power-ups.
- **Mode Super-héros** : vol 3D arcade au-dessus d'une petite ville rétro — parcours d'anneaux
  chronométré puis mission de secours, inspiré des jeux de super-héros volants N64.
- **Mode FPS** : tir à la première personne old-school inspiré de Quake/Doom/Quake II — un niveau
  en couloirs/salles (clés, portes, secret, ascenseur), 3 armes, 3 types d'ennemis, un boss,
  jusqu'à la sortie.
- **Mode Rythme** : jeu de rythme arcade néon à 4 lanes (Q/S/D/F en AZERTY) — notes synchronisées
  sur l'horloge audio (`AudioContext`, jamais un timer), jugements PERFECT/GREAT/GOOD/MISS,
  combo/score/précision, 3 morceaux intégrés (audio 100% synthétisé) + support de tes propres mp3
  (voir [docs/rhythm.md](./docs/rhythm.md)).

## Technologies

- [Three.js](https://threejs.org/) pour le rendu 3D (WebGL)
- [Vite](https://vitejs.dev/) pour le développement et le build
- JavaScript vanilla (ES modules), HTML5, CSS3
- WebAudio API pour les sons et la musique (générés par code, sans fichiers audio)
- **Backend optionnel** : petit serveur Node/Express (`server/`, package isolé) pour un
  leaderboard partagé en ligne et des villes générées à la demande côté serveur (mode
  Super-héros) — voir [docs/backend.md](./docs/backend.md). Le jeu reste **100% jouable sans
  lui** : rien n'est bloquant ni visible s'il est éteint.

## Installation

```bash
npm install
```

## Lancement

```bash
npm run dev
```

Puis ouvrir l'URL affichée (par défaut http://localhost:5173) dans un navigateur. Le menu
principal permet de choisir AVENTURE, KARTING, SUPER HERO, FPS ou RHYTHM, ou d'ouvrir les
OPTIONS. Échap met le jeu en pause à tout moment (CONTINUER / RECOMMENCER / OPTIONS / RETOUR AU
MENU) dans les cinq modes. `F1` ouvre un petit panneau de debug affichant l'état des touches de
déplacement en direct.

Build de production :

```bash
npm run build
npm run preview
```

### Backend optionnel (leaderboard en ligne + villes générées côté serveur)

Facultatif — le jeu fonctionne normalement sans cette étape. Dans un second terminal :

```bash
npm install --prefix server   # une seule fois
npm run server                 # http://localhost:3001
```

`npm run dev` proxifie déjà `/api/*` vers ce serveur (voir `vite.config.js`). Détails complets,
justification du périmètre (pourquoi seul le mode Super-héros a des niveaux procéduraux
serveur) et déploiement en production dans [docs/backend.md](./docs/backend.md).

## Contrôles

Les contrôles s'adaptent au layout clavier (**AZERTY** et **QWERTY** pris en charge nativement,
détection automatique best-effort au premier lancement) et sont entièrement reconfigurables
depuis **OPTIONS → CONTRÔLES** dans le menu principal (aussi accessible depuis le menu pause en
jeu, touche **Échap**) — un bouton **← RETOUR** en bas de la liste (qui défile si besoin) ramène à
OPTIONS. Les cinq modes partagent le même jeu de touches, réinterprété différemment selon le
mode (voir `CLAUDE.md`, "Contrôles multi-modes") ; le mode Rythme utilise 4 touches dédiées
(Q/S/D/F en AZERTY) plutôt qu'une réinterprétation des touches de déplacement, voir le tableau
ci-dessous et [docs/rhythm.md](./docs/rhythm.md).

| Action                             | QWERTY (défaut)   | AZERTY (défaut) | Manette              |
|-------------------------------------|--------------------|-------------------|------------------------|
| Avancer / Accélérer                    | W                    | Z                   | Stick gauche             |
| Reculer / Freiner / Ralentir              | S                    | S                   | Stick gauche             |
| Gauche / Droite (+ souris en FPS)          | A / D                  | Q / D                 | Stick gauche             |
| Courir (aventure) / Boost (super-héros) / Sprint (FPS) | Maintenir Shift | Maintenir Shift | Bouton R (index 10) |
| Saut (aventure/FPS) / Drift (karting) / Monter (super-héros) | Espace   | Espace                | A / Croix (index 0)     |
| Descendre (super-héros)                        | Ctrl                   | Ctrl                  | —                        |
| Attaquer tournoyant (aventure) / Tir principal (FPS) | Q ou clic gauche | A ou clic gauche | X / Carré (index 2)  |
| Tir secondaire visé (FPS)                        | F ou clic droit          | F ou clic droit          | —                        |
| Changer d'arme (FPS)                              | 1 / 2 / 3                  | 1 / 2 / 3                   | —                        |
| Utiliser l'objet (karting)                         | E                          | E                          | X / Carré (index 2)     |
| Lanes 1 à 4 (Rythme)                                   | A / S / D / F                | Q / S / D / F                | —                        |
| Orbiter la caméra                                    | Clic droit/molette + souris | (idem)                   | —                        |
| Pause                                                  | Échap                        | Échap                        | —                        |
| Recommencer (maintenir ~0.6s en jeu, immédiat en pause) | R                          | R                           | —                        |

Chaque touche (hors clic souris et manette) peut être réassignée individuellement dans le menu
Contrôles ; les préférences sont sauvegardées automatiquement (`localStorage`) et restaurées au
prochain lancement, dans les cinq modes. En FPS, la visée à la souris (pointer lock) n'est pas
une touche reconfigurable, comme l'orbite caméra à la souris des trois autres modes à caméra 3e
personne (le mode Rythme n'a pas de caméra pilotable du tout, voir `CLAUDE.md`).

## Architecture

Voir [CLAUDE.md](./CLAUDE.md) pour le détail des fichiers, des conventions, du système de course
et des missions de vol. En résumé :

- `src/main.js` — orchestrateur : menu principal, navigation entre modes, pause, boucle de rendu
- `src/game/` — briques partagées : rendu, contrôles, caméra, collisions, particules, végétation/props, leaderboard
- `src/modes/adventure/` — mode plateforme (niveau, joueur, ennemis, état de jeu)
- `src/modes/karting/` — mode course (circuit, kart, IA, power-ups, gestion de course)
- `src/modes/superhero/` — mode vol (ville, héros, missions anneaux + secours) — la génération des
  *données* de ville (immeubles) est séparée de leur construction visuelle, voir `shared/` ci-dessous
- `src/modes/fps/` — mode tir 1re personne (niveau, joueur, armes, ennemis, boss)
- `src/modes/rhythm/` — mode rythme (horloge audio, jugement des notes, chart/song manager,
  synthé des morceaux intégrés) — voir [docs/rhythm.md](./docs/rhythm.md)
- `src/ui/` — HUD des cinq modes, menu de contrôles, menu audio, leaderboard, sélection de
  chanson (Rythme), panneau de debug des inputs
- `src/audio/` — musique procédurale (`MusicEngine.js`) et sons (`AudioManager.js`)
- `src/net/` — client réseau du backend optionnel (`LeaderboardSync.js`, `CityClient.js`), avec
  repli local systématique si le serveur est absent
- `shared/` — logique pure (validation du leaderboard, génération de ville, registre des
  chansons du mode Rythme) partagée telle quelle entre le client et le serveur optionnel
- `server/` — backend optionnel (Express, package isolé) — voir [docs/backend.md](./docs/backend.md)

## Gameplay

### Mode Aventure
Marche, course, saut, attaque tournoyante, ramassage d'objets — incarne un héros bandicoot
cartoon original dans une jungle tropicale low-poly (voir CLAUDE.md, "Mode Aventure (jungle)").
Mort en tombant dans le vide ou en touchant un ennemi ; réapparition au dernier checkpoint. 3
vies ; à 0 vie, écran Game Over. Le niveau comprend plateformes à hauteurs variées (reskinnées en
ruines moussues/planches de bois), précipices (dont un habillé en ravine avec rivière), une
plateforme mobile, une plateforme qui s'effondre, un passage secret, une zone bonus, 2 checkpoints
(totems de pierre), 12 gemmes, 2 ennemis patrouilleurs et 1 poursuiveur, un décor dense (arbres/
palmiers/fougères/lianes/colonnes de ruine/lucioles ambiantes) avec un arrière-plan de collines
lointaines. Les attaques et collectes déclenchent un petit effet de particules et un son.

### Mode Karting
Un grand circuit (~560m) en boucle fermée, organisé en sections bien distinctes visuellement et
au tracé — ligne droite de départ, complexe de virages rapides, chicane technique, montée,
descente, longue ligne droite de retour, derniers virages — avec ligne de départ/arrivée,
barrières, décor (arbres, palmiers, rochers, plus minéral en montée/descente). 3 tours par défaut,
décompte 3-2-1-GO, chronomètre + meilleur tour, classement en temps réel. Le kart accélère, freine,
fait marche arrière, dérape (avec mini-turbo à la sortie d'un drift soutenu), et ralentit hors
piste. 3 adversaires IA suivent le circuit par waypoints avec une vitesse de pointe légèrement
différente (dépassements possibles). 4 power-ups : boost, bouclier (bloque le prochain effet
négatif), missile (ralentit un adversaire touché), piège (posé derrière soi). Un tour n'est validé
que si les 12 checkpoints répartis sur tout le circuit ont été franchis dans l'ordre (empêche de
tricher par demi-tour sur la
ligne). Écran de résultats avec classement et bouton pour rejouer.

### Mode Super-héros
Un héros original (costume, cape, masque) vole au-dessus d'une petite ville dense (immeubles de
hauteurs variées, rues en grille, parc, lampadaires, voitures garées, immeuble-repère). Vol
arcade : accélération/décélération, montée/descente directes, virage avec inclinaison visuelle,
boost (vitesse + recul caméra + léger FOV dynamique), légère inertie. Deux missions
enchaînées : un parcours de 10 anneaux à traverser dans l'ordre avant la fin du temps (avec
montées, descentes et virages entre les immeubles), puis une mission de secours (repérer un
civil, le récupérer, le ramener à la base). Écrans d'échec (temps écoulé) et de victoire. La
disposition des immeubles peut être générée par le [backend optionnel](./docs/backend.md) (ville
différente à chaque partie) ; sans serveur, une disposition locale fixe et identique à avant
prend le relais automatiquement — aucune différence de jouabilité, seulement de variété visuelle.

### Mode FPS
Un niveau en couloirs/salles inspiré Quake/Doom/Quake II (esthétique et gameplay, pas de copie),
à parcourir jusqu'à la sortie : clé rouge → porte rouge, couloir piège (sol toxique — panneaux
d'avertissement, rayures et bulles bien visibles avant d'y marcher) → zone de combat + branche
secrète (arme à énergie) → ascenseur → clé bleue → porte bleue → salle finale et son **boss**.
3 armes bien distinctes (pistolet, shotgun, fuseur à énergie — tir principal et tir secondaire
visé), 3 types d'ennemis (mêlée, distance, lourd) avec IA simple à états (idle/poursuite/attaque).
Le boss (barre de vie dédiée au HUD) attaque au corps à corps, à distance et par charge selon sa
vie restante, et est réellement nécessaire pour terminer le niveau — atteindre la sortie ne suffit
pas. Vie et armure (l'armure absorbe une majorité des dégâts tant qu'il en reste), munitions par
type d'arme, pickups de santé/armure/munitions, dégâts de chute. Vue à la première personne
pilotée à la souris (pointer lock), déplacement/sprint/saut au clavier. Mort (combat ou chute)
avec écran ÉLIMINÉ, boss vaincu avec écran ZONE SÉCURISÉE — les deux affichent un score.

### Mode Rythme
4 lanes (Q/S/D/F en AZERTY, A/S/D/F en QWERTY), notes qui filent vers une ligne de jugement dans
un décor "tunnel néon" low-poly. Timing basé exclusivement sur l'horloge `AudioContext` (jamais
un timer JS) : PERFECT (±50ms) / GREAT (±100ms) / GOOD (±160ms) / MISS, combo avec petit bonus de
score aux paliers de 10, jauge de vie (MISS uniquement), écran de fin avec rang S/A/B/C/D. 3
morceaux intégrés (audio 100% synthétisé, aucun mp3 nécessaire pour jouer) × 3 difficultés
chacun, plus le support pour ajouter tes propres mp3 (voir [docs/rhythm.md](./docs/rhythm.md)) —
le moteur de jugement ne change jamais, seul le chart JSON diffère. Calibration AUDIO OFFSET /
INPUT OFFSET en millisecondes depuis l'écran de sélection. Multitouch réel sur mobile (plusieurs
lanes en même temps).

### Score et leaderboard arcade
Chaque mode calcule un score à la fin d'une partie (gemmes/victoire en aventure, position/temps en
karting, succès de mission en super-héros, ennemis/boss/secret/dégâts en FPS, précision/combo en
Rythme). Si le score entre dans le **top 10** du classement concerné, un écran "NEW HIGH SCORE" à
la borne d'arcade demande un pseudo de 3 à 6 caractères (clavier, Retour arrière, Entrée, Échap
pour annuler). Un classement séparé par jeu (jamais mélangés) — le karting a un classement par
circuit, le Rythme un classement par **chanson ET difficulté** (généré automatiquement pour
chaque entrée de `shared/rhythmSongs.js`, voir [docs/rhythm.md](./docs/rhythm.md)) — persisté en
`localStorage` (source de vérité immédiate, toujours à jour même hors ligne), consultable à tout
moment depuis **MENU PRINCIPAL → LEADERBOARD**, depuis le **menu pause** en cours de partie, ou
directement depuis chaque écran de fin de partie. Si le [backend optionnel](./docs/backend.md)
est joignable, les scores se synchronisent aussi en ligne (fusionnés avec le classement local,
jamais en remplacement) — utile pour partager un classement entre plusieurs onglets/appareils.

### Audio
Une musique "house piano" énergique générée en direct par WebAudio (kick 4 temps, clap, hi-hats,
basse, arpèges de piano), avec un preset par mode (posé pour l'aventure, intense pour le karting,
plus aérien pour le super-héros, plus sombre/nerveux pour le FPS) — voir
`src/audio/MusicEngine.js`. Volumes musique/effets réglables dans **OPTIONS → AUDIO**, persistés
en `localStorage`. Effets sonores dédiés pour le saut, l'atterrissage, l'attaque, la collecte, les
checkpoints, la victoire/défaite, le drift, le boost, les power-ups, le départ de course, les tirs/
impacts/ennemis du FPS et les interactions de menu. Le mode Rythme ne passe pas par
`MusicEngine.js` : chaque chanson EST la musique du mode, jouée via sa propre horloge audio (voir
[docs/rhythm.md](./docs/rhythm.md)) plutôt qu'un morceau de fond en boucle.

## Assets

**Aucun asset externe n'est utilisé par défaut, dans aucun des cinq modes — y compris la musique
et les effets sonores.** Tous les modèles (personnages, ennemis, kart, héros, ville, armes/
ennemis FPS, décor du mode Rythme, végétation) sont des géométries Three.js assemblées par code
avec des matériaux de couleur unie (`flatShading`) — le mode FPS et le mode Karting font
exception pour la texture (`CanvasTexture` générée par code, toujours sans fichier image, voir
`CLAUDE.md` "Conventions de code") ; tous les sons et la musique sont générés procéduralement en
WebAudio, en temps réel — y compris les 3 morceaux intégrés du mode Rythme. Seule exception
**volontaire et documentée** : le mode Rythme accepte que l'utilisateur ajoute ses propres mp3
en local (`public/music/`, jamais committés) — voir [docs/rhythm.md](./docs/rhythm.md) et
`ASSETS.md`. Voir
[ASSETS.md](./ASSETS.md) pour le détail complet et la
justification de ce choix délibéré, et la section "Règles concernant les assets" de `CLAUDE.md`
pour la procédure à suivre si un asset externe devenait nécessaire un jour (licence CC0/domaine
public/redistribution explicitement autorisée uniquement).

## Développement

Ce projet est pensé pour être repris facilement avec Claude Code : voir `CLAUDE.md`, les agents
dans `.claude/agents/` (gameplay, level-design, graphics, qa — couvrant les quatre modes) et les
skills dans `.claude/skills/`.

## Tests

Pas de suite automatisée complète pour l'instant — voir `.claude/skills/testing/` pour la
procédure de vérification manuelle à suivre après une modification (couvre les cinq modes).
Plusieurs scripts headless permanents (sans navigateur, sans framework de test) :

- `npm run test:input` (`scripts/verify-input.mjs`) : pipeline clavier → action → mouvement —
  AZERTY et QWERTY, dans les 3 modes à caméra 3e personne (aventure, karting, super-héros). Ne
  couvre pas le mode FPS (souris/pointer lock, hors de son champ — voir `CLAUDE.md`, "Vue et tir
  (FPS)") ni le mode Rythme (voir `test:rhythm` ci-dessous), à vérifier manuellement.
- `npm run test:touch` (`scripts/verify-touch-input.mjs`) : détection mobile/tactile et pont
  `InputManager` (joystick/boutons tactiles vs clavier/manette).
- `npm run test:tracks` (`scripts/verify-tracks.mjs`) : les 3 circuits du mode Karting (absence
  d'auto-intersection, grille de départ, tour complet par chaque profil d'IA).
- `npm run test:rhythm` (`scripts/verify-rhythm.mjs`) : touches Q/S/D/F (les deux layouts),
  validité des 9 charts JSON intégrés, jugement PERFECT/GREAT/GOOD/MISS aux limites exactes, et
  preuve que le résultat ne dépend jamais du framerate — voir [docs/rhythm.md](./docs/rhythm.md).
- `npm run test:city` (`scripts/verify-city-generator.mjs`) : génération des villes du mode
  super-héros (déterminisme par seed, absence de piège pour le parcours d'anneaux).
- `npm run test:server` (`scripts/verify-server.mjs`) : le backend optionnel, démarré en mémoire
  sur un port éphémère et testé via de vraies requêtes HTTP.

Pour les autres bugs de mouvement/physique/IA, un script Node headless jetable qui importe
directement les classes du jeu (voir méthode documentée dans `CLAUDE.md`, "Pièges connus") permet
de vérifier des minutes de jeu simulé en quelques secondes, sans navigateur. **Limite importante**
de cette approche : elle ne vérifie que l'état JS/DOM, pas le rendu visuel réel — un bug de
spécificité CSS peut rendre un écran invisible (poussé hors du viewport) alors que tout l'état
applicatif est correct ; ce genre de bug ne se révèle qu'en observant le rendu réel (capture
d'écran/navigateur, voir `CLAUDE.md` "Pièges connus" pour un cas concret rencontré sur les écrans
du leaderboard).

## Roadmap

- [ ] Casser réellement les caisses du mode aventure (actuellement décoratives/collidables)
- [ ] Mini-carte en mode karting et en mode super-héros
- [ ] IA karting utilisant stratégiquement ses power-ups (actuellement : utilisation immédiate)
- [ ] Plus de niveaux / circuits / missions
- [ ] Sauvegarde de progression (localStorage)
- [ ] Sélection de personnage/skin de kart/costume de héros
- [ ] Effets visuels supplémentaires (traînées de drift, éclaboussures, traînée de vol plus riche)
