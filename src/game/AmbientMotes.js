import * as THREE from 'three';
import { isMobileDevice } from './DeviceManager.js';

// Lucioles/poussière en suspension pour le mode Aventure (jungle) — voir CLAUDE.md, "Mode
// Aventure (jungle)". Volontairement un système SÉPARÉ de `Particles.js` (`ParticleSystem`) :
// celui-ci est pensé pour des BURSTS (spawn/despawn avec durée de vie, voir son usage dans
// AdventureMode.js), alors qu'ici il faut un nombre FIXE d'instances qui dérivent en continu
// tant que le mode tourne — pas d'allocation/désallocation par frame, un seul InstancedMesh mis
// à jour en place. Placé en petits groupes autour de points fournis par l'appelant (comme
// `scatterGrass`/`scatterFerns`, voir Vegetation.js) plutôt qu'uniformément sur tout le niveau :
// un niveau de ~98 unités de long resterait sinon trop clairsemé avec un nombre raisonnable
// d'instances.
export class AmbientMotes {
  constructor(scene, positions, { perSpot = 6, radius = 2.4, color = 0xdfffb0, mobile = isMobileDevice() } = {}) {
    this.scene = scene;
    const effectivePerSpot = mobile ? Math.max(2, Math.round(perSpot * 0.5)) : perSpot;
    this.count = positions.length * effectivePerSpot;

    const geo = new THREE.SphereGeometry(0.035, 5, 4);
    const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 });
    this.mesh = new THREE.InstancedMesh(geo, material, Math.max(1, this.count));
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    scene.add(this.mesh);

    // État par instance (positions de base + phase/vitesse de dérive) — pas dans l'InstancedMesh
    // lui-même, recalculé en position à chaque frame dans update().
    this._motes = [];
    let i = 0;
    for (const p of positions) {
      for (let k = 0; k < effectivePerSpot; k++) {
        const angle = Math.random() * Math.PI * 2;
        const dist = Math.random() * radius;
        this._motes.push({
          baseX: p.x + Math.cos(angle) * dist,
          baseZ: p.z + Math.sin(angle) * dist,
          baseY: p.y + 0.4 + Math.random() * 1.6,
          phase: Math.random() * Math.PI * 2,
          driftSpeed: 0.4 + Math.random() * 0.5,
          bobSpeed: 0.6 + Math.random() * 0.6,
          driftRadius: 0.3 + Math.random() * 0.5,
        });
        i++;
      }
    }

    this._dummy = new THREE.Object3D();
    this._elapsed = 0;
    this.update(0); // pose la matrice initiale avant le premier rendu
  }

  update(dt) {
    this._elapsed += dt;
    const t = this._elapsed;
    for (let i = 0; i < this._motes.length; i++) {
      const m = this._motes[i];
      this._dummy.position.set(
        m.baseX + Math.cos(t * m.driftSpeed + m.phase) * m.driftRadius,
        m.baseY + Math.sin(t * m.bobSpeed + m.phase) * 0.35,
        m.baseZ + Math.sin(t * m.driftSpeed + m.phase * 1.3) * m.driftRadius
      );
      const pulse = 0.6 + Math.sin(t * 2.2 + m.phase * 2) * 0.4;
      this._dummy.scale.setScalar(Math.max(0.05, pulse));
      this._dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this._dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  // Retire son propre mesh de la scène (comme ParticleSystem/PowerUpSystem, voir CLAUDE.md
  // "Points importants Three.js") : une fois détaché ICI, le `disposeObject3D(this.scene)`
  // générique appelé ensuite par `AdventureMode.dispose()` ne le traversera plus — geometry/
  // material DOIVENT donc être disposées explicitement dans cette méthode, pas laissées au
  // passage générique.
  dispose() {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
