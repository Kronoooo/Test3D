import * as THREE from 'three';
import { disposeObject3D } from '../../game/SceneSetup.js';

// Deux missions arcade, jouées l'une après l'autre :
// 1. "Anneaux" : traverser une série d'anneaux dans l'ordre avant la fin du temps.
// 2. "Secours" : rejoindre un civil en détresse, le récupérer, puis revenir au point
//    de dépose (le toit de l'immeuble repère) avant la fin du temps.
// Logique volontairement simple (pas de scoring complexe) mais un vrai enchaînement de
// missions avec état/timer/HUD, pour éviter que le mode ne soit qu'un parcours d'anneaux.

const RING_RADIUS = 3.2;
const RING_PASS_RADIUS = 3.6; // tolérance de passage (un peu plus large que l'anneau visuel)
const RING_TIME_LIMIT = 75;
const RESCUE_TIME_LIMIT = 60;
const PICKUP_RADIUS = 4;
// Garantit une marge d'au moins CLEARANCE au-dessus du plus haut immeuble dans un rayon
// CHECK_RADIUS autour de chaque anneau (voir buildRingCourse). Promues en constantes de
// module (au lieu de locales à buildRingCourse) et exportées, avec maxBuildingHeightNear/
// buildRingCourse, pour que scripts/verify-city-generator.mjs puisse rejouer exactement ce
// correctif contre des données de ville venant du serveur — voir CLAUDE.md, "Pièges connus".
export const CLEARANCE = 6;
export const CHECK_RADIUS = 12;

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, emissive: color, emissiveIntensity: 0.35, ...opts });
}

// Hauteur du bâtiment le plus haut dans un rayon donné autour d'un point (utilisé pour
// garantir un couloir de vol dégagé au-dessus des immeubles, voir buildRingCourse).
export function maxBuildingHeightNear(buildings, x, z, radius) {
  let maxH = 0;
  for (const b of buildings) {
    const dx = x - b.x;
    const dz = z - b.z;
    if (dx * dx + dz * dz < radius * radius) maxH = Math.max(maxH, b.h);
  }
  return maxH;
}

// Construit un parcours d'anneaux qui serpente entre les immeubles à différentes
// hauteurs (montées, descentes, virages) plutôt qu'une ligne droite. Les hauteurs de
// base sont ajustées pour rester au-dessus des immeubles environnants : un ancien
// tracé plaçait un anneau en pleine zone dense de gratte-ciels, ce qui piégeait le
// joueur dans des collisions répétées avant même d'atteindre le premier anneau
// (confirmé par simulation headless — voir CLAUDE.md, "Pièges connus").
export function buildRingCourse(scene, city) {
  const half = city.cityHalf;
  const points = [
    [-half * 0.7, 8, -half * 0.7],
    [-half * 0.3, 14, -half * 0.3],
    [0, 22, -half * 0.1],
    [half * 0.3, 30, -half * 0.4],
    [half * 0.6, 18, 0],
    [half * 0.4, 10, half * 0.4],
    [0, 16, half * 0.6],
    [-half * 0.35, 24, half * 0.5],
    [-half * 0.6, 12, half * 0.15],
    [-half * 0.2, 6, -half * 0.2],
  ];
  // Garantit une marge d'au moins CLEARANCE au-dessus du plus haut immeuble dans un rayon
  // CHECK_RADIUS autour de chaque anneau, sans jamais descendre en dessous de la hauteur voulue.
  for (const p of points) {
    const nearby = maxBuildingHeightNear(city.buildings, p[0], p[2], CHECK_RADIUS);
    p[1] = Math.max(p[1], nearby + CLEARANCE);
  }

  const rings = points.map((p, i) => {
    const group = new THREE.Group();
    const torus = new THREE.Mesh(new THREE.TorusGeometry(RING_RADIUS, 0.28, 8, 16), mat(0x4dd2ff));
    group.add(torus);
    group.position.set(p[0], p[1], p[2]);
    // Oriente l'anneau approximativement vers le suivant pour que la trajectoire soit lisible
    const next = points[(i + 1) % points.length];
    group.lookAt(next[0], next[1], next[2]);
    scene.add(group);
    return { index: i, position: group.position.clone(), mesh: group, torus, passed: false };
  });
  return rings;
}

export class MissionManager {
  constructor(scene, city) {
    this.scene = scene;
    this.city = city;
    this.phase = 'rings'; // rings -> rescue -> complete
    this.rings = buildRingCourse(scene, city);
    this.nextRingIndex = 0;
    this.timer = RING_TIME_LIMIT;
    this.failed = false;
    this.rescue = null;
  }

  get missionLabel() {
    if (this.phase === 'rings') return 'Traversez les anneaux';
    if (this.phase === 'rescue') return this.rescue?.havingCivilian ? 'Ramenez le civil à la base' : 'Secourez le civil';
    return 'Missions terminées';
  }

  get objectiveCount() {
    if (this.phase === 'rings') return { current: this.nextRingIndex, total: this.rings.length };
    return null;
  }

  _startRescue() {
    this.phase = 'rescue';
    this.timer = RESCUE_TIME_LIMIT;

    // Civil à secourir : sur le toit d'un immeuble au hasard (pas le repère).
    const candidates = this.city.buildings.filter((b) => b.h < 25);
    const spot = candidates[Math.floor(Math.random() * candidates.length)] || this.city.buildings[0];
    const civilianGroup = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.6, 4, 8), mat(0xffffff, { emissive: 0xff2d55, emissiveIntensity: 0.5 }));
    civilianGroup.add(body);
    civilianGroup.position.set(spot.x, spot.h + 0.8, spot.z);
    this.scene.add(civilianGroup);

    // Base de dépose : le toit de l'immeuble repère (le plus haut)
    const base = this.city.buildings.reduce((a, b) => (b.h > a.h ? b : a), this.city.buildings[0]);
    const baseMarker = new THREE.Mesh(new THREE.ConeGeometry(1.2, 2, 4), mat(0x4dffb8));
    baseMarker.position.set(base.x, base.h + 1.5, base.z);
    this.scene.add(baseMarker);

    this.rescue = {
      civilianPosition: civilianGroup.position.clone(),
      civilianMesh: civilianGroup,
      basePosition: baseMarker.position.clone(),
      baseMesh: baseMarker,
      havingCivilian: false,
    };
  }

  update(dt, heroPosition) {
    if (this.phase === 'complete' || this.failed) return;

    this.timer -= dt;
    if (this.timer <= 0) {
      // Pas de callback ici : SuperHeroMode lit directement `this.failed`/`this.phase`
      // chaque frame (voir SuperHeroMode.update()), comme KartingMode lit `raceManager.finished`.
      this.failed = true;
      return;
    }

    if (this.phase === 'rings') {
      const ring = this.rings[this.nextRingIndex];
      if (!ring) {
        this._startRescue();
        return;
      }
      // Anneau courant mis en évidence (pulsation), les autres restent discrets
      ring.torus.material.emissiveIntensity = 0.6 + Math.sin(performance.now() / 150) * 0.3;

      const d = heroPosition.distanceTo(ring.position);
      if (d < RING_PASS_RADIUS) {
        ring.passed = true;
        ring.mesh.visible = false;
        this.nextRingIndex++;
        if (this.nextRingIndex >= this.rings.length) {
          this._startRescue();
        }
      }
    } else if (this.phase === 'rescue') {
      if (!this.rescue.havingCivilian) {
        this.rescue.civilianMesh.rotation.y += dt * 2;
        this.rescue.civilianMesh.position.y = this.rescue.civilianPosition.y + Math.sin(performance.now() / 300) * 0.2;
        if (heroPosition.distanceTo(this.rescue.civilianPosition) < PICKUP_RADIUS) {
          this.rescue.havingCivilian = true;
          this.rescue.civilianMesh.visible = false;
        }
      } else {
        if (heroPosition.distanceTo(this.rescue.basePosition) < PICKUP_RADIUS) {
          this.phase = 'complete';
        }
      }
    }
  }

  getHudState() {
    return {
      label: this.missionLabel,
      timer: Math.max(0, this.timer),
      objective: this.objectiveCount,
      phase: this.phase,
      failed: this.failed,
    };
  }

  dispose() {
    // Ces meshes sont retirés de la scène ci-dessous : le nettoyage global de fin de mode
    // (disposeObject3D, voir SuperHeroMode.dispose()) ne les traversera plus une fois
    // détachés, donc leurs géométries/matériaux doivent être libérés explicitement ici
    // (avec le même utilitaire, appliqué à chaque sous-arbre avant de le détacher).
    for (const r of this.rings) {
      disposeObject3D(r.mesh);
      this.scene.remove(r.mesh);
    }
    if (this.rescue) {
      disposeObject3D(this.rescue.civilianMesh);
      disposeObject3D(this.rescue.baseMesh);
      this.scene.remove(this.rescue.civilianMesh);
      this.scene.remove(this.rescue.baseMesh);
    }
  }
}
