import * as THREE from 'three';
import { circleOverlap } from './Collision.js';

const ENEMY_RADIUS = 0.5;

// Passe visuelle légère par thème de niveau (voir CLAUDE.md, "Mode Aventure (campagne)") —
// priorité basse (comportement `PatrolEnemy`/`ChaserEnemy` toujours inchangé, jamais de 3e/4e
// classe de comportement : seule la silhouette varie). Même idée que les variantes visuelles
// `Kart.js` (`aggressive`/`balanced`/`steady`) plutôt qu'un système de personnalisation séparé.
// `variant` pilote la géométrie du corps lui-même (pas seulement une couleur) :
// - `'vine'`/`'wisp'` (jungle) : corps icosahédrique low-poly + pointes (vigne) ou glow (esprit).
// - `'rat'`/`'robot'` (égouts) : corps étiré+oreilles+queue (rongeur) ou corps cubique+antenne
//   (robot de maintenance) — silhouettes clairement DIFFÉRENTES du blob jungle, pas juste
//   recolorées.
// - `'drone'`/`'sentinel'` (espace) : sphère aplatie + anneau (drone de sécurité flottant) ou
//   corps anguleux haut + un seul œil central (sentinelle robotique) — voir CLAUDE.md, "Mode
//   Aventure (campagne)".
function buildEnemyMesh(color, { spikes = false, emissive = null, variant = 'vine' } = {}) {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
    ...(emissive ? { emissive, emissiveIntensity: 0.55 } : {}),
  });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true });

  let body;
  if (variant === 'rat') {
    body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 0), bodyMat);
    body.scale.set(1.4, 0.68, 0.95); // corps bas et allongé, silhouette de rongeur plutôt qu'un blob rond
    body.position.y = 0.38;
    group.add(body);
    const earMat = bodyMat;
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.18, 5), earMat);
      ear.position.set(side * 0.18, 0.6, -0.15);
      ear.rotation.x = -0.3;
      group.add(ear);
    }
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.02, 0.6, 5), earMat);
    tail.geometry.translate(0, -0.3, 0);
    tail.position.set(0, 0.4, 0.5);
    tail.rotation.x = Math.PI / 2.3;
    group.add(tail);
  } else if (variant === 'robot') {
    body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.62, 0.62), bodyMat);
    body.position.y = 0.5;
    group.add(body);
    const armorMat = new THREE.MeshStandardMaterial({ color: 0x2a2a30, flatShading: true });
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.1, 0.7), armorMat);
    cap.position.y = 0.83;
    group.add(cap);
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.35, 5), armorMat);
    antenna.position.y = 1.05;
    group.add(antenna);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), emissive ? bodyMat : armorMat);
    tip.position.y = 1.24;
    group.add(tip);
  } else if (variant === 'drone') {
    // Drone de sécurité flottant : sphère aplatie + anneau incliné + 3 propulseurs, silhouette
    // clairement AÉRIENNE (pas un blob posé au sol comme la vigne/le rat) — cohérent avec le
    // patrouilleur qui "vole" d'un point à l'autre plutôt que de marcher (voir PatrolEnemy.update,
    // inchangé : le bob vertical sinusoïdal existant se lit déjà comme du vol pour ce variant).
    body = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6), bodyMat);
    body.scale.set(1, 0.62, 1);
    body.position.y = 0.75;
    group.add(body);
    const ringMat = new THREE.MeshStandardMaterial({ color: 0x8a94a0, flatShading: true });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.045, 6, 12), ringMat);
    ring.rotation.x = Math.PI / 2.4;
    ring.position.y = 0.75;
    group.add(ring);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const thruster = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.16, 6), ringMat);
      thruster.position.set(Math.cos(a) * 0.44, 0.6, Math.sin(a) * 0.44);
      group.add(thruster);
    }
  } else if (variant === 'sentinel') {
    // Sentinelle robotique : corps haut/anguleux + un seul œil central proéminent (silhouette
    // "gardien" plutôt qu'un blob jungle/rongeur) — le rouge de l'œil vient de `emissive`
    // (spawn.color), même patron que le wisp jungle.
    body = new THREE.Mesh(new THREE.ConeGeometry(0.36, 1.1, 5), bodyMat);
    body.position.y = 0.75;
    group.add(body);
    const shoulderMat = new THREE.MeshStandardMaterial({ color: 0x4a5058, flatShading: true });
    const shoulders = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.34), shoulderMat);
    shoulders.position.y = 1.05;
    group.add(shoulders);
  } else {
    body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 0), bodyMat);
    body.position.y = 0.55;
    group.add(body);
  }

  // "Gousse épineuse de vigne" (patrouilleur jungle) : quelques pointes courtes plantées sur le
  // corps, silhouette clairement végétale plutôt qu'un blob nu.
  if (spikes) {
    const spikeMat = new THREE.MeshStandardMaterial({ color: 0x2f6a35, flatShading: true });
    const spikePositions = [
      [0.4, 0.25, 0.1],
      [-0.35, 0.15, -0.3],
      [0.1, 0.5, -0.4],
      [-0.15, -0.05, 0.4],
    ];
    for (const [sx, sy, sz] of spikePositions) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.32, 5), spikeMat);
      spike.position.set(sx, 0.55 + sy, sz);
      spike.lookAt(body.position.x + sx * 2, 0.55 + sy * 2, sz * 2);
      spike.rotateX(Math.PI / 2);
      group.add(spike);
    }
  }

  if (variant === 'sentinel') {
    // Un seul œil central (pas une paire) — renforce la lecture "gardien robotique" plutôt que
    // "créature". `eyeMat` de base remplacée par la couleur `emissive` fournie (rouge par
    // défaut, voir ChaserEnemy) pour qu'il se voie de loin, même patron que le wisp jungle.
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 8), emissive ? bodyMat : eyeMat);
    eye.position.set(0, 0.95, 0.3);
    group.add(eye);
  } else if (variant === 'drone') {
    // Un seul œil au centre inférieur de la sphère (vise vers le bas/l'avant, cohérent avec un
    // drone de surveillance), même raisonnement que la sentinelle.
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), emissive ? bodyMat : eyeMat);
    eye.position.set(0, 0.68, 0.38);
    group.add(eye);
  } else {
    const eyeY = variant === 'rat' ? 0.46 : variant === 'robot' ? 0.55 : 0.65;
    const eyeZ = variant === 'rat' ? 0.32 : variant === 'robot' ? 0.32 : 0.45;
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 6), eyeMat);
      eye.position.set(side * 0.22, eyeY, eyeZ);
      group.add(eye);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), new THREE.MeshBasicMaterial({ color: 0x000000 }));
      pupil.position.set(side * 0.22, eyeY, eyeZ + 0.09);
      group.add(pupil);
    }
  }

  group.traverse((obj) => {
    if (obj.isMesh) obj.castShadow = true;
  });

  return { group, body };
}

class Enemy {
  constructor(scene, type, position) {
    this.type = type;
    this.position = position.clone();
    this.alive = true;
    this.hitFlashTimer = 0;
  }

  die() {
    this.alive = false;
  }

  checkPlayerHit(player) {
    if (!this.alive || player.isDead) return false;
    return circleOverlap(this.position.x, this.position.z, ENEMY_RADIUS, player.position.x, player.position.z, 0.4);
  }

  checkAttackHit(player) {
    const hb = player.attackHitbox;
    if (!hb || !this.alive) return false;
    if (player.attackHasHit.has(this)) return false;
    const hit = circleOverlap(this.position.x, this.position.z, ENEMY_RADIUS, hb.x, hb.z, hb.radius);
    if (hit) player.attackHasHit.add(this);
    return hit;
  }
}

// `spawn.variant`/`spawn.color` optionnels : absent -> silhouette "vigne" jungle historique
// (aucun changement pour les niveaux existants qui ne les fournissent pas).
export class PatrolEnemy extends Enemy {
  constructor(scene, spawn) {
    super(scene, 'patrol', spawn.position);
    const variant = spawn.variant || 'vine';
    const { group, body } = buildEnemyMesh(spawn.color ?? 0x7a4fb0, {
      spikes: variant === 'vine',
      variant,
    });
    this.mesh = group;
    this.body = body;
    scene.add(this.mesh);
    this.pointA = spawn.pointA;
    this.pointB = spawn.pointB;
    this.target = this.pointB;
    this.speed = 1.8;
    this.time = 0;
  }

  update(dt) {
    if (!this.alive) return;
    this.time += dt;
    this.body.rotation.y += dt * 1.5;

    const dir = this.target.clone().sub(this.position);
    dir.y = 0;
    const dist = dir.length();
    if (dist < 0.2) {
      this.target = this.target === this.pointA ? this.pointB : this.pointA;
    } else {
      dir.normalize();
      this.position.addScaledVector(dir, this.speed * dt);
    }
    this.mesh.position.copy(this.position);
    this.mesh.position.y += Math.sin(this.time * 4) * 0.08;
  }
}

export class ChaserEnemy extends Enemy {
  constructor(scene, spawn) {
    super(scene, 'chaser', spawn.position);
    const variant = spawn.variant || 'wisp';
    const color = spawn.color ?? 0xff3d5c;
    const { group, body } = buildEnemyMesh(color, { emissive: variant === 'wisp' ? color : null, variant });
    this.mesh = group;
    this.body = body;
    scene.add(this.mesh);
    this.homePosition = spawn.position.clone();
    this.speed = 3.2;
    this.detectRadius = 6;
    this.time = 0;
  }

  update(dt, player) {
    if (!this.alive) return;
    this.time += dt;
    this.body.rotation.y += dt * 3;

    const toPlayer = player.position.clone().sub(this.position);
    toPlayer.y = 0;
    const dist = toPlayer.length();

    let dir;
    if (dist < this.detectRadius && !player.isDead) {
      dir = toPlayer.normalize();
    } else {
      const toHome = this.homePosition.clone().sub(this.position);
      toHome.y = 0;
      dir = toHome.length() > 0.2 ? toHome.normalize() : new THREE.Vector3();
    }
    this.position.addScaledVector(dir, this.speed * dt);
    this.mesh.position.copy(this.position);
    this.mesh.position.y += Math.sin(this.time * 6) * 0.1;
  }
}

export function spawnEnemies(scene, enemySpawns) {
  const enemies = [];
  for (const spawn of enemySpawns) {
    if (spawn.type === 'patrol') {
      enemies.push(new PatrolEnemy(scene, spawn));
    } else if (spawn.type === 'chaser') {
      enemies.push(new ChaserEnemy(scene, spawn));
    }
  }
  return enemies;
}

export function removeDeadEnemy(scene, enemy) {
  scene.remove(enemy.mesh);
}
