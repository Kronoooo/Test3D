import * as THREE from 'three';

// Représentation 3D des notes : une THREE.InstancedMesh par lane (voir CLAUDE.md,
// "Conventions de code" — éléments répétés en grand nombre = InstancedMesh, pas un mesh par
// instance), un slot d'instance par note du chart, jamais recréé — seule la matrice de
// l'instance change chaque frame (position selon `note.time - songTime`, ou cachée hors-champ
// une fois jugée). Les notes filent depuis le fond de la piste (Z négatif) vers la ligne de
// jugement (Z=0), pas une chute verticale en 2D — cohérent avec une scène 3D plutôt qu'un HUD
// plat (voir CLAUDE.md, "Vue et tir" pour la même logique de choix caméra/lisibilité).
const LANE_COLORS = [0xff3d7a, 0x33e0ff, 0xffe23d, 0x8f5bff];
export const SCROLL_SPEED = 9; // unités/seconde
const SPAWN_LEAD = 2.6; // secondes avant l'impact où une note devient visible
const DESPAWN_LAG = 0.3; // secondes après l'impact où on la cache si elle n'a pas été jugée à temps (garde-fou)

export function laneX(laneCount, lane) {
  const spacing = 1.7;
  const start = -((laneCount - 1) * spacing) / 2;
  return start + lane * spacing;
}

export class NoteManager {
  constructor(scene, notes, laneCount = 4) {
    this.laneCount = laneCount;
    this.meshes = [];
    this._dummy = new THREE.Object3D();

    for (let lane = 0; lane < laneCount; lane++) {
      const count = Math.max(1, notes.filter((n) => n.lane === lane).length);
      const geometry = new THREE.BoxGeometry(1.2, 0.34, 1.2);
      const color = LANE_COLORS[lane % LANE_COLORS.length];
      const material = new THREE.MeshLambertMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.45,
        flatShading: true,
      });
      const mesh = new THREE.InstancedMesh(geometry, material, count);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false; // les instances bougent hors du volume englobant initial (0,0,0)
      scene.add(mesh);
      this.meshes.push(mesh);
    }

    // Un slot d'instance fixe par note, attribué une fois pour toute sa durée de vie.
    const cursors = new Array(laneCount).fill(0);
    this._instanceOf = notes.map((n) => cursors[n.lane]++);
    this._x = Array.from({ length: laneCount }, (_, lane) => laneX(laneCount, lane));
  }

  update(notes, songTime) {
    for (let i = 0; i < notes.length; i++) {
      const note = notes[i];
      const mesh = this.meshes[note.lane];
      const instanceId = this._instanceOf[i];
      const dt = note.time - songTime;
      if (note.judged || dt > SPAWN_LEAD || dt < -DESPAWN_LAG) {
        this._dummy.position.set(0, -50, 0); // hors-champ plutôt qu'une échelle nulle : plus
        // simple à raisonner (pas de risque de matrice dégénérée), coût de rendu identique
        // (InstancedMesh n'anime jamais que des matrices, jamais de vertex en plus/en moins).
        this._dummy.scale.set(1, 1, 1);
      } else {
        this._dummy.position.set(this._x[note.lane], 0.4, -dt * SCROLL_SPEED);
        this._dummy.scale.set(1, 1, 1);
      }
      this._dummy.updateMatrix();
      mesh.setMatrixAt(instanceId, this._dummy.matrix);
    }
    for (const mesh of this.meshes) mesh.instanceMatrix.needsUpdate = true;
  }

  // Rien à disposer explicitement ici : les InstancedMesh sont ajoutées à `scene` et donc
  // couvertes par disposeObject3D(this.scene) dans RhythmMode.dispose() (voir CLAUDE.md,
  // "Points importants Three.js") — contrairement à ParticleSystem/PowerUpSystem, cette
  // classe ne retire jamais elle-même ses meshes de la scène en cours de partie.
  dispose() {}
}
