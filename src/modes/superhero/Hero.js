import * as THREE from 'three';

// Physique de vol arcade : accélération/décélération, vitesse max, montée/descente
// directes, virage avec inclinaison visuelle (roulis + tangage), boost, inertie légère.
// Le lacet (yaw) est piloté directement par l'input (comme un véhicule, voir Kart.js) —
// pas de "tourne pour suivre la caméra" façon Player.js : ça évite par construction la
// résonance caméra/joueur documentée dans CLAUDE.md, puisque le cap du héros ne dépend
// jamais du yaw de la caméra.

const MAX_SPEED = 26;
const BOOST_MAX_SPEED = 42;
const REVERSE_MAX_SPEED = 6;
const ACCEL = 20;
const BRAKE_DECEL = 24;
const NATURAL_DRAG = 6;
const TURN_RATE = 1.9; // rad/s à pleine vitesse
const VERTICAL_SPEED = 14;
const VERTICAL_DAMP = 8;
const MIN_ALTITUDE = 1.4;
const MAX_ALTITUDE = 90;
const BUILDING_MARGIN = 1.2; // rayon approx du héros pour la collision bâtiments

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.7, metalness: 0.1, ...opts });
}

// Super-héros low-poly original : silhouette claire (torse en V, cape, masque), pas de
// personnage/asset extrait d'un jeu existant — voir ASSETS.md.
export function buildHeroMesh() {
  const group = new THREE.Group();

  const suitMat = mat(0x2d5fd6);
  const suitDarkMat = mat(0x1c3f9e);
  const skinMat = mat(0xffb677);
  const capeMat = mat(0xd6262d, { side: THREE.DoubleSide });
  const emblemMat = mat(0xffd400, { emissive: 0x332900 });
  const maskMat = mat(0x1c1c1c);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  // Torse en V (large aux épaules, resserré à la taille) : deux boîtes empilées avec
  // une échelle différente pour suggérer une silhouette héroïque sans plus de polygones.
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.55, 0.5), suitMat);
  chest.position.y = 1.05;
  group.add(chest);
  const waist = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.4, 0.42), suitDarkMat);
  waist.position.y = 0.65;
  group.add(waist);

  const emblem = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), emblemMat);
  emblem.position.set(0, 1.1, 0.27);
  group.add(emblem);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), skinMat);
  head.position.y = 1.55;
  group.add(head);
  const mask = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.16, 0.44), maskMat);
  mask.position.y = 1.6;
  group.add(mask);
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), eyeMat);
    eye.position.set(side * 0.11, 1.59, 0.21);
    group.add(eye);
  }

  // Cape : un plan simple qui suit légèrement le mouvement (voir update())
  const cape = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.1, 1, 4), capeMat);
  cape.position.set(0, 0.9, -0.28);
  cape.rotation.x = 0.25;
  group.add(cape);

  const armGeo = new THREE.BoxGeometry(0.18, 0.55, 0.18);
  const leftArm = new THREE.Mesh(armGeo, suitDarkMat);
  leftArm.position.set(-0.46, 1.0, 0);
  leftArm.geometry.translate(0, -0.27, 0);
  group.add(leftArm);
  const rightArm = new THREE.Mesh(armGeo, suitDarkMat);
  rightArm.position.set(0.46, 1.0, 0);
  rightArm.geometry.translate(0, -0.27, 0);
  group.add(rightArm);

  const legGeo = new THREE.BoxGeometry(0.22, 0.5, 0.22);
  const leftLeg = new THREE.Mesh(legGeo, suitDarkMat);
  leftLeg.position.set(-0.16, 0.45, 0);
  leftLeg.geometry.translate(0, -0.25, 0);
  group.add(leftLeg);
  const rightLeg = new THREE.Mesh(legGeo, suitDarkMat);
  rightLeg.position.set(0.16, 0.45, 0);
  rightLeg.geometry.translate(0, -0.25, 0);
  group.add(rightLeg);

  group.traverse((o) => {
    if (o.isMesh) o.castShadow = true;
  });

  return { group, cape, leftArm, rightArm, leftLeg, rightLeg, head };
}

export class Hero {
  constructor(scene, spawn) {
    const parts = buildHeroMesh();
    this.parts = parts;
    this.mesh = parts.group;
    scene.add(this.mesh);

    this.position = spawn.clone();
    this.yaw = 0;
    this.speed = 0;
    this.verticalVelocity = 0;
    this.roll = 0;
    this.pitch = 0;
    this.throttleInput = 0;
    this.steerInput = 0;
    this.verticalInput = 0;
    this.boosting = false;
    this.animTime = 0;

    this.mesh.position.copy(this.position);
  }

  setControls(throttleInput, steerInput, verticalInput, boosting) {
    this.throttleInput = throttleInput;
    this.steerInput = steerInput;
    this.verticalInput = verticalInput;
    this.boosting = boosting;
  }

  update(dt, buildings) {
    this.animTime += dt;

    // --- Vitesse d'avancement ---
    const maxSpeed = this.boosting ? BOOST_MAX_SPEED : MAX_SPEED;
    if (this.throttleInput > 0.05) {
      this.speed += ACCEL * this.throttleInput * dt;
    } else if (this.throttleInput < -0.05) {
      this.speed += BRAKE_DECEL * this.throttleInput * dt; // freine puis recule légèrement
    } else {
      const decel = NATURAL_DRAG * dt;
      if (this.speed > 0) this.speed = Math.max(0, this.speed - decel);
      else this.speed = Math.min(0, this.speed + decel);
    }
    this.speed = THREE.MathUtils.clamp(this.speed, -REVERSE_MAX_SPEED, maxSpeed);

    // --- Vitesse verticale (montée/descente directes, avec un peu d'inertie) ---
    const targetVertical = this.verticalInput * VERTICAL_SPEED;
    this.verticalVelocity = THREE.MathUtils.lerp(this.verticalVelocity, targetVertical, Math.min(1, dt * VERTICAL_DAMP));

    // --- Lacet (virage) : direct, ne dépend jamais de la caméra (voir en-tête) ---
    const speedFactor = THREE.MathUtils.clamp(Math.abs(this.speed) / 6, 0.3, 1);
    this.yaw += this.steerInput * TURN_RATE * speedFactor * dt;

    // --- Intégration position ---
    const forward = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    this.position.addScaledVector(forward, this.speed * dt);
    this.position.y += this.verticalVelocity * dt;
    this.position.y = THREE.MathUtils.clamp(this.position.y, MIN_ALTITUDE, MAX_ALTITUDE);
    if (this.position.y <= MIN_ALTITUDE) this.verticalVelocity = Math.max(0, this.verticalVelocity);

    // --- Collision simple contre les immeubles (AABB + rayon du héros) ---
    if (buildings) {
      for (const b of buildings) {
        if (this.position.y > b.h + 0.5) continue; // au-dessus du toit : pas de collision
        const halfW = b.w / 2 + BUILDING_MARGIN;
        const halfD = b.d / 2 + BUILDING_MARGIN;
        const dx = this.position.x - b.x;
        const dz = this.position.z - b.z;
        if (Math.abs(dx) < halfW && Math.abs(dz) < halfD) {
          // Repousse le long de l'axe de pénétration le plus faible (sortie la plus courte)
          const overlapX = halfW - Math.abs(dx);
          const overlapZ = halfD - Math.abs(dz);
          if (overlapX < overlapZ) {
            this.position.x += Math.sign(dx || 1) * overlapX;
          } else {
            this.position.z += Math.sign(dz || 1) * overlapZ;
          }
          // Pénalité de vitesse volontairement douce (pas *0.5) : une collision qui tue
          // trop de vitesse d'un coup peut enchaîner les chocs sur le même immeuble sans
          // que le joueur ait le temps de reprendre de la hauteur pour l'éviter — même
          // leçon que le mur de barrière du karting, voir CLAUDE.md "Pièges connus".
          this.speed *= 0.85;
          // Petite poussée verticale : aide à "passer par-dessus" plutôt que de rester
          // coincé au même niveau contre la façade.
          this.verticalVelocity = Math.max(this.verticalVelocity, 3);
        }
      }
    }

    // --- Visuel : roulis (virage), tangage (montée/descente/accélération), cape ---
    const targetRoll = -this.steerInput * 0.55;
    const targetPitch = THREE.MathUtils.clamp(-this.verticalVelocity / VERTICAL_SPEED, -1, 1) * 0.4 + (this.boosting ? -0.18 : 0);
    this.roll = THREE.MathUtils.lerp(this.roll, targetRoll, Math.min(1, dt * 6));
    this.pitch = THREE.MathUtils.lerp(this.pitch, targetPitch, Math.min(1, dt * 5));

    this.mesh.position.copy(this.position);
    this.mesh.rotation.set(this.pitch, this.yaw, this.roll);

    // Bras tendus vers l'avant en vol (posture "super-héros"), cape qui flotte
    const flightPose = THREE.MathUtils.clamp(Math.abs(this.speed) / 6, 0, 1);
    this.parts.leftArm.rotation.x = THREE.MathUtils.lerp(this.parts.leftArm.rotation.x, -1.3 * flightPose, dt * 6);
    this.parts.rightArm.rotation.x = THREE.MathUtils.lerp(this.parts.rightArm.rotation.x, -1.3 * flightPose, dt * 6);
    this.parts.leftLeg.rotation.x = THREE.MathUtils.lerp(this.parts.leftLeg.rotation.x, -0.35 * flightPose, dt * 6);
    this.parts.rightLeg.rotation.x = THREE.MathUtils.lerp(this.parts.rightLeg.rotation.x, -0.35 * flightPose, dt * 6);
    this.parts.cape.rotation.x = 0.25 + Math.sin(this.animTime * 3) * 0.08 + flightPose * 0.3;
  }
}
