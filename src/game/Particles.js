import * as THREE from 'three';
import { isMobileDevice } from './DeviceManager.js';

// Système de particules minimal, réutilisable par les deux modes : un pool de petits
// cubes qui jaillissent puis retombent/disparaissent. Pas de librairie tierce, pas de
// GPU particles — reste dans l'esprit "quelques dizaines de points maximum" du projet.
const GRAVITY = -14;
const MAX_PARTICLES = 120;
// Support mobile/tactile (voir CLAUDE.md) : `burst()` est appelé depuis des dizaines
// d'endroits dans les 4 modes avec un `count` en dur à chaque site d'appel — plutôt que de
// modifier chacun de ces appels, un seul facteur d'échelle ici réduit le nombre réel de
// particules générées sur mobile, sans toucher un seul fichier de mode.
const MOBILE_PARTICLE_SCALE = 0.5;

export class ParticleSystem {
  constructor(scene) {
    this.scene = scene;
    this.pool = [];
    this.geo = new THREE.BoxGeometry(0.12, 0.12, 0.12);
    // Cache des matériaux par couleur : burst() est appelé très souvent (saut, atterrissage,
    // coup porté, checkpoint, collecte, mort d'ennemi, anneau franchi, traînée de vitesse...)
    // avec un petit nombre de couleurs récurrentes — réutiliser évite de recompiler un
    // matériau à chaque déclenchement (voir CLAUDE.md, règle perf "réutiliser les matériaux").
    this._materials = new Map();
    this._countScale = isMobileDevice() ? MOBILE_PARTICLE_SCALE : 1;
  }

  _materialFor(color) {
    let mat = this._materials.get(color);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({ color });
      this._materials.set(color, mat);
    }
    return mat;
  }

  burst(position, color, count = 10, options = {}) {
    if (this.pool.length > MAX_PARTICLES) return;
    count = Math.max(1, Math.round(count * this._countScale));
    const speed = options.speed ?? 4;
    const mat = this._materialFor(color);
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.geo, mat);
      mesh.position.copy(position);
      this.scene.add(mesh);
      const angle = Math.random() * Math.PI * 2;
      const upSpeed = 2 + Math.random() * speed;
      const outSpeed = (Math.random() - 0.5) * speed;
      this.pool.push({
        mesh,
        velocity: new THREE.Vector3(Math.cos(angle) * outSpeed, upSpeed, Math.sin(angle) * outSpeed),
        life: 0.5 + Math.random() * 0.4,
        maxLife: 0.5 + Math.random() * 0.4,
      });
    }
  }

  update(dt) {
    for (const p of this.pool) {
      p.velocity.y += GRAVITY * dt;
      p.mesh.position.addScaledVector(p.velocity, dt);
      p.life -= dt;
      p.mesh.scale.setScalar(Math.max(0, p.life / p.maxLife));
    }
    const dead = this.pool.filter((p) => p.life <= 0);
    for (const p of dead) this.scene.remove(p.mesh);
    this.pool = this.pool.filter((p) => p.life > 0);
  }

  dispose() {
    for (const p of this.pool) this.scene.remove(p.mesh);
    this.pool = [];
    this.geo.dispose();
    for (const mat of this._materials.values()) mat.dispose();
    this._materials.clear();
  }
}
