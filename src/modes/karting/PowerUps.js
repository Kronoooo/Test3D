import * as THREE from 'three';

// Power-ups simples : boost, bouclier, missile (projectile qui ralentit l'adversaire
// touché), piège (posé derrière le kart, ralentit qui roule dessus). Un pad ramassé se
// réactive après un délai. Un kart ne porte qu'un seul objet à la fois.

export const POWERUP_TYPES = ['boost', 'shield', 'missile', 'trap'];
const PAD_RESPAWN_TIME = 6;
const PICKUP_RADIUS = 1.6;
const PROJECTILE_SPEED = 26;
const PROJECTILE_HIT_RADIUS = 1.4;
const TRAP_HIT_RADIUS = 1.2;
const TRAP_LIFETIME = 12;

const COLORS = {
  boost: 0xff7a1a,
  shield: 0x4dd2ff,
  missile: 0xff3b5c,
  trap: 0xb26bff,
};

function mat(color) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, emissive: color, emissiveIntensity: 0.5 });
}

export class PowerUpSystem {
  constructor(scene, circuit, audio) {
    this.scene = scene;
    this.circuit = circuit;
    this.audio = audio;
    this.projectiles = [];
    this.traps = [];
    this.padGeo = new THREE.OctahedronGeometry(0.6, 0);
    this.padMat = mat(0xffd400);
    // Géométrie/matériau partagés pour les projectiles et pièges : plusieurs missiles/
    // pièges peuvent être posés au cours d'une même course, en créer un nouveau à chaque
    // use() (comme avant) accumule des ressources GPU jamais libérées pendant la course —
    // réutiliser les mêmes évite l'accumulation (voir CLAUDE.md, règle perf "réutiliser
    // les matériaux").
    this.missileGeo = new THREE.ConeGeometry(0.35, 1, 6);
    this.missileMat = mat(COLORS.missile);
    this.trapGeo = new THREE.SphereGeometry(0.5, 8, 6);
    this.trapMat = mat(COLORS.trap);

    for (const pad of circuit.powerUpPads) {
      const mesh = new THREE.Mesh(this.padGeo, this.padMat);
      mesh.position.copy(pad.position);
      scene.add(mesh);
      pad.mesh = mesh;
    }
  }

  update(dt, racers) {
    const elapsed = performance.now() / 1000;

    // Animation + réactivation des pads
    for (const pad of this.circuit.powerUpPads) {
      if (!pad.active) {
        pad.cooldown -= dt;
        if (pad.cooldown <= 0) {
          pad.active = true;
          pad.mesh.visible = true;
        }
      } else {
        pad.mesh.rotation.y += dt * 2.5;
        pad.mesh.position.y = pad.position.y + Math.sin(elapsed * 2 + pad.position.x) * 0.15;
      }
    }

    // Ramassage
    for (const racer of racers) {
      const kart = racer.kart;
      if (kart.heldPowerUp) continue;
      for (const pad of this.circuit.powerUpPads) {
        if (!pad.active) continue;
        const dx = kart.position.x - pad.position.x;
        const dz = kart.position.z - pad.position.z;
        if (dx * dx + dz * dz < PICKUP_RADIUS * PICKUP_RADIUS) {
          kart.heldPowerUp = POWERUP_TYPES[Math.floor(Math.random() * POWERUP_TYPES.length)];
          pad.active = false;
          pad.cooldown = PAD_RESPAWN_TIME;
          pad.mesh.visible = false;
          if (racer.isPlayer && this.audio) this.audio.powerUp();
          break;
        }
      }
    }

    // Projectiles
    for (const p of this.projectiles) {
      p.position.addScaledVector(p.velocity, dt);
      p.life -= dt;
      p.mesh.position.copy(p.position);
      p.mesh.rotation.y += dt * 10;
      for (const racer of racers) {
        if (racer.kart === p.owner) continue;
        const dx = racer.kart.position.x - p.position.x;
        const dz = racer.kart.position.z - p.position.z;
        if (dx * dx + dz * dz < PROJECTILE_HIT_RADIUS * PROJECTILE_HIT_RADIUS) {
          const slowed = racer.kart.applySlow(1.4);
          // Feedback audio UNIQUEMENT pour le joueur (voir CLAUDE.md, revue SFX Karting) : avant
          // cette passe, se faire toucher par un missile/piège — ou le bloquer avec un bouclier —
          // était totalement silencieux, un vrai trou de feedback pour un effet qui vient d'un
          // autre kart, potentiellement hors champ de caméra.
          if (racer.isPlayer && this.audio) {
            if (slowed) this.audio.powerUpHit();
            else this.audio.shieldBlock();
          }
          p.life = 0;
        }
      }
    }
    for (const p of this.projectiles.filter((p) => p.life <= 0)) this.scene.remove(p.mesh);
    this.projectiles = this.projectiles.filter((p) => p.life > 0);

    // Pièges
    for (const t of this.traps) {
      t.life -= dt;
      for (const racer of racers) {
        if (racer.kart === t.owner || t.hitBy.has(racer.kart)) continue;
        const dx = racer.kart.position.x - t.position.x;
        const dz = racer.kart.position.z - t.position.z;
        if (dx * dx + dz * dz < TRAP_HIT_RADIUS * TRAP_HIT_RADIUS) {
          const slowed = racer.kart.applySlow(1.6);
          if (racer.isPlayer && this.audio) {
            if (slowed) this.audio.powerUpHit();
            else this.audio.shieldBlock();
          }
          t.hitBy.add(racer.kart);
          t.life = 0;
        }
      }
    }
    for (const t of this.traps.filter((t) => t.life <= 0)) this.scene.remove(t.mesh);
    this.traps = this.traps.filter((t) => t.life > 0);
  }

  // Utilise le power-up détenu par un kart. Retourne true si un effet a été déclenché.
  use(kart) {
    const type = kart.heldPowerUp;
    if (!type) return false;
    kart.heldPowerUp = null;

    if (type === 'boost') {
      kart.applyBoost();
    } else if (type === 'shield') {
      kart.shielded = 8;
    } else if (type === 'missile') {
      const forward = new THREE.Vector3(Math.sin(kart.yaw), 0, Math.cos(kart.yaw));
      const mesh = new THREE.Mesh(this.missileGeo, this.missileMat);
      mesh.rotation.x = Math.PI / 2;
      const position = kart.position.clone().addScaledVector(forward, 2);
      mesh.position.copy(position);
      this.scene.add(mesh);
      this.projectiles.push({
        mesh,
        position,
        velocity: forward.clone().multiplyScalar(PROJECTILE_SPEED),
        life: 3,
        owner: kart,
      });
    } else if (type === 'trap') {
      const backward = new THREE.Vector3(-Math.sin(kart.yaw), 0, -Math.cos(kart.yaw));
      const position = kart.position.clone().addScaledVector(backward, 2.2);
      const mesh = new THREE.Mesh(this.trapGeo, this.trapMat);
      mesh.position.copy(position);
      this.scene.add(mesh);
      this.traps.push({ mesh, position, life: TRAP_LIFETIME, owner: kart, hitBy: new Set() });
    }
    return true;
  }

  dispose() {
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    for (const t of this.traps) this.scene.remove(t.mesh);
    for (const pad of this.circuit.powerUpPads) if (pad.mesh) this.scene.remove(pad.mesh);
    // Ces meshes sont retirés de la scène ci-dessus : le nettoyage global de fin de mode
    // (disposeObject3D, voir KartingMode.dispose()) ne les traversera plus, donc leurs
    // géométries/matériaux partagés doivent être libérés explicitement ici.
    this.padGeo.dispose();
    this.padMat.dispose();
    this.missileGeo.dispose();
    this.missileMat.dispose();
    this.trapGeo.dispose();
    this.trapMat.dispose();
  }
}
