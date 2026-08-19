import * as THREE from 'three';
import { findGroundY, isWallBlocked } from './Collision.js';

const WALK_SPEED = 4.2;
const RUN_SPEED = 7.5;
const JUMP_FORCE = 8.5;
const GRAVITY = -22;

// Attaque tournoyante en 4 phases (voir update()) : anticipation courte, frappe rapide
// avec léger déplacement vers l'avant, extension (temps de lecture de l'impact), puis
// récupération. Durées en secondes.
const ATTACK_ANTICIPATION = 0.1;
const ATTACK_STRIKE = 0.22;
const ATTACK_EXTENSION = 0.08;
const ATTACK_RECOVERY = 0.15;
const ATTACK_DURATION = ATTACK_ANTICIPATION + ATTACK_STRIKE + ATTACK_EXTENSION + ATTACK_RECOVERY;
const ATTACK_LUNGE_SPEED = 3.5;
const ATTACK_RADIUS = 1.6;
const PLAYER_RADIUS = 0.45;

// Construit un personnage low-poly avec une vraie silhouette : tête + visage (yeux,
// bouche), cheveux, torse avec ceinture, bras/mains, jambes/chaussures. Toujours des
// primitives Three.js en flatShading (voir CLAUDE.md) mais assemblées pour donner une
// identité visuelle reconnaissable plutôt qu'un "bonhomme bâton".
function buildCharacterMesh() {
  const group = new THREE.Group();

  const skin = new THREE.MeshStandardMaterial({ color: 0xffb677, flatShading: true });
  const suit = new THREE.MeshStandardMaterial({ color: 0xff5252, flatShading: true });
  const suitDark = new THREE.MeshStandardMaterial({ color: 0xc23b3b, flatShading: true });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x3a2a1a, flatShading: true });
  const beltMat = new THREE.MeshStandardMaterial({ color: 0xffd400, flatShading: true });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x2b2b33, flatShading: true });
  const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });
  const mouthMat = new THREE.MeshBasicMaterial({ color: 0x7a2020 });

  // --- Torse + ceinture ---
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.9, 0.45), suit);
  body.position.y = 0.95;
  group.add(body);

  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.14, 0.49), beltMat);
  belt.position.y = 0.56;
  group.add(belt);

  // --- Tête + visage ---
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.55), skin);
  head.position.y = 1.68;
  group.add(head);

  const hair = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.22, 0.58), hairMat);
  hair.position.set(0, 1.98, -0.02);
  group.add(hair);
  const hairFront = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.14, 0.2), hairMat);
  hairFront.position.set(0, 1.9, 0.2);
  group.add(hairFront);

  const faceGroup = new THREE.Group();
  faceGroup.position.set(0, 1.7, 0.28);
  group.add(faceGroup);

  const eyes = [];
  for (const side of [-1, 1]) {
    const eyeWhite = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), eyeWhiteMat);
    eyeWhite.position.set(side * 0.14, 0.03, 0);
    faceGroup.add(eyeWhite);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 6), pupilMat);
    pupil.position.set(side * 0.14, 0.03, 0.075);
    faceGroup.add(pupil);
    eyes.push(eyeWhite);
  }

  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.05), mouthMat);
  mouth.position.set(0, -0.14, 0.08);
  faceGroup.add(mouth);

  // --- Bras + mains ---
  const armGeo = new THREE.BoxGeometry(0.22, 0.6, 0.22);
  const leftArm = new THREE.Mesh(armGeo, suitDark);
  leftArm.position.set(-0.48, 0.95, 0);
  leftArm.geometry.translate(0, -0.3, 0);
  group.add(leftArm);
  const leftHand = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 8), skin);
  leftHand.position.set(-0.48, 0.32, 0);
  group.add(leftHand);

  const rightArm = new THREE.Mesh(armGeo, suitDark);
  rightArm.position.set(0.48, 0.95, 0);
  rightArm.geometry.translate(0, -0.3, 0);
  group.add(rightArm);
  const rightHand = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 8), skin);
  rightHand.position.set(0.48, 0.32, 0);
  group.add(rightHand);

  // --- Jambes + chaussures ---
  const legGeo = new THREE.BoxGeometry(0.26, 0.55, 0.26);
  const leftLeg = new THREE.Mesh(legGeo, suitDark);
  leftLeg.position.set(-0.18, 0.5, 0);
  leftLeg.geometry.translate(0, -0.275, 0);
  group.add(leftLeg);
  const leftShoe = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.38), shoeMat);
  leftShoe.position.set(-0.18, 0.08, 0.06);
  group.add(leftShoe);

  const rightLeg = new THREE.Mesh(legGeo, suitDark);
  rightLeg.position.set(0.18, 0.5, 0);
  rightLeg.geometry.translate(0, -0.275, 0);
  group.add(rightLeg);
  const rightShoe = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.38), shoeMat);
  rightShoe.position.set(0.18, 0.08, 0.06);
  group.add(rightShoe);

  // "Arme" simple pour l'attaque (bâton) attachée au bras droit
  const weapon = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.9, 0.12),
    new THREE.MeshStandardMaterial({ color: 0xffd400, flatShading: true })
  );
  weapon.position.set(0.55, 0.6, 0);
  weapon.visible = false;
  group.add(weapon);

  group.traverse((obj) => {
    if (obj.isMesh) obj.castShadow = true;
  });

  return {
    group,
    head,
    faceGroup,
    eyes,
    mouth,
    leftArm,
    rightArm,
    leftHand,
    rightHand,
    leftLeg,
    rightLeg,
    weapon,
  };
}

const AttackPhase = { NONE: 'none', ANTICIPATION: 'anticipation', STRIKE: 'strike', EXTENSION: 'extension', RECOVERY: 'recovery' };

export class Player {
  constructor(scene, startPosition) {
    const parts = buildCharacterMesh();
    this.parts = parts;
    this.mesh = parts.group;
    scene.add(this.mesh);

    this.position = startPosition.clone();
    this.velocity = new THREE.Vector3();
    this.yaw = Math.PI; // vers -Z par défaut
    this.onGround = false;
    this.isDead = false;
    this.isAttacking = false;
    this.attackPhase = AttackPhase.NONE;
    this.attackTimer = 0;
    this.attackHasHit = new Set();
    this.animTime = 0;
    this.lastCheckpoint = startPosition.clone();
    this._deathFall = 0;
    this._bodyLean = 0;
    this.hasMoveInput = false;

    this.mesh.position.copy(this.position);
  }

  respawn(position) {
    this.position.copy(position);
    this.velocity.set(0, 0, 0);
    this.isDead = false;
    this.onGround = false;
    this._deathFall = 0;
    this.mesh.rotation.z = 0;
    this.mesh.scale.set(1, 1, 1);
  }

  // Actif uniquement pendant la frappe et l'extension : anticiper/récupérer ne touche pas.
  get attackHitbox() {
    if (this.attackPhase !== AttackPhase.STRIKE && this.attackPhase !== AttackPhase.EXTENSION) return null;
    return {
      x: this.position.x + Math.sin(this.yaw) * 0.8,
      z: this.position.z + Math.cos(this.yaw) * 0.8,
      radius: ATTACK_RADIUS,
      y: this.position.y + 0.9,
    };
  }

  update(dt, input, cameraYaw, platforms) {
    if (this.isDead) {
      // Le personnage bascule au sol plutôt que de disparaître instantanément.
      this._deathFall = Math.min(1, this._deathFall + dt * 2.2);
      this.mesh.rotation.z = (Math.PI / 2.2) * this._deathFall;
      this.mesh.scale.setScalar(1 - this._deathFall * 0.15);
      return;
    }

    this.animTime += dt;

    // --- Attaque : machine à états à 4 phases (voir constantes en tête de fichier) ---
    let attackLunge = 0;
    if (input.consume('attack') && !this.isAttacking) {
      this.isAttacking = true;
      this.attackPhase = AttackPhase.ANTICIPATION;
      this.attackTimer = 0;
      this.attackHasHit.clear();
      this.parts.weapon.visible = true;
    }
    if (this.isAttacking) {
      this.attackTimer += dt;
      const t = this.attackTimer;

      if (t < ATTACK_ANTICIPATION) {
        // Anticipation : léger repli, on arme le coup (rotation inverse du bras/arme).
        this.attackPhase = AttackPhase.ANTICIPATION;
        const p = t / ATTACK_ANTICIPATION;
        this.mesh.rotation.y = this.yaw - p * 0.5;
        this.parts.rightArm.rotation.z = -0.6 * p;
        this.mesh.scale.set(1 + p * 0.05, 1 - p * 0.08, 1 + p * 0.05);
      } else if (t < ATTACK_ANTICIPATION + ATTACK_STRIKE) {
        // Frappe : rotation rapide sur 360°, léger élan vers l'avant.
        this.attackPhase = AttackPhase.STRIKE;
        const p = (t - ATTACK_ANTICIPATION) / ATTACK_STRIKE;
        this.mesh.rotation.y = this.yaw - 0.5 + p * (Math.PI * 2 + 0.5);
        this.parts.rightArm.rotation.z = -Math.PI / 2;
        this.mesh.scale.set(1, 1, 1);
        attackLunge = ATTACK_LUNGE_SPEED * (1 - p * 0.6);
      } else if (t < ATTACK_ANTICIPATION + ATTACK_STRIKE + ATTACK_EXTENSION) {
        // Extension : le coup reste "tendu" un instant, lisible pour le joueur.
        this.attackPhase = AttackPhase.EXTENSION;
        this.mesh.rotation.y = this.yaw + Math.PI * 2;
        this.parts.rightArm.rotation.z = -Math.PI / 1.8;
        this.mesh.scale.set(1.06, 0.97, 1.06);
      } else if (t < ATTACK_DURATION) {
        // Récupération : retour doux à la position neutre.
        this.attackPhase = AttackPhase.RECOVERY;
        const p = (t - ATTACK_ANTICIPATION - ATTACK_STRIKE - ATTACK_EXTENSION) / ATTACK_RECOVERY;
        this.mesh.rotation.y = THREE.MathUtils.lerp(this.yaw + Math.PI * 2, this.yaw, p);
        this.parts.rightArm.rotation.z = THREE.MathUtils.lerp(-Math.PI / 1.8, 0, p);
        this.mesh.scale.set(THREE.MathUtils.lerp(1.06, 1, p), THREE.MathUtils.lerp(0.97, 1, p), THREE.MathUtils.lerp(1.06, 1, p));
      } else {
        this.isAttacking = false;
        this.attackPhase = AttackPhase.NONE;
        this.parts.weapon.visible = false;
        this.parts.rightArm.rotation.z = 0;
        this.mesh.rotation.y = this.yaw;
        this.mesh.scale.set(1, 1, 1);
      }
    }

    // --- Déplacement (relatif à la caméra) ---
    const mx = input.moveX;
    const my = input.moveY;
    const hasInput = Math.abs(mx) > 0.01 || Math.abs(my) > 0.01;
    // Exposé pour que le mode appelant gèle le suivi de la caméra pendant le déplacement
    // (voir ThirdPersonCamera.update, option `freezeYaw` — évite la résonance
    // joueur/caméra sur les entrées proches de 180°, voir CLAUDE.md "Pièges connus").
    this.hasMoveInput = hasInput;
    const speed = input.isDown('run') ? RUN_SPEED : WALK_SPEED;

    let moveX = 0;
    let moveZ = 0;
    if (hasInput && !this.isAttacking) {
      // `-mx` (pas `mx`) : dans la convention de cap du projet (forward(yaw) =
      // (sin(yaw), 0, cos(yaw)), utilisée partout — Kart.js, Hero.js, ThirdPersonCamera),
      // tourner vers la DROITE écran correspond à une DIMINUTION du yaw, pas une
      // augmentation (vérifié avec la vraie matrice caméra Three.js après lookAt() : à
      // partir d'un cap de référence, le "vrai" côté droit à l'écran est forward(yaw - PI/2),
      // pas forward(yaw + PI/2)). `mx` vaut +1 quand `moveRight` est actif (voir
      // InputManager.moveX), donc sans ce signe inversé, D/Q (et A/D en QWERTY) sont
      // inversés bien que le mapping clavier -> action soit correct — bug distinct de celui
      // du `+ PI` juste en dessous, trouvé après lui par simulation avec la vraie caméra
      // (voir CLAUDE.md, "Pièges connus"). Même correctif à la même conversion action ->
      // angle dans KartingMode.js/SuperHeroMode.js (`steerInput`/`steer`).
      const moveAngle = Math.atan2(-mx, my);
      // `cameraYaw` est l'angle de l'offset caméra (la direction DERRIÈRE le joueur,
      // voir ThirdPersonCamera : yaw = playerYaw + PI), pas la direction regardée par
      // la caméra. Il faut donc ajouter PI pour repartir de la direction "vers l'écran"
      // avant d'appliquer l'angle d'input. Sans ce +PI, avancer fait reculer et
      // inversement (bug historique "Z/S inversés").
      const cameraForwardYaw = cameraYaw + Math.PI;
      const targetYaw = cameraForwardYaw + moveAngle;
      this.yaw = lerpAngle(this.yaw, targetYaw, Math.min(1, dt * 12));
      const len = Math.min(1, Math.hypot(mx, my));
      moveX = Math.sin(this.yaw) * speed * len;
      moveZ = Math.cos(this.yaw) * speed * len;
    } else if (this.isAttacking && attackLunge > 0) {
      // Petit élan vers l'avant pendant la frappe (voir phase STRIKE ci-dessus).
      moveX = Math.sin(this.yaw) * attackLunge;
      moveZ = Math.cos(this.yaw) * attackLunge;
    }

    if (!this.isAttacking) {
      this.mesh.rotation.y = this.yaw;
    }

    // Marche/course: animation simple des jambes/bras + léger balancement du buste
    if (hasInput && this.onGround && !this.isAttacking) {
      const swing = Math.sin(this.animTime * (input.isDown('run') ? 14 : 9)) * 0.6;
      this.parts.leftLeg.rotation.x = swing;
      this.parts.rightLeg.rotation.x = -swing;
      this.parts.leftArm.rotation.x = -swing;
      this.parts.rightArm.rotation.x = swing;
    } else if (!this.isAttacking) {
      this.parts.leftLeg.rotation.x *= 0.8;
      this.parts.rightLeg.rotation.x *= 0.8;
      this.parts.leftArm.rotation.x *= 0.8;
      this.parts.rightArm.rotation.x *= 0.8;

      if (this.onGround) {
        // Idle : léger flottement pour ne pas rester figé quand immobile.
        const idle = Math.sin(this.animTime * 2) * 0.03;
        this.parts.head.position.y = 1.68 + idle;
      } else {
        // En l'air : bras légèrement levés (chute/saut).
        this.parts.leftArm.rotation.x = THREE.MathUtils.lerp(this.parts.leftArm.rotation.x, -0.4, dt * 6);
        this.parts.rightArm.rotation.x = THREE.MathUtils.lerp(this.parts.rightArm.rotation.x, -0.4, dt * 6);
      }
    }

    // Expression du visage : yeux écarquillés en l'air, "bouche en O" pendant l'attaque.
    const targetEyeScale = !this.onGround ? 1.3 : 1;
    for (const eye of this.parts.eyes) {
      eye.scale.setScalar(THREE.MathUtils.lerp(eye.scale.x, targetEyeScale, dt * 10));
    }
    const targetMouthScale = this.isAttacking ? 1.6 : 1;
    this.parts.mouth.scale.y = THREE.MathUtils.lerp(this.parts.mouth.scale.y, targetMouthScale, dt * 12);

    // --- Saut ---
    if (this.onGround && input.consume('jump')) {
      this.velocity.y = JUMP_FORCE;
      this.onGround = false;
    }

    // --- Gravité ---
    this.velocity.y += GRAVITY * dt;
    if (this.velocity.y < -30) this.velocity.y = -30;

    // --- Résolution horizontale (avec détection de murs simple) ---
    const nextX = this.position.x + moveX * dt;
    const nextZ = this.position.z + moveZ * dt;

    if (!isWallBlocked(platforms, nextX, this.position.z, this.position.y)) {
      this.position.x = nextX;
    }
    if (!isWallBlocked(platforms, this.position.x, nextZ, this.position.y)) {
      this.position.z = nextZ;
    }

    // --- Résolution verticale ---
    this.position.y += this.velocity.y * dt;
    const groundY = findGroundY(platforms, this.position.x, this.position.z, this.position.y + 0.05);

    if (groundY !== null && this.position.y <= groundY) {
      this.position.y = groundY;
      this.velocity.y = 0;
      this.onGround = true;
    } else {
      this.onGround = false;
    }

    this.mesh.position.copy(this.position);
  }
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}
