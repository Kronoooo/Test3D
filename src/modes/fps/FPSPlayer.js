import * as THREE from 'three';
import { findGroundY, isWallBlocked } from '../../game/Collision.js';
import { FirstPersonCamera } from '../../game/FirstPersonCamera.js';

// Joueur du mode FPS : déplacement nerveux (plus rapide que le mode aventure, volontaire —
// voir CLAUDE.md, direction du mode FPS), vie/armure, chute, saut. Réutilise directement
// `findGroundY`/`isWallBlocked` de Collision.js (même patron de résolution que Player.js :
// axes X/Z résolus séparément pour glisser le long des murs) plutôt qu'un système de
// collision dédié — voir FPSLevel.js. Le cap (yaw) est piloté DIRECTEMENT par la souris via
// FirstPersonCamera, jamais dérivé de l'input de déplacement : aucun risque de résonance
// caméra/joueur (même choix que Kart.js/Hero.js, voir CLAUDE.md "Pièges connus").
const WALK_SPEED = 8.5;
const RUN_SPEED = 13.5;
const JUMP_FORCE = 9.5;
const GRAVITY = -26;
const EYE_HEIGHT = 1.6;
const PLAYER_RADIUS_HEADROOM = 2.0; // hauteur prise en compte par isWallBlocked (voir Collision.js)
const FALL_DAMAGE_THRESHOLD = -14; // vitesse verticale (m/s) à l'atterrissage au-delà de laquelle des dégâts s'appliquent
const FALL_DAMAGE_SCALE = 4; // dégâts par m/s au-delà du seuil
const VOID_DEATH_Y = -25; // tombe hors du niveau (sous l'ascenseur, etc.) -> mort immédiate

export class FPSPlayer {
  constructor(scene, camera, canvas, spawnPosition, spawnYaw) {
    this.fpCamera = new FirstPersonCamera(camera, canvas, { initialYaw: spawnYaw });
    this.position = spawnPosition.clone();
    this.velocityY = 0;
    this.onGround = false;
    this.hasMoveInput = false;
    this._groundResolved = false; // voir update() : résolution du sol au tout premier appel

    this.maxHealth = 100;
    this.health = 100;
    this.maxArmor = 100;
    this.armor = 0;
    this.isDead = false;
    this.deathReason = null;
    this.keys = new Set(); // 'red' | 'blue'

    this._spawnPosition = spawnPosition.clone();
    this._spawnYaw = spawnYaw;
  }

  get headPosition() {
    return new THREE.Vector3(this.position.x, this.position.y + EYE_HEIGHT, this.position.z);
  }

  hasKey(color) {
    return this.keys.has(color);
  }

  giveKey(color) {
    this.keys.add(color);
  }

  heal(amount) {
    this.health = Math.min(this.maxHealth, this.health + amount);
  }

  addArmor(amount) {
    this.armor = Math.min(this.maxArmor, this.armor + amount);
  }

  // L'armure absorbe une majorité des dégâts tant qu'il en reste (convention FPS
  // classique) ; `kick` module le choc de caméra pour que le joueur SENTE le coup.
  takeDamage(amount, { kick = true } = {}) {
    if (this.isDead || amount <= 0) return;
    let remaining = amount;
    if (this.armor > 0) {
      const absorbed = Math.min(this.armor, remaining * 0.66);
      this.armor -= absorbed;
      remaining -= absorbed;
    }
    this.health -= remaining;
    if (kick) this.fpCamera.addKick(Math.min(0.3, 0.05 + amount * 0.004));
    if (this.health <= 0) {
      this.health = 0;
      this.isDead = true;
      this.deathReason = this.deathReason ?? 'combat';
    }
  }

  respawn() {
    this.position.copy(this._spawnPosition);
    this.velocityY = 0;
    this.onGround = false;
    this.health = this.maxHealth;
    this.armor = 0;
    this.isDead = false;
    this.deathReason = null;
    this.keys.clear();
    this.fpCamera.yaw = this._spawnYaw;
    this.fpCamera.pitch = 0;
  }

  update(dt, input, solids) {
    if (this.isDead) return;

    // Résolution du sol au tout premier appel, avant toute intégration de gravité — voir
    // CLAUDE.md, "Pièges connus" (chute immédiate au spawn). Un `spawnPosition.y` fixé "à la
    // main" dans FPSLevel.js peut se retrouver à quelques centimètres de la vraie surface du
    // sol ; sans cette résolution, la moindre chute de gravité de la première frame (même
    // infime) pousse `position.y` juste hors de la tolérance de rattrapage de `findGroundY`
    // (`Collision.js`, 0.35 par défaut) — `onGround` ne redevient alors JAMAIS vrai (l'écart
    // ne fait que grandir en tombant), et le joueur meurt via `VOID_DEATH_Y` en ~1.3s, à
    // chaque lancement. Un headroom généreux (+5, comme le script de diagnostic de
    // traversée du niveau) retrouve le bon sol même avec une position de spawn imprécise.
    if (!this._groundResolved) {
      this._groundResolved = true;
      const groundY = findGroundY(solids, this.position.x, this.position.z, this.position.y + 5);
      if (groundY !== null) {
        this.position.y = groundY;
        this.onGround = true;
      }
    }

    const throttle = (input.isDown('moveForward') ? 1 : 0) - (input.isDown('moveBackward') ? 1 : 0);
    // moveLeft - moveRight (pas l'inverse) : même correctif que Player.js/KartingMode.js/
    // SuperHeroMode.js (voir CLAUDE.md, "Pièges connus") pour la convention de cap du
    // projet — sauf qu'ici `right` est déjà le "vrai" vecteur droite écran de la caméra
    // FPS (voir FirstPersonCamera.right, dérivé et vérifié séparément pour cette caméra
    // qui pilote sa rotation directement plutôt que via lookAt()), donc pas de signe à
    // inverser une deuxième fois : moveRight doit avancer dans le sens de `right`.
    const strafe = (input.isDown('moveRight') ? 1 : 0) - (input.isDown('moveLeft') ? 1 : 0);
    const running = input.isDown('run');
    this.hasMoveInput = throttle !== 0 || strafe !== 0;

    const speed = running ? RUN_SPEED : WALK_SPEED;
    const forward = this.fpCamera.forward;
    const right = this.fpCamera.right;
    const wish = new THREE.Vector3()
      .addScaledVector(forward, throttle)
      .addScaledVector(right, strafe);
    if (wish.lengthSq() > 1) wish.normalize();
    wish.multiplyScalar(speed);

    // --- Résolution horizontale (X puis Z séparément, pour glisser le long des murs —
    // même patron que Player.js) ---
    const nextX = this.position.x + wish.x * dt;
    const nextZ = this.position.z + wish.z * dt;
    if (!isWallBlocked(solids, nextX, this.position.z, this.position.y, PLAYER_RADIUS_HEADROOM)) {
      this.position.x = nextX;
    }
    if (!isWallBlocked(solids, this.position.x, nextZ, this.position.y, PLAYER_RADIUS_HEADROOM)) {
      this.position.z = nextZ;
    }

    // --- Saut ---
    if (this.onGround && input.consume('jump')) {
      this.velocityY = JUMP_FORCE;
      this.onGround = false;
    }

    // --- Gravité + résolution verticale ---
    this.velocityY += GRAVITY * dt;
    if (this.velocityY < -40) this.velocityY = -40;
    const velocityBeforeLanding = this.velocityY;
    this.position.y += this.velocityY * dt;
    const groundY = findGroundY(solids, this.position.x, this.position.z, this.position.y + 0.15);
    if (groundY !== null && this.position.y <= groundY) {
      if (!this.onGround && velocityBeforeLanding < FALL_DAMAGE_THRESHOLD) {
        this.takeDamage((FALL_DAMAGE_THRESHOLD - velocityBeforeLanding) * FALL_DAMAGE_SCALE, { kick: false });
      }
      this.position.y = groundY;
      this.velocityY = 0;
      this.onGround = true;
    } else {
      this.onGround = false;
    }

    if (this.position.y < VOID_DEATH_Y && !this.isDead) {
      this.health = 0;
      this.isDead = true;
      this.deathReason = 'fall';
    }

    this.fpCamera.update(dt, this.headPosition, { moving: this.hasMoveInput && this.onGround, speedFactor: running ? 1.3 : 1 });
  }

  dispose() {
    this.fpCamera.dispose();
  }
}
