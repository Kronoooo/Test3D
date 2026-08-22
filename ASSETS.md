# Assets externes

## Résumé

**Aucun asset binaire externe n'est utilisé dans ce projet** — ni modèle 3D, ni texture, ni
fichier audio/musique. Tout le contenu (géométrie, matériaux, sons, musique) est **généré par
code**, à l'exécution, dans le navigateur.

C'est un choix délibéré, pas une simplification temporaire :

- **Aucun risque de droits d'auteur.** Le jeu s'inspire librement, dans son gameplay et son
  ambiance, de platformers/karting 3D des années PS1 (dont Crash Bandicoot / Crash Team Racing en
  référence de qualité), de jeux de vol de super-héros N64 (dont Superman 64 en référence de
  gameplay/ambiance) et de FPS des années 90 (Quake / Doom / Quake II en référence de gameplay/
  ambiance), sans jamais en reprendre un élément protégé : pas de modèle, pas de texture, pas de
  niveau/ville, pas de musique, pas de nom d'arme/ennemi extraits d'un jeu commercial. Le héros, la
  ville, les missions du mode super-héros et le niveau/les armes/ennemis du mode FPS sont une
  création originale.
- **Dépôt léger et portable** : pas de fichiers binaires volumineux à héberger/versionner, pas de
  temps de chargement réseau, fonctionne à l'identique hors-ligne une fois servi.
- **Cohérent avec la direction artistique** : la géométrie procédurale low-poly (primitives
  Three.js, `flatShading`) et l'audio synthétique (WebAudio) produisent naturellement le rendu
  "PS1 / rétro" recherché, sans avoir besoin d'assets externes pour l'obtenir.

Voir `docs/architecture.md` pour le raisonnement complet, et `CLAUDE.md` (section "Règles
concernant les assets") pour la procédure à suivre si un vrai asset externe devenait nécessaire un
jour (licence CC0/domaine public/redistribution explicitement autorisée uniquement).

## Détail par catégorie

| Catégorie | Origine | Fichier(s) |
|---|---|---|
| Personnage (bandicoot cartoon original, voir CLAUDE.md "Mode Aventure (jungle)"), ennemis | Primitives Three.js assemblées en code (Box, Sphere, Cone, Cylinder, Icosahedron...) | `src/game/Player.js`, `src/game/Enemies.js` |
| Textures basse résolution du mode Aventure (écorce, pierre moussue, planches) | `THREE.CanvasTexture` dessinée par code (petits canvas, `NearestFilter`), pas de fichier image | `src/game/JungleTextures.js` |
| Kart, 3 circuits (piste, décor urbain/montagne/nocturne : immeubles, tribunes, lampadaires, panneaux, voitures garées, tunnels/ponts, arrière-plan lointain) | Primitives Three.js + `InstancedMesh` pour les éléments répétés | `src/modes/karting/Kart.js`, `Circuit.js`, `CircuitDecor.js`, `CircuitStructures.js`, `tracks/*.js` |
| Textures basse résolution du karting (asphalte, terre, herbe, façades d'immeubles, tôle des barrières, roche, écorce, pastilles numérotées des karts) | `THREE.CanvasTexture` dessinée par code (petits canvas, `NearestFilter`), pas de fichier image | `src/modes/karting/RetroTextures.js` |
| Végétation / props (herbe, fleurs, fougères, champignons, panneaux, tonneaux, cascade, palmiers, arbres à large feuillage, lianes, troncs couchés, colonnes de ruine) | Primitives Three.js, réutilisées entre Aventure/Karting/Super-héros | `src/game/Vegetation.js` |
| Niveau aventure (jungle : plateformes reskinnées, décor dense, arrière-plan de collines lointaines) | Géométrie codée en dur (boîtes, formes simples), textures procédurales (voir ligne ci-dessus) | `src/game/Level.js` |
| Héros volant, ville (immeubles, rues, lampadaires, voitures, parc, ciel/nuages) | Primitives Three.js + `InstancedMesh` pour les éléments répétés (lampadaires, voitures) | `src/modes/superhero/Hero.js`, `City.js` |
| Niveau FPS, armes, ennemis, boss | Primitives Three.js assemblées en code (Box, Cylinder, Cone, Icosahedron...) | `src/modes/fps/FPSLevel.js`, `Weapons.js`, `Enemies.js`, `Boss.js` |
| Texture "blocky" des murs/sols du FPS | `THREE.CanvasTexture` dessinée par code (petit canvas, `NearestFilter`), pas de fichier image | `src/modes/fps/FPSLevel.js` (`blockyTexture()`) |
| Signalétique de danger FPS (panneau, rayures) | `THREE.CanvasTexture` dessinée par code, pas de fichier image | `src/modes/fps/FPSLevel.js` (`warningSignTexture()`, `hazardStripeTexture()`) |
| Musique — presets "house" (karting/super-héros/FPS/aventure par défaut) | Synthèse WebAudio en temps réel (oscillateurs + bruit filtré), pas de fichier audio | `src/audio/MusicEngine.js` |
| Musique — identité par niveau Aventure (jungle/égouts/espace/temple + boss + jingles victoire/game over) et par circuit Karting (urbain/montagne/nocturne + menu + jingle de victoire) | Synthèse WebAudio en temps réel, composition PURE (accords/patterns, sans API Web Audio) séparée du rendu — voir docs/architecture.md, "Identité musicale par niveau (Aventure)" et "Identité musicale Karting" | `src/audio/MusicThemes.js` (composition), `src/audio/MusicEngine.js` (rendu) |
| Effets sonores (saut, collecte, attaque, menu, course...) | Synthèse WebAudio (oscillateurs/bruit), générés à l'appel | `src/audio/AudioManager.js` |
| Décor du mode Rythme (tunnel néon, lanes, notes, arches d'arrière-plan) | Primitives Three.js (Box/Torus) + `InstancedMesh` pour les notes, matériaux de couleur unie + `emissive` (pas de texture — le rendu "néon" vient de l'émissif, pas d'un asset) | `src/modes/rhythm/RhythmMode.js`, `NoteManager.js` |
| Les 3 morceaux intégrés du mode Rythme (audio + charts de notes) | Synthèse WebAudio hors-ligne (`OfflineAudioContext`, aucun fichier) pour l'audio ; charts JSON **générés** (committés, pas écrits à la main) depuis la même grille rythmique que l'audio, garantissant la synchronisation | `src/modes/rhythm/ProceduralTrack.js`, `public/charts/*/*.json` (voir `scripts/generate-rhythm-charts.mjs`) |

## Musique procédurale : pourquoi pas un fichier audio téléchargé

Une bibliothèque libre (CC0/domaine public) de musique énergique et cohérente avec l'esthétique
du jeu, prête à boucler proprement sur toutes les identités voulues, n'a pas été trouvée avec une
licence suffisamment claire pour être documentée avec confiance ici. Plutôt que d'intégrer un
fichier dont la licence serait incertaine, `MusicEngine.js` génère la musique **en direct**, et
surtout **aucune coupure de boucle possible** puisque rien n'est lu depuis un fichier borné — la
musique est composée note par note en continu tant que le mode tourne. Ça vaut aussi bien pour :

- le moteur "house" d'origine (kick 4 temps, clap, hi-hats, basse, arpèges de piano en accords),
  4 presets BPM/intensité (karting/super-héros/FPS/aventure par défaut) ;
- les 5 identités musicales de la campagne Aventure + les 2 jingles courts (voir
  `docs/architecture.md`, "Identité musicale par niveau (Aventure)") — instruments dédiés par
  niveau (marimba/tom tribal en Jungle, clavinet/clangs métalliques en Égouts, arpégiateur/sub
  bass en Espace, nappe/cloche en Temple, cuivres/basse funk pour le Boss), inspirés de l'énergie
  générale des platformers 3D rétro **sans jamais en reprendre une mélodie, un sample ou un
  arrangement précis** — voir "Résumé" ci-dessus ;
- les 3 identités musicales des circuits Karting + le menu + le jingle de victoire (voir
  `docs/architecture.md`, "Identité musicale Karting") — basse acid/synthés résonants inspirés de
  l'esthétique arcade racing électronique de la fin des années 90 (WipEout, Ridge Racer), même
  principe : **aucune mélodie, sample ou morceau repris**, uniquement des techniques de synthèse
  génériques du genre (filtre résonant type TB-303, arpégiateur, sub bass).

## Exception assumée : mp3 personnels du mode Rythme

Le mode Rythme est **conçu dès le départ** pour accueillir des morceaux mp3 ajoutés par
l'utilisateur (voir `docs/rhythm.md`) — c'est une exception délibérée et documentée à la règle
"aucun asset externe", pas un oubli : le jeu reste 100% jouable sans qu'aucun mp3 n'existe
(3 morceaux intégrés, audio **synthétisé**, voir tableau ci-dessus), et `public/music/`
reste vide dans le dépôt (`.gitkeep` uniquement — aucun fichier binaire committé). Si
l'utilisateur ajoute ses propres fichiers dans `public/music/`, c'est lui qui est responsable
d'en détenir les droits (usage personnel local, pas un contenu distribué avec le dépôt) — pas
la même situation qu'un asset qu'on committerait au projet lui-même (voir procédure
"Si un asset externe est ajouté un jour" ci-dessous, qui elle concerne un asset embarqué DANS
le dépôt).

## Si un asset externe est ajouté un jour

1. Vérifier explicitement la licence (CC0, domaine public, ou CC-BY/CC-BY-SA avec attribution
   compatible) — jamais un asset dont la licence interdit la redistribution ou l'usage commercial
   si ce projet venait à être distribué.
2. Placer le fichier dans `public/`.
3. Ajouter une ligne dans le tableau ci-dessous avec **toutes** les colonnes renseignées.
4. Mettre à jour `CLAUDE.md` si le principe "100% procédural" cesse d'être vrai pour une
   catégorie entière.

| Nom | Auteur | Source | Licence | URL | Utilisation |
|---|---|---|---|---|---|
| _(aucun à ce jour)_ | | | | | |
