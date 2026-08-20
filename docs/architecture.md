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
