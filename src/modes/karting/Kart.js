import * as THREE from 'three';
import { getTrackProgress } from './Circuit.js';
import { numberDecalTexture } from './RetroTextures.js';

// Physique de kart arcade : accélération/freinage simples, virage dépendant de la
// vitesse, dérapage (drift) avec glissement latéral et mini-turbo à la sortie, et
// ralentissement hors-piste. Volontairement pas une simulation réaliste.

export const MAX_SPEED = 24; // exporté pour KartingMode (speedRatio caméra/audio/HUD)
const REVERSE_MAX_SPEED = 9;
const ACCEL = 16;
const BRAKE_DECEL = 30;
const NATURAL_FRICTION = 7;
const OFFTRACK_FRICTION = 22;
const OFFTRACK_MAX_SPEED = 11;
const BASE_TURN_RATE = 2.6; // rad/s à pleine vitesse
const DRIFT_TURN_BONUS = 1.6;
const DRIFT_SLIDE_GRIP = 4.5; // plus petit = glisse plus
const NORMAL_GRIP = 14;
const MINI_TURBO_THRESHOLD = 0.7; // secondes de drift pour déclencher le boost
const MINI_TURBO_SPEED = 30;
const MINI_TURBO_DURATION = 1.1;
const BOOST_SPEED = 34;
const BOOST_DURATION = 1.4;
// Doit correspondre à la position des barrières dans Circuit.js (centre à
// TRACK_WIDTH/2 + 0.6, largeur 0.4) : on arrête le kart sur leur face intérieure.
const WALL_MARGIN = 0.4;
const SUSPENSION_LERP = 14; // vitesse de recalage vertical sur le profil de la piste
const UP = new THREE.Vector3(0, 1, 0);

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.8, metalness: 0.1, ...opts });
}

// Silhouette liée au profil de personnalité IA (voir Racers.js/AI_PROFILES — pas un système
// visuel séparé) : appliquée en post-traitement (échelle de quelques sous-meshes + du groupe
// entier) plutôt qu'en dupliquant toute la géométrie par variante. `aggressive` = plus bas/plus
// large, becquet plus gros ; `steady` = plus haut/robuste, arceau plus massif ; `balanced` = les
// proportions d'origine (facteurs à 1). Voir CLAUDE.md, section Karting.
const VARIANT_PARAMS = {
  aggressive: { width: 1.07, height: 0.94, spoiler: 1.3, rollBar: 0.85 },
  steady: { width: 0.98, height: 1.08, spoiler: 0.8, rollBar: 1.3 },
  balanced: { width: 1, height: 1, spoiler: 1, rollBar: 1 },
};

// Kart low-poly, plus détaillé que le prototype d'origine (voir CLAUDE.md, section Karting) :
// châssis + cabine + pare-brise + arceau + rétroviseurs + échappements + becquet sur pieds +
// phares + feu de stop + pastille numérotée + 4 roues à jantes, assemblé par primitives
// (`flatShading`, plus la pastille numérotée en texture procédurale — voir RetroTextures.js et
// CLAUDE.md, "Conventions de code"). `accentColor` permet une livrée à 2 tons (bande sur le
// becquet), `variant` la silhouette liée au profil (voir ci-dessus), `number` la pastille
// (joueur=1, rivaux 2-8 dans l'ordre du roster) — voir Racers.js.
export function buildKartMesh(bodyColor, accentColor = 0x1c1c22, { variant = 'balanced', number = null } = {}) {
  const v = VARIANT_PARAMS[variant] || VARIANT_PARAMS.balanced;
  const group = new THREE.Group();
  const darkMat = mat(0x22222a);
  const accentMat = mat(accentColor, { emissive: accentColor, emissiveIntensity: 0.15 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.4, 2.6), mat(bodyColor));
  body.position.y = 0.45;
  body.castShadow = true;
  group.add(body);

  // Bas de caisse plus large (élargisseurs d'ailes) : rend la silhouette plus "voiture de
  // course" qu'un simple pavé, sans ajouter de géométrie coûteuse.
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.16, 2.2), darkMat);
  skirt.position.y = 0.22;
  group.add(skirt);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1, 0.5, 1.1), darkMat);
  cabin.position.set(0, 0.85, -0.2);
  cabin.castShadow = true;
  group.add(cabin);

  // Pare-brise incliné (plan simple, pas de texture) — silhouette "cockpit ouvert" façon
  // kart/prototype plutôt qu'une berline fermée.
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.35, 0.06), mat(0x9fd8ff, { transparent: true, opacity: 0.55, emissive: 0x2a4a5a, emissiveIntensity: 0.2 }));
  windshield.position.set(0, 0.98, 0.32);
  windshield.rotation.x = -0.5;
  group.add(windshield);

  // Arceau de sécurité derrière le pilote (taille selon `variant`, voir VARIANT_PARAMS)
  const rollBar = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 5, 8, Math.PI), darkMat);
  rollBar.position.set(0, 1.15, -0.65);
  rollBar.rotation.x = Math.PI / 2;
  rollBar.rotation.z = Math.PI;
  rollBar.scale.setScalar(v.rollBar);
  group.add(rollBar);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.7, 0.9, 4), mat(bodyColor));
  nose.rotation.x = Math.PI / 2;
  nose.rotation.y = Math.PI / 4;
  nose.position.set(0, 0.45, 1.5);
  nose.scale.set(1, 0.6, 1);
  nose.castShadow = true;
  group.add(nose);

  // Phares avant (toujours légèrement émissifs — simplification volontaire, pas de bascule
  // jour/nuit, voir CLAUDE.md "ne pas perdre de temps sur des détails invisibles")
  const headlightMat = mat(0xfff6d8, { emissive: 0xfff6d8, emissiveIntensity: 0.6 });
  const headlightGeo = new THREE.SphereGeometry(0.09, 6, 5);
  for (const x of [-0.32, 0.32]) {
    const headlight = new THREE.Mesh(headlightGeo, headlightMat);
    headlight.position.set(x, 0.5, 1.7);
    group.add(headlight);
  }

  // Becquet sur pieds (plutôt qu'un simple pavé collé au châssis) + bande d'accent livrée —
  // taille selon `variant` (un becquet plus gros ne change QUE l'échelle du becquet, pas des
  // pieds qui le supportent, pour éviter qu'il ne s'en détache visuellement).
  const spoilerL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.35, 0.08), darkMat);
  const spoilerR = spoilerL.clone();
  spoilerL.position.set(-0.65, 0.75, -1.3);
  spoilerR.position.set(0.65, 0.75, -1.3);
  group.add(spoilerL, spoilerR);
  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.12, 0.4), darkMat);
  spoiler.position.set(0, 0.95, -1.3);
  spoiler.scale.set(1, v.spoiler, v.spoiler);
  spoiler.castShadow = true;
  group.add(spoiler);
  const spoilerStripe = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.05, 0.42), accentMat);
  spoilerStripe.position.set(0, 1.01, -1.3);
  spoilerStripe.scale.set(1, v.spoiler, v.spoiler);
  group.add(spoilerStripe);

  // Rétroviseurs
  for (const side of [-1, 1]) {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.05), darkMat);
    mirror.position.set(side * 0.58, 0.98, 0.55);
    group.add(mirror);
  }

  // Échappements doubles à l'arrière
  const exhaustGeo = new THREE.CylinderGeometry(0.07, 0.09, 0.4, 6);
  for (const x of [-0.35, 0.35]) {
    const exhaust = new THREE.Mesh(exhaustGeo, mat(0x8a8a92, { metalness: 0.6, roughness: 0.4 }));
    exhaust.rotation.x = Math.PI / 2;
    exhaust.position.set(x, 0.35, -1.35);
    group.add(exhaust);
  }

  // Feu de stop arrière (s'allume au freinage, piloté par Kart.update())
  const brakeLightMat = mat(0xff2b2b, { emissive: 0xff2b2b, emissiveIntensity: 0.15 });
  const brakeLight = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.14, 0.08), brakeLightMat);
  brakeLight.position.set(0, 0.6, -1.32);
  group.add(brakeLight);

  const wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.32, 8);
  const rimGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.34, 6);
  const wheelMat = mat(0x1c1c1c, { roughness: 1 });
  const rimMat = mat(0xcfcfd6, { metalness: 0.4, roughness: 0.5 });
  const wheels = [];
  for (const [x, z] of [
    [-0.85, 0.9],
    [0.85, 0.9],
    [-0.85, -0.9],
    [0.85, -0.9],
  ]) {
    const wheelGroup = new THREE.Group();
    const wheel = new THREE.Mesh(wheelGeo, wheelMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.castShadow = true;
    wheelGroup.add(wheel);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.rotation.z = Math.PI / 2;
    wheelGroup.add(rim);
    wheelGroup.position.set(x, 0.35, z);
    group.add(wheelGroup);
    wheels.push(wheelGroup);
  }

  // Petite lueur du réacteur pour le feedback de boost
  const boostGlow = new THREE.PointLight(0x4dd2ff, 0, 4);
  boostGlow.position.set(0, 0.5, -1.4);
  group.add(boostGlow);

  // Pastille numérotée sur les deux flancs (comme un vrai numéro de course, lisible qu'on
  // double le kart par la gauche ou par la droite) — voir RetroTextures.numberDecalTexture.
  // Une seule texture/un seul matériau, partagés par les deux décalques de CE kart (pas encore
  // partagés entre karts : chaque kart a un numéro différent).
  if (number != null) {
    const decalMat = new THREE.MeshBasicMaterial({ map: numberDecalTexture(number, 0xffffff, 0x1a1a1a) });
    const decalGeo = new THREE.PlaneGeometry(0.34, 0.34);
    for (const side of [-1, 1]) {
      const decal = new THREE.Mesh(decalGeo, decalMat);
      decal.position.set(side * 0.76, 0.5, 0);
      decal.rotation.y = (side * Math.PI) / 2;
      group.add(decal);
    }
  }

  // Silhouette : becquet/arceau déjà mis à l'échelle individuellement ci-dessus (pour ne pas
  // déformer leurs pieds/leur position) ; la largeur/hauteur d'ensemble du kart (`v.width`/
  // `v.height`) s'applique en tout dernier sur le groupe entier — plus simple et sûr que de
  // ré-ajuster chaque sous-mesh un par un pour un effet "plus bas et large"/"plus haut et
  // robuste" tout aussi lisible.
  group.scale.set(v.width, v.height, 1);

  return { group, wheels, body, boostGlow, brakeLight };
}

export class Kart {
  constructor(scene, color, spawn, { isPlayer = false, accentColor, variant, number } = {}) {
    const { group, wheels, boostGlow, brakeLight } = buildKartMesh(color, accentColor, { variant, number });
    this.mesh = group;
    this.wheels = wheels;
    this.boostGlow = boostGlow;
    this.brakeLight = brakeLight;
    scene.add(this.mesh);

    this.isPlayer = isPlayer;
    this.position = spawn.position.clone();
    this.yaw = spawn.yaw;
    this.speed = 0;
    this.lateralVelocity = 0;
    this.steerInput = 0;
    this.throttleInput = 0;
    this.drifting = false;
    this.driftDir = 0;
    this.driftTime = 0;
    this.boostTimer = 0;
    this.boostTargetSpeed = 0;
    this.offTrack = false;

    // Progression course
    this.lap = 1;
    this.nextCheckpoint = 0;
    this.progressDistance = 0;
    this.finished = false;
    this.finishTime = null;
    this.lapStartTime = 0;
    this.lapTimes = [];
    this.bestLap = null;

    // Power-ups
    this.heldPowerUp = null;
    this.shielded = 0;
    this.slowTimer = 0;

    this.hitWall = false; // consommé une fois par KartingMode pour déclencher le SFX

    this.mesh.position.copy(this.position);
  }

  get isSlowed() {
    return this.slowTimer > 0;
  }

  applySlow(duration = 1.3) {
    if (this.shielded > 0) {
      this.shielded = 0; // le bouclier absorbe l'effet
      return false;
    }
    this.slowTimer = Math.max(this.slowTimer, duration);
    return true;
  }

  applyBoost(targetSpeed = BOOST_SPEED, duration = BOOST_DURATION) {
    this.boostTimer = duration;
    this.boostTargetSpeed = targetSpeed;
  }

  // steerInput/throttleInput in [-1, 1], driftHeld: bool
  setControls(throttleInput, steerInput, driftHeld) {
    this.throttleInput = throttleInput;
    this.steerInput = steerInput;
    this._driftHeld = driftHeld;
  }

  update(dt, circuit) {
    if (this.finished) {
      // ralentit tout seul après la ligne d'arrivée
      this.speed *= Math.max(0, 1 - dt * 2);
    }

    // --- Accélération / freinage ---
    const slowFactor = this.slowTimer > 0 ? 0.45 : 1;
    if (!this.finished) {
      this.braking = this.throttleInput < -0.05 && this.speed > 0.5; // pilote le feu de stop
      if (this.throttleInput > 0.05) {
        this.speed += ACCEL * this.throttleInput * slowFactor * dt;
      } else if (this.throttleInput < -0.05) {
        if (this.speed > 0.5) {
          this.speed -= BRAKE_DECEL * dt; // freinage
        } else {
          this.speed -= ACCEL * 0.6 * -this.throttleInput * dt; // marche arrière
        }
      } else {
        // frottement naturel
        const decel = NATURAL_FRICTION * dt;
        if (this.speed > 0) this.speed = Math.max(0, this.speed - decel);
        else this.speed = Math.min(0, this.speed + decel);
      }
    }

    if (this.slowTimer > 0) this.slowTimer = Math.max(0, this.slowTimer - dt);
    if (this.shielded > 0) this.shielded = Math.max(0, this.shielded - dt);

    // --- Boost / mini-turbo ---
    if (this.boostTimer > 0) {
      this.boostTimer -= dt;
      this.speed = Math.max(this.speed, this.boostTargetSpeed * (0.6 + slowFactor * 0.4));
      this.boostGlow.intensity = 2.5;
    } else {
      this.boostGlow.intensity = Math.max(0, this.boostGlow.intensity - dt * 8);
    }

    // Le plafond de vitesse ne prend en compte boostTargetSpeed que pendant le boost
    // actif : sinon la dernière valeur de boost resterait un plafond permanent une fois
    // le boost terminé (boostTargetSpeed n'est jamais remis à zéro entre deux usages).
    const maxSpeed = (this.offTrack ? OFFTRACK_MAX_SPEED : MAX_SPEED) * slowFactor;
    const speedCeiling = this.boostTimer > 0 ? Math.max(maxSpeed, this.boostTargetSpeed) : maxSpeed;
    this.speed = THREE.MathUtils.clamp(this.speed, -REVERSE_MAX_SPEED, speedCeiling);

    // --- Hors piste : freinage supplémentaire ---
    if (this.offTrack && this.speed > OFFTRACK_MAX_SPEED) {
      this.speed -= OFFTRACK_FRICTION * dt;
    }

    // --- Direction / drift ---
    // Le plancher (0.45 au lieu de 0.15 initialement) est important : après un choc
    // contre une barrière la vitesse chute, et si le braquage devient trop faible à
    // basse vitesse le kart ne peut plus s'écarter du mur -> il reste "collé" contre la
    // barrière (perte de vitesse en boucle). Voir docs/architecture.md.
    const speedFactor = THREE.MathUtils.clamp(Math.abs(this.speed) / 8, 0.45, 1);
    const reverseSign = this.speed < 0 ? -1 : 1;

    this.drifting = this._driftHeld && Math.abs(this.steerInput) > 0.2 && Math.abs(this.speed) > 4;
    if (this.drifting) {
      if (this.driftTime === 0) this.driftDir = Math.sign(this.steerInput);
      this.driftTime += dt;
      const turnRate = (BASE_TURN_RATE + DRIFT_TURN_BONUS) * speedFactor;
      this.yaw += this.driftDir * turnRate * dt * reverseSign;
      // le châssis glisse latéralement dans le sens opposé au virage (survirage arcade)
      this.lateralVelocity = THREE.MathUtils.lerp(this.lateralVelocity, -this.driftDir * this.speed * 0.5, dt * (DRIFT_SLIDE_GRIP / 10));
    } else {
      if (this.driftTime > MINI_TURBO_THRESHOLD) {
        this.applyBoost(MINI_TURBO_SPEED, MINI_TURBO_DURATION);
      }
      this.driftTime = 0;
      const turnRate = BASE_TURN_RATE * speedFactor;
      this.yaw += this.steerInput * turnRate * dt * reverseSign;
      this.lateralVelocity = THREE.MathUtils.lerp(this.lateralVelocity, 0, dt * (NORMAL_GRIP / 10));
    }

    // --- Intégration position ---
    const forward = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const side = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.position.addScaledVector(forward, this.speed * dt);
    this.position.addScaledVector(side, this.lateralVelocity * dt);

    // --- Suivi du sol du circuit (altitude), hors-piste et collision de bordure ---
    this.hitWall = false;
    if (circuit) {
      let progress = getTrackProgress(circuit, this.position);
      this.offTrack = Math.abs(progress.lateralOffset) > circuit.width / 2;

      // Collision "dure" contre la barrière : au-delà de la largeur de piste + la marge
      // avant barrière, on replace le kart pile sur la limite et on annule l'élan
      // latéral/vers l'avant qui l'y a envoyé — sans ça la barrière n'est qu'un décor
      // traversable et le kart "flotte" au-dessus du circuit sans jamais le contacter.
      const wallLimit = circuit.width / 2 + WALL_MARGIN;
      if (Math.abs(progress.lateralOffset) > wallLimit) {
        const s0 = circuit.samples[progress.sampleIndex];
        const side = new THREE.Vector3().crossVectors(UP, s0.tangent).normalize();
        const clampedOffset = Math.sign(progress.lateralOffset) * wallLimit;
        const corrected = s0.point.clone().addScaledVector(side, clampedOffset);
        this.position.x = corrected.x;
        this.position.z = corrected.z;
        this.speed *= 0.8;
        this.lateralVelocity = 0;
        this.hitWall = true;
        progress = getTrackProgress(circuit, this.position);
      }

      this.progressSample = progress;
      const s = circuit.samples[progress.sampleIndex];

      // Hauteur : recalée rapidement ("suspension" courte) sur le point de piste le plus
      // proche, pas de latence perceptible même dans les descentes/montées serrées.
      const targetY = s.point.y + 0.02;
      this.position.y = THREE.MathUtils.lerp(this.position.y, targetY, Math.min(1, dt * SUSPENSION_LERP));

      // Inclinaison du châssis selon la pente locale (tangente de la piste), pour que le
      // kart ait l'air posé sur le relief plutôt qu'à plat en permanence.
      this._targetPitch = -Math.atan2(s.tangent.y, Math.hypot(s.tangent.x, s.tangent.z));
    } else {
      this._targetPitch = 0;
    }

    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.yaw + (this.drifting ? this.driftDir * 0.25 : 0);
    this._pitch = THREE.MathUtils.lerp(this._pitch || 0, this._targetPitch, Math.min(1, dt * 10));
    this.mesh.rotation.x = this._pitch;
    this.mesh.rotation.z = this.drifting ? -this.driftDir * 0.12 : 0;

    // Roues : léger effet visuel (rotation) + braquage avant
    const wheelSpin = this.speed * dt * 2;
    for (const w of this.wheels) w.rotation.x += wheelSpin;
    const steerAngle = this.steerInput * 0.4;
    this.wheels[0].rotation.y = steerAngle;
    this.wheels[1].rotation.y = steerAngle;

    // Feu de stop : allumé au freinage, sensation "gratuite" comme le flash de tir du FPS
    // (voir CLAUDE.md) — pas de minuteur séparé, juste lié à l'état de freinage du frame.
    if (this.brakeLight) this.brakeLight.material.emissiveIntensity = this.braking ? 1.2 : 0.15;
  }
}
