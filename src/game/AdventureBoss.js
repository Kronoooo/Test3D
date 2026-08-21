import * as THREE from 'three';
import { isWallBlocked } from './Collision.js';

// Boss de fin de la campagne Aventure — voir CLAUDE.md, "Mode Aventure (campagne)". Adapté du
// patron `src/modes/fps/Boss.js` (FSM volontairement SIMPLE plutôt que complexe/fragile — même
// choix de projet assumé ici) mais pour un combat 3e personne façon Enemies.js : hit-detection
// par `circleOverlap`/`player.attackHitbox` (pas de raycast, le FPS n'a pas de caméra à la
// première personne ici), silhouette cartoon originale (pas une copie de Dingodile ni du
// "GARDIEN" du FPS — voir ASSETS.md) : un golem de pierre ancienne avec un cœur-cristal comme
// point faible, écho délibéré du motif des cristaux collectés dans les 3 premiers niveaux
// (thématiquement cohérent : "briser son cœur de cristal").
//
// FSM : dormant -> intro -> chase <-> attack(slam) / charge(phase>=2) -> staggered(phase>=2,
// après une charge) -> dead. `phase` dérivée du % de vie restant (get phase(), pas un état
// dupliqué — même règle que FPSBoss). Chaque attaque a un "tell" (pulse d'échelle pendant le
// windup), le cœur-cristal devient plus lumineux pendant la fenêtre `staggered` (dégâts ×2,
// "fenêtre de vulnérabilité téléographiée" prévue dès la passe précédente, voir CLAUDE.md).
//
// Contrairement à un ennemi normal (`Enemies.js`, dangereux au moindre contact), le boss n'est
// dangereux pour le joueur que pendant ses fenêtres d'attaque actives (`checkPlayerHit`) — le
// simple fait de le toucher en le poursuivant/l'esquivant ne coûte pas une vie, sans quoi
// s'approcher pour l'attaquer serait injustement punitif pour un combat pensé pour durer
// plusieurs échanges (contrairement aux petits ennemis, évitables entièrement).
const State = {
  DORMANT: 'dormant',
  INTRO: 'intro',
  CHASE: 'chase',
  ATTACK: 'attack',
  CHARGE: 'charge',
  STAGGERED: 'staggered',
  DEAD: 'dead',
};

export const BOSS_MAX_HEALTH = 9;
export const BOSS_NAME = 'GARDIEN DE PIERRE';

const SPEED_BASE = 2.1;
const SLAM_RANGE = 2.8;
const SLAM_WINDUP = 0.8;
const SLAM_ACTIVE = 0.3;
const SLAM_RADIUS = 2.6;
// Délai forcé avant de pouvoir re-slammer, même si le joueur reste à portée sans reculer — sans
// lui, un joueur qui ne recule pas pendant la récupération se fait ré-enchaîner quasi
// instantanément (trouvé par simulation headless : mort en ~8s malgré des contre-attaques
// réussies, voir "Mode Aventure (campagne)"). Donne une vraie fenêtre de riposte après chaque
// slam, condition du "on meurt d'une erreur, pas d'une impossibilité à réagir" demandé.
const SLAM_COOLDOWN = 1.5;
const CHARGE_MIN_RANGE = 4.5;
const CHARGE_MAX_RANGE = 12;
const CHARGE_WINDUP = 0.55;
const CHARGE_SPEED = 8.5;
const CHARGE_MAX_DURATION = 1.6;
const CHARGE_HIT_RADIUS = 1.7;
const CHARGE_COOLDOWN = 4.5;
const STAGGER_DURATION = 1.4; // fenêtre de vulnérabilité (dégâts x2) après une charge
const INTRO_DURATION = 1.6;
const DEATH_DURATION = 1.8;
const BOSS_HITBOX_RADIUS = 1.1;

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 1, metalness: 0, ...opts });
}

function buildBossMesh() {
  const g = new THREE.Group();
  const stoneMat = mat(0x5a5266);
  const mossMat = mat(0x3f5a3a);
  const crystalMat = mat(0x4dffe0, { emissive: 0x1a9977, emissiveIntensity: 1.1 });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.2, 1.3), stoneMat);
  torso.position.y = 2.2;
  g.add(torso);

  // Pierre moussue par plaques (silhouette "ancienne ruine vivante" plutôt qu'un bloc uni).
  for (const [mx, my, mz] of [[-0.7, 2.7, 0.66], [0.55, 1.7, 0.66], [-0.3, 1.5, -0.66]]) {
    const patch = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.35, 0.06), mossMat);
    patch.position.set(mx, my, mz);
    g.add(patch);
  }

  // Cœur-cristal (point faible thématique — voir en-tête de fichier) : fenêtre `staggered`
  // pulse plus fort/plus vite (voir update()).
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), crystalMat);
  core.position.set(0, 2.3, 0.7);
  g.add(core);
  const coreLight = new THREE.PointLight(0x4dffe0, 1.1, 6);
  coreLight.position.copy(core.position);
  g.add(coreLight);

  const head = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.85, 0.95), stoneMat);
  head.position.y = 3.75;
  g.add(head);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffaa30 });
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.06), eyeMat);
    eye.position.set(side * 0.25, 3.8, 0.49);
    g.add(eye);
  }

  const armMat = mat(0x4a4456);
  const arms = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.9, 0.62), armMat);
    arm.geometry.translate(0, -0.95, 0);
    arm.position.set(side * 1.35, 3.1, 0);
    g.add(arm);
    arms.push(arm);
    const fist = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8), stoneMat);
    fist.position.set(side * 1.35, 1.15, 0);
    g.add(fist);
  }

  const legMat = mat(0x3a3444);
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.72, 1.5, 0.72), legMat);
    leg.position.set(side * 0.55, 0.75, 0);
    g.add(leg);
  }

  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group: g, core, coreLight, arms };
}

export class AdventureBoss {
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
    this._chargeCooldown = 1.5; // laisse l'intro/quelques slams se jouer avant la première charge
    this._slamCooldown = 0.3; // voir SLAM_COOLDOWN
    this._chargeDir = new THREE.Vector3();
    this._slamFired = false;
    this._attackActive = false; // lu par checkPlayerHit — fenêtre de dégâts réelle, pas tout le windup
    this._attackRadius = 0;

    const built = buildBossMesh();
    this.parts = built;
    this.mesh = built.group;
    this.mesh.position.copy(this.position);
    scene.add(this.mesh);
  }

  // Phase dérivée du % de vie restant (voir CLAUDE.md — jamais un état de phase séparé).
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

  // Appelé par AdventureMode quand `player.attackHitbox` touche le boss (même détection que
  // pour un ennemi normal, voir Enemies.js/Enemy.checkAttackHit) — mais ici le boss encaisse
  // au lieu de mourir en un coup. Dégâts doublés pendant la fenêtre `staggered` (voir en-tête).
  takeDamage(amount) {
    if (!this.alive) return;
    const dmg = this.state === State.STAGGERED ? amount * 2 : amount;
    this.health = Math.max(0, this.health - dmg);
    this._hitFlash = 0.15;
    if (this.health <= 0) {
      this.alive = false;
      this.state = State.DEAD;
      this.stateTimer = 0;
    }
  }

  // Dangereux pour le joueur UNIQUEMENT pendant une fenêtre d'attaque active (voir en-tête) —
  // jamais au simple contact, contrairement à un ennemi normal.
  checkPlayerHit(playerPosition) {
    if (!this.alive || !this._attackActive) return false;
    const dx = playerPosition.x - this.position.x;
    const dz = playerPosition.z - this.position.z;
    return dx * dx + dz * dz <= this._attackRadius * this._attackRadius;
  }

  _faceTowards(target) {
    const dx = target.x - this.position.x;
    const dz = target.z - this.position.z;
    if (Math.abs(dx) < 0.001 && Math.abs(dz) < 0.001) return;
    this.mesh.rotation.y = Math.atan2(dx, dz);
  }

  update(dt, playerPosition, platforms) {
    if (!this.alive) {
      this.stateTimer += dt;
      const s = Math.max(0, 1 - this.stateTimer / DEATH_DURATION);
      this.mesh.scale.setScalar(s);
      this.mesh.rotation.y += dt * 1.4;
      this.parts.coreLight.intensity = Math.max(0, 1.1 * s);
      return;
    }

    this.animTime += dt;
    if (this._hitFlash > 0) this._hitFlash -= dt;
    const staggerPulse = this.state === State.STAGGERED ? 1.5 + Math.sin(this.animTime * 12) * 0.8 : 0;
    this.parts.core.material.emissiveIntensity = 1.1 + (Math.max(0, this._hitFlash) / 0.15) * 1.6 + staggerPulse;

    if (!this.active || this.state === State.DORMANT) return;
    if (this.state === State.INTRO) {
      this._faceTowards(playerPosition);
      this.stateTimer += dt;
      if (this.stateTimer > INTRO_DURATION) { this.state = State.CHASE; this.stateTimer = 0; }
      this.mesh.position.set(this.position.x, this.position.y, this.position.z);
      return;
    }

    this.stateTimer += dt;
    if (this._chargeCooldown > 0) this._chargeCooldown -= dt;
    if (this._slamCooldown > 0) this._slamCooldown -= dt;

    const toPlayer = playerPosition.clone().sub(this.position);
    toPlayer.y = 0;
    const dist = toPlayer.length();
    const phase = this.phase;
    const speed = SPEED_BASE * (phase >= 3 ? 1.4 : phase === 2 ? 1.15 : 1);

    this._attackActive = false;
    let attackTellScale = 1;

    if (this.state === State.CHASE) {
      this._faceTowards(playerPosition);
      if (dist <= SLAM_RANGE && this._slamCooldown <= 0) {
        this.state = State.ATTACK; this.stateTimer = 0; this._slamFired = false;
      } else if (phase >= 2 && this._chargeCooldown <= 0 && dist >= CHARGE_MIN_RANGE && dist <= CHARGE_MAX_RANGE) {
        this.state = State.CHARGE; this.stateTimer = 0;
        this._chargeDir.copy(toPlayer).normalize();
      } else if (dist > 0.05) {
        const dir = toPlayer.normalize();
        const nextX = this.position.x + dir.x * speed * dt;
        const nextZ = this.position.z + dir.z * speed * dt;
        if (!isWallBlocked(platforms, nextX, this.position.z, this.position.y, 5)) this.position.x = nextX;
        if (!isWallBlocked(platforms, this.position.x, nextZ, this.position.y, 5)) this.position.z = nextZ;
      }
    } else if (this.state === State.ATTACK) {
      // Slam au sol : windup (bras levés, pulse d'échelle) puis une brève fenêtre de dégâts en
      // zone (SLAM_RADIUS autour du boss) — pas besoin de viser le joueur précisément, mais il
      // doit reculer hors de la zone pendant le windup pour l'éviter (télégraphié, pas
      // instantané, voir en-tête).
      this._faceTowards(playerPosition);
      const p = Math.min(1, this.stateTimer / SLAM_WINDUP);
      attackTellScale = 1 + Math.sin(p * Math.PI) * 0.18;
      for (const arm of this.parts.arms) arm.rotation.x = -p * 1.4;
      if (this.stateTimer >= SLAM_WINDUP && !this._slamFired) {
        this._slamFired = true;
        this._attackActive = true;
        this._attackRadius = SLAM_RADIUS;
      } else if (this.stateTimer >= SLAM_WINDUP + SLAM_ACTIVE) {
        this._attackActive = false;
      }
      if (this.stateTimer > SLAM_WINDUP + SLAM_ACTIVE + 0.4) {
        for (const arm of this.parts.arms) arm.rotation.x = 0;
        this.state = State.CHASE; this.stateTimer = 0; this._slamCooldown = SLAM_COOLDOWN;
      }
    } else if (this.state === State.CHARGE) {
      if (this.stateTimer < CHARGE_WINDUP) {
        this._faceTowards(playerPosition);
        attackTellScale = 1 + Math.sin(Math.min(1, this.stateTimer / CHARGE_WINDUP) * Math.PI) * 0.2;
      } else {
        this._attackActive = true;
        this._attackRadius = CHARGE_HIT_RADIUS;
        const nextX = this.position.x + this._chargeDir.x * CHARGE_SPEED * dt;
        const nextZ = this.position.z + this._chargeDir.z * CHARGE_SPEED * dt;
        let blocked = false;
        if (!isWallBlocked(platforms, nextX, this.position.z, this.position.y, 5)) this.position.x = nextX; else blocked = true;
        if (!isWallBlocked(platforms, this.position.x, nextZ, this.position.y, 5)) this.position.z = nextZ; else blocked = true;
        const dPlayer = Math.hypot(this.position.x - playerPosition.x, this.position.z - playerPosition.z);
        if (blocked || dPlayer < CHARGE_HIT_RADIUS || this.stateTimer > CHARGE_WINDUP + CHARGE_MAX_DURATION) {
          // Une charge terminée (touché, mur, ou expirée) ouvre TOUJOURS la fenêtre de
          // vulnérabilité (phase >= 2 seulement, voir en-tête) — le joueur est récompensé
          // d'avoir survécu/esquivé la charge, pas seulement de l'avoir bloquée.
          this._attackActive = false;
          this.state = State.STAGGERED; this.stateTimer = 0; this._chargeCooldown = CHARGE_COOLDOWN;
        }
      }
    } else if (this.state === State.STAGGERED) {
      // Étourdi : ne bouge pas, ne peut pas attaquer, cœur-cristal très lumineux (voir plus
      // haut) — fenêtre de dégâts doublés pilotée directement par `takeDamage`.
      if (this.stateTimer > STAGGER_DURATION) { this.state = State.CHASE; this.stateTimer = 0; }
    }

    this.mesh.position.set(this.position.x, this.position.y + Math.sin(this.animTime * 1.6) * 0.05, this.position.z);
    this.mesh.scale.setScalar(attackTellScale);
  }
}

export function removeAdventureBoss(scene, boss) {
  scene.remove(boss.mesh);
  boss.mesh.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) o.material.dispose();
  });
}
