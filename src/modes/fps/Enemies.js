import * as THREE from 'three';
import { isWallBlocked } from '../../game/Collision.js';

// Projectile de l'ennemi "ranged" (voir _fireProjectile/_updateProjectiles plus bas) : même
// patron que FPSBoss._fireProjectile/_updateProjectiles (Boss.js) — un mesh + PointLight
// mis à jour à la main, purgé de la scène à l'impact/expiration/mur. Contrairement au boss,
// géométrie/matériau sont des SINGLETONS de module (comme `MATS` dans FPSLevel.js) plutôt
// que recréés à chaque tir : un seul ennemi "ranged" existe dans ce niveau (voir
// FPSLevel.js, enemySpawns) donc pas de souci de volume, et ça évite tout besoin de
// dispose() par tir (voir CLAUDE.md, "Points importants Three.js" — un objet détaché de la
// scène en cours de partie doit disposer ses propres ressources, sauf s'il n'en a jamais eu
// besoin de dédiées). Corrige le bug d'origine : l'ennemi "ranged" infligeait des dégâts
// (`attackLanded`) sans AUCUN mesh de projectile — le joueur ne voyait jamais d'où venait le
// coup (voir CLAUDE.md, section FPS, et la demande utilisateur "laser invisible").
const RANGED_PROJECTILE_SPEED = 20;
const RANGED_PROJECTILE_RADIUS = 0.4; // rayon de collision contre le joueur — proche du rayon visuel du bolt, voir CLAUDE.md "hitbox cohérente"
const RANGED_BOLT_LENGTH = 0.85;
const RANGED_BOLT_COLOR = 0xff5040; // même couleur que l'oeil de l'ennemi (buildRangedMesh) : le joueur associe le bolt à sa source
const rangedBoltGeometry = new THREE.CylinderGeometry(0.045, 0.1, RANGED_BOLT_LENGTH, 6); // axe Y par défaut, orienté par quaternion au tir
const rangedBoltMaterial = new THREE.MeshBasicMaterial({ color: RANGED_BOLT_COLOR }); // non affecté par l'éclairage : reste vif/lisible même dans un couloir sombre

// Ennemis du mode FPS : 3 types (mêlée, distance, lourd), FSM simple partagée —
// idle -> detection -> chase -> attack -> hurt -> death — comme demandé (pas de
// pathfinding complexe). Réutilise `isWallBlocked` de Collision.js pour que les ennemis
// glissent le long des murs en poursuivant le joueur (même patron que FPSPlayer/Player.js)
// plutôt que de traverser le décor. Les tests de portée utilisent une simple distance au
// carré sur le plan XZ (équivalent de `circleOverlap` mais avec un seul rayon variable
// selon l'état — attaque/détection —, donc écrit directement plutôt que forcé dans la
// signature à 2 rayons de `circleOverlap`).

const State = { IDLE: 'idle', CHASE: 'chase', ATTACK: 'attack', HURT: 'hurt', DEAD: 'dead' };
const RAYCASTER = new THREE.Raycaster();
const EYE_OFFSET = new THREE.Vector3(0, 1.5, 0);

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.9, ...opts });
}

function buildMeleeMesh() {
  const g = new THREE.Group();
  const bodyMat = mat(0x7a2040, { emissive: 0x1a0410, emissiveIntensity: 0.3 });
  const torso = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.1, 5), bodyMat);
  torso.position.y = 0.75;
  g.add(torso);
  const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), mat(0x9a2a50));
  head.position.y = 1.45;
  g.add(head);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffe040 });
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), eyeMat);
    eye.position.set(side * 0.12, 1.48, 0.22);
    g.add(eye);
  }
  const clawMat = mat(0x2a2a30);
  const claws = [];
  for (const side of [-1, 1]) {
    const claw = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.55, 4), clawMat);
    claw.position.set(side * 0.42, 0.85, 0.1);
    claw.rotation.z = side * 0.5;
    claw.rotation.x = -0.3;
    g.add(claw);
    claws.push(claw);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group: g, claws, head, hitboxRadius: 0.5, hitboxHeight: 1.5 };
}

function buildRangedMesh() {
  const g = new THREE.Group();
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.36, 0), mat(0x2a5a7a, { emissive: 0x0a3a5a, emissiveIntensity: 0.6 }));
  g.add(core);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff5040 });
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), eyeMat);
  eye.position.set(0, 0, 0.3);
  g.add(eye);
  // Télégraphe visuel du tir (voir update()/ATTACK) : intensité pilotée à 0 au repos, montée
  // pendant le windup d'attaque pour que le joueur voie "charger" l'oeil avant l'impact —
  // même patron que le flash de museau des armes (Weapons.js, `flash.intensity =
  // recoilAmount * 6`), pas un minuteur séparé.
  const chargeLight = new THREE.PointLight(0xff5040, 0, 3.2);
  chargeLight.position.copy(eye.position);
  g.add(chargeLight);
  const spikeMat = mat(0x1c3a4a);
  const spikes = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.34, 4), spikeMat);
    spike.position.set(Math.cos(a) * 0.34, Math.sin(a) * 0.2, Math.sin(a) * 0.24);
    spike.lookAt(spike.position.clone().multiplyScalar(2));
    spike.rotation.x += Math.PI / 2;
    g.add(spike);
    spikes.push(spike);
  }
  g.position.y = 1.3; // flotte
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group: g, eye, spikes, chargeLight, hitboxRadius: 0.45, hitboxHeight: 0.9, floats: true };
}

function buildHeavyMesh() {
  const g = new THREE.Group();
  const bodyMat = mat(0x4a4a52, { metalness: 0.3, roughness: 0.7 });
  const armorMat = mat(0x6a1c1c, { emissive: 0x2a0808, emissiveIntensity: 0.4 });
  const torso = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.3, 0.8), bodyMat);
  torso.position.y = 1.1;
  g.add(torso);
  const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.7, 0.2), armorMat);
  chestPlate.position.set(0, 1.25, 0.42);
  g.add(chestPlate);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.4, 0.4), mat(0x3a3a40));
  head.position.y = 2.0;
  g.add(head);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff3020 });
  const eye = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.06, 0.05), eyeMat);
  eye.position.set(0, 2.02, 0.21);
  g.add(eye);
  const armMat = mat(0x3a3a42);
  const arms = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1.0, 0.36), armMat);
    arm.position.set(side * 0.72, 0.9, 0);
    arm.geometry.translate(0, -0.5, 0);
    g.add(arm);
    arms.push(arm);
  }
  const legMat = mat(0x2c2c32);
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.9, 0.4), legMat);
    leg.position.set(side * 0.3, 0.45, 0);
    g.add(leg);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group: g, arms, head, hitboxRadius: 0.7, hitboxHeight: 2.1 };
}

const TYPE_CONFIG = {
  melee: {
    build: buildMeleeMesh, maxHealth: 45, speed: 4.6, detectRadius: 16, attackRadius: 1.5,
    attackDamage: 14, attackCooldown: 1.1, attackWindup: 0.25, color: 0x9a2a50,
  },
  ranged: {
    build: buildRangedMesh, maxHealth: 35, speed: 2.8, detectRadius: 22, attackRadius: 15,
    minRange: 4, attackDamage: 10, attackCooldown: 1.8, attackWindup: 0.4, color: 0x2a5a7a,
  },
  heavy: {
    build: buildHeavyMesh, maxHealth: 130, speed: 2.2, detectRadius: 18, attackRadius: 2.1,
    attackDamage: 26, attackCooldown: 1.6, attackWindup: 0.4, color: 0x6a1c1c,
  },
};

export class FPSEnemy {
  constructor(scene, type, position) {
    const cfg = TYPE_CONFIG[type];
    this.scene = scene; // requis pour spawner/purger les projectiles du type "ranged" (voir _fireProjectile)
    this.type = type;
    this.cfg = cfg;
    this.position = position.clone();
    this.homePosition = position.clone();
    this.health = cfg.maxHealth;
    this.maxHealth = cfg.maxHealth;
    this.alive = true;
    this.state = State.IDLE;
    this.stateTimer = 0;
    this.animTime = Math.random() * 10;
    this.projectiles = []; // seul le type "ranged" en spawne, mais gardé générique (comme FPSBoss.projectiles)

    const built = cfg.build();
    this.parts = built;
    this.mesh = built.group;
    this.mesh.position.copy(this.position);
    scene.add(this.mesh);

    // Hitbox invisible pour le raycast des armes (voir Weapons.js tryFire) : une capsule
    // approximée par un cylindre, séparée du mesh visuel pour rester simple à viser sans
    // dépendre de la géométrie détaillée du modèle.
    const hitboxGeo = new THREE.CylinderGeometry(built.hitboxRadius, built.hitboxRadius, built.hitboxHeight, 8);
    const hitboxMat = new THREE.MeshBasicMaterial({ visible: false });
    this.hitbox = new THREE.Mesh(hitboxGeo, hitboxMat);
    this.hitbox.position.copy(this.position);
    this.hitbox.position.y += built.hitboxHeight / 2;
    this.hitbox.userData.enemy = this;
    scene.add(this.hitbox);
  }

  takeDamage(amount) {
    if (!this.alive) return;
    this.health -= amount;
    if (this.health <= 0) {
      this.health = 0;
      this.alive = false;
      this.state = State.DEAD;
      this.stateTimer = 0;
    } else if (this.state !== State.ATTACK) {
      this.state = State.HURT;
      this.stateTimer = 0;
    }
  }

  // Ligne de vue (mur entre l'ennemi et le joueur) : seul le type "ranged" en a besoin, sa
  // portée d'attaque (15m) traverse facilement plusieurs salles sans ça — mêlée/lourd
  // n'attaquent qu'au contact, où un mur entre les deux n'est de toute façon pas plausible
  // dans la géométrie de ce niveau.
  _hasLineOfSight(playerPosition, occluders) {
    if (!occluders || occluders.length === 0) return true;
    const from = this.position.clone().add(EYE_OFFSET);
    const to = playerPosition.clone().add(EYE_OFFSET);
    const dir = to.clone().sub(from);
    const dist = dir.length();
    if (dist < 0.01) return true;
    dir.normalize();
    RAYCASTER.set(from, dir);
    RAYCASTER.far = dist - 0.3;
    return RAYCASTER.intersectObjects(occluders, false).length === 0;
  }

  // Tire un bolt visible vers le joueur (type "ranged" uniquement) — même patron que
  // FPSBoss._fireProjectile (Boss.js) : mesh + PointLight, mis à jour dans
  // _updateProjectiles, PAS de dégâts instantanés ici (contrairement à l'ancien
  // `attackLanded` du mêlée/lourd, qui reste un contact immédiat cohérent avec leur portée
  // de 1.5-2.1m). Origine approximative au niveau du corps flottant (comme le boss ignore
  // sa propre orientation pour l'origine de ses canons) : suffisant, l'écart est de
  // quelques cm sur un ennemi déjà petit.
  _fireProjectile(playerPosition) {
    const origin = this.position.clone().add(new THREE.Vector3(0, 1.3, 0));
    const target = playerPosition.clone().add(new THREE.Vector3(0, 1.4, 0));
    const dir = target.sub(origin).normalize();
    const bolt = new THREE.Mesh(rangedBoltGeometry, rangedBoltMaterial);
    bolt.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); // aligne l'axe long du cylindre (Y) sur la trajectoire
    bolt.position.copy(origin);
    this.scene.add(bolt);
    const light = new THREE.PointLight(RANGED_BOLT_COLOR, 1.6, 4.5);
    bolt.add(light); // suit le bolt automatiquement (enfant), pas de code de suivi séparé
    this.projectiles.push({
      mesh: bolt,
      position: bolt.position,
      velocity: dir.clone().multiplyScalar(RANGED_PROJECTILE_SPEED),
      life: 2.5,
      damage: this.cfg.attackDamage,
    });
  }

  // Fait avancer les bolts en vol et renvoie les impacts sur le joueur ce frame (FPSMode
  // applique les dégâts) — même patron centralisateur que FPSBoss._updateProjectiles.
  // Purge aussi (sans dégâts) une fois l'ennemi mort, comme le boss : un bolt déjà tiré ne
  // laisse jamais de mesh orphelin en scène après la mort de son tireur (voir removeFPSEnemy
  // pour le cas où l'ennemi est retiré avant l'expiration naturelle du bolt).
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
          hits.push({ damage: p.damage, point: p.position.clone() });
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

  // Retourne true si une attaque de mêlée "atterrit" ce frame (FPSMode applique les
  // dégâts au joueur) — laissé à l'appelant pour rester cohérent avec le patron
  // checkAttackHit/checkPlayerHit du mode aventure (Enemies.js).
  update(dt, playerPosition, playerIsDead, solids, occluders) {
    if (!this.alive) {
      this.stateTimer += dt;
      const s = Math.max(0, 1 - this.stateTimer * 1.6);
      this.mesh.scale.setScalar(s);
      this.mesh.rotation.y += dt * 2;
      // Purge les bolts déjà en vol sans dégâts (le joueur ne peut plus être touché par un
      // tireur mort) — même choix assumé que FPSBoss.update() sur son propre dead-branch.
      this._updateProjectiles(dt, solids, playerPosition, true);
      return { attackLanded: false, projectileHits: [], removeNow: this.stateTimer > 0.7 };
    }

    this.animTime += dt;
    this.stateTimer += dt;
    const toPlayer = playerPosition.clone().sub(this.position);
    toPlayer.y = 0;
    const dist = toPlayer.length();
    let attackLanded = false;
    let firedRanged = false; // vrai seulement la frame où _fireProjectile() vient d'être appelé — signal pour le son (FPSMode)

    if (this.state === State.HURT) {
      this.mesh.position.y = this.position.y + (this.parts.floats ? 1.3 : 0) + Math.sin(this.animTime * 30) * 0.04;
      if (this.stateTimer > 0.22) this.state = playerIsDead ? State.IDLE : State.CHASE;
    } else if (this.state === State.IDLE) {
      if (!playerIsDead && dist < this.cfg.detectRadius) {
        this.state = State.CHASE;
        this.stateTimer = 0;
      }
    } else if (this.state === State.CHASE) {
      const inRange = dist <= this.cfg.attackRadius && dist >= (this.cfg.minRange || 0);
      if (playerIsDead) {
        this.state = State.IDLE;
      } else if (inRange && (this.type !== 'ranged' || this._hasLineOfSight(playerPosition, occluders))) {
        this.state = State.ATTACK;
        this.stateTimer = 0;
      } else {
        const dir = toPlayer.normalize();
        const nextX = this.position.x + dir.x * this.cfg.speed * dt;
        const nextZ = this.position.z + dir.z * this.cfg.speed * dt;
        if (!isWallBlocked(solids, nextX, this.position.z, this.position.y, 2)) this.position.x = nextX;
        if (!isWallBlocked(solids, this.position.x, nextZ, this.position.y, 2)) this.position.z = nextZ;
        this.mesh.rotation.y = Math.atan2(dir.x, dir.z);
      }
    } else if (this.state === State.ATTACK) {
      if (this.stateTimer > this.cfg.attackWindup && this.stateTimer < this.cfg.attackWindup + 0.05) {
        const stillInRange = dist <= this.cfg.attackRadius + 0.6 && dist >= (this.cfg.minRange || 0) - 0.6;
        const hasLos = this.type !== 'ranged' || this._hasLineOfSight(playerPosition, occluders);
        if (stillInRange && hasLos) {
          // "ranged" tire un bolt visible et suivi (voir _fireProjectile/_updateProjectiles) ;
          // mêlée/lourd restent un contact immédiat (portée 1.5-2.1m, pas de projectile à
          // faire voyager — voir CLAUDE.md, section FPS).
          if (this.type === 'ranged') {
            this._fireProjectile(playerPosition);
            firedRanged = true;
          } else {
            attackLanded = true;
          }
        }
      }
      if (this.stateTimer > this.cfg.attackCooldown) {
        this.state = dist <= this.cfg.attackRadius ? State.ATTACK : State.CHASE;
        this.stateTimer = 0;
      }
    }

    // Petite animation idle/chase (balancement) + posture d'attaque simple
    const bob = Math.sin(this.animTime * (this.state === State.CHASE ? 8 : 3)) * 0.05;
    this.mesh.position.set(this.position.x, this.position.y + (this.parts.floats ? 1.3 : 0) + bob, this.position.z);
    if (this.state === State.ATTACK) {
      const p = Math.min(1, this.stateTimer / Math.max(0.05, this.cfg.attackWindup));
      this.mesh.scale.setScalar(1 + Math.sin(p * Math.PI) * 0.15);
    } else {
      this.mesh.scale.setScalar(1);
    }

    // Télégraphe du tir "ranged" (voir buildRangedMesh/CLAUDE.md point 6, "PRÉPARATION avant
    // TIR") : l'oeil monte en intensité pendant le windup (le joueur voit l'ennemi "charger"
    // avant que le bolt ne parte), puis retombe une fois le tir déclenché — pas de minuteur
    // séparé, piloté directement par `stateTimer` comme le reste de la FSM.
    if (this.type === 'ranged' && this.parts.chargeLight) {
      if (this.state === State.ATTACK && this.stateTimer <= this.cfg.attackWindup) {
        this.parts.chargeLight.intensity = (this.stateTimer / Math.max(0.05, this.cfg.attackWindup)) * 2.4;
      } else {
        this.parts.chargeLight.intensity = Math.max(0, this.parts.chargeLight.intensity - dt * 5);
      }
    }

    this.hitbox.position.set(this.position.x, this.position.y + this.parts.hitboxHeight / 2 + (this.parts.floats ? 1.3 : 0), this.position.z);

    const projectileHits = this._updateProjectiles(dt, solids, playerPosition, playerIsDead);

    return { attackLanded, firedRanged, projectileHits, removeNow: false, damage: this.cfg.attackDamage };
  }
}

export function spawnFPSEnemies(scene, enemySpawns) {
  return enemySpawns.map((spawn) => new FPSEnemy(scene, spawn.type, spawn.position));
}

export function removeFPSEnemy(scene, enemy) {
  scene.remove(enemy.mesh);
  scene.remove(enemy.hitbox);
  // Bolts encore en vol au moment où l'ennemi est retiré (mort ~0.7s plus tôt, voir
  // removeNow) : géométrie/matériau sont des singletons de module (jamais dispose()), donc
  // seul le detach de la scène est nécessaire ici — sans ça, un bolt tiré juste avant la
  // mort de son tireur resterait accroché en scène indéfiniment (orphelin, plus jamais
  // traversé par aucune boucle d'update — voir CLAUDE.md, "Points importants Three.js").
  for (const p of enemy.projectiles) scene.remove(p.mesh);
  enemy.projectiles = [];
  enemy.mesh.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) o.material.dispose();
  });
  enemy.hitbox.geometry.dispose();
  enemy.hitbox.material.dispose();
}
