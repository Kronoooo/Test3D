import * as THREE from 'three';
import { getTrackProgress } from './Circuit.js';

// IA simple à base de waypoints : vise un point un peu plus loin sur la piste
// (lookahead), braque vers lui, module l'accélération selon l'angle à négocier (lève le
// pied dans les virages serrés). Chaque IA a une vitesse de pointe légèrement différente
// pour permettre les dépassements. Pas de pathfinding : le circuit est un simple anneau
// de points, donc suivre "le point suivant" suffit.
// Profil par défaut si aucun n'est fourni (compatibilité) — équivaut à l'ancien comportement
// non différencié, voir CLAUDE.md section Karting / Racers.js pour les profils réels utilisés.
const DEFAULT_PROFILE = { topSpeedMult: 1, cornerThrottle: 0.3 };

export class AIController {
  constructor(kart, circuit, skill = 1, profile = null) {
    this.kart = kart;
    this.circuit = circuit;
    this.skill = skill; // 0.85 - 1.15 : vitesse relative de ce concurrent
    this.profile = profile || DEFAULT_PROFILE; // voir Racers.js — module l'accélérateur en virage
    this.lookahead = 9 + Math.random() * 4;
  }

  update(dt) {
    const circuit = this.circuit;
    const progress = getTrackProgress(circuit, this.kart.position);
    const targetDistance = (progress.distance + this.lookahead) % circuit.length;
    const targetIndex = Math.floor((targetDistance / circuit.length) * circuit.samples.length) % circuit.samples.length;
    const targetSample = circuit.samples[targetIndex];

    const toTarget = new THREE.Vector3().subVectors(targetSample.point, this.kart.position);
    toTarget.y = 0;
    const targetYaw = Math.atan2(toTarget.x, toTarget.z);
    let steerDelta = targetYaw - this.kart.yaw;
    steerDelta = ((steerDelta + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (steerDelta < -Math.PI) steerDelta += Math.PI * 2;

    const steer = THREE.MathUtils.clamp(steerDelta * 1.8, -1, 1);

    // Ralentit dans les virages serrés (grand angle à corriger), accélère en ligne droite —
    // interpolé entre 1 (ligne droite) et `profile.cornerThrottle` (virage le plus serré), puis
    // plafonné par `profile.topSpeedMult` (voir Racers.js : un profil "régulier" plafonne
    // l'accélérateur en plus de lever plus le pied, un profil "agressif" ne plafonne jamais).
    const sharpness = Math.min(1, Math.abs(steerDelta) / (Math.PI / 3));
    const throttleFactor = THREE.MathUtils.lerp(1, this.profile.cornerThrottle, sharpness);
    const throttle = THREE.MathUtils.clamp(throttleFactor * this.skill, 0.25, this.profile.topSpeedMult);

    this.kart.setControls(throttle, steer, false);

    // Utilise un power-up automatiquement dès qu'elle en a un (comportement simple)
    if (this.kart.heldPowerUp) {
      this._pendingUse = true;
    }
  }

  consumePendingPowerUpUse() {
    if (this._pendingUse) {
      this._pendingUse = false;
      return true;
    }
    return false;
  }
}
