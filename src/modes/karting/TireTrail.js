import * as THREE from 'three';

// Traces de pneus en drift : pool de segments RÉUTILISÉS (jamais recréés par frame — voir
// CLAUDE.md, "Points importants Three.js", le piège des ressources GPU jamais libérées) posés
// derrière les roues arrière pendant le drift, qui s'estompent avec l'âge. Un seul pool par
// instance de mode (créé une fois, mis à jour chaque frame, disposé une seule fois en fin de
// course) plutôt qu'un système par kart, pour garder le nombre de meshes/matériaux borné même
// avec 8 karts qui driftent en même temps.

const POOL_SIZE = 96; // ~1.6s de trace par kart à 60fps si les 8 driftent en continu
const MARK_LIFETIME = 1.6;
const MARK_SPAWN_INTERVAL = 0.045; // secondes entre deux marques (évite un ruban plein/continu coûteux)

export class TireTrailSystem {
  constructor(scene) {
    this.scene = scene;
    this.geometry = new THREE.PlaneGeometry(0.28, 0.6);
    this.material = new THREE.MeshBasicMaterial({ color: 0x111114, transparent: true, opacity: 0, depthWrite: false });
    this.pool = [];
    for (let i = 0; i < POOL_SIZE; i++) {
      const mesh = new THREE.Mesh(this.geometry, this.material.clone());
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      mesh.userData.life = 0;
      scene.add(mesh);
      this.pool.push(mesh);
    }
    this.cursor = 0;
    this._spawnTimers = new Map(); // kart -> temps restant avant la prochaine marque
  }

  // Appelée une fois par frame par kart actuellement en drift (voir KartingMode.js).
  emit(kart, dt) {
    let timer = this._spawnTimers.get(kart) ?? 0;
    timer -= dt;
    if (timer > 0) {
      this._spawnTimers.set(kart, timer);
      return;
    }
    this._spawnTimers.set(kart, MARK_SPAWN_INTERVAL);

    const side = new THREE.Vector3(Math.cos(kart.yaw), 0, -Math.sin(kart.yaw));
    for (const sign of [-1, 1]) {
      const mesh = this.pool[this.cursor];
      this.cursor = (this.cursor + 1) % this.pool.length;
      const pos = kart.position.clone().addScaledVector(side, sign * 0.75);
      pos.y += 0.03;
      mesh.position.copy(pos);
      mesh.rotation.z = kart.yaw;
      mesh.visible = true;
      mesh.userData.life = MARK_LIFETIME;
      mesh.material.opacity = 0.35;
    }
  }

  update(dt) {
    for (const mesh of this.pool) {
      if (!mesh.visible) continue;
      mesh.userData.life -= dt;
      if (mesh.userData.life <= 0) {
        mesh.visible = false;
        continue;
      }
      mesh.material.opacity = 0.35 * (mesh.userData.life / MARK_LIFETIME);
    }
  }

  dispose() {
    for (const mesh of this.pool) {
      this.scene.remove(mesh);
      mesh.material.dispose();
    }
    this.geometry.dispose();
  }
}
