import * as THREE from 'three';
import { circleOverlap } from './Collision.js';

const ENEMY_RADIUS = 0.5;

function buildEnemyMesh(color) {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color, flatShading: true });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true });

  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 0), bodyMat);
  body.position.y = 0.55;
  group.add(body);

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 6), eyeMat);
    eye.position.set(side * 0.22, 0.65, 0.45);
    group.add(eye);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), new THREE.MeshBasicMaterial({ color: 0x000000 }));
    pupil.position.set(side * 0.22, 0.65, 0.54);
    group.add(pupil);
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

export class PatrolEnemy extends Enemy {
  constructor(scene, spawn) {
    super(scene, 'patrol', spawn.position);
    const { group, body } = buildEnemyMesh(0x8c52ff);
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
    const { group, body } = buildEnemyMesh(0xff4d6d);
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
