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

const LAND_SQUASH_DURATION = 0.22;
const FLINCH_DURATION = 0.18;
const DEATH_FALL_DURATION = 1 / 2.2; // voir _deathFall += dt * 2.2 plus bas

// Petites easing utilitaires (voir CLAUDE.md, "Mode Aventure (jungle)") — les interpolations
// linéaires d'origine (juste `p`) restent correctes mais lisent "mécaniques" ; ces courbes
// donnent le rebond/l'à-coup cartoon demandé sans changer la DURÉE d'aucune phase (donc sans
// toucher au timing/gameplay de l'attaque, seulement à sa lecture visuelle).
function easeOutBack(p) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = p - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
}
function easeOutQuad(p) {
  return 1 - (1 - p) * (1 - p);
}
function easeInQuad(p) {
  return p * p;
}

// Construit un personnage bandicoot cartoon low-poly : grosse tête + museau + oreilles +
// sourcils + touffe, corps court, queue, bras/jambes avec mains/chaussures RÉELLEMENT
// imbriquées (pivot correct — voir le commentaire "hiérarchie" plus bas), silhouette animale
// immédiatement reconnaissable plutôt qu'un humanoïde générique. Toujours des primitives
// Three.js en flatShading (voir CLAUDE.md, aucune texture ici — le perso reste en aplats de
// couleur, seul le décor jungle utilise les nouvelles textures procédurales).
//
// Origine du groupe = niveau du sol sous les pieds (comme avant : `mesh.position` = `position`
// du joueur, utilisé tel quel par `findGroundY`), on construit vers le haut à partir de là.
//
// Hiérarchie corrigée par rapport à l'ancienne version : main = ENFANT du bras (pas un frère),
// chaussure = ENFANT de la jambe (pas un frère), segments de queue chaînés entre eux — un
// membre qui tourne entraîne donc réellement tout ce qu'il porte, ce qui ne marchait pas avant
// (voir CLAUDE.md, "Pièges connus"). Les positions des enfants sont exprimées dans l'espace
// LOCAL du parent (donc relatives à son pivot, pas à l'origine du groupe).
function buildCharacterMesh() {
  const group = new THREE.Group();

  // --- Palette originale (volontairement différente de toute franchise existante : pas de
  // fourrure rousse + torse nu — ici fourrure cuivrée + gilet vert d'explorateur, voir
  // CLAUDE.md "Mode Aventure (jungle)") ---
  const furMain = new THREE.MeshStandardMaterial({ color: 0xb5691f, flatShading: true, roughness: 1, metalness: 0 });
  const furLight = new THREE.MeshStandardMaterial({ color: 0xf0d9b0, flatShading: true, roughness: 1, metalness: 0 }); // ventre/museau/pattes
  const vestMat = new THREE.MeshStandardMaterial({ color: 0x2f8f5b, flatShading: true, roughness: 1, metalness: 0 });
  const beltMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, flatShading: true, roughness: 1, metalness: 0 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x2a1a10, flatShading: true, roughness: 1, metalness: 0 });
  const shoeSoleMat = new THREE.MeshStandardMaterial({ color: 0xf0e6d2, flatShading: true, roughness: 1, metalness: 0 });
  const shoeUpperMat = new THREE.MeshStandardMaterial({ color: 0x3a7ca8, flatShading: true, roughness: 1, metalness: 0 });
  const weaponMat = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, flatShading: true, roughness: 1, metalness: 0 });
  const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });
  const noseMat = new THREE.MeshBasicMaterial({ color: 0x2a1a10 });
  const mouthMat = new THREE.MeshBasicMaterial({ color: 0x5a2a10 });

  const HIP_Y = 0.42; // sommet des jambes / bas du torse
  const SHOULDER_Y = 0.79;
  const HEAD_Y = 1.24;
  const HEAD_R = 0.4;

  // --- Jambes + chaussures (chaussure = ENFANT de la jambe, voir hiérarchie ci-dessus) ---
  const legGeo = new THREE.BoxGeometry(0.22, 0.42, 0.22);
  legGeo.translate(0, -0.21, 0); // pivot au sommet (hanche) : la jambe "pend" depuis ce point

  function buildLeg(side) {
    const leg = new THREE.Mesh(legGeo, furMain);
    leg.position.set(side * 0.17, HIP_Y, 0);

    // Chaussure bicolore (semelle claire + tige colorée), positionnée dans l'espace LOCAL de
    // la jambe (donc au bout de celle-ci, peu importe son orientation courante).
    const shoe = new THREE.Group();
    shoe.position.set(0, -0.42, 0.05);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.36), shoeSoleMat);
    sole.position.y = 0.04;
    shoe.add(sole);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.3), shoeUpperMat);
    upper.position.y = 0.14;
    shoe.add(upper);
    leg.add(shoe);

    return leg;
  }
  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);
  group.add(leftLeg, rightLeg);

  // --- Torse + ceinture + gilet ---
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.44, 0.36), furMain);
  torso.position.y = HIP_Y + 0.22;
  group.add(torso);

  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.3, 0.38), vestMat);
  vest.position.y = HIP_Y + 0.28;
  group.add(vest);

  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.09, 0.4), beltMat);
  belt.position.y = HIP_Y + 0.03;
  group.add(belt);

  // --- Queue : chaîne de segments imbriqués (le dernier suit tous les mouvements du
  // premier), balancée pendant la marche/course, se redresse au saut/à l'attaque. ---
  const tailSeg1 = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.075, 0.32, 6), furMain);
  tailSeg1.geometry.translate(0, -0.16, 0);
  tailSeg1.position.set(0, HIP_Y + 0.28, -0.2);
  tailSeg1.rotation.x = Math.PI * 0.42; // pointe vers l'arrière-bas au repos
  group.add(tailSeg1);

  const tailSeg2 = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.055, 0.3, 6), furMain);
  tailSeg2.geometry.translate(0, -0.15, 0);
  tailSeg2.position.set(0, -0.32, 0);
  tailSeg2.rotation.x = -0.25;
  tailSeg1.add(tailSeg2);

  const tailTip = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 6), hairMat);
  tailTip.position.set(0, -0.3, 0);
  tailTip.rotation.x = Math.PI;
  tailSeg2.add(tailTip);

  // --- Bras + mains (main = ENFANT du bras) ---
  const armGeo = new THREE.BoxGeometry(0.16, 0.4, 0.16);
  armGeo.translate(0, -0.2, 0); // pivot à l'épaule

  function buildArm(side) {
    const arm = new THREE.Mesh(armGeo, furMain);
    arm.position.set(side * 0.34, SHOULDER_Y, 0);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), furLight);
    hand.scale.set(1, 0.9, 1.1);
    hand.position.set(0, -0.4, 0.02);
    arm.add(hand);

    return { arm, hand };
  }
  const { arm: leftArm, hand: leftHand } = buildArm(-1);
  const { arm: rightArm, hand: rightHand } = buildArm(1);
  group.add(leftArm, rightArm);

  // "Arme" simple pour l'attaque (gourdin en bois, thème jungle) — ENFANT de la main droite :
  // suit désormais correctement le bras pendant le coup (avant : posée dans l'espace du
  // groupe entier, ne suivait que la rotation globale du corps).
  const weapon = new THREE.Group();
  const weaponShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.62, 6), weaponMat);
  weapon.add(weaponShaft);
  const weaponKnot = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 6), weaponMat);
  weaponKnot.position.y = 0.33;
  weapon.add(weaponKnot);
  weapon.position.set(0, -0.05, 0.05);
  weapon.rotation.z = -0.3;
  weapon.visible = false;
  rightHand.add(weapon);

  // --- Tête : crâne + museau + oreilles + sourcils + yeux + touffe ---
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(HEAD_R, 1), furMain);
  head.position.y = HEAD_Y;
  group.add(head);

  const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 0.28, 8), furLight);
  snout.rotation.x = Math.PI / 2;
  snout.position.set(0, HEAD_Y - 0.06, HEAD_R * 0.78);
  group.add(snout);

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 6), noseMat);
  nose.position.set(0, HEAD_Y - 0.06, HEAD_R * 0.78 + 0.14);
  group.add(nose);

  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.045, 0.05), mouthMat);
  mouth.position.set(0, HEAD_Y - 0.2, HEAD_R * 0.6);
  group.add(mouth);

  function buildEar(side) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), furMain);
    ear.scale.set(1, 1.3, 0.32);
    ear.position.set(side * 0.3, HEAD_Y + 0.22, -0.04);
    ear.rotation.z = side * 0.35;
    ear.rotation.y = side * 0.5;
    return ear;
  }
  const leftEar = buildEar(-1);
  const rightEar = buildEar(1);
  group.add(leftEar, rightEar);

  function buildBrow(side) {
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.045, 0.05), hairMat);
    brow.position.set(side * 0.15, HEAD_Y + 0.15, HEAD_R * 0.85);
    return brow;
  }
  const leftBrow = buildBrow(-1);
  const rightBrow = buildBrow(1);
  group.add(leftBrow, rightBrow);

  const faceGroup = new THREE.Group();
  faceGroup.position.set(0, HEAD_Y + 0.03, HEAD_R * 0.86);
  group.add(faceGroup);

  const eyes = [];
  for (const side of [-1, 1]) {
    const eyeWhite = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), eyeWhiteMat);
    eyeWhite.position.set(side * 0.16, 0, 0);
    faceGroup.add(eyeWhite);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), pupilMat);
    pupil.position.set(side * 0.16, 0, 0.08);
    faceGroup.add(pupil);
    eyes.push(eyeWhite);
  }

  // Touffe de poils dynamique (pas une "coiffure humaine") : 3 petits cônes groupés, penchés
  // vers l'arrière, plus grand au centre.
  const hairTuft = new THREE.Group();
  hairTuft.position.set(0, HEAD_Y + HEAD_R * 0.75, -0.06);
  const tuftSpecs = [
    { x: 0, s: 1, rz: 0 },
    { x: -0.1, s: 0.75, rz: 0.35 },
    { x: 0.1, s: 0.75, rz: -0.35 },
  ];
  for (const spec of tuftSpecs) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.09 * spec.s, 0.26 * spec.s, 5), hairMat);
    cone.position.set(spec.x, 0, 0);
    cone.rotation.x = -0.55;
    cone.rotation.z = spec.rz;
    hairTuft.add(cone);
  }
  group.add(hairTuft);

  group.traverse((obj) => {
    if (obj.isMesh) obj.castShadow = true;
  });

  return {
    group,
    head,
    faceGroup,
    eyes,
    mouth,
    leftBrow,
    rightBrow,
    leftEar,
    rightEar,
    leftArm,
    rightArm,
    leftHand,
    rightHand,
    leftLeg,
    rightLeg,
    tailSeg1,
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
    this.deathReason = null; // 'enemy' | 'fall' — voir die(), pilote le flinch ci-dessous
    this.isAttacking = false;
    this.attackPhase = AttackPhase.NONE;
    this.attackTimer = 0;
    this.attackHasHit = new Set();
    this.animTime = 0;
    this.lastCheckpoint = startPosition.clone();
    this._deathFall = 0;
    this._landSquash = 0; // 0 = repos, décroît depuis LAND_SQUASH_DURATION après un atterrissage
    this._flinchTimer = 0; // décroît depuis FLINCH_DURATION juste après une mort par ennemi
    this._wasOnGround = false;
    this._bodyLean = 0;
    this.hasMoveInput = false;

    this.mesh.position.copy(this.position);
  }

  respawn(position) {
    this.position.copy(position);
    this.velocity.set(0, 0, 0);
    this.isDead = false;
    this.deathReason = null;
    this.onGround = false;
    this._deathFall = 0;
    this._landSquash = 0;
    this._flinchTimer = 0;
    this._bodyLean = 0;
    this.mesh.rotation.set(0, this.yaw, 0);
    this.mesh.scale.set(1, 1, 1);
  }

  // Remplace une écriture directe de `isDead` : mémorise la RAISON ('enemy' | 'fall') pour que
  // la séquence de mort puisse jouer un flinch bref uniquement quand il y a réellement eu un
  // "coup" (jamais pour une chute dans le vide, qui n'a rien à "esquiver") — voir CLAUDE.md,
  // "Mode Aventure (jungle)". Ne change RIEN à la règle de gameplay elle-même (toujours un seul
  // contact ennemi = mort immédiate, aucun nouvel état "touché mais vivant").
  die(reason) {
    if (this.isDead) return;
    this.isDead = true;
    this.deathReason = reason;
    this._deathFall = 0;
    this._flinchTimer = reason === 'enemy' ? FLINCH_DURATION : 0;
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

  // `gravityScale` (défaut 1) : multiplie GRAVITY, jamais JUMP_FORCE — voir CLAUDE.md, "Mode
  // Aventure (campagne)". Un saut sous gravité réduite monte donc plus haut et hang-time plus
  // long avec la MÊME impulsion de départ, exactement le comportement "gravité réduite" attendu
  // (vrai en physique réelle aussi), sans toucher `JUMP_FORCE`/la sensation de saut des 3 autres
  // niveaux. Lu par `AdventureMode.update()` (zones `level.gravityZones`, Espace uniquement) —
  // absent partout ailleurs, donc ce paramètre ne change RIEN pour Jungle/Égouts/Temple.
  update(dt, input, cameraYaw, platforms, gravityScale = 1) {
    if (this.isDead) {
      // Flinch bref (recul + secousse) AVANT la bascule/chute existante, uniquement pour une
      // mort par ennemi (voir die()) — lit comme "touché -> tombe" sans ajouter un seul état
      // de jeu (toujours la même règle "un contact = mort").
      if (this._flinchTimer > 0) {
        this._flinchTimer = Math.max(0, this._flinchTimer - dt);
        const p = this._flinchTimer / FLINCH_DURATION; // 1 -> 0
        this.mesh.position.set(
          this.position.x - Math.sin(this.yaw) * 0.12 * p,
          this.position.y,
          this.position.z - Math.cos(this.yaw) * 0.12 * p
        );
        this.mesh.rotation.set(0, this.yaw - 0.3 * p, 0.15 * p);
        this.mesh.scale.setScalar(1 + 0.1 * p);
        return;
      }
      // Le personnage bascule au sol plutôt que de disparaître instantanément.
      this._deathFall = Math.min(1, this._deathFall + dt * 2.2);
      this.mesh.position.copy(this.position);
      this.mesh.rotation.set(0, this.yaw, (Math.PI / 2.2) * this._deathFall);
      this.mesh.scale.setScalar(1 - this._deathFall * 0.15);
      return;
    }

    this.animTime += dt;
    if (this._flinchTimer > 0) this._flinchTimer = 0; // vivant -> jamais de flinch résiduel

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
        // Anticipation : léger repli, on arme le coup (rotation inverse du bras/arme),
        // sourcils froncés + queue qui se redresse pour renforcer la lecture du "avant-coup".
        this.attackPhase = AttackPhase.ANTICIPATION;
        const p = easeOutQuad(t / ATTACK_ANTICIPATION);
        this.mesh.rotation.y = this.yaw - p * 0.5;
        this.parts.rightArm.rotation.z = -0.6 * p;
        this.mesh.scale.set(1 + p * 0.05, 1 - p * 0.08, 1 + p * 0.05);
        this.parts.leftBrow.rotation.z = 0.3 * p;
        this.parts.rightBrow.rotation.z = -0.3 * p;
        this.parts.tailSeg1.rotation.x = THREE.MathUtils.lerp(Math.PI * 0.42, 0.1, p);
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
        // Récupération : retour doux à la position neutre (easeOutBack : léger dépassement
        // avant de se stabiliser, plus "vivant" qu'un simple lerp linéaire).
        this.attackPhase = AttackPhase.RECOVERY;
        const p = easeOutBack((t - ATTACK_ANTICIPATION - ATTACK_STRIKE - ATTACK_EXTENSION) / ATTACK_RECOVERY);
        this.mesh.rotation.y = THREE.MathUtils.lerp(this.yaw + Math.PI * 2, this.yaw, p);
        this.parts.rightArm.rotation.z = THREE.MathUtils.lerp(-Math.PI / 1.8, 0, Math.min(1, p));
        this.mesh.scale.set(
          THREE.MathUtils.lerp(1.06, 1, Math.min(1, p)),
          THREE.MathUtils.lerp(0.97, 1, Math.min(1, p)),
          THREE.MathUtils.lerp(1.06, 1, Math.min(1, p))
        );
        this.parts.leftBrow.rotation.z = THREE.MathUtils.lerp(0.3, 0, Math.min(1, p));
        this.parts.rightBrow.rotation.z = THREE.MathUtils.lerp(-0.3, 0, Math.min(1, p));
        this.parts.tailSeg1.rotation.x = THREE.MathUtils.lerp(0.1, Math.PI * 0.42, Math.min(1, p));
      } else {
        this.isAttacking = false;
        this.attackPhase = AttackPhase.NONE;
        this.parts.weapon.visible = false;
        this.parts.rightArm.rotation.z = 0;
        this.mesh.rotation.y = this.yaw;
        this.mesh.scale.set(1, 1, 1);
        this.parts.leftBrow.rotation.z = 0;
        this.parts.rightBrow.rotation.z = 0;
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
    const running = input.isDown('run');
    const speed = running ? RUN_SPEED : WALK_SPEED;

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

    // --- Inclinaison avant proportionnelle à la vitesse réelle (point 5 : "se pencher
    // légèrement", synchronisé avec RUN_SPEED/WALK_SPEED, pas un angle fixe) ---
    const horizSpeed = Math.hypot(moveX, moveZ);
    const targetLean = this.isAttacking || !hasInput ? 0 : (horizSpeed / RUN_SPEED) * 0.22;
    this._bodyLean = THREE.MathUtils.lerp(this._bodyLean, targetLean, Math.min(1, dt * 8));
    if (!this.isAttacking) {
      this.mesh.rotation.x = this._bodyLean;
    }

    // Marche/course: animation des jambes/bras (queue en balancier opposé) + un peu plus
    // d'amplitude en course qu'en marche (point 5).
    if (hasInput && this.onGround && !this.isAttacking) {
      const freq = running ? 14 : 9;
      const amp = running ? 0.75 : 0.55;
      const swing = Math.sin(this.animTime * freq) * amp;
      this.parts.leftLeg.rotation.x = swing;
      this.parts.rightLeg.rotation.x = -swing;
      this.parts.leftArm.rotation.x = -swing * 0.85;
      this.parts.rightArm.rotation.x = swing * 0.85;
      this.parts.tailSeg1.rotation.z = Math.sin(this.animTime * freq * 0.5) * 0.2;
    } else if (!this.isAttacking) {
      this.parts.leftLeg.rotation.x *= 0.8;
      this.parts.rightLeg.rotation.x *= 0.8;
      this.parts.leftArm.rotation.x *= 0.8;
      this.parts.rightArm.rotation.x *= 0.8;
      this.parts.tailSeg1.rotation.z *= 0.85;

      if (this.onGround) {
        // Idle : léger flottement de la tête + oreille/queue qui bouge de temps en temps
        // pour une sensation "vivante" plutôt que figée.
        const idle = Math.sin(this.animTime * 2) * 0.03;
        this.parts.head.position.y = 1.24 + idle;
        this.parts.leftEar.rotation.x = Math.sin(this.animTime * 0.6) * 0.08;
        this.parts.rightEar.rotation.x = Math.sin(this.animTime * 0.6 + 1.1) * 0.08;
        this.parts.tailSeg1.rotation.z = Math.sin(this.animTime * 0.8) * 0.06;
      } else {
        // En l'air : distingue saut (montée) et chute, plutôt qu'une seule pose commune.
        const rising = this.velocity.y > 0;
        const armTarget = rising ? -1.1 : -0.25;
        const legTarget = rising ? 0.15 : -0.3;
        this.parts.leftArm.rotation.x = THREE.MathUtils.lerp(this.parts.leftArm.rotation.x, armTarget, dt * 8);
        this.parts.rightArm.rotation.x = THREE.MathUtils.lerp(this.parts.rightArm.rotation.x, armTarget, dt * 8);
        this.parts.leftLeg.rotation.x = THREE.MathUtils.lerp(this.parts.leftLeg.rotation.x, legTarget, dt * 8);
        this.parts.rightLeg.rotation.x = THREE.MathUtils.lerp(this.parts.rightLeg.rotation.x, legTarget, dt * 8);
        this.parts.tailSeg1.rotation.x = THREE.MathUtils.lerp(this.parts.tailSeg1.rotation.x, rising ? 0.15 : 0.65, dt * 8);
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
    this.velocity.y += GRAVITY * gravityScale * dt;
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
    this._wasOnGround = this.onGround;
    this.position.y += this.velocity.y * dt;
    const groundY = findGroundY(platforms, this.position.x, this.position.z, this.position.y + 0.05);

    if (groundY !== null && this.position.y <= groundY) {
      this.position.y = groundY;
      this.velocity.y = 0;
      this.onGround = true;
    } else {
      this.onGround = false;
    }
    // Atterrissage (transition air -> sol) : léger squash-and-stretch cartoon, se relâche sur
    // LAND_SQUASH_DURATION (voir usage de `landScale` ci-dessous). AdventureMode déclenche déjà
    // au même instant son burst de particules de poussière sur cette même transition.
    if (this.onGround && !this._wasOnGround) {
      this._landSquash = LAND_SQUASH_DURATION;
    }
    if (this._landSquash > 0) {
      this._landSquash = Math.max(0, this._landSquash - dt);
      const p = easeInQuad(this._landSquash / LAND_SQUASH_DURATION); // 1 -> 0
      const squash = 1 - 0.16 * p;
      if (!this.isAttacking) {
        this.mesh.scale.set(1 + 0.08 * p, squash, 1 + 0.08 * p);
      }
    } else if (!this.isAttacking && !this.isDead) {
      this.mesh.scale.set(1, 1, 1);
    }

    this.mesh.position.copy(this.position);
  }
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}
