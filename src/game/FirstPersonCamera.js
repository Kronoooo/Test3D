import * as THREE from 'three';
import { isMobileDevice } from './DeviceManager.js';

// Caméra première personne générique (mode FPS) : orientation pilotée par la souris via
// Pointer Lock API (mouvement relatif `movementX`/`movementY`, pas de curseur visible),
// plus quelques effets rétro légers (head bob, recul/impact) courants dans les FPS
// old-school. Contrairement à `ThirdPersonCamera` (orbite libre, distance à une cible),
// celle-ci EST la tête du joueur : `update()` reçoit directement la position de la tête,
// pas une cible à suivre à distance.
//
// Comme `ThirdPersonCamera`, cette classe attache ses propres listeners `window`/
// `domElement` et doit être explicitement disposée (`dispose()`) à la fin d'un mode, sinon
// ils s'accumulent à chaque relance — voir CLAUDE.md, "Points importants Three.js".
//
// Support mobile/tactile (voir CLAUDE.md) : le pointer lock n'a aucun sens au doigt (pas de
// curseur à capturer) — `_onClick` ne tente donc la capture QUE sur desktop ; sur mobile le
// regard passe exclusivement par `applyTouchLook()`, appelée par CameraTouchArea
// (src/ui/mobile/) depuis une zone de drag dédiée, jamais par le pointer lock.
export class FirstPersonCamera {
  constructor(camera, domElement, options = {}) {
    this.camera = camera;
    this.camera.rotation.order = 'YXZ'; // yaw (Y) puis pitch (X) : évite le gimbal lock en FPS
    this.domElement = domElement;

    this.sensitivity = options.sensitivity ?? 0.0022;
    // Un swipe tactile parcourt typiquement moins de pixels qu'un mouvement souris pour la
    // même rotation voulue : sensibilité dédiée, amplifiée par rapport à `sensitivity`,
    // tunable ici sans toucher au reste de la classe ni à la sensibilité souris.
    this.touchSensitivity = options.touchSensitivity ?? this.sensitivity * 1.6;
    this.pitchMin = options.pitchMin ?? -Math.PI / 2 + 0.05;
    this.pitchMax = options.pitchMax ?? Math.PI / 2 - 0.05;
    this.bobAmplitude = options.bobAmplitude ?? 0.045;
    this.bobSpeed = options.bobSpeed ?? 11;

    this.yaw = options.initialYaw ?? 0;
    this.pitch = 0;
    this.locked = false;

    this._bobTime = 0;
    this._kick = 0; // amplitude résiduelle d'un impact (recul d'arme, dégâts subis) — décroît chaque frame
    this._kickDecay = 6;

    // Handlers en propriétés (pas inline) pour pouvoir les retirer dans dispose() — même
    // raison que ThirdPersonCamera.
    this._onClick = () => {
      if (isMobileDevice()) return; // le regard tactile passe par applyTouchLook(), pas le pointer lock
      if (!this.locked) this.domElement.requestPointerLock?.();
    };
    this._onPointerLockChange = () => {
      this.locked = document.pointerLockElement === this.domElement;
    };
    this._onMouseMove = (e) => {
      if (!this.locked) return;
      this.yaw -= e.movementX * this.sensitivity;
      this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * this.sensitivity, this.pitchMin, this.pitchMax);
    };
    this._onContextMenu = (e) => e.preventDefault(); // clic droit = tir secondaire, pas de menu navigateur

    this.domElement.addEventListener('click', this._onClick);
    document.addEventListener('pointerlockchange', this._onPointerLockChange);
    window.addEventListener('mousemove', this._onMouseMove);
    this.domElement.addEventListener('contextmenu', this._onContextMenu);
  }

  // À rappeler explicitement après une reprise de pause (le pointer lock est relâché
  // automatiquement par le navigateur pendant que le menu est affiché).
  requestLock() {
    this.domElement.requestPointerLock?.();
  }

  exitLock() {
    if (document.pointerLockElement === this.domElement) document.exitPointerLock?.();
  }

  // Petit choc de caméra (recul d'arme, dégâts subis) : décroît tout seul, pas besoin de
  // gérer un minuteur côté appelant.
  addKick(amount) {
    this._kick = Math.min(0.35, this._kick + amount);
  }

  dispose() {
    this.domElement.removeEventListener('click', this._onClick);
    document.removeEventListener('pointerlockchange', this._onPointerLockChange);
    window.removeEventListener('mousemove', this._onMouseMove);
    this.domElement.removeEventListener('contextmenu', this._onContextMenu);
    this.exitLock();
  }

  // Regard tactile (voir CLAUDE.md, "Vue et tir (FPS)" / "Support mobile / tactile") :
  // appelée par CameraTouchArea à chaque `pointermove` dans sa zone de drag dédiée, avec le
  // delta en pixels CSS depuis la dernière position — même formule que `_onMouseMove`
  // ci-dessus (juste `touchSensitivity` au lieu de `sensitivity`), mais indépendante de
  // `this.locked` : il n'y a rien à verrouiller au doigt.
  applyTouchLook(dx, dy) {
    this.yaw -= dx * this.touchSensitivity;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * this.touchSensitivity, this.pitchMin, this.pitchMax);
  }

  // `headPosition` : position des yeux du joueur (déjà à la bonne hauteur). `moving` module
  // l'amplitude du head bob ; `speedFactor` (0-1+) accélère le bob pendant un sprint.
  update(dt, headPosition, { moving = false, speedFactor = 1 } = {}) {
    if (moving) {
      this._bobTime += dt * this.bobSpeed * speedFactor;
    } else {
      // Retour doux vers le "creux" du cycle plutôt qu'un arrêt net, moins mécanique.
      this._bobTime += dt * this.bobSpeed * 0.3;
    }
    const bobY = Math.abs(Math.sin(this._bobTime)) * this.bobAmplitude * (moving ? 1 : 0.15);
    const bobX = Math.sin(this._bobTime * 0.5) * this.bobAmplitude * 0.5 * (moving ? 1 : 0.15);

    this._kick = Math.max(0, this._kick - this._kickDecay * dt);

    this.camera.position.set(headPosition.x + bobX, headPosition.y + bobY, headPosition.z);
    this.camera.rotation.set(this.pitch + this._kick, this.yaw, 0);
  }

  // Direction horizontale (yaw) regardée, utilisée par FPSPlayer pour déplacer dans le
  // référentiel caméra (contrairement à Kart.js/Hero.js, le FPS tourne DIRECTEMENT avec la
  // souris — le déplacement suit ce cap, jamais l'inverse, donc pas de risque de résonance
  // caméra/joueur type Player.js — voir CLAUDE.md, "Pièges connus").
  //
  // ATTENTION : cette caméra pilote `camera.rotation` DIRECTEMENT (ordre 'YXZ'), pas via
  // `lookAt()` comme ThirdPersonCamera — la convention "forward(yaw) = (sin(yaw),
  // cos(yaw))" utilisée pour les entités suivies en 3e personne (Player.js/Kart.js/
  // Hero.js) ne s'applique donc PAS ici telle quelle. Formules ci-dessous dérivées
  // explicitement de la matrice de rotation Ry(yaw)·Rx(pitch) et vérifiées numériquement
  // contre `camera.matrixWorld` (transformDirection de (0,0,-1)/(1,0,0)) avant intégration
  // — ne pas les "harmoniser" avec Kart.js/Hero.js par réflexe sans revalider de la même
  // façon (voir docs/architecture.md, "Convention de cap").
  get forward() {
    return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  get right() {
    return new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }
}
