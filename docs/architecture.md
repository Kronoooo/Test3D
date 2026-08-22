# Décisions d'architecture — Retro Adventure

Décisions structurantes qui méritent d'être conservées (pas un journal de toutes les
modifications — voir `CLAUDE.md` pour l'état actuel des fichiers).

## Caméra troisième personne : geler le suivi de yaw pendant le déplacement (anti-résonance)

**Décision** : `ThirdPersonCamera.update(..., { freezeYaw, initialYaw })` a été renforcée en deux
points : (1) la caméra n'est alignée sur la cible qu'une fois `initialYaw` fourni — les modes
créent désormais leur personnage/kart/héros **avant** leur caméra, pour pouvoir le lui passer ;
(2) le suivi automatique du yaw (caméra qui reste derrière le joueur) est gelé tant que le
joueur a un déplacement actif (`freezeYaw: player.hasMoveInput` côté `AdventureMode`).

**Pourquoi** : dans un schéma "le joueur tourne pour suivre une direction relative à la caméra" +
"la caméra suit le yaw du joueur", les deux valeurs se poursuivent mutuellement d'une frame à
l'autre. Pour une entrée proche de 180° (reculer), ce couplage n'a **pas de point fixe stable** :
vérifié par simulation headless, le personnage entrait en rotation perpétuelle (~200°/s, jamais
amorti) au lieu de simplement reculer — perçu par le joueur comme des contrôles cassés ou inversés,
bien après la correction d'un premier bug plus simple (le `+ PI` manquant). Geler le yaw de la
caméra tant qu'une touche de déplacement est maintenue rend la cible du joueur constante pour
toute la durée de l'appui (donc convergente), et la caméra ne recommence à suivre que lorsque le
joueur est immobile — il n'y a alors plus rien à chasser en boucle. Alternative écartée : ralentir
la vitesse de suivi de la caméra (`turnLerp`) — testé, ça change le taux de rotation du cycle
perpétuel mais ne l'élimine pas, la résonance est structurelle, pas une question de réglage.
Ce correctif est générique (dans `ThirdPersonCamera.js`, pas dupliqué par mode) : tout mode
utilisant le patron "tourne pour suivre l'input relatif à la caméra" (comme `Player.js`) en
bénéficie automatiquement à condition de passer `freezeYaw` en fonction de son propre état
d'input actif. Le mode karting et le mode super-héros n'ont pas ce problème : leur véhicule/héros
est piloté par un yaw direct (comme un véhicule), qui ne dépend jamais du yaw de la caméra — voir
la décision suivante.

**Méthode de diagnostic** : ce type de bug (boucle de rétroaction dynamique) ne se voit quasiment
pas à la simple lecture du code — il a été trouvé et vérifié par un script Node qui importe
directement les classes du jeu (aucune dépendance WebGL réelle dans `Player`/`ThirdPersonCamera`/
`Kart`/etc., seul `window` doit être stubbé) et simule plusieurs secondes/minutes de jeu avec des
entrées synthétiques. Voir `CLAUDE.md`, "Pièges connus", pour le détail et le motif à privilégier
pour toute future investigation de bug de mouvement/IA.

## Véhicules/héros pilotés en yaw direct, pas en "tourne pour suivre la caméra"

**Décision** : `Kart.js` (karting) et `Hero.js` (super-héros) font tourner leur yaw
**directement** depuis l'input de braquage (`this.yaw += steerInput * turnRate * dt`), sans jamais
lire le yaw de la caméra. Seule la caméra suit leur yaw (relation à sens unique).

**Pourquoi** : c'est à la fois plus proche du ressenti attendu pour un véhicule/vol arcade (comme
un kart ou un avion, qui a un cap propre indépendant du regard de la caméra) et ça évite par
construction toute la classe de bugs de résonance caméra/joueur documentée ci-dessus, sans avoir
besoin du correctif `freezeYaw` : la dépendance caméra→véhicule n'existe simplement pas dans
l'autre sens. `Player.js` (aventure) garde le patron "tourne pour suivre l'input relatif à la
caméra" (plus adapté à un personnage à pied, qui doit pouvoir se déplacer dans n'importe quelle
direction relative à l'écran) et porte donc le correctif `freezeYaw`.

## Convention de cap : `forward(yaw) = (sin(yaw), 0, cos(yaw))`, et pourquoi "droite" = yaw **moins** 90°

**Décision/constat** : tout le code qui tourne un personnage/véhicule (`Player.js`, `Kart.js`,
`Hero.js`, `ThirdPersonCamera.js`) dérive sa direction avant d'un même angle `yaw` via
`forward(yaw) = (sin(yaw), 0, cos(yaw))`. Dans cette convention précise, calculée avec la vraie
matrice d'une caméra Three.js après `lookAt()` (`new THREE.Vector3(1,0,0)
.transformDirection(camera.matrixWorld)`), **tourner vers la droite de l'écran correspond à
`forward(yaw - PI/2)`, pas `forward(yaw + PI/2)`** — autrement dit, à une **diminution** du yaw,
pas une augmentation. Ce n'est pas arbitraire : c'est la conséquence directe du sens
(main droite/gauche) de cette paramétrisation combinée à la convention de caméra "standard"
Three.js (`lookAt`, base -Z/+Y), et ça ne se voit qu'en calculant réellement cette matrice — pas
en raisonnant sur les angles entre eux.

**Pourquoi ce piège est facile à réintroduire** : toute conversion "entrée gauche/droite -> delta
de cap" qui suppose naïvement `droite = +delta` produit un résultat **cohérent en interne**
(gauche et droite restent bien à 90° l'un de l'autre, de part et d'autre d'avancer) mais **inversé
par rapport à l'écran réel** — un miroir global indétectable par un test qui ne vérifie que la
cohérence relative des angles. C'est exactement le bug "Q/D inversés" trouvé après le bug Z/S
(résonance caméra/joueur, décision plus haut) : trois endroits indépendants (`Player.js` via
`Math.atan2(mx, my)`, `KartingMode.js` et `SuperHeroMode.js` via `steerInput = moveRight -
moveLeft`) avaient fait la même hypothèse erronée, de façon mutuellement cohérente, ce qui a fait
passer les vérifications d'angles relatifs sans problème.

**Correctif** : chaque conversion action -> angle a été corrigée à sa source (signe inversé sur
`mx` dans `Player.js`, ordre inversé de la soustraction dans `KartingMode.js`/`SuperHeroMode.js`),
plutôt que de toucher `Kart.js`/`Hero.js` eux-mêmes — leurs effets visuels dérivés du même signe
(lean de drift, glissement latéral, roulis) restent ainsi automatiquement cohérents avec le
nouveau sens de virage, puisqu'ils dépendent de la même valeur corrigée en amont.

**Règle pour toute nouvelle mécanique de virage (y compris un 4e mode)** : ne jamais valider un
comportement gauche/droite avec uniquement des vérifications d'angles relatifs. Toujours vérifier
la direction ABSOLUE contre une vraie matrice de caméra Three.js (voir la partie E de
`scripts/verify-input.mjs`, ajoutée suite à cet incident) avant de considérer un correctif de
direction terminé.

## Architecture multi-mode : classes autonomes + orchestrateur, pas de moteur d'ECS générique

**Décision** : chaque mode de jeu (`AdventureMode`, `KartingMode`) est une classe autonome avec sa
propre `THREE.Scene`, exposant `update(dt)`/`scene`/`dispose()`. `main.js` ne connaît que cette
interface commune et gère la navigation (menu, pause, transitions) sans rien savoir du contenu
interne d'un mode. Le renderer, la caméra Three.js physique, l'input, l'audio sont créés une
seule fois et partagés ; chaque mode instancie sa propre `ThirdPersonCamera` (générique,
paramétrable) pour piloter cette caméra partagée avec ses propres réglages.

**Pourquoi** : le projet devait passer d'un à deux jeux sans réécrire ce qui fonctionnait déjà
(consigne explicite). Une interface commune minimale (duck-typing) permet d'ajouter un troisième
mode plus tard sans toucher aux deux premiers, sans le coût d'un vrai framework ECS générique
(entités/composants/systèmes abstraits) qui serait disproportionné pour deux modes de cette
taille. Un mode est recréé entièrement à chaque lancement/relance plutôt que réinitialisé en
place — plus simple, cohérent avec le choix déjà fait pour le niveau aventure (voir plus bas), au
prix d'un `dispose()` explicite à appeler pour éviter les fuites de listeners (`ThirdPersonCamera`
attache des listeners `window`).

## Nettoyage GPU à la destruction d'un mode : `disposeObject3D()` générique, pas par mode

**Décision** : `SceneSetup.js` (déjà le point de création partagé du renderer/des scènes) expose
aussi `disposeObject3D(root)`, qui traverse un `Object3D`/`Scene` et appelle
`geometry.dispose()`/`material.dispose()` (+ le `dispose()` propre d'un `InstancedMesh`, + la
shadow map d'une lumière si allouée) sur tout ce qu'il trouve. Les trois `dispose()` de mode
(`AdventureMode`, `KartingMode`, `SuperHeroMode`) l'appellent sur `this.scene` en tout dernier
lieu.

**Pourquoi** : chaque mode reconstruit sa scène entièrement à chaque lancement/relance (voir la
décision précédente) — jusqu'ici, les `dispose()` de mode retiraient bien quelques entités
ponctuelles de la scène (`scene.remove(mesh)`, via `ParticleSystem`/`PowerUpSystem`) mais ne
libéraient jamais les géométries/matériaux du niveau/circuit/ville eux-mêmes. `scene.remove()`
détache l'objet du graphe (le JS derrière devient éligible au garbage collector) mais **ne libère
pas les ressources GPU** que `WebGLRenderer` a allouées pour lui (VBO/IBO, programme de shader
compilé) — celles-ci ne sont libérées que par un appel explicite à `.dispose()`. Sans ce
correctif, chaque RECOMMENCER ou aller-retour menu↔mode accumulait indéfiniment des ressources GPU
jamais libérées : un niveau/circuit/ville complet compte plusieurs dizaines à plusieurs centaines
de géométries/matériaux uniques (confirmé en instrumentant `THREE.BufferGeometry.prototype.dispose`/
`THREE.Material.prototype.dispose` : près de 500 dispose() réels par mode et par cycle
construction/destruction). Un utilitaire générique dans `SceneSetup.js` (plutôt qu'un nettoyage
dupliqué dans chaque mode) suit le même principe que `ThirdPersonCamera.dispose()` : le
correctif vit une seule fois dans le "core" et bénéficie automatiquement à tout futur mode.

**Piège à ne pas réintroduire** : un sous-système qui retire déjà ses propres meshes de la scène
dans son propre `dispose()` (`ParticleSystem`, `PowerUpSystem`, `MissionManager`) doit **aussi**
disposer leurs géométries/matériaux à ce moment précis — une fois un mesh détaché de la scène (par
`scene.remove()`), le passage `disposeObject3D(this.scene)` du mode (qui traverse la scène
*après*) ne le trouvera plus. Vérifié par un test headless qui instancie réellement les trois
modes (scène complète), tourne quelques frames, `dispose()`, puis répète un 2e cycle
construction/destruction sans exception — réutiliser un matériau/une géométrie partagé (ex.
l'objet `MATS` de `Level.js`) après qu'il ait été disposé par le mode précédent est sûr : Three.js
recompile simplement au prochain rendu.

## Système de course karting : progression par échantillonnage de courbe, pas de graphe de nœuds

**Décision** : le circuit est une seule courbe fermée (`THREE.CatmullRomCurve3`), échantillonnée
en ~160 points uniformément espacés par longueur d'arc. La progression d'un kart (distance
parcourue, écart latéral hors-piste) se calcule par recherche du point échantillonné le plus
proche. L'IA vise simplement "le point à N mètres devant" sur cette même liste de points
(lookahead), sans graphe de navigation ni pathfinding.

**Pourquoi** : un circuit de karting est topologiquement un anneau simple (une seule voie, pas
d'embranchements) — un graphe de nœuds/pathfinding résoudrait un problème qui ne se pose pas ici.
L'échantillonnage uniforme donne à la fois la géométrie de la piste (ruban triangulé), la
progression pour le classement, la détection hors-piste et la cible de l'IA à partir d'une seule
structure de données, ce qui limite la duplication.

**Anti-triche checkpoints** : un tour n'est compté que si tous les checkpoints ont été validés
dans l'ordre avant de repasser sur la ligne d'arrivée (`RaceManager`). Alternative écartée : ne
compter que la distance totale parcourue (sans checkpoints) — plus simple, mais permet de
tricher en faisant un aller-retour rapide près de la ligne sans faire le tour complet.

**Piège potentiel pour un futur tracé** : `getTrackProgress` (IA, classement, hors-piste)
compare des positions en X/Z uniquement, jamais en Y. Deux sections du même circuit proches en
XZ mais à des altitudes différentes (un pont "au-dessus" d'une autre section, par exemple)
tromperaient donc ce calcul même si elles ne se croisent jamais visuellement en 3D — la marge de
sécurité anti-auto-intersection doit rester une marge XZ pure. C'est pour ça que
`scripts/verify-tracks.mjs` calcule sa distance minimale entre sections non adjacentes en XZ, pas
en 3D (voir section suivante).

## 3 circuits karting : un générateur générique paramétré par des données, pas 3 implémentations

**Décision** : `Circuit.js` expose `buildCircuit(scene, trackDef)` — une seule fonction, sans
aucune branche spécifique à un circuit particulier. Ce qui distingue les 3 circuits
(`src/modes/karting/tracks/track1.js`/`track2.js`/`track3.js`) est entièrement contenu dans
`trackDef` : points de contrôle, largeur de piste, thème visuel (couleurs, brouillard,
`decorSet`), plages de tunnels/ponts. Trois généralisations rendent ça possible sans perdre la
rigueur du tracé original (checkpoints serrés, décor jamais sur la trajectoire) :
checkpoints/pads de power-up **auto-espacés** par une formule sur la longueur du tracé (au lieu
d'un array de fractions authoré à la main), signalétique **auto-placée** aux virages détectés par
delta d'angle de tangente (au lieu d'une liste de fractions à la main), décor dispatché par thème
(`CircuitDecor.js`) plutôt que par nom de section codé en dur.

**Pourquoi pas 3 fichiers `Circuit1.js`/`Circuit2.js`/`Circuit3.js` séparés** : la géométrie de
piste (ruban triangulé, barrières, curbs, grille de départ), la détection de virages serrés et
l'anti-triche par checkpoints sont IDENTIQUES d'un circuit à l'autre — seules les données
d'entrée changent. Dupliquer ce code trois fois aurait signifié tripler la surface de bug pour un
futur correctif (ex. le piège XZ ci-dessus) sans aucun bénéfice ; le paramétrer par données rend
aussi un 4e circuit futur trivial (un fichier de données de plus dans `tracks/`, zéro logique à
écrire). Validé par simulation headless (`scripts/verify-tracks.mjs`, même méthode que le tracé
karting original) plutôt qu'au visuel seul — voir CLAUDE.md.

## Championnat karting : l'état cumulé vit dans `main.js`, pas dans `KartingMode`

**Décision** : `ChampionshipManager.js` (séquence des 3 courses, classement à points cumulé) est
instancié et possédé par `main.js`, jamais par une instance de `KartingMode`. `KartingMode` reçoit
seulement un `raceContext` d'affichage (`{raceNumber, totalRaces}`) en lecture seule.

**Pourquoi** : chaque mode de jeu est recréé entièrement à chaque lancement/relance (voir
"Architecture multi-mode" plus haut) — `KartingMode` ne survit jamais à la fin d'une course. Un
championnat est par définition un état qui doit survivre à PLUSIEURS courses (donc à plusieurs
instances successives de `KartingMode`) : le faire porter par le mode lui-même aurait exigé soit
de casser la règle "toujours une instance fraîche" (risque de résidu d'état documenté comme piège
ailleurs dans ce projet), soit de faire survivre `ChampionshipManager` en dehors du cycle de vie
du mode de toute façon — autant le placer directement là où il doit vivre. `main.js` garde donc
`currentKartingTrackId`/`currentChampionship` au niveau du module, exactement comme il garde déjà
`activeMode`/`pausedMode` : c'est ce qui permet à RESTART/pause de relancer la bonne course sans
jamais toucher au classement déjà acquis.

## Système de collision : AABB maison, pas de moteur physique tiers

**Décision** : implémenter un système de collision minimal dans `src/game/Collision.js` (boîtes
alignées aux axes pour le sol/murs, cercles 2D pour les interactions entités/collectibles) plutôt
que d'intégrer un moteur physique (cannon-es, rapier, ammo.js...).

**Pourquoi** : le niveau est entièrement composé de plateformes plates horizontales. Un moteur
physique complet apporterait de la précision (rotations, pentes, empilement d'objets dynamiques)
dont ce prototype n'a pas besoin, au prix d'une dépendance lourde, d'une courbe d'apprentissage,
et d'un risque de comportements imprévisibles difficiles à débugger pour un jeu de plateforme
simple. Le sol est résolu par recherche du sommet de plateforme le plus haut sous le joueur
(`findGroundY`), les murs par un test de boîte optionnel (`isWallBlocked`), les interactions
(ennemis, collectibles, checkpoints, attaque) par simple test de cercles sur le plan XZ.

**Limite acceptée** : pas de pentes, pas de plateformes qui tournent, pas de push physique entre
objets. Si le jeu évolue vers ces besoins, ce sera le signal pour réévaluer cette décision.

## Niveau codé en dur dans un seul fichier

**Décision** : `Level.js` construit tout le niveau par appels de fonction séquentiels
(`addPlatform`, `makeGem`, ...), sans format de données externe (JSON, éditeur de niveau).

**Pourquoi** : un seul niveau, objectif de prototype jouable rapidement. Un format de données +
un chargeur ajouterait une couche d'indirection sans bénéfice tant qu'il n'y a qu'un niveau à
maintenir.

**Évolution prévue si plusieurs niveaux sont demandés** : extraire les paramètres de
`buildLevel` (liste de plateformes, spawns, etc.) dans un objet de données passé en paramètre,
et garder les fonctions `addPlatform`/`makeGem` comme "moteur" d'interprétation de ces données.
Ne pas dupliquer `Level.js` par niveau.

## Caméra troisième personne : suivi automatique + orbite manuelle optionnelle

**Décision** : la caméra revient automatiquement derrière le joueur (lerp d'angle vers
`playerYaw + PI`) tant que l'utilisateur ne fait pas glisser la souris (clic droit/molette
maintenu), et évite le clipping du décor par un raycast simple depuis le point visé vers la
caméra désirée.

**Pourquoi** : un platformer 3D doit rester jouable au clavier seul (contrainte du cahier des
charges), donc la caméra ne peut pas dépendre d'un contrôle souris permanent façon FPS. Le
raycast anti-clipping évite la caméra "à travers les murs" sans implémenter de système de
collision caméra plus complexe (sphere-casting, multi-échantillonnage).

## Contrôles : abstraction par actions + `code` physique, pas `key`

**Décision** : `InputManager` n'expose que des actions logiques (`isDown('jump')`,
`consume('attack')`...), jamais une touche clavier brute. Le mapping touche → action vit dans
`KeyBindingsStore` (`KeyBindings.js`), basé sur `KeyboardEvent.code` (position physique),
rebindable en jeu et persisté en `localStorage`.

**Pourquoi** : le cahier des charges impose un support correct AZERTY/QWERTY sans forcer le
joueur à modifier le code. `event.code` représente la touche physique indépendamment du layout du
système d'exploitation, ce qui permet de définir des presets AZERTY/QWERTY qui utilisent en
réalité les mêmes codes physiques pour le déplacement et l'attaque (seul le libellé affiché
change) — les contrôles sont donc corrects dès le premier lancement, avec ou sans détection de
layout fiable. Séparer le gameplay (`Player.js`, `Enemies.js`) du mapping de touches permet aussi
le rebinding et le support manette sans toucher à la logique de jeu.

**Détection automatique** : tentée via la Keyboard API (`navigator.keyboard.getLayoutMap`),
disponible seulement sur certains navigateurs/contextes. Volontairement non agressive : si
indisponible, on ne devine pas le layout, on reste sur le preset QWERTY par défaut et on laisse
le joueur choisir dans OPTIONS → CONTRÔLES.

## `src/game/` + `src/modes/` plutôt qu'un renommage en `src/core/` + `src/games/`

**Décision** : à l'ajout du troisième mode, l'organisation existante (`src/game/` pour les
briques partagées, `src/modes/<nom>/` pour chaque jeu) a été conservée telle quelle plutôt que
renommée en `src/core/`/`src/games/`.

**Pourquoi** : c'est déjà exactement la même séparation de responsabilités (partagé vs spécifique
à un jeu), sous un nom différent mais tout aussi clair. Renommer aurait cassé tous les imports du
projet pour un bénéfice purement nominal, à l'encontre de la consigne "adapter l'architecture
existante plutôt que tout réécrire inutilement". Si une confusion réelle apparaît un jour (par
exemple si `src/game/` accumule du code qui n'est plus vraiment "partagé"), reconsidérer alors.

## Backend optionnel, périmètre volontairement restreint à 2 usages sur 1 mode

**Décision** : ajout d'un serveur Node/Express **optionnel** (`server/`, package isolé) pour deux
usages seulement : (1) synchronisation en ligne du leaderboard (fusion avec le store local, jamais
en remplacement), (2) villes générées à la demande pour le mode Super-héros uniquement. La logique
de validation/génération partagée entre client et serveur vit dans `shared/` (ESM pur, zéro
dépendance DOM/Node-only), importée telle quelle des deux côtés plutôt que dupliquée.

**Pourquoi ce périmètre précis** : la demande initiale couvrait 4 usages serveur (scores,
préférences, sauvegarde de progression, niveaux procéduraux) sur les 4 modes, plus une refonte
générale (FSM générique, modèle de données unifié, Jest). Contradictoire avec plusieurs choix déjà
actés (jeu 100% jouable sans backend, niveaux codés en dur, pas de framework de test, dépendances
npm minimales — voir "Contexte et objectif"/"Système de course"/"Niveau codé en dur" ci-dessus) et
disproportionné pour ce qui restait un prototype. Recadré avec l'utilisateur à 2 chantiers
priorisés : le leaderboard (le moins invasif, un système client existant à compléter) et les
niveaux procéduraux, restreints au seul mode dont le générateur sépare déjà proprement les données
(scalaires purs) de la construction Three.js — `City.js` retournait déjà `buildings:
[{x,z,w,d,h}]` sans mesh mêlé. Les 3 autres générateurs (`Level.js`, `Circuit.js`, `FPSLevel.js`)
mélangent `Box`/mesh directement dans les structures consommées par `Collision.js`, et le tracé du
karting est validé par simulation headless contre l'auto-intersection — une régénération aléatoire
défairait cette garantie sans un nouveau système de validation à la volée. Détail complet et
justification dans `docs/backend.md`.

**Contraintes dures conservées** : le jeu reste jouable à 100% sans ce serveur (timeout court +
repli local systématique sur chaque appel réseau, voir `src/net/`) ; `LeaderboardStore` reste
100% synchrone (le décorateur `LeaderboardSync` ne change pas son API, `LeaderboardUI.js` n'a
jamais eu besoin d'être modifié) ; pas de Jest, vérification via des scripts headless du même
patron que `scripts/verify-input.mjs` (`test:city`/`test:server`).

**Rendre `startSuperHero()` asynchrone sans casser l'architecture synchrone du reste du
projet** : plutôt que de rendre le constructeur de `SuperHeroMode` lui-même asynchrone (aurait
demandé de revoir `disposeActiveMode()`/la boucle de rendu pour gérer un état "chargement"), les
données de ville sont résolues (réseau ou repli local) **avant** `new SuperHeroMode(...)`, dans
`main.js`. Le constructeur du mode reste 100% synchrone. Ça n'a nécessité aucune garde
supplémentaire dans `animate()` : chaque branche y teste déjà `appState === App.X && activeMode`
(jamais `appState` seul), et `appState`/`activeMode` ne sont affectés qu'en tout dernier dans
chaque `startXxx()` — pendant l'`await`, `animate()` ne fait simplement rien ce frame-là. Une
propriété déjà là pour une autre raison (éviter une double-référence pendant la pause) s'est
révélée être exactement ce qu'il fallait pour sécuriser un futur point d'entrée asynchrone.

## Assets 100% procéduraux

**Décision** : aucun asset binaire externe (modèle 3D, texture, fichier audio), dans aucun des
deux modes. Personnages, kart, décors sont des primitives Three.js assemblées en code (réutilisées
via `InstancedMesh` pour les éléments répétés du circuit) ; les sons sont générés en WebAudio.
Reconfirmé à l'ajout du mode karting : le kart et le décor du circuit (arbres, palmiers, rochers,
barrières) suivent le même principe plutôt que d'importer des modèles Creative Commons. Reconfirmé
une seconde fois au passage à 3 circuits (immeubles à fenêtres émissives, tribunes, lampadaires,
panneaux publicitaires, voitures garées, tunnels/ponts) malgré la tentation d'aller chercher des
modèles low-poly CC0 pour aller plus vite : le brief produit qui a motivé cette extension
autorisait explicitement des assets externes sous licence compatible, mais la politique du projet
(voir CLAUDE.md, "Règles concernant les assets") reste délibérément zéro asset externe — les
mêmes raisons (droits d'auteur, poids du dépôt, cohérence esthétique) s'appliquaient encore.
Reconfirmé une troisième fois pour la refonte visuelle complète du karting (matériaux/lighting/
décor/véhicules), où le brief autorisait à nouveau explicitement des assets CC0 externes
(modèles ET textures cette fois) : plutôt que d'introduire un premier `GLTFLoader`/une première
texture chargée depuis un fichier dans ce projet, la profondeur visuelle demandée a été obtenue en
poussant plus loin une technique déjà présente pour le FPS (`CanvasTexture` procédurale,
`NearestFilter`, voir `RetroTextures.js`) — cohérence stylistique garantie entre les 4 modes,
aucune diligence de licence à faire, et le rendu "texture basse résolution PS1" recherché découle
directement de la technique elle-même plutôt que d'un filtrage appliqué après coup sur un vrai
fichier image.

**Pourquoi** : élimine tout risque de droits d'auteur sur des assets tiers (y compris vis-à-vis de
jeux commerciaux dont le projet s'inspire librement dans son gameplay), garde le dépôt léger, et
correspond directement à l'esthétique low-poly PS1 demandée. Voir la section "Règles concernant
les assets" de `CLAUDE.md` et la section "Assets" du README pour la procédure à suivre si un vrai
asset externe devient nécessaire un jour.

## Identité musicale par niveau (Aventure) : composition pure séparée du rendu WebAudio, deuxième moteur "thèmes" à côté du moteur "house" d'origine

**Décision** : la campagne Aventure a 5 identités musicales distinctes (Jungle/Égouts/Espace/
Temple/Boss) + 2 jingles courts (victoire de campagne, game over), toutes réutilisant
`AudioManager`/`MusicEngine` existants (mêmes bus de volume, même persistance localStorage,
mêmes `startMusic`/`stopMusic`/`pauseMusic`/`resumeMusic`) plutôt qu'un second système audio.
Trois choix structurants :

1. **Composition séparée du rendu**, comme `src/modes/rhythm/ProceduralTrack.js`
   (`buildLeadEvents()` pur vs `renderTrackBuffer()` WebAudio) : `src/audio/MusicThemes.js`
   calcule QUOI jouer (accords, patterns rythmiques par pas de grille, couches du boss par
   phase) sans jamais toucher `AudioContext` — pur, déterministe (aucun `Math.random()` dans la
   composition elle-même), donc testable sous Node sans stub WebAudio (voir
   `scripts/verify-music.mjs`, même esprit que `verify-rhythm.mjs`). `MusicEngine.js` reste seul
   à créer des `OscillatorNode`/`GainNode`/`BiquadFilterNode` (dispatcher `_playThemedEvent`) —
   le rendu réel n'est vérifié qu'à l'oreille (`npm run dev`), comme le reste de l'audio du
   projet.
2. **Un second chemin de scheduling ("themed", 16 doubles-croches/mesure) à côté du chemin
   "legacy" d'origine (8 croches/mesure)**, jamais fusionnés : `MusicEngine._scheduleStep`
   bifurque tout en haut selon `cfg.themed`, et le calcul de `secondsPerStep`/`stepsPerBar`/
   `barsPerLoop` dans `_scheduleLoop` a été généralisé de façon à reproduire EXACTEMENT
   `60/bpm/2` pour le chemin legacy quand `cfg.stepsPerBar` vaut 8 (sa valeur par défaut) — zéro
   risque de régression sur karting/super-héros/FPS/aventure par défaut, qui n'ont pas besoin de
   16 pas/mesure pour leur groove "house" existant.
3. **`levelId` EST directement la clé de thème** (`this.audio.startMusic(this.levelId)` dans
   `AdventureMode`) : `LEVELS` dans `LevelManager.js` utilise déjà les ids `jungle`/`sewers`/
   `space`/`temple`, donc un 5e niveau futur n'a besoin que d'un thème du même nom dans
   `MusicThemes.TRACK_DEFS` — rien à câbler côté `AdventureMode`/`main.js` (voir
   `scripts/verify-music.mjs`, section B, qui vérifie cet invariant).

**Transitions** (voir CLAUDE.md, demande "pas de coupure brutale") : `AudioManager` expose
`transitionToMusic(track, {fadeOut, fadeIn})` (fondu vers 0 sur `musicGainNode`, changement de
track pendant le silence, fondu vers `musicVolume`) et `fadeOutMusic(duration)` (fondu vers le
silence sans redémarrer) — utilisés respectivement pour NIVEAU -> BOSS (activation du boss) et
pour les fins de niveau (victoire/game over, avant le jingle/la fanfare). `stopMusic()` a été
rendu défensif (annule tout fondu/timer de transition en cours et remet le gain à
`musicVolume`) : sans ça, quitter un niveau en pleine transition (ex. juste après l'activation du
boss) laissait un `setTimeout` en attente démarrer plus tard un morceau qui n'a plus lieu d'être.

**Musique dynamique du boss** : pas de second morceau par phase ni de redémarrage — `bossStep()`
dans `MusicThemes.js` ajoute des couches (cuivres phase 2, percussion métallique + accent
comique + hi-hats fantômes phase 3) par-dessus le MÊME groove (tempo/accords constants),
pilotées par `AdventureBoss.phase` (déjà dérivée du % de vie restant, aucun état dupliqué) via
`AudioManager.setIntensity()` (voir plus bas, "Identité musicale Karting" — méthode renommée
`setBossPhase` -> `setIntensity` en même temps que son extension au dernier tour Karting, seul
appelant existant à l'époque donc renommage sans risque). Choix explicitement le plus simple des
3 proposés (changer de loop / ajouter des couches / changer d'instruments) : aucun risque de
rupture audible au changement de phase, contrairement à un changement de tempo ou un redémarrage
de boucle.

**Pourquoi pas un système audio séparé pour Aventure** : `AudioManager` porte déjà tout ce dont
ces thèmes ont besoin (bus musique/sfx, persistance volume, pause/resume synchronisés sur
`AudioContext.suspend()/resume()`, voir plus haut "Musique procédurale") — dupliquer cette
plomberie pour la campagne Aventure aurait recréé les bugs déjà résolus une fois (pause qui
désynchronise le chrono, volume non persisté). Voir aussi CLAUDE.md, "Règle 17" de la demande
d'origine : cette extension ne devait dégrader aucun des 3 autres modes, d'où le chemin "legacy"
strictement figé.

## Identité musicale Karting — arcade racing PS1 : extension du même moteur "themed", pas un second système

**Décision** : les 3 circuits (urban/mountain/night, clé = `trackDef.theme.decorSet` — déjà
utilisé par `CircuitDecor` pour le décor, réutilisé tel quel comme clé de thème dans
`MusicEngine.js` plutôt qu'une seconde table de correspondance) + un thème de menu
(`kartingMenu`) + un jingle de victoire de course (`kartingVictory`) ont été ajoutés à
`MusicThemes.js`/`MusicEngine.js` en réutilisant **exactement** l'architecture "themed" bâtie
pour Aventure (composition pure séparée du rendu, scheduler 16 pas/mesure, `transitionToMusic`/
`fadeOutMusic` pour les transitions) — zéro second système audio, conformément à la demande.
Deux nouvelles voix de synthèse seulement (`_acidBass`, filtre résonant façon TB-303 ; `_laserZap`,
glissando + transitoire de bruit) : tout le reste de la distinction entre les 3 circuits vient de
l'arrangement (progressions d'accords/patterns différents) et de la **réutilisation** de voix
déjà existantes plutôt qu'une instrumentation dédiée par circuit — `_pianoStab` (moteur legacy)
pour le "club piano" du Circuit Urbain, `_padSwell`/`_retroArp`/`_subPulse` (déjà bâties pour
Espace) pour l'ampleur du Circuit Montagne, `_metalClang` (déjà bâtie pour Égouts/Boss) pour la
texture industrielle du Circuit Nocturne. Le Circuit Nocturne est délibérément le plus statique
harmoniquement (vamp à 2 accords contre 4 pour les 2 autres) : la techno/club profonde qui
l'inspire (WipEout) tourne souvent sur très peu de mouvement, contrairement au Circuit Urbain
(Ridge Racer, progression à 4 accords qui "avance" davantage).

**Dernier tour** : même mécanisme que les phases du boss (voir plus haut), renommé
`AudioManager.setBossPhase` -> `setIntensity(level)` au passage (2e appelant, karting, niveau 2
seulement — "intensification légère", pas un système à 3 paliers comme le boss) : `KartingMode`
détecte `playerKart.lap === TOTAL_LAPS` une seule fois (`_lastLapActive`) et ajoute une couche
(laser/percussion selon le circuit) en place, sans changement de morceau ni de tempo — plus un
sting `audio.lastLap()` bref pour marquer le moment précisément, ce que le changement de couche
seul (perçu progressivement au fil du pas suivant) ne rend pas assez net.

**Musique de menu Karting + transitions** : `openKartingMenu()`/son bouton retour (`main.js`)
démarrent/fondent la musique de menu — le seul mode du jeu qui en a une, les 3 autres écrans de
menu restant silencieux (non demandé pour eux). `KartingMode` utilise `transitionToMusic` (pas
`startMusic`) pour lancer sa musique de course dès la construction : le fondu (0.3s sortant/0.9s
entrant) couvre à la fois "sortir de la musique de menu" ET "sortir du silence" (fondu depuis un
gain quasi nul est inaudible, donc sûr dans les deux cas) sans code de transition séparé — la
musique monte en puissance pendant le décompte 3-2-1 et atteint sa pleine intensité vers le
"GO !" (voir CLAUDE.md point 11), sans synchronisation explicite sur le tick du décompte (jugée
disproportionnée pour le gain perçu, voir CLAUDE.md point 6 "pas besoin d'un système extrêmement
complexe" — le même principe appliqué au dernier tour).

**Victoire vs fin de course** : le jingle `kartingVictory` (funk/électronique/90s, voir
`getKartingVictoryJingleEvents`) ne joue QUE si le joueur termine 1er (`KartingMode._buildResults
()` donne sa position exacte) ; toute autre position rejoue la fanfare générique `audio.victory()`
déjà partagée par les autres modes — délibérément pas de second jingle "défaite" : terminer 4e
n'est pas un échec au sens Aventure/FPS (pas de condition de perte en Karting), juste une position
moins bonne, la fanfare neutre existante reste un feedback "course terminée" approprié dans les
deux cas. `championshipWin()` (déjà une fanfare distincte pour la victoire du championnat entier)
n'a pas été touché : plus gros accomplissement que gagner une course, mérite de rester
audiblement différent du nouveau jingle par course.

**Revue SFX Karting (voir CLAUDE.md point 12-13)** : `startEngine`/`updateEngine`/`stopEngine`
étendus (2 voix de plus tenues vivantes pendant toute la course, jamais recréées par frame, même
patron que le moteur principal) plutôt qu'un système séparé — un oscillateur "whine" une octave
au-dessus (silencieux hors boost) pour un vrai son différent pendant un boost, un bruit filtré
bande étroite en boucle (silencieux sur piste) pour le retour hors-piste. `brakeScreech()` (front
montant du freinage appuyé, même patron que `drift()`) comblait un vrai trou de feedback. Trois
gaps identifiés et comblés dans `PowerUps.js` : un missile/piège qui touche le joueur, ou qu'un
bouclier absorbe, étaient totalement silencieux avant cette passe (`applySlow()` retournait déjà
`false` si absorbé, mais la valeur de retour n'était lue nulle part) — `powerUpHit()`/
`shieldBlock()` y remédient, uniquement pour le joueur (un rival touché reste silencieux, comme
avant). Un son de checkpoint a été délibérément OMIS malgré la demande de le "vérifier" : les
checkpoints karting sont des portes anti-triche invisibles (aucun mesh, voir `Circuit.js`/
`RaceManager.js`), contrairement aux checkpoints Aventure (piliers lumineux visibles) — leur
donner un son surprendrait le joueur sans repère visuel associé, un vrai décalage plutôt qu'un
manque.

## Gameplay Karting — drift/boost/saut : additifs à la physique existante, jamais un remplacement

**Décision** : saut, drift à 3 paliers et boost (`Kart.js`) ont été ajoutés à la physique
existante SANS toucher son squelette (accélération/freinage/direction/hors-piste inchangés) :

- **Saut** : `airHeight`/`verticalVelocity` sont des champs ENTIÈREMENT séparés de `position.y`
  (qui reste le suivi de sol "vitesse de suspension" d'origine, utilisé pour le hors-piste/les
  collisions). Le rendu (mesh + caméra, voir `KartingMode._updateCamera`) additionne les deux ;
  la physique de progression/classement (`getTrackProgress`) ne voit jamais `airHeight` — un
  saut ne peut donc jamais fausser le classement en lui-même (voir plus bas pour la vraie
  source de risque, la désactivation du mur pendant qu'on est en l'air).
- **Drift** : le palier (0-3) est recalculé chaque frame depuis `driftTime` (jamais mémorisé
  séparément), et le boost au relâchement réutilise exactement `applyBoost()` (déjà utilisé par
  les objets power-up) — 3 tables de constantes (`DRIFT_TIER_TIMES`/`_BOOST_SPEED`/
  `_BOOST_DURATION`) plutôt que 3 chemins de code.
- **Boost pad/tremplin de circuit** : `Kart.padBoost()`/`rampLaunch()` ne sont que de fins
  appels à `applyBoost()`/`jump()` avec une constante dédiée — `KartingMode` n'a jamais besoin
  de connaître les valeurs numériques, juste la position/le rayon du pad (voir `Circuit.js`).
- **Contrôles** : le drift reste sur `jump` (Espace) — convention déjà établie, délibérément
  PAS déplacée. Le saut a été ajouté sur `attack` (Q/A), totalement inutilisé par le karting
  jusqu'ici — voir `KeyBindings.js`. Le boost n'a PAS de touche dédiée (obtenu automatiquement
  au relâchement du drift/en roulant sur un pad), conformément à la demande.

**IA** : `AIController` ne cherche jamais activement les raccourcis/tremplins (elle suit
toujours le tracé principal par lookahead) mais en profite quand même "gratuitement" quand ils
sont sur sa route — un tremplin la lance comme n'importe quel kart (déclenché par position, pas
par décision), et elle drift désormais dans les virages serrés (`sharpness > 0.55`, un seul
booléen ajouté à `AIController.update()`) pour bénéficier du même boost de sortie que le joueur
et rester compétitive sur des circuits plus techniques.

## Raccourcis karting : une presqu'île sur la MÊME courbe fermée, pas un graphe de branches

**Décision** : un circuit karting reste une seule courbe fermée échantillonnée par longueur
d'arc (voir plus haut, "Système de course karting" — décision non remise en cause). Un
raccourci n'est donc PAS une branche séparée du tracé : c'est un endroit où les CONTROL POINTS
eux-mêmes font boucler la courbe près d'elle-même (une "presqu'île") — la route "normale" en
fait longuement le tour, tandis qu'une trajectoire plus courte (saut, drift, ou simplement rouler
sur l'herbe) relie directement les deux rives de la presqu'île. Comme `getTrackProgress` calcule
la progression par ÉCHANTILLON LE PLUS PROCHE (pas par suivi de branche), couper à travers une
presqu'île fait naturellement "sauter" `progress.distance` en avant, SANS AUCUN changement à
`RaceManager`/au classement — le mécanisme de raccourci entier tient dans la composition des
control points + deux petites extensions optionnelles de `Circuit.js`/`trackDef` :

- `trackDef.shortcuts: [{ from, to, extraWidth }]` (fractions le long du tour) : élargit le
  corridor roulable (`circuit.wallExtra`, lu par `Kart.js` en plus de `WALL_MARGIN`) et exclut
  la plage des barrières normales (même patron que `tunnelIndexSet` pour les tunnels) — permet
  de couper à travers SANS sauter (drift/prise de risque, voir le circuit Nocturne) là où un
  tremplin élevé ne convient pas (voir le piège ci-dessous).
- `trackDef.checkpointFractions` (override optionnel de l'auto-espacement, voir
  `evenCheckpointFractions()` dans `Circuit.js`) : garantit qu'AUCUN checkpoint ne tombe à
  l'intérieur d'une plage de raccourci — sans ça, le raccourci skipperait un checkpoint et
  rendrait tout tour par ce chemin invalidable par l'anti-triche (`RaceManager` exige l'ordre
  strict). L'auto-espacement par défaut ignore cette contrainte (comportement inchangé pour un
  circuit sans raccourci).

**Piège trouvé et corrigé (circuit Nocturne)** — deux manifestations du MÊME risque déjà
documenté plus haut dans ce fichier pour les ponts karting (voir "Système de course karting :
progression par échantillonnage de courbe" et son avertissement "deux sections proches en XZ
tromperaient ce calcul") :

1. Une presqu'île dont le trajet ALLER (vers le point le plus loin) et le trajet RETOUR
   repassent à moins d'1m l'un de l'autre EN LEUR MILIEU (pas seulement à l'entrée/la sortie,
   qui sont CENSÉES être proches) fait confondre `getTrackProgress` les deux trajets bien avant
   la sortie officielle du raccourci — l'IA (et un joueur qui ne saute/ne coupe pas) abandonnait
   silencieusement le reste de la boucle, sans jamais toucher de mur (`hitWall` resté faux tout
   du long), un symptôme qui ne se voit qu'en simulant, jamais en relisant le tracé. Corrigé en
   redessinant la boucle pour garder une vraie séparation (>40m) entre aller et retour à chaque
   instant, pas seulement à ses deux extrémités.
2. Une approche qui grimpe longuement (tremplin élevé) EN RESTANT géométriquement proche en X/Z
   de la zone d'atterrissage AVANT même le décollage produit le même symptôme, même sans presqu'île
   à proprement parler — c'est pourquoi le raccourci du circuit Nocturne est resté volontairement
   PLAT (aucun tremplin dessus, contrairement aux 2 autres circuits) : son tremplin "saut" a été
   déplacé sur une section isolée, sans rapport avec le raccourci.

**Outil de diagnostic permanent ajouté** (`scripts/verify-tracks.mjs`) suite à cette découverte,
en plus des vérifications déjà existantes (longueur, absence d'auto-intersection, tour IA
complet) : un test dédié compare CHAQUE échantillon à l'intérieur d'une plage de raccourci à
CHAQUE AUTRE échantillon de la même plage (hors une petite marge autour de `from`/`to`, où la
proximité est le but recherché) — il aurait détecté ce piège immédiatement plutôt qu'après un
échec de simulation à 180s difficile à diagnostiquer sans script dédié (la méthode utilisée : une
recherche exhaustive du plus proche échantillon "hors voisinage" pour isoler la paire exacte en
conflit, pas une relecture du tracé). `CHECKPOINT_RADIUS`/`FINISH_RADIUS` (`RaceManager.js`) ont
aussi été relevés (6->10m, 5->8m) : un checkpoint posé près de l'apex d'un virage serré peut
légitimement se retrouver à plus de 6m d'une trajectoire de course qui coupe l'intérieur du
virage — un comportement de pilotage normal, pas une triche, et bien en-deçà de la distance de
n'importe quel raccourci authoré.

## Refonte drift karting : angle de survirage BORNÉ en overlay d'une base non bornée, pas un cap direct du cap

**Décision** : le drift (`Kart.js`) tournait auparavant le cap (`yaw`) à taux constant
(`BASE_TURN_RATE + DRIFT_TURN_BONUS ≈ 4.2 rad/s`) SANS AUCUNE BORNE tant que le bouton était
maintenu — mesuré par simulation headless (voir "Méthode de diagnostic headless" dans le skill
`testing`) : à peine 0.7s de maintien (le seuil du palier 1, donc AVANT toute récompense) donnait
déjà ~168° de rotation, un quasi-demi-tour. Remplacé par deux termes composés à chaque frame :
(1) une base qui suit l'input courant EXACTEMENT comme le virage hors-drift (même formule,
`BASE_TURN_RATE * speedFactor`, non bornée), (2) un écart de survirage (`driftAngle`) qui REJOINT
progressivement (lerp) une cible proportionnelle à l'intensité du braquage, plafonnée à
`MAX_DRIFT_ANGLE` (36°) — seul le DELTA de cet écart est appliqué au cap chaque frame, jamais sa
valeur totale, donc sa contribution cumulée sur tout un drift reste bornée.

**Piège trouvé en cours de route** : un premier jet plus simple — figer le cap à l'entrée du drift
(`driftBaseYaw`) et reconstruire `yaw = driftBaseYaw + driftDir * driftAngle` chaque frame,
`driftAngle` seul étant borné — élimine bien le tête-à-queue mais empêche aussi de boucler un
virage dont le braquage nécessaire dépasse `MAX_DRIFT_ANGLE` (épingle, virage soutenu) : l'IA
restait bloquée en boucle sur les virages du circuit Nocturne (2 profils sur 3 sur 3 ne
complétaient plus un tour dans `scripts/verify-tracks.mjs`, budget 180s dépassé). Diagnostiqué et
corrigé par la même méthode que le tracé karting original (simulation headless), pas en rejouant
au clavier. La base non-bornée réintroduite règle ça : le cap suit toujours la trajectoire réelle
du virage, l'overlay borné ne fait qu'ajouter le "supplément" de glisse visuel/arcade par-dessus.

**Pourquoi pas juste réduire `DRIFT_TURN_BONUS`** : réduire le taux seul aurait ralenti le
tête-à-queue sans l'empêcher (toujours un incrément non borné dans le temps) — la demande explicite
("le kart ne doit PAS pivoter brutalement... éviter absolument DRIFT -> 180° -> mur") appelait une
vraie borne structurelle, pas juste un réglage plus doux du même mécanisme non borné.

## Éclairage des tunnels karting : recalibrage LOCAL des PointLight, pas `useLegacyLights` global

**Décision** : les PointLight intérieures d'un tunnel (`CircuitStructures.buildTunnel`) avaient une
intensité (1.1) calée à l'œil sous l'ancien modèle d'éclairage "legacy" de Three.js — jamais
revisitée après le passage de Three.js au défaut "physiquement correct" (r155+, intensité en
candela, chute au carré de la distance), déjà identifié comme point sensible mais délibérément non
corrigé lors de l'audit d'août 2026 (`docs/audit-2026-08-libs.md`, "`WebGLRenderer.useLegacyLights`
non configuré") faute de symptôme rapporté à l'époque. Le symptôme "tunnel presque noir" de cette
passe EST ce symptôme. Corrigé en recalibrant intensité/portée/espacement (par distance réelle en
mètres, pas un compte fixe) de CES lumières spécifiquement, plutôt qu'en activant
`useLegacyLights` globalement dans `SceneSetup.js` — un changement global aurait risqué de modifier
la luminosité de TOUTES les PointLight du jeu (phares, lueur de boost/drift karting, torches
aventure...) pour un symptôme localisé aux tunnels, à l'encontre du principe déjà acté par l'audit
("le rendu actuel ailleurs est déjà celui qui a été calé et accepté"). Complété par un filet de
sécurité structurel : une bande émissive au sol près de chaque mur en `MeshBasicMaterial` (ignore
entièrement l'éclairage de scène, donc toujours visible à sa pleine couleur) — garantit l'absence
de zone totalement noire indépendamment de tout réglage futur d'intensité, et sert aussi de repère
de trajectoire dans les virages à haute vitesse.

**Piège trouvé EN VÉRIFIANT visuellement (pas à la lecture du code)** : la hauteur de plafond des
tunnels (`wallHeight`, 4.4m) donnait à la caméra troisième personne (distance 9-12.5 selon la
vitesse, pitch 0.32, `targetOffset.y` 1.4 — voir `KartingMode`/`ThirdPersonCamera`) une hauteur
réelle de ~4.2 à ~5.3m au-dessus de la piste : quasiment au ras du plafond, sans marge. Le raycast
anti-clipping de `ThirdPersonCamera` part du kart vers la position caméra désirée — sur une route
plate, ce rayon reste tout juste SOUS 4.4m sur tout son trajet, donc ne détecte quasiment jamais le
plafond comme obstacle : la caméra flirtait en permanence avec lui au lieu d'être clairement
dessous, un contributeur réel à "je distingue très mal le tracé" indépendant de l'éclairage.
Trouvé en capturant réellement le jeu (Chromium headless temporaire, voir skill `testing`, méthode
"diagnostic visuel/CSS") après qu'un premier test avec une caméra "chasse" reconstruite à la main
ait donné un résultat incohérent avec le jeu réel (la vraie `ThirdPersonCamera`, avec son raycast
anti-clip et son lerp de suivi, ne se comporte pas comme une simple formule trigonométrique
reconstruite hors contexte — toujours vérifier via les vraies classes du jeu, jamais une
approximation, même pour un script de diagnostic jetable). Corrigé en relevant `wallHeight` à 7.5m
(marge confortable même au zoom manuel maximal de la caméra) — un seul nombre, tout le reste
(murs/plafond/lumières/caissons) en dérive déjà.

## Largeur de piste karting VARIABLE : un Float32Array par échantillon, même patron que `wallExtra`

**Décision** : `trackDef.trackWidth` (scalaire) reste la largeur DE BASE ; `trackDef.widthZones:
[{from, to, width, ease?}]` (fractions 0..1, mêmes unités que `tunnels`/`bridges`/`shortcuts`)
surcharge localement cette largeur avec une transition en fondu (smoothstep). `Circuit.js` calcule
un `widths` (Float32Array(SAMPLE_COUNT)) une fois par circuit et l'utilise partout où l'ancienne
constante `trackWidth` intervenait (ruban, barrières, curbs, bas-côtés, signalétique aux virages) ;
`circuit.widths[sampleIndex]` est désormais la source de vérité pour le hors-piste/la collision de
bordure dans `Kart.js` (`circuit.width` scalaire n'est gardé que pour un usage approximatif,
non-safety-critical). Exactement le même patron que `wallExtra` (déjà utilisé pour élargir le
corridor roulable d'un raccourci) plutôt qu'un nouveau mécanisme séparé.

**Pourquoi pas juste augmenter la constante `trackWidth`** : la demande explicite voulait un vrai
RYTHME (grande ligne droite très large, virage technique large, passage étroit ponctuel et
volontaire), pas une largeur uniforme — voir CLAUDE.md, "ROUTES PLUS LARGES". Une largeur uniforme
aurait satisfait une partie de la demande (sensation d'espace) mais pas "l'idée que les sections
étroites soient exceptionnelles et servent le level design".

**Dégagement du décor/du sol** : `CircuitDecor.js`/`CircuitStructures.js`/`getTrackBounds`
continuent de recevoir un `trackWidth` scalaire (aucune de leurs signatures n'a changé) — mais
`Circuit.js` leur passe désormais le MAX de `widths` sur tout le circuit, pas la largeur de base :
le décor ne doit jamais empiéter sur le point le PLUS large, une marge en trop dans une section
plus étroite est sans conséquence. Un tunnel (plage courte, largeur localement uniforme par
construction du tracé) reçoit la largeur au MILIEU de sa plage plutôt que le max — sa géométrie
propre (murs/plafond/bandes-guide) reste correcte avec une seule valeur représentative.

## `getTrackProgress` : recherche fenêtrée ancrée sur la continuité, pas une recherche brute par frame

**Décision** : `getTrackProgress(circuit, position, hintIndex)` accepte désormais un `hintIndex`
optionnel — le `sampleIndex` obtenu par CE kart à la frame précédente (`kart.progressSample?.
sampleIndex`). Si fourni, une recherche FENÊTRÉE (±12 échantillons autour de cet indice) remplace
le balayage complet des ~320 échantillons, et son résultat est retenu SANS jamais réévaluer sa
plausibilité par distance (voir le piège ci-dessous). `hintIndex` omis (premier appel, aucun
historique) -> comportement identique à avant (recherche complète). `Kart.js` (les deux appels
dans `update()`) et `AIController.js` passent tous deux ce hint désormais.

**Pourquoi (le "piège potentiel pour un futur tracé" ci-dessus, matérialisé)** : la recherche
brute (X/Z pur, sans mémoire de la frame précédente) peut accrocher un échantillon d'une AUTRE
section du circuit qui repasse proche en X/Z tout en étant à une altitude très différente (pont,
route en épingle) — déjà identifié comme risque théorique lors du tracé original, jamais concrétisé
jusqu'à ce qu'une vérification headless dédiée (rejouer une VRAIE trajectoire IA contre l'ancienne
recherche brute) le prouve : sur le Circuit Montagne, une position légèrement décalée du centre
(dérive, virage large — la largeur de piste ayant depuis doublé, un décalage notable est devenu la
norme plutôt que l'exception) pouvait accrocher un échantillon à **32m d'écart d'altitude**. Le
kart "coulait" alors brutalement vers cette mauvaise cible avant de revenir à la bonne — perçu
comme un passage sous la géométrie du pont suivi d'une correction brutale, à haute vitesse. Le
retard du lerp de suspension (`SUSPENSION_LERP`) a été mesuré séparément et s'est avéré négligeable
(<0.1m même à 35m/s en ligne droite) une fois la BONNE cible utilisée : ce n'était pas la cause,
inutile d'y toucher.

**Piège trouvé EN CORRIGEANT le premier** : un seuil de repli par distance (au-delà, abandonner la
fenêtre et refaire une recherche complète, "au cas où" le résultat fenêtré serait trop loin pour
être fiable) a semblé nécessaire par précaution, mais cassait la navigation de l'IA sur le
raccourci du circuit Nocturne (qui coupe littéralement à travers une presqu'île via un corridor
élargi de 30m, pas un saut) : au plus profond de la coupe, le kart peut légitimement se retrouver
à 40-60m du tracé "officiel", et le repli par distance retombait alors sur une recherche brute qui
accrochait un échantillon plus proche en distance ABSOLUE mais plus TÔT dans la progression — l'IA
en déduisait qu'elle devait reculer, et s'emmêlait en boucle. Retiré : le résultat fenêtré est
maintenant TOUJOURS retenu tel quel dès qu'un indice est fourni, aussi loin soit-il — le filet de
sécurité pour un kart réellement égaré existe déjà ailleurs (`STRANDED_DISTANCE`/`STRANDED_TIME`
dans `Kart.js`, largement au-dessus de tout raccourci authoré) et n'avait pas besoin d'être dupliqué
ici. `Kart.js` invalide aussi explicitement `progressSample` (-> prochain appel en recherche
complète) au moment d'un VRAI téléportation (respawn anti-perte) : c'est la seule situation où
l'indice précédent n'a plus aucun rapport avec la nouvelle position.

**Bénéfice secondaire** : la fenêtre (~25 échantillons testés) est aussi nettement moins coûteuse
que le balayage complet (320) — un gain de performance direct sur le chemin le plus chaud du jeu
(2 appels/kart/frame × 8 karts), pas seulement un correctif de robustesse.

## Refonte drift karting (3e itération) : base continue ralentie + survirage borné + plafond ABSOLU

**Décision** : après deux itérations déjà corrigées par simulation headless (voir plus haut si
présent, ou CLAUDE.md) — (1) base non bornée + survirage borné en overlay : empêchait le
tête-à-queue instantané mais pas le tête-à-queue PROGRESSIF (~216° atteints à force de maintenir
plein braquage) ; (2) un seul terme borné par un plafond absolu, approché par lerp : garantissait
bien l'absence de 180° mais un taux assez lent pour "sentir" progressif rendait l'IA incapable de
boucler certains virages serrés dans le budget de simulation (un taux qui réglait un circuit en
cassait un autre — le même mécanisme ne peut pas être à la fois assez lent pour la sensation ET
assez rapide pour n'importe quel virage) — la 3e itération décompose de nouveau en deux termes,
mais avec un filet de sécurité que l'itération 1 n'avait pas :
- une BASE continue (suit l'input SIGNÉ par rapport au sens du drift, jamais bloquante) mais
  ralentie d'un facteur `DRIFT_BASE_RATE_FRACTION` (~0.05, très inférieur à un virage normal) ;
- un OVERLAY de survirage borné (`OVERLAY_MAX_ANGLE`, ~11°) qui monte vite pour le "coup de rein"
  immédiat ;
- et la ROTATION CUMULÉE DES DEUX (`driftTotalRotation`) est plafonnée à un maximum ABSOLU
  (`MAX_DRIFT_ROTATION_HARD`, 160°) — seule la croissance est bornée, jamais la décroissance.

**Piège trouvé en implémentant la 3e itération** : la base utilisait d'abord `|steerInput|`
(magnitude seule) plutôt que sa composante signée par rapport à `driftDir` — un kart (IA ou joueur)
qui CONTRE-BRAQUAIT pour se corriger après un léger survirage continuait donc d'avancer dans le
sens initial du drift au lieu de revenir en arrière, ce qui amplifiait l'écart au lieu de le
corriger et faisait caler l'IA en boucle sur le circuit Urbain — pas un problème de taux (essayé à
plusieurs valeurs, toujours cassé), un problème de signe. Corrigé avec `alignedSteer =
steerInput * driftDir` (peut être négatif) comme entrée des deux termes : un contre-braquage
réduit maintenant activement la rotation, exactement la "correction" demandée.

**Vérifié par simulation headless** (voir skill testing, jamais à l'œil) : plafond dur jamais
dépassé même à 10s de maintien plein braquage (85° observés, très en-deçà du plafond 160° — la
combinaison base ralentie + overlay borné rend le plafond rarement même approché en usage normal,
un vrai filet de sécurité plutôt qu'une limite qu'on "sent" en jouant) ; courbe de montée proche de
la référence indicative demandée (11°/17°/22°/27° à 0.5/1/1.5/2.2s contre ~5°/-/15°/30° — plus
rapide que la référence mais du même ordre de grandeur, ajusté après coup pour rester compatible
avec la navigation IA sur les 3 circuits) ; correction en cours de drift vérifiée explicitement
(braquage plein 1.5s puis contre-braquage : l'angle redescend bien en continu, pas de blocage).

## Placement de checkpoint dépendant de la trajectoire RÉELLE d'un raccourci, pas seulement de sa plage déclarée

**Décision/piège trouvé** : sur le circuit Nocturne, le raccourci coupe à travers une presqu'île
(pas un saut) via un corridor élargi — `evenCheckpointFractions` exclut déjà les fractions
STRICTEMENT à l'intérieur de la plage de raccourci déclarée `[from, to]`, mais rien ne garantissait
que le prochain créneau "pair" choisi juste après cette plage tombe PRÈS de la trajectoire physique
réelle d'un kart qui coupe : le bras "aller" de la presqu'île, que la coupe contourne ENTIÈREMENT,
occupe une plage de fractions bien plus large que la plage de raccourci elle-même déclarée, et
plusieurs checkpoints consécutifs pouvaient y tomber. Resté occasionnel avec l'ancien drift
(instable, l'IA ne coupait pas le raccourci de façon fiable à chaque tour) mais devenu systématique
une fois le drift rendu progressif et contrôlable (voir refonte ci-dessus) : l'IA exécute désormais
la coupe de façon fiable à CHAQUE tour, donc rate le/les même(s) checkpoint(s) à CHAQUE tour —
trouvé par simulation headless (l'IA bouclait indéfiniment le circuit sans jamais valider un tour,
conduite propre, aucun mur touché).

**Correctif** : `tracks/track3.js` post-traite le résultat de `evenCheckpointFractions` pour
recaler spécifiquement le(s) créneau(x) tombant dans la zone dangereuse (juste après la sortie du
raccourci, avant la vraie reconvergence des trajectoires) vers une fraction sûre — mesurée
empiriquement par simulation (distance réelle entre la trajectoire de coupe et l'échantillon d'une
fraction donnée : 1.4m à la sortie officielle, plus de 30m quelques créneaux plus loin). `.map()`
ciblé, tous les autres créneaux restent ceux de l'auto-espacement d'origine — pas une refonte du
placement des checkpoints des 3 circuits. `CHECKPOINT_RADIUS` (`RaceManager.js`) également relevé
une 2e fois (10->13m, voir sa propre justification déjà documentée) pour un cas similaire mais
seulement marginal (39cm de trop) sur le circuit Urbain.

**Leçon pour un futur raccourci/checkpoint** : l'auto-espacement par fractions suppose implicitement
que "juste après la plage de raccourci déclarée" est un endroit sûr pour un checkpoint — vrai pour
un raccourci-saut (le tracé "normal" et la zone d'atterrissage sont proches, voir circuits
Urbain/Montagne) mais PAS pour un raccourci-coupe qui contourne un bras entier de la boucle (voir
circuit Nocturne) : vérifier par simulation la distance réelle entre la trajectoire de coupe et
chaque checkpoint auto-placé dans les ~5-10% de tour suivant la sortie, pas seulement l'exclusion
de la plage déclarée elle-même.

## Ruban de piste et toit de tunnel invisibles depuis la caméra de jeu : sens de winding, pas un bug de position

**Piège trouvé** (raycast, pas à l'œil — voir skill testing, "diagnostic visuel") : le tunnel du
circuit Montagne semblait "sans toit" alors que la géométrie du toit existait bel et bien, à la
bonne position, avec la bonne forme — c'est le ruban principal de la piste (même construction de
`BufferGeometry` par bandes triangulées, voir `Circuit.js`) qui présentait le symptôme le plus
révélateur : par endroits, la ROUTE elle-même semblait invisible depuis l'angle de caméra normal.
`material.side` reste `THREE.FrontSide` (défaut, voir skill threejs) partout dans le projet — donc
un ruban dont l'ordre des indices produit un sens de winding "vers le bas" au lieu de "vers le
haut" est bel et bien culled par défaut, invisible depuis au-dessus tout en existant réellement
(collision/raycast vertical le trouvent, rendu normal non). `buildRibbonStrip` (toit de tunnel,
`CircuitStructures.js`) partageait la même construction de bande et le même bug — les deux ont donc
été trouvés et corrigés ensemble, pas indépendamment.

**Correctif** : inversion de l'ordre de 2 des 6 indices par quad (`a, b, c, b, d, c` -> `a, c, b, b,
c, d` sur le ruban principal, l'inverse sur `buildRibbonStrip` — les deux bandes montent la piste
dans des sens de parcours différents, donc le même bug de signe donnait le winding correct sur
l'une et inversé sur l'autre). Pas une refonte de la géométrie ni un second mesh de toit ajouté
par-dessus (explicitement écarté — le tunnel doit rester praticable comme avant, juste visible).

**Leçon pour toute future bande triangulée le long d'une courbe** (barrière, garde-corps, toute
géométrie du même patron `Circuit.js`/`CircuitStructures.js`) : un bug "invisible depuis le bon
angle mais présent en collision" sur ce type de géométrie est un signal de winding, pas de
position — vérifier par raycast avant de supposer un problème de coordonnées.

## Tremplins karting rendus identifiables : échelle + signalisation, pas un problème de logique de saut

**Constat** : la logique de propulsion (`rampLaunch()`, Kart.js) fonctionnait déjà correctement —
le symptôme rapporté ("le tremplin est invisible/impossible à repérer") était un problème d'échelle
et de contraste, pas de fonction. L'élargissement des pistes (voir "Largeur de piste karting
VARIABLE" plus haut) avait laissé le tremplin à sa taille d'origine, proportionnellement bien plus
petit et donc moins reconnaissable sur une piste désormais large.

**Correctif** (`buildRampMesh`, `Circuit.js`) : géométrie agrandie (largeur/longueur/hauteur toutes
augmentées), chevrons jaune/noir à haute visibilité sur toute la pente (angle dérivé de la pente
réelle, pas une valeur à l'oeil), bord de saut en `MeshBasicMaterial` auto-éclairé (visible même en
tunnel/zone sombre), rambardes latérales avec embouts émissifs, panneau d'avertissement
(`addSign`) posé ~6 échantillons avant chaque tremplin. Aucun changement à la trajectoire de saut
elle-même — uniquement la reconnaissance visuelle en amont.

## IA et raccourcis : engagement verrouillé en distance euclidienne, pas un suivi continu de la progression le long du tracé

**Piège trouvé** (simulation headless — voir skill testing) : une IA visant la sortie d'un
raccourci tant qu'elle reste dans une fenêtre `[from - lead-in, to]` calculée à partir de
`getTrackProgress` (fenêtrée, voir "`getTrackProgress` : recherche fenêtrée..." plus haut)
fonctionne pour un raccourci-saut étroit (circuits Urbain/Montagne) mais pas pour le raccourci-coupe
large du circuit Nocturne : ce corridor élargi (`extraWidth` important) met légitimement le kart à
plusieurs dizaines de mètres des échantillons du tracé "officiel" PENDANT la traversée — assez pour
que l'échantillon réellement le plus proche sorte de la fenêtre de ±12 indices autour du dernier
indice suivi (`HINT_WINDOW_RADIUS`, voir plus haut). `progress.distance` peut alors dériver vers une
valeur incohérente en plein milieu du corridor, sans qu'aucun mur ne soit touché — le calcul de
fenêtre (`posInWindow < span`) en déduisait à tort que le raccourci était déjà terminé, l'IA
retombait sur la cible "normale" (lookahead), potentiellement très éloignée dans une direction
incohérente, et errait hors-piste (`lateralDistance` ~40m, sous `STRANDED_DISTANCE`=50m donc sans
filet de secours) sans jamais converger — pas un blocage contre un mur, un décrochage silencieux de
la cible visée.

**Correctif** (`AIController.js`) : une fois l'entrée du raccourci détectée (`posInWindow < span`,
encore fiable à ce stade puisque le kart est encore proche du tracé normal), l'IA VERROUILLE l'état
`_activeShortcut` et vise `sc.toPoint` en distance euclidienne pure pour le reste de la traversée —
sans plus jamais redépendre de `progress`/`posInWindow`, donc insensible à la dérive de la
recherche fenêtrée pendant un corridor large. Un filet de sécurité par temps
(`SHORTCUT_MAX_ENGAGED_TIME`, 10s) débloque l'état en cas de cas limite non anticipé, pour ne jamais
verrouiller indéfiniment. `SHORTCUT_APPROACH_WINDOW` (le lead-in avant l'entrée officielle) ne sert
plus qu'à décider QUAND s'engager, plus à suivre la traversée — sa valeur exacte est donc bien
moins sensible qu'avant ce correctif.

## Lookahead IA : plage resserrée après un blocage mur trouvé par balayage à valeur fixe

**Piège trouvé** (balayage headless de `lookahead` à valeur fixe, circuit Montagne, profil
"aggressive") : au-delà de ~12.5m, l'IA coupe un virage précis trop court, accroche le mur (jusqu'à
~6s de contact par passage) et perd assez de temps sur l'ensemble du tour pour ne plus le boucler
dans le budget de simulation — alors que 9.0 à 12.0m donnent un temps de tour strictement identique
sur ce virage (rien n'est gagné à garder cette queue de plage). **Correctif** : plage resserrée à
[9,12) (était [9,13)) dans `AIController.js` — pas une refonte de la logique de braquage en virage,
un simple ajustement de plage sur une valeur déjà randomisée par kart.

## Raccourcis karting : remappage des fractions après insertion de nouveaux points de contrôle

**Décision** : les fractions (`from`/`to` d'un raccourci, `tunnels`, `bridges`, `ramps.fraction`,
`boostPads.fraction`, `widthZones.from/to`, `checkpointFractions`) sont toutes exprimées en
fraction 0..1 de la longueur TOTALE de la courbe — insérer de nouveaux points de contrôle
n'importe où dans `controlPoints` (pour ajouter une presqu'île/un raccourci) allonge cette longueur
totale et décale donc TOUTES les fractions qui suivent le point d'insertion, y compris celles qui
n'ont pourtant pas bougé dans l'espace. Deviner ces nouvelles fractions à la main (par proportion
d'indice de point, par exemple) est peu fiable — la paramétrisation Catmull-Rom n'est pas linéaire
en indice de point.

**Méthode retenue** (outil ponctuel, supprimé après usage — voir "Ce qu'il ne faut pas faire" du
skill testing) : construire la courbe AVANT édition, retrouver le point XYZ réel de chaque fraction
existante ; construire la courbe APRÈS édition (nouveaux points insérés) ; chercher pour chaque
point XYZ l'échantillon le plus proche sur la NOUVELLE courbe et en déduire sa fraction corrigée.
Fiable car aucun point EXISTANT n'est déplacé, seuls des points sont insérés ailleurs — la position
spatiale de chaque repère reste la même, seule son adresse en fraction change. Généralisable à tout
futur ajout de raccourci/presqu'île : ne jamais recalculer les fractions existantes à la main après
une insertion de points de contrôle.

## IA et raccourcis : paliers (`tier`) plutôt qu'un tout-ou-rien, et pourquoi certains raccourcis restent réservés au joueur

**Décision** : `usesShortcuts` (booléen) remplacé par `shortcutTier` (0/1/2 — voir Racers.js), et
chaque raccourci porte désormais un `tier` (`Circuit.js` l'expose sur `shortcutInfo`, défaut 1 si
omis) : une IA n'engage que les raccourcis dont `tier <= this.shortcutTier`. Mapping direct sur la
hiérarchie de personnalité existante (steady=0, balanced=1, aggressive=2) — pas un système séparé,
cohérent avec CLAUDE.md "les adversaires les plus avancés doivent pouvoir utiliser les meilleurs
raccourcis, pas nécessairement tous".

**Piège trouvé en ajoutant 2 raccourcis par circuit** (au lieu d'1) : donner `tier: 1` (donc
accessible à "balanced" en plus d'"aggressive") aux nouveaux raccourcis plus étroits/techniques a
d'abord semblé raisonnable, mais mesuré par simulation headless (tour complet AVEC vs SANS ces
raccourcis, même IA) : le pilotage "vise la sortie en ligne droite pure" de l'IA (voir plus haut,
"Corridors de raccourci") perd systématiquement PLUS de temps à négocier un raccourci étroit/à
virage d'entrée abrupt qu'il n'en gagne à couper — élargir le corridor jusqu'à 28m n'a rien changé
(le goulot n'est pas la largeur mais l'angle de braquage exigé), alors qu'un JOUEUR (contrôle
analogique, freinage/correction fine) négocie ce même corridor sans difficulté. **Correctif** :
les nouveaux raccourcis "techniques/risqués/boost" de chaque circuit portent `tier: 3` — un palier
qu'AUCUN profil actuel n'atteint, donc réservés de facto au joueur. Seul le raccourci déjà validé
de chaque circuit (celui présent avant cette passe) reste `tier: 2`, exploité par l'IA "aggressive"
comme avant. Le budget de tour IA de `scripts/verify-tracks.mjs` (180 -> 240s) reste néanmoins
relevé : même un seul raccourci `tier: 2` par circuit, désormais entouré de plus de tracé, ajoute
un peu de frottement de navigation (jamais un blocage permanent, voir plus bas) qui grignote la
marge de l'ancien budget.

## IA et raccourcis : réengagement en boucle du MÊME raccourci dans un tour

**Piège trouvé** (simulation headless, circuit Montagne, raccourci SHORTCUT 0 pourtant déjà validé
en isolation il y a plusieurs passes) : le réancrage à l'arrivée (voir "IA et raccourcis : engagement
verrouillé...", plus haut) vise `sc.toDistance`, mais la position RÉELLE du kart n'y correspond
qu'approximativement (jusqu'à `SHORTCUT_ARRIVAL_RADIUS` d'écart). Sur un raccourci qui ramène le
kart tout près de sa PROPRE presqu'île (le "cou" resserré qui rend la coupe possible), `progress`
recalculée depuis cette position réelle reste ambiguë entre les deux brins de la presqu'île — une
fois le cooldown post-arrivée écoulé, elle peut retomber À NOUVEAU dans la fenêtre d'entrée du
MÊME raccourci. L'IA le réengageait alors indéfiniment (arrivée -> cooldown -> ré-engagement ->
arrivée -> ...) sans jamais franchir la zone pour de bon — mesuré : jusqu'à ~100s cumulés perdus sur
un tour, avant que le rallongement du circuit Montagne (ajout d'autres raccourcis ailleurs) ne
déplace assez l'échantillonnage pour exposer ce cas limite qui ne se manifestait pas avant.
**Correctif** (`AIController.js`) : `_shortcutsUsedThisLap` (Set de références de raccourcis) —
un raccourci déjà pris est ignoré par la détection d'entrée pour le RESTE du tour courant, vidé au
changement de `kart.lap`. Sémantiquement correct de toute façon (le tracé est une boucle fermée,
aucune raison de retenter le même raccourci deux fois dans le même tour) et robuste par
construction, pas seulement empirique — contrairement à `SHORTCUT_POST_ARRIVAL_COOLDOWN` (gardé,
mais qui à lui seul ne suffisait pas à empêcher la boucle, juste à la ralentir).

## Signalétique générique de raccourci, dans Circuit.js plutôt que par circuit

**Décision** : un panneau (teal, distinct du jaune des virages et de l'orange des tremplins) posé
quelques échantillons avant l'entrée déclarée de CHAQUE raccourci, plus une paire de piles de pneus
encadrant l'ouverture elle-même — ajouté une fois dans la boucle de construction des raccourcis de
`Circuit.js`, donc automatique pour tout raccourci de tout circuit (existant ou futur), sans rien à
ajouter côté `tracks/trackN.js`. L'absence de barrière à cet endroit (déjà garantie par
`shortcutIndexSet`) reste le signal principal ; ceci le rend repérable même de loin/à vitesse, et
lisible une fois découvert (CLAUDE.md point 7, "VISIBILITÉ").

## Test de direction Karting (`verify-input.mjs`) : fenêtre de mesure trop longue, pas un bug de contrôle

**Piège trouvé** (régression de `test:input` après l'ajout de raccourcis sur les 3 circuits, alors
qu'aucun fichier de contrôle — `Kart.js`, `InputManager.js`, `KeyBindings.js` — n'a été touché) :
`checkDirection('Karting', ..., 'moveRight', +1, 90, 120)` fait tenir "avancer + tourner à droite"
pendant 120 frames (2s) plein braquage depuis l'arrêt — un virage assez serré pour que le kart
boucle sur plus d'un demi-tour dans cette fenêtre. Confirmé par balayage image par image (voir
`docs/architecture.md`, méthode identique à celle du skill testing "diagnostic headless") : le
produit scalaire avec le "vrai droite écran" croît proprement de 30 à 100 frames (pic ~0.96 vers
60-80 frames) puis SEULEMENT au-delà de ~110 frames redescend et peut s'inverser une fois le tour
complété — un artefact de la durée choisie, pas de la direction réelle. Le circuit Urbain (utilisé
par ce test, `KartingMode` par défaut) s'est allongé (raccourcis ajoutés ailleurs sur le tracé,
voir plus haut) juste assez pour que 120 frames tombent désormais après ce point de bascule, alors
que ce n'était pas le cas avant cette passe. **Correctif** : fenêtre ramenée à 80 frames (1.33s) —
reste substantielle et tombe dans la zone stable pour moveRight ET moveLeft, plus représentative de
"la touche tourne bien le kart à droite" qu'un test dont le résultat dépend de l'instant précis où
une boucle complète en cours.

## Audit décor karting : "le kart traverse le décor" n'est pas un bug de collision — il n'y a pas de collision de décor

**Clarification d'architecture (voir CLAUDE.md, "Système de collision")** : le karting n'a AUCUNE
collision de mesh — un kart ne "touche" jamais un immeuble/arbre/rocher/lampadaire au sens
géométrique. Sa seule contrainte de déplacement est ABSTRAITE : distance latérale au centre du
tracé comparée à `circuit.widths[i]/2 (+ WALL_MARGIN) (+ circuit.wallExtra[i])` (voir Kart.js). Le
symptôme rapporté ("le kart peut... les traverser de manière incohérente") est donc TOUJOURS vrai
par construction pour tout objet de décor — la vraie question actionnable n'est pas "cet objet
a-t-il une collision mal réglée" (aucun décor n'en a) mais "cet objet est-il placé à l'intérieur du
corridor réellement roulable", un problème purement visuel/de cohérence mais bien réel : un
immeuble/arbre visuellement planté en pleine trajectoire, même traversé sans "collision", casse la
lisibilité et la crédibilité du circuit.

**Bug trouvé (majeur, systémique)** : tout le pipeline de décor (`CircuitDecor.js` — immeubles,
arbres, rochers, falaises, voitures garées, lampadaires, panneaux publicitaires — ET la
signalétique auto-placée de `Circuit.js` — panneaux/barils/piles de pneus aux virages serrés et à
l'entrée des raccourcis) calcule son décalage latéral à partir de `trackWidth` (largeur de piste,
`maxWidth` ou largeur locale) SANS JAMAIS tenir compte de `wallExtra` — le corridor réellement
roulable qu'un raccourci élargit bien au-delà de la largeur normale (voir "Raccourcis karting : une
presqu'île..." plus haut). Résultat mesuré par un audit headless dédié (voir plus bas) : environ
2150 des ~9500 instances de décor des 3 circuits avaient leur CENTRE à l'intérieur du corridor
réellement roulable d'un raccourci, avec des pénétrations mesurées jusqu'à ~40m à l'intérieur d'un
corridor de 80m de large — des immeubles/piles de pneus/panneaux plantés en pleine trajectoire de
coupe sur les 9 raccourcis des 3 circuits, invisible à l'œil en jouant normalement (personne ne
prend un raccourci assez souvent pour remarquer que le décor y est mal placé) et jamais détecté par
aucun test existant (aucun ne regardait le décor).

**Correctifs (cause réelle, pas un symptôme)** :
- `CircuitDecor.js`, `decorSpots()` : exclut désormais toute plage de raccourci (`shortcutIndexSet`,
  déjà calculé dans `Circuit.js` pour les barrières), même patron que l'exclusion de tunnel déjà en
  place — le décor scatté (immeubles/arbres/rochers/falaises/voitures/panneaux urbains) n'a
  simplement pas sa place à l'intérieur d'un raccourci, comme dans un tunnel.
- `CircuitStructures.buildStreetLamps` : nouveau paramètre `excludeIndexSets`, même exclusion.
- `CircuitDecor.js`, panneaux publicitaires (`buildBillboards`) et silhouette d'échangeur
  (`buildOverpassSilhouette`, circuit Nocturne) : fractions FIXES par circuit, filtrées/décalées
  hors des plages exclues plutôt que soumises au même échantillonnage que le décor scatté (une
  intention de placement précise, voir CircuitStructures.js).
- `Circuit.js`, signalétique auto-placée aux virages serrés (`detectSharpTurns`) : ne place plus
  rien à l'intérieur d'une plage de raccourci (essayé d'abord un décalage par `wallExtra[i]`,
  abandonné — voir plus bas pourquoi).
- `Circuit.js`, signalétique d'entrée de raccourci (ajoutée lors de la mission précédente, voir
  "Signalétique générique de raccourci" plus haut) : les piles de pneus qui encadrent l'ouverture
  utilisaient `widths[fromIdx]/2` SANS `wallExtra[fromIdx]` — un oubli auto-infligé de la même
  classe de bug, corrigé en l'incluant (max sur une petite fenêtre autour de `fromIdx`, pas
  seulement sa propre valeur — une presqu'île resserrée peut se rapprocher d'elle-même juste après
  l'entrée déclarée).
- `Circuit.js`, `getTrackBounds` : le calcul de l'empreinte du circuit (base du rayon de
  l'arrière-plan lointain, montagnes/skyline) utilisait `maxWidth` seul — élargi de
  `2 * (wallExtra le plus large du circuit)` pour que l'arrière-plan reste bien au-delà du corridor
  le plus large, pas seulement de la piste la plus large.
- `CircuitDecor.js`, `DECOR_MIN_CLEARANCE` (2.4 -> 4.2m) : absorbe quelques cas résiduels (1-2m)
  sans rapport avec un raccourci, où un objet placé correctement par rapport à SON échantillon
  d'origine finissait néanmoins proche d'un échantillon VOISIN sur une courbe qui se rapproche
  d'elle-même (grand virage/S-curve serrée) — voir le piège de recherche "au plus proche" déjà
  documenté ailleurs dans ce fichier pour l'IA, même famille de piège ici pour un simple audit de
  position.

**Piège trouvé en corrigeant** : décaler un objet de `wallExtra[i]` (jusqu'à 30-40m) pour le sortir
du corridor n'est PAS toujours plus sûr — sur une presqu'île resserrée, un décalage aussi grand peut
faire atterrir l'objet près d'un AUTRE brin de la même presqu'île (le "cou" qui rend la coupe
possible rapproche par construction deux portions éloignées du tracé) au lieu de simplement s'en
éloigner. Trouvé concrètement sur la signalétique de virage serré : ne RIEN placer à l'intérieur
d'une plage de raccourci s'est avéré plus simple et plus robuste qu'essayer de calculer un décalage
"sûr" — ce virage fait de toute façon partie de la boucle du raccourci, pas du tracé qu'un kart qui
coupe négocie réellement.

**Non-déterminisme trouvé en vérifiant** : `CircuitStructures.buildMountainBackdrop`/
`buildSkylineBackdrop` (l'arrière-plan lointain) utilisaient `Math.random()` BRUT au lieu du `rand`
seedé déjà utilisé par tout le reste de `CircuitDecor.js` — un audit basé sur la position de ces
objets ne pouvait donc pas être un filet de sécurité fiable (résultat différent à chaque exécution,
confirmé : 1 échec sur 15 exécutions de `test:tracks` avant ce correctif, jamais après). Corrigé en
threadant le même `rand` seedé à travers les deux fonctions (nouveau paramètre, défaut `Math.random`
gardé pour compatibilité).

**Outil de validation permanent** (voir CLAUDE.md point 12, "réutilise [un script existant] plutôt
que d'en créer un deuxième") : étendu `scripts/verify-tracks.mjs` (pas un nouveau script séparé)
avec une vérification "décor vs corridor roulable réel" par circuit — reconstruit chaque circuit
avec une scène qui capture ses enfants, parcourt le sous-groupe "decor" (et tout ce qui est ajouté
directement à la scène par les helpers de signalétique/arrière-plan), calcule pour chaque instance
sa distance latérale à l'échantillon de tracé le plus proche, et échoue si un objet a son centre à
plus de 20m à l'intérieur du corridor réel (largeur locale + `wallExtra`) — tolérance choisie pour
laisser passer les cas résiduels mineurs déjà investigués et acceptés (signalétique flanquant
directement une entrée de raccourci très large, arrière-plan lointain occasionnellement proche par
endroits) sans jamais laisser repasser silencieusement la classe de bug trouvée et corrigée ici
(décor scatté sans connaissance de `wallExtra`, jusqu'à ~40m à l'intérieur d'un corridor élargi).
