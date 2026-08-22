import * as THREE from 'three';
import { isMobileDevice } from './DeviceManager.js';

// Crée le renderer + la caméra, partagés entre tous les modes de jeu (une seule paire
// pour toute la durée de vie de la page — chaque mode gère sa propre THREE.Scene et
// repositionne cette même caméra via sa propre instance de ThirdPersonCamera).
//
// `mobile` (voir CLAUDE.md, "Support mobile / tactile") : mobile a beaucoup moins de
// puissance qu'un PC — un pixel ratio plafonné plus bas réduit directement le nombre de
// pixels à ombrer, l'optimisation la plus payante pour le moins de code. Se déduit de
// `isMobileDevice()` par défaut (un seul choix ici plutôt que de faire porter ce flag par
// les 4 fichiers de mode qui appellent `createRenderer`/`createSceneWithFog` — aucun d'eux
// n'a besoin d'être modifié) ; reste overridable explicitement (tests, cas particuliers).
// Message de repli minimal si la création du renderer échoue totalement (WebGL2 indisponible/
// désactivé — navigateur très ancien, contexte perdu, drapeau navigateur...) : aucun écran du
// jeu (menu, HUD...) n'a encore été construit à ce stade, donc pas de dépendance à style.css —
// styles inline pour rester lisible quel que soit l'état du reste de la page. N'existait pas du
// tout avant cet audit : sans ça, l'échec est un uncaught error dans la console, page figée sans
// aucune explication pour le joueur (voir CLAUDE.md, priorité "compatibilité navigateur").
function showWebGLUnavailableMessage() {
  const el = document.createElement('div');
  el.style.cssText =
    'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;' +
    'background:#0a0a0a;color:#f2f2f2;font-family:sans-serif;text-align:center;' +
    'padding:2rem;z-index:9999;line-height:1.5;';
  el.textContent =
    "Ce navigateur ne supporte pas WebGL2, requis pour faire fonctionner Retro Adventure. " +
    "Merci de réessayer avec une version récente de Chrome, Firefox, Edge ou Safari.";
  document.body.appendChild(el);
}

export function createRenderer(canvas, { mobile = isMobileDevice() } = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  } catch (err) {
    // Chemin d'échec total UNIQUEMENT : le `try` ci-dessus reste rigoureusement identique à
    // avant cet audit, donc aucun changement de comportement pour le cas normal (WebGL2
    // disponible, l'immense majorité des cas réels). On relance après affichage du message pour
    // que main.js (qui ne wrap pas cet appel) s'arrête bien net à cette ligne — pas de suite
    // d'exécution avec un renderer inexistant.
    showWebGLUnavailableMessage();
    throw err;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, mobile ? 1 : 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.BasicShadowMap; // ombres simples, pas de PCF coûteux

  const camera = new THREE.PerspectiveCamera(
    62,
    window.innerWidth / window.innerHeight,
    0.1,
    140
  );

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    // Audit doc (Context7, Three.js — WebGLRenderer.setSize()/.setPixelRatio()) : setSize()
    // tient compte du ratio déjà en place mais ne relit jamais window.devicePixelRatio lui-même
    // — sans cette ligne, glisser la fenêtre vers un écran de densité différente (fréquent en
    // multi-écrans) garde le ratio capturé une fois à createRenderer() au lieu de s'adapter.
    // Même plafond mobile/desktop qu'à la création (rien ne change pour le cas courant, un seul
    // écran) : aucune régression, juste un ratio qui se réévalue quand l'environnement change.
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, mobile ? 1 : 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  return { renderer, camera };
}

// Construit une scène de base (brouillard + éclairage "PS1") pour un mode donné.
// `skyColor` pilote à la fois le fond et le brouillard pour une ambiance cohérente.
// `mobile` (voir CLAUDE.md, "Support mobile / tactile") : shadow map plus petite (résolution
// d'ombre divisée par 4, un poste de coût GPU direct) et brouillard légèrement resserré
// (distance de rendu perçue réduite, moins de géométrie lointaine réellement dessinée) —
// déduit de `isMobileDevice()` par défaut, même raisonnement que `createRenderer` ci-dessus :
// les 4 modes appellent cette fonction avec leurs propres couleurs/distances sans jamais
// avoir besoin de connaître ou passer ce flag.
export function createSceneWithFog(
  skyColor,
  fogNear,
  fogFar,
  { ambientIntensity = 0.65, sunIntensity = 0.9, mobile = isMobileDevice() } = {}
) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(skyColor);
  const effectiveFogFar = mobile ? fogFar * 0.8 : fogFar;
  const effectiveFogNear = mobile ? Math.min(fogNear, effectiveFogFar * 0.9) : fogNear;
  scene.fog = new THREE.Fog(skyColor, effectiveFogNear, effectiveFogFar);

  const ambient = new THREE.AmbientLight(0xffffff, ambientIntensity);
  scene.add(ambient);

  const sun = new THREE.DirectionalLight(0xfff2d0, sunIntensity);
  sun.position.set(12, 22, 8);
  sun.castShadow = true;
  const shadowMapSize = mobile ? 512 : 1024;
  sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  sun.shadow.camera.left = -40;
  sun.shadow.camera.right = 40;
  sun.shadow.camera.top = 40;
  sun.shadow.camera.bottom = -40;
  sun.shadow.camera.far = 80;
  sun.shadow.bias = -0.002;
  scene.add(sun);
  scene.add(sun.target);

  // Légère lumière de contre-jour froide pour éviter les zones d'ombre trop plates
  const fill = new THREE.HemisphereLight(skyColor, 0x33251a, 0.4);
  scene.add(fill);

  return { scene, ambient, sun };
}

// Libère les ressources GPU (géométries, matériaux, shadow maps, buffers d'InstancedMesh)
// de tout un sous-arbre de scène avant de l'abandonner. Nécessaire EN PLUS du simple
// abandon JS (`activeMode = null` puis GC) : le garbage collector libère bien les objets
// THREE.* eux-mêmes, mais PAS les ressources WebGL (VBO/IBO, programmes de shader
// compilés, shadow maps) que WebGLRenderer a allouées pour eux — seul un appel explicite
// à `.dispose()` déclenche cette libération côté GPU (fuite classique Three.js, cf. la
// FAQ officielle "How to dispose of objects"). Chaque mode recrée sa THREE.Scene
// entièrement à chaque lancement/relance (voir CLAUDE.md, "Architecture multi-mode") :
// sans cet appel, chaque RECOMMENCER ou aller-retour menu <-> mode accumule
// indéfiniment des ressources GPU jamais libérées (audit du bug Z/S, voir CLAUDE.md
// "Pièges connus"). Réutiliser un même matériau/géométrie sur la scène SUIVANTE après
// dispose() reste sûr : Three.js recompile simplement le programme au prochain rendu.
// Slots de texture usuels d'un MeshStandardMaterial/MeshBasicMaterial — `material.dispose()` NE
// libère PAS les textures qu'il référence (comportement Three.js documenté), il faut les
// disposer explicitement. Resté sans effet tant qu'aucun mode n'utilisait de texture (voir
// CLAUDE.md, "Conventions de code") ; nécessaire depuis que le karting utilise des
// `CanvasTexture` procédurales (`RetroTextures.js`) — sans ça, chaque RECOMMENCER/relance de
// circuit fuirait des textures GPU, exactement le genre de fuite déjà documenté pour les
// géométries/matériaux (voir "Pièges connus"). Disposer une texture PARTAGÉE entre plusieurs
// matériaux plusieurs fois (ex. `facadeTexture()` réutilisée par tous les immeubles d'un
// circuit) est sans danger : `Texture.dispose()` est idempotent côté Three.js.
const TEXTURE_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap'];

export function disposeObject3D(root) {
  root.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of materials) {
        for (const slot of TEXTURE_SLOTS) if (m[slot]) m[slot].dispose();
        m.dispose();
      }
    }
    // InstancedMesh (entre autres) expose son propre dispose() pour libérer les buffers
    // d'instance (matrice/couleur par instance), indépendants de geometry/material.
    if (obj.isInstancedMesh && typeof obj.dispose === 'function') obj.dispose();
    // Shadow map d'une lumière : allouée paresseusement par le renderer au premier rendu
    // d'ombre, jamais libérée automatiquement sinon.
    if (obj.isLight && obj.shadow && obj.shadow.map) obj.shadow.map.dispose();
  });
}
