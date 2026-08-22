# Audit technique — bibliothèques et API navigateur (août 2026)

Audit ponctuel de l'utilisation des bibliothèques du projet (moteur 3D, WebGL2, rendu,
chargement d'assets, audio, contrôles tactiles, mobile, clavier, post-processing, performance)
contre leur documentation **actuelle**, pas seulement contre ce qui semblait correct à la
relecture. Vérifié via Context7 (three.js, Vite) et, quand Context7 n'avait pas l'information
précise recherchée (historique de version d'une API), contre la doc officielle/MDN/le wiki de
migration en source directe.

Objectif assumé dès le départ : **conserver le fonctionnement actuel des jeux**, pas moderniser
pour moderniser. Une bonne partie de cet audit a donc consisté à vérifier que des choix déjà en
place restaient corrects — pas à en trouver de nouveaux à corriger. Priorité, dans cet ordre :
stabilité > compatibilité navigateur > performances > qualité du rendu > maintenabilité.

## Bibliothèques et versions réellement installées

Confirmé via `package.json`/lockfile (pas seulement les ranges déclarées) :

| Paquet | Version installée | Rôle |
|---|---|---|
| `three` | **0.160.1** (déclaré `^0.160.0`) | moteur 3D / rendu WebGL2 |
| `vite` | **5.4.21** — dernière release de la branche 5.x (vérifié via `npm view vite versions`) | dev server / build |
| `express` | 4.22.2 (`server/`, backend optionnel, isolé du bundle client) | API leaderboard/villes |
| `cors` | 2.8.6 (`server/`) | CORS backend optionnel |

Aucune autre dépendance npm. Audio, contrôles tactiles, détection mobile, clavier, manette :
**aucune bibliothèque** — tout passe par des API navigateur natives (WebAudio, Pointer Events,
Pointer Lock API, Gamepad API, Keyboard API, `matchMedia`). Pas de bibliothèque de
post-processing (confirmé : choix délibéré déjà documenté dans `CLAUDE.md`, `SpeedOverlay.js`
est un effet DOM/CSS, pas un `EffectComposer`). Aucun loader Three.js (`GLTFLoader`,
`TextureLoader`...) nulle part dans le code — cohérent avec la règle "100% procédural" du
projet.

## Zones vérifiées et confirmées conformes (aucun changement)

Ce qui suit a été relu ligne à ligne contre la doc actuelle et jugé correct — mentionné ici pour
ne pas avoir à le refaire à la prochaine relecture, pas parce qu'un problème y a été trouvé :

- **Renderer/scène de base** (`SceneSetup.js`) : `WebGLRenderer` (WebGL2 automatique en r160, pas
  de `WebGL1Renderer`), `BasicShadowMap` (ombres dures voulues, pas un oubli de PCF), fog, lumières
  ambiante/directionnelle/hémisphère — rien de déprécié.
- **Disposal GPU** (`disposeObject3D`) : le patron géométrie/matériau/textures/`InstancedMesh.
  dispose()`/shadow map de lumière correspond exactement à la doc actuelle de Three.js
  ("How to dispose of objects").
- **`InstancedMesh` dynamique** (`NoteManager.js`, mode Rythme ; `AmbientMotes.js`, mode
  Aventure) : `frustumCulled = false` sur `NoteManager` est le bon réflexe pour des instances qui
  parcourent une grande distance (le `boundingSphere` d'un `InstancedMesh` est calculé une seule
  fois, paresseusement, et ne se met pas à jour tout seul) ; `AmbientMotes` n'en a pas besoin (le
  volume englobant, calculé sur l'étalement complet des lucioles à travers le niveau, reste très
  supérieur à leur dérive locale).
- **`Raycaster`** (`ThirdPersonCamera.js` anti-clipping caméra, `Weapons.js`/`Boss.js`/`Enemies.js`
  hitscan FPS) : instances partagées au niveau module (pas de réallocation par frame),
  `intersectObjects(targets, false)` non récursif, aucune propriété dépréciée.
- **Pointer Lock API** (`FirstPersonCamera.js`) : `requestPointerLock()`/`exitPointerLock()`
  correctement feature-detectés (`?.()`), `movementX`/`movementY`, `pointerlockchange` — usage
  courant, rien à changer.
- **Pointer Events** (`VirtualJoystick.js`/`TouchButton.js`/`CameraTouchArea.js`) : modèle
  unifié (pas de pipeline touch/mouse séparé), `setPointerCapture` protégé par `try/catch`,
  `pointercancel` géré à côté de `pointerup` — déjà au niveau des recommandations actuelles,
  rien à changer.
- **Gamepad API** (`InputManager.js`) : `navigator.getGamepads()` interrogé par frame plutôt que
  de dépendre des seuls évènements de connexion — c'est le patron correct (les boutons/axes ne
  sont pas poussés par évènement, seule la connexion/déconnexion l'est).
- **Keyboard API** (`KeyBindings.js`, `navigator.keyboard.getLayoutMap()`) : feature-detecté,
  encapsulé en `try/catch`, jamais utilisé comme unique source de vérité — correct.
- **DeviceManager.js** (détection mobile multi-signal, `userAgentData`) : suit exactement le
  patron actuellement recommandé (ne jamais se fier à un seul signal), y compris le cas iPadOS
  13+ (UA "Macintosh" + `maxTouchPoints`).
- **WebAudio** (`AudioManager.js`, `RhythmClock.js`, `ProceduralTrack.js`) : `AudioContext.
  resume()` sur geste utilisateur, `exponentialRampToValueAtTime` toujours vers une valeur non
  nulle (contrainte du spec), nœuds source à usage unique jamais réutilisés, `OfflineAudioContext.
  startRendering()` en `Promise` (patron actuel, pas l'ancien `oncomplete`) — rien à changer. Les
  replis `window.webkitAudioContext`/`webkitOfflineAudioContext` sont un vestige inoffensif
  (Safari n'en a plus besoin depuis 2021) : ni bug ni gain à les retirer.
- **Config Vite** (`vite.config.js`) : `rollupOptions.input` multi-page (`index.html` +
  `admin.html`) et `public/` servi tel quel pour les mp3/charts JSON ajoutés à l'exécution —
  vérifié mot pour mot contre la doc Vite 5.4.21 (Context7 avait une version épinglée exacte),
  conforme au patron documenté.

## Corrections appliquées

Les 3 corrections ci-dessous ont un point commun : additives ou strictement isolées, aucune ne
change le comportement du chemin normal déjà en place. Vérifiées via `npm run build`,
`npm run test:input`, puis un chargement réel du jeu dans Chromium headless (Playwright
temporaire, hors dépôt, supprimé après usage — voir `.claude/skills/testing/`) : contexte
`webgl2` bien obtenu sur le canvas, zéro erreur console, menu affiché correctement.

### 1. Manette : "courir" mappé sur le mauvais bouton physique

**Fichier** : `src/game/InputManager.js`, `_gamepadActionDown()`.

Le commentaire déjà en place documentait l'intention ("gâchette droite R1/RB = courir"), mais le
code lisait `gp.buttons[10]`. Vérifié contre le layout "standard gamepad" du W3C Gamepad API
(cross-check MDN + spec W3C, `https://w3c.github.io/gamepad/#remapping`) : l'index 5 correspond à
R1/RB (gâchette d'épaule droite), l'index 10 au clic du stick gauche (L3) — deux boutons
différents, sans lien. Un joueur manette pressait donc R1/RB sans effet, et déclenchait
accidentellement "courir" en cliquant le stick gauche. Corrigé en `gp.buttons[5]`.

### 2. Aucun repli si WebGL2 est totalement indisponible

**Fichier** : `src/game/SceneSetup.js`, `createRenderer()`.

`new THREE.WebGLRenderer({...})` n'était pas protégé : sur un navigateur sans WebGL2 utilisable
(très ancien, contexte désactivé/bloqué), l'appel lève une exception non attrapée dès le chargement
de `main.js` — page figée, aucune explication visible pour le joueur. Ajouté un `try/catch` autour
de la seule construction du renderer, avec un message de repli minimal en styles inline (pas de
dépendance à `style.css`, qui n'a pas de sens à afficher à ce stade). Le `try` contient exactement
le même appel qu'avant : le chemin normal (WebGL2 disponible — l'immense majorité des cas réels en
2026) est strictement inchangé, seul le chemin d'échec total, qui n'existait pas du tout avant,
est nouveau.

### 3. Ratio de pixels jamais réévalué au redimensionnement

**Fichier** : `src/game/SceneSetup.js`, listener `resize`.

`window.devicePixelRatio` n'était lu qu'une fois, à la création du renderer. Vérifié contre la doc
Three.js de `WebGLRenderer.setSize()` : elle tient compte du ratio *déjà en place* mais ne relit
jamais `devicePixelRatio` elle-même. Résultat : glisser la fenêtre du jeu d'un écran vers un autre
de densité différente (cas courant en environnement multi-écrans, ex. laptop + moniteur externe)
gardait l'ancien ratio au lieu de s'adapter — rendu plus flou que nécessaire sur l'écran
d'arrivée, sans erreur ni symptôme évident. Ajout d'un `renderer.setPixelRatio(...)` (même formule
`Math.min(devicePixelRatio, mobile ? 1 : 1.5)` qu'à la création) dans le handler de resize déjà
existant. Aucun changement pour le cas courant (un seul écran, l'écrasante majorité des sessions).

## Points identifiés, volontairement non corrigés

Trouvés et documentés, mais **pas** appliqués — le risque de régression visuelle/de compatibilité
dépasse le bénéfice pour un problème qui n'est ni observé ni signalé. Cross-référencé en mémoire
(voir la note liée à cette conversation) pour qu'une future session ne les re-signale pas comme
des trouvailles nouvelles sans ce contexte.

### Textures procédurales sans `colorSpace` explicite

**Fichiers concernés** : `RetroTextures.js` (Karting), `JungleTextures.js`/`SewersTextures.js`
(Aventure), et les fonctions de texture de `FPSLevel.js`.

Vérifié contre le wiki de migration Three.js (r160 précisément) : `Texture.colorSpace` vaut
`THREE.NoColorSpace` par défaut pour toute texture nouvellement créée, alors que
`WebGLRenderer.outputColorSpace` vaut `THREE.SRGBColorSpace` par défaut. Une `CanvasTexture`
utilisée comme carte de couleur (`.map`) devrait, par la doc actuelle, avoir
`colorSpace = THREE.SRGBColorSpace` pour un rendu colorimétriquement correct — aucun des fichiers
ci-dessus ne le fait. **Non corrigé** : toute la palette visuelle du Karting/de la Jungle/des
Égouts/du FPS a déjà été calée empiriquement (captures d'écran, voir les nombreuses passes
documentées dans `CLAUDE.md`) contre le rendu **actuel**, `colorSpace` non défini inclus —
ajouter cette ligne sur les quatre fichiers décalerait la couleur de chaque surface texturée du
jeu d'un coup, un changement visuel large sans bug rapporté à corriger.

### `WebGLRenderer.useLegacyLights` non configuré

**Fichier concerné** : `SceneSetup.js` (et tout fichier posant une `PointLight`/`SpotLight`
ailleurs dans le projet — crystaux, torches, phares de karts, flashs d'arme...).

Vérifié contre le wiki de migration Three.js : `useLegacyLights` vaut `false` par défaut depuis
r155 (éclairage "physiquement correct"), le projet ne le configure nulle part et hérite donc de
ce défaut. Ça n'affecte que `PointLight`/`SpotLight` (l'éclairage ambiant/directionnel/hémisphère
partagé de `SceneSetup.js` n'y est pas sensible). **Non corrigé** : aucune des très nombreuses
passes de vérification visuelle documentées dans `CLAUDE.md` ne signale de souci de luminosité
sur ces lumières — le rendu actuel est déjà celui qui a été calé et accepté.

### Faille esbuild du serveur de dev Vite (`npm audit`)

`npm audit` (avec devDependencies) rapporte 2 vulnérabilités (1 modérée, 1 haute) sur `esbuild`,
dépendance transitive de `vite@5.4.21` — le serveur de dev interne d'esbuild répond à des
requêtes cross-origin (GHSA-67mh-4wv8-2f99). Impact réel limité : **uniquement** `npm run dev`
(jamais le build de prod dans `dist/`), et nécessite qu'une page malveillante soit ouverte dans le
même navigateur pendant que le serveur de dev tourne en local. Vérifié via `npm view vite
versions` : 5.4.21 est déjà la toute dernière release de la branche 5.x — **aucun correctif
n'existe dans cette branche**, la remédiation proposée par `npm audit fix --force` installerait
`vite@8.2.2` (saut de 3 versions majeures). **Non corrigé** : une migration Vite majeure comporte
un vrai risque de casser le build multi-page (`rollupOptions.input` pour `admin.html`) et sort du
périmètre d'un audit "conserver le fonctionnement actuel" — à traiter séparément, en tant que
décision délibérée, si souhaité.

## Méthode de vérification utilisée pour cet audit

1. Versions réelles extraites du lockfile (`package-lock.json`/`server/package-lock.json`), pas
   seulement des ranges de `package.json`.
2. Pour chaque zone (moteur 3D, WebGL2, rendu, assets, audio, tactile, mobile, clavier,
   post-processing, perf) : lecture du code concerné, puis vérification via Context7 (`/mrdoob/
   three.js` et dérivés, `/vitejs/vite/v5.4.21` — version exactement épinglée) ; quand Context7
   n'avait pas l'historique de version recherché (ex. `useLegacyLights`), bascule vers le wiki de
   migration officiel/MDN en fetch direct.
3. Recherche systématique (`grep`) de motifs d'API dépréciées connues de Three.js
   (`THREE.Geometry`, `THREE.Face3`, `.vertices`/`.faces`, `gammaFactor`/`gammaOutput`,
   `sRGBEncoding`/`LinearEncoding`, `applyMatrix()`...) : aucune occurrence dans `src/`.
4. `npm audit` sur `package.json` racine (production : 0 vulnérabilité) et complet
   (devDependencies inclus : 2, voir ci-dessus) + `server/` (0 vulnérabilité).
5. Après les 3 corrections : `npm run build`, `npm run test:input` (couvre `InputManager.js`),
   puis vérification visuelle réelle (Chromium headless, Playwright temporaire hors dépôt) —
   contexte WebGL2 obtenu, zéro erreur console, capture d'écran du menu conforme.

Voir aussi `CLAUDE.md` (règles du projet, section "Documentation des bibliothèques") et
`docs/architecture.md` (décisions structurantes antérieures, même esprit "documenter le
pourquoi", pas un journal de toutes les modifications).
