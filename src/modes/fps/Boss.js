import * as THREE from 'three';
import { isWallBlocked } from '../../game/Collision.js';

// Boss de fin du mode FPS : un seul type, volontairement plus simple dans sa logique que
// les 3 ennemis normaux (voir Enemies.js) malgré sa taille/dégâts supérieurs — un boss
// simple et fiable plutôt qu'une machine à états complexe et fragile (demande explicite du
// projet). Même patron géométrique (primitives assemblées, flatShading) et même patron de
// hitbox séparée du mesh visuel que FPSEnemy (voir Enemies.js) pour rester compatible avec
// le raycast des armes (Weapons.js lit `hit.object.userData.enemy`).
//
// FSM : dormant -> intro -> chase <-> attack(melee|ranged) / charge -> dead. Dormant tant
// que `activate()` n'a pas été appelé par FPSMode (déclenché à l'entrée dans l'arène) : le
// boss ne fait rien avant que le joueur ne soit réellement engagé, pas de combat "dans le
// dos" du joueur pendant qu'il traverse la mezzanine.
const State = { DORMANT: 'dormant', INTRO: 'intro', CHASE: 'chase', ATTACK: 'attack', CHARGE: 'charge', DEAD: 'dead' };
const RAYCASTER = new THREE.Raycaster();
const EYE_OFFSET = new THREE.Vector3(0, 3, 0);

export const BOSS_MAX_HEALTH = 420;
export const BOSS_NAME = 'LE GARDIEN';

const SPEED_BASE = 3.0;
const MELEE_RANGE = 3.4;
const MELEE_DAMAGE = 26;
const MELEE_WINDUP = 0.5;
const RANGED_MIN_RANGE = 5;
const RANGED_DAMAGE = 16;
const RANGED_WINDUP = 0.5;
const RANGED_COOLDOWN = 2.4;
const RANGED_PROJECTILE_SPEED = 15;
const RANGED_PROJECTILE_RADIUS = 0.7;
const CHARGE_DAMAGE = 32;
const CHARGE_SPEED = 11;
const CHARGE_WINDUP = 0.55;
const CHARGE_MIN_RANGE = 6;
const CHARGE_MAX_RANGE = 18;
const CHARGE_COOLDOWN = 5.5;
const CHARGE_MAX_DURATION = 2.2;
const INTRO_DURATION = 1.5;
const DEATH_DURATION = 1.6; // plus long que les ennemis normaux (0.7s) : un boss doit "peser"

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, ...opts });
}

// Silhouette originale (pas de personnage/robot repris d'un jeu existant, voir CLAUDE.md
// "Règles concernant les assets") : un colosse blindé bipède avec un noyau lumineux au
// torse (point faible visuellement identifiable, trope générique du genre, pas un design
// protégé précis) et deux canons d'épaule pour l'attaque à distance.
function buildBossMesh() {
  const g = new THREE.Group();
  const bodyMat = mat(0x2c2a30, { metalness: 0.35, roughness: 0.65 });
  const armorMat = mat(0x7a1414, { emissive: 0x2a0505, emissiveIntensity: 0.5 });
  const coreMat = mat(0xff5020, { emissive: 0xff2000, emissiveIntensity: 1.1 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff2010 });
  const spikeMat = mat(0x1c1a1e);
  const armMat = mat(0x3a3640, { metalness: 0.3, roughness: 0.6 });
  const legMat = mat(0x24222a);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.6, 1.6), bodyMat);
  torso.position.y = 2.4;
  g.add(torso);

  const chest = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.3, 0.3), armorMat);
  chest.position.set(0, 2.7, 0.85);
  g.add(chest);

  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 0), coreMat);
  core.position.set(0, 2.7, 1.05);
  g.add(core);
  const coreLight = new THREE.PointLight(0xff4020, 1.2, 6);
  coreLight.position.copy(core.position);
  g.add(coreLight);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.8, 0.8), bodyMat);
  head.position.y = 4.1;
  g.add(head);
  const eye = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.12, 0.1), eyeMat);
  eye.position.set(0, 4.15, 0.42);
  g.add(eye);

  const cannons = [];
  for (const side of [-1, 1]) {
    const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 1.1, 8), armorMat);
    cannon.rotation.x = Math.PI / 2;
    cannon.position.set(side * 1.35, 3.1, 0.55);
    g.add(cannon);
    cannons.push(cannon);
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.7, 5), spikeMat);
    spike.position.set(side * 1.3, 3.75, -0.25);
    spike.rotation.z = side * 0.3;
    g.add(spike);
  }

  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.8, 0.6), armMat);
    arm.geometry.translate(0, -0.9, 0);
    arm.position.set(side * 1.5, 3.3, 0);
    g.add(arm);
    const fist = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.75, 0.75), armorMat);
    fist.position.set(side * 1.5, 1.5, 0);
    g.add(fist);
  }

  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.7, 0.75), legMat);
    leg.position.set(side * 0.6, 0.85, 0);
    g.add(leg);
  }

  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group: g, core, coreLight, cannons, hitboxRadius: 1.3, hitboxHeight: 4.6 };
}

export class FPSBoss {
  constructor(scene, spawnPosition) {
    this.scene = scene;
    this.position = spawnPosition.clone();
    this.health = BOSS_MAX_HEALTH;
    this.maxHealth = BOSS_MAX_HEALTH;
    this.alive = true;
    this.active = false;
    this.state = State.DORMANT;
    this.stateTimer = 0;
    this.animTime = Math.random() * 10;
    this._hitFlash = 0;
    this._rangedCooldown = 0.6; // petit délai avant le premier tir à distance, laisse l'intro se jouer
    this._chargeCooldown = 2.5;
    this._attackKind = null;
    this._attackFired = false;
    this._chargeDir = new THREE.Vector3();
    this.projectiles = [];

    const built = buildBossMesh();
    this.parts = built;
    this.mesh = built.group;
    this.mesh.position.copy(this.position);
    scene.add(this.mesh);

    const hitboxGeo = new THREE.CylinderGeometry(built.hitboxRadius, built.hitboxRadius, built.hitboxHeight, 8);
    const hitboxMat = new THREE.MeshBasicMaterial({ visible: false });
    this.hitbox = new THREE.Mesh(hitboxGeo, hitboxMat);
    this.hitbox.position.copy(this.position);
    this.hitbox.position.y += built.hitboxHeight / 2;
    this.hitbox.userData.enemy = this;
    scene.add(this.hitbox);
  }

  // Phase dérivée du % de vie restant (pas d'état de phase séparé à faire dériver, une
  // seule source de vérité — voir CLAUDE.md, méfiance envers les états dupliqués).
  get phase() {
    const pct = this.health / this.maxHealth;
    if (pct > 0.66) return 1;
    if (pct > 0.33) return 2;
    return 3;
  }

  activate() {
    if (this.active || !this.alive) return;
    this.active = true;
    this.state = State.INTRO;
    this.stateTimer = 0;
  }

  takeDamage(amount) {
    if (!this.alive) return;
    this.health = Math.max(0, this.health - amount);
    this._hitFlash = 0.15;
    if (this.health <= 0) {
      this.alive = false;
      this.state = State.DEAD;
      this.stateTimer = 0;
    }
  }

  _hasLineOfSight(playerPosition, occluders) {
    if (!occluders || occluders.length === 0) return true;
    const from = this.position.clone().add(EYE_OFFSET);
    const to = playerPosition.clone().add(new THREE.Vector3(0, 1.5, 0));
    const dir = to.clone().sub(from);
    const dist = dir.length();
    if (dist < 0.01) return true;
    dir.normalize();
    RAYCASTER.set(from, dir);
    RAYCASTER.far = dist - 0.4;
    return RAYCASTER.intersectObjects(occluders, false).length === 0;
  }

  _faceTowards(target) {
    const dx = target.x - this.position.x;
    const dz = target.z - this.position.z;
    if (Math.abs(dx) < 0.001 && Math.abs(dz) < 0.001) return;
    this.mesh.rotation.y = Math.atan2(dx, dz);
  }

  _fireProjectile(playerPosition) {
    const originSide = Math.random() < 0.5 ? -1 : 1;
    const origin = this.position.clone().add(new THREE.Vector3(originSide * 1.35, 3.1, 0.9));
    const target = playerPosition.clone().add(new THREE.Vector3(0, 1.4, 0));
    const dir = target.sub(origin).normalize();
    const geo = new THREE.SphereGeometry(RANGED_PROJECTILE_RADIUS * 0.5, 8, 6);
    const projMat = new THREE.MeshBasicMaterial({ color: 0xff4020 });
    const mesh = new THREE.Mesh(geo, projMat);
    mesh.position.copy(origin);
    this.scene.add(mesh);
    const light = new THREE.PointLight(0xff4020, 1.2, 4);
    mesh.add(light);
    this.projectiles.push({ mesh, position: mesh.position, velocity: dir.multiplyScalar(RANGED_PROJECTILE_SPEED), life: 4 });
  }

  // Fait avancer les projectiles du boss et renvoie les impacts sur le joueur ce frame
  // (FPSMode applique les dégâts, même patron centralisateur que WeaponSystem/FPSEnemy).
  _updateProjectiles(dt, solids, playerPosition, playerIsDead) {
    const hits = [];
    for (const p of this.projectiles) {
      p.position.addScaledVector(p.velocity, dt);
      p.life -= dt;
      let dead = p.life <= 0;
      if (!dead && !playerIsDead) {
        const dx = p.position.x - playerPosition.x;
        const dy = p.position.y - (playerPosition.y + 1.2);
        const dz = p.position.z - playerPosition.z;
        if (dx * dx + dy * dy + dz * dz < RANGED_PROJECTILE_RADIUS * RANGED_PROJECTILE_RADIUS) {
          hits.push({ damage: RANGED_DAMAGE });
          dead = true;
        }
      }
      if (!dead && isWallBlocked(solids, p.position.x, p.position.z, p.position.y, 0.5)) dead = true;
      p.dead = dead;
    }
    for (const p of this.projectiles.filter((p) => p.dead)) this.scene.remove(p.mesh);
    this.projectiles = this.projectiles.filter((p) => !p.dead);
    return hits;
  }

  // Retourne { meleeHit: {damage}|false, projectileHits: [{damage}...], removeNow }.
  // `meleeHit`/`projectileHits` sont appliqués par FPSMode, comme pour FPSEnemy — le boss
  // ne connaît pas directement `FPSPlayer`.
  update(dt, playerPosition, playerIsDead, solids, occluders) {
    if (!this.alive) {
      this.stateTimer += dt;
      const s = Math.max(0, 1 - this.stateTimer / DEATH_DURATION);
      this.mesh.scale.setScalar(s);
      this.mesh.rotation.y += dt * 1.1;
      const projectileHits = this._updateProjectiles(dt, solids, playerPosition, true);
      void projectileHits; // le joueur ne peut plus être touché une fois le boss mort — projectiles juste purgés
      return { meleeHit: false, projectileHits: [], removeNow: this.stateTimer > DEATH_DURATION };
    }

    this.animTime += dt;
    if (this._hitFlash > 0) this._hitFlash -= dt;
    this.parts.core.material.emissiveIntensity = 1.1 + (Math.max(0, this._hitFlash) / 0.15) * 1.5;

    const projectileHits = this._updateProjectiles(dt, solids, playerPosition, playerIsDead);

    if (!this.active || this.state === State.DORMANT) {
      return { meleeHit: false, projectileHits, removeNow: false };
    }
    if (playerIsDead) {
      this._faceTowards(playerPosition);
      return { meleeHit: false, projectileHits, removeNow: false };
    }

    this.stateTimer += dt;
    if (this._rangedCooldown > 0) this._rangedCooldown -= dt;
    if (this._chargeCooldown > 0) this._chargeCooldown -= dt;

    const toPlayer = playerPosition.clone().sub(this.position);
    toPlayer.y = 0;
    const dist = toPlayer.length();
    const phase = this.phase;
    const speed = SPEED_BASE * (phase >= 3 ? 1.5 : phase === 2 ? 1.2 : 1);

    let meleeHit = false;
    let attackTellScale = 1;

    if (this.state === State.INTRO) {
      this._faceTowards(playerPosition);
      if (this.stateTimer > INTRO_DURATION) { this.state = State.CHASE; this.stateTimer = 0; }
    } else if (this.state === State.CHASE) {
      this._faceTowards(playerPosition);
      if (dist <= MELEE_RANGE) {
        this.state = State.ATTACK; this.stateTimer = 0; this._attackKind = 'melee'; this._attackFired = false;
      } else if (phase >= 2 && this._chargeCooldown <= 0 && dist >= CHARGE_MIN_RANGE && dist <= CHARGE_MAX_RANGE) {
        this.state = State.CHARGE; this.stateTimer = 0;
        this._chargeDir.copy(toPlayer).normalize();
      } else if (dist >= RANGED_MIN_RANGE && this._rangedCooldown <= 0 && this._hasLineOfSight(playerPosition, occluders)) {
        this.state = State.ATTACK; this.stateTimer = 0; this._attackKind = 'ranged'; this._attackFired = false;
      } else if (dist > 0.01) {
        const dir = toPlayer.normalize();
        const nextX = this.position.x + dir.x * speed * dt;
        const nextZ = this.position.z + dir.z * speed * dt;
        if (!isWallBlocked(solids, nextX, this.position.z, this.position.y, 4.5)) this.position.x = nextX;
        if (!isWallBlocked(solids, this.position.x, nextZ, this.position.y, 4.5)) this.position.z = nextZ;
      }
    } else if (this.state === State.ATTACK) {
      this._faceTowards(playerPosition);
      const windup = this._attackKind === 'melee' ? MELEE_WINDUP : RANGED_WINDUP;
      attackTellScale = 1 + Math.sin(Math.min(1, this.stateTimer / windup) * Math.PI) * 0.14;
      if (this.stateTimer >= windup && !this._attackFired) {
        this._attackFired = true;
        if (this._attackKind === 'melee') {
          if (dist <= MELEE_RANGE + 0.7) meleeHit = { damage: MELEE_DAMAGE };
        } else {
          this._fireProjectile(playerPosition);
          this._rangedCooldown = RANGED_COOLDOWN / (phase >= 3 ? 1.35 : 1);
        }
      }
      if (this.stateTimer > windup + 0.35) { this.state = State.CHASE; this.stateTimer = 0; }
    } else if (this.state === State.CHARGE) {
      if (this.stateTimer < CHARGE_WINDUP) {
        this._faceTowards(playerPosition);
        attackTellScale = 1 + Math.sin(Math.min(1, this.stateTimer / CHARGE_WINDUP) * Math.PI) * 0.16;
      } else {
        const nextX = this.position.x + this._chargeDir.x * CHARGE_SPEED * dt;
        const nextZ = this.position.z + this._chargeDir.z * CHARGE_SPEED * dt;
        let blocked = false;
        if (!isWallBlocked(solids, nextX, this.position.z, this.position.y, 4.5)) this.position.x = nextX; else blocked = true;
        if (!isWallBlocked(solids, this.position.x, nextZ, this.position.y, 4.5)) this.position.z = nextZ; else blocked = true;
        const dPlayer = Math.hypot(this.position.x - playerPosition.x, this.position.z - playerPosition.z);
        if (dPlayer < 2.0) {
          meleeHit = { damage: CHARGE_DAMAGE };
          this.state = State.CHASE; this.stateTimer = 0; this._chargeCooldown = CHARGE_COOLDOWN;
        } else if (blocked || this.stateTimer > CHARGE_WINDUP + CHARGE_MAX_DURATION) {
          this.state = State.CHASE; this.stateTimer = 0; this._chargeCooldown = CHARGE_COOLDOWN;
        }
      }
    }

    this.mesh.position.set(this.position.x, this.position.y + Math.sin(this.animTime * 2) * 0.06, this.position.z);
    this.mesh.scale.setScalar(attackTellScale);
    this.hitbox.position.set(this.position.x, this.position.y + this.parts.hitboxHeight / 2, this.position.z);

    return { meleeHit, projectileHits, removeNow: false };
  }
}

export function removeFPSBoss(scene, boss) {
  scene.remove(boss.mesh);
  scene.remove(boss.hitbox);
  for (const p of boss.projectiles) scene.remove(p.mesh);
  boss.mesh.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) o.material.dispose();
  });
  boss.hitbox.geometry.dispose();
  boss.hitbox.material.dispose();
}
