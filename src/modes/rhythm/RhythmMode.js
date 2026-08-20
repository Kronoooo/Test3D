import * as THREE from 'three';
import { createSceneWithFog, disposeObject3D } from '../../game/SceneSetup.js';
import { ParticleSystem } from '../../game/Particles.js';
import { RhythmClock } from './RhythmClock.js';
import { RhythmInput } from './RhythmInput.js';
import { RhythmEngine } from './RhythmEngine.js';
import { ScoreManager } from './ScoreManager.js';
import { NoteManager, laneX } from './NoteManager.js';
import { loadSongChart, getSong, LANE_COUNT } from './SongManager.js';
import { RhythmCalibration } from './RhythmSettings.js';

const DEFAULT_FOV = 62;
const COUNTDOWN_SECONDS = 3;
const JUDGMENT_FLASH_DURATION = 0.35;
const LANE_COLORS = [0xff3d7a, 0x33e0ff, 0xffe23d, 0x8f5bff];

// Orchestration du mode Rythme (scène, horloge audio, jugement, HUD) — voir CLAUDE.md, section
// "Mode Rythme" pour l'architecture complète (RhythmClock/RhythmEngine/RhythmInput/
// NoteManager). Interface standard de mode (voir CLAUDE.md "Architecture multi-mode") :
// construit prêt à jouer une fois `ready` vrai, `update(dt)`, `scene`, `dispose()`.
//
// Contrairement aux 3 modes à ThirdPersonCamera et au FPS (FirstPersonCamera), la caméra du
// mode Rythme n'est jamais pilotée par le joueur (pas de déplacement, pas de regard) : c'est
// une petite animation scriptée (voir _updateCamera) qui repositionne directement la caméra
// Three.js PARTAGÉE (créée une seule fois par createRenderer(), voir SceneSetup.js) — aucune
// classe caméra dédiée n'est nécessaire ici.
export class RhythmMode {
  constructor({ camera, canvas, input, audio, keyBindings, songId, difficulty }) {
    this.camera = camera;
    this.input = input;
    this.audio = audio;
    this.keyBindings = keyBindings;
    this.songId = songId;
    this.difficulty = difficulty;
    this.song = getSong(songId);

    this.onComplete = null;
    this.onGameOver = null;

    this.ready = false;
    this._phase = 'loading'; // 'loading' -> 'countdown' -> 'playing' -> 'complete' | 'gameover'
    this._countdown = COUNTDOWN_SECONDS;
    this._judgmentFlash = 0; // secondes restantes d'affichage du dernier jugement (voir getHudState)
    this._lastJudgmentSeen = null; // référence du dernier RhythmEngine.lastJudgment déjà traité (évite de re-déclencher le feedback plusieurs frames de suite)

    const { scene } = createSceneWithFog(0x0a0620, 16, 52, { ambientIntensity: 0.5, sunIntensity: 0.4 });
    this.scene = scene;
    this._buildEnvironment();

    this.calibration = new RhythmCalibration();
    this.clock = new RhythmClock(audio);
    this.rhythmInput = new RhythmInput(keyBindings, this.clock, this.calibration);
    this.score = new ScoreManager();
    this.engine = null; // construit une fois le chart chargé, voir _init()
    this.notes3d = null;
    this.particles = new ParticleSystem(this.scene);

    this._init();
  }

  async _init() {
    const chart = await loadSongChart(this.songId, this.difficulty);
    await this.clock.load(this.song, this.calibration.audioOffsetSeconds);
    this.engine = new RhythmEngine(chart, this.clock, this.rhythmInput, this.score);
    this.notes3d = new NoteManager(this.scene, this.engine.notes, LANE_COUNT);
    this.ready = true;
    this._phase = 'countdown';
  }

  // Décor "tunnel néon" : aplats de couleur + emissive (pas de texture, voir CLAUDE.md
  // "Conventions de code" — la direction "néons" vient de l'émissif, pas d'un asset), piste
  // sombre + rails de lane + ligne de jugement lumineuse + une arche/silhouette
  // d'arrière-plan qui recule dans le brouillard. Geometry simple, faible nombre de
  // triangles (voir CLAUDE.md, "Performance").
  _buildEnvironment() {
    const floorGeo = new THREE.PlaneGeometry(LANE_COUNT * 1.7 + 2, 60);
    const floorMat = new THREE.MeshLambertMaterial({ color: 0x120a2e, flatShading: true });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, -18);
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Rails lumineux délimitant chaque lane (une barre fine par séparation, y compris les
    // deux bords extérieurs).
    const railGeo = new THREE.BoxGeometry(0.08, 0.05, 60);
    for (let i = 0; i <= LANE_COUNT; i++) {
      const x = laneX(LANE_COUNT, 0) - 0.85 + i * 1.7;
      const color = LANE_COLORS[i % LANE_COLORS.length];
      const mat = new THREE.MeshBasicMaterial({ color });
      const rail = new THREE.Mesh(railGeo, mat);
      rail.position.set(x, 0.03, -18);
      this.scene.add(rail);
    }

    // Ligne de jugement : la barre que les notes atteignent (Z=0) — sa luminosité pulse au
    // rythme (voir _updateEnvironmentPulse), signal visuel supplémentaire en plus du HUD.
    const lineGeo = new THREE.BoxGeometry(LANE_COUNT * 1.7 + 0.4, 0.12, 0.35);
    this._judgmentLineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.judgmentLine = new THREE.Mesh(lineGeo, this._judgmentLineMat);
    this.judgmentLine.position.set(0, 0.1, 0);
    this.scene.add(this.judgmentLine);

    // Silhouette d'arche néon en arrière-plan, plusieurs anneaux qui reculent dans le
    // brouillard — donne de la profondeur sans complexifier la lisibilité des lanes (reste
    // hors de la trajectoire des notes, voir CLAUDE.md "Vue et tir" pour la même priorité
    // "lisibilité avant spectacle").
    const archGeo = new THREE.TorusGeometry(6.5, 0.12, 6, 16, Math.PI);
    for (let i = 0; i < 5; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xff2d7a : 0x33e0ff, transparent: true, opacity: 0.55 });
      const arch = new THREE.Mesh(archGeo, mat);
      arch.rotation.z = Math.PI;
      arch.position.set(0, 0.2, -14 - i * 8);
      this.scene.add(arch);
    }

    this._pointLight = new THREE.PointLight(0xff3d7a, 1.4, 14);
    this._pointLight.position.set(0, 3, 1);
    this.scene.add(this._pointLight);
  }

  update(dt) {
    if (this._phase === 'loading') return;

    if (this._phase === 'countdown') {
      this._countdown -= dt;
      this._updateCamera(dt, 0);
      if (this._countdown <= 0) {
        this._phase = 'playing';
        this.clock.start();
      }
      return;
    }

    if (this._phase !== 'playing') return; // 'complete'/'gameover' : figé, voir CLAUDE.md "Pièges connus" (piège boss FPS, même famille)

    this.engine.update();
    const songTime = this.clock.getSongTime();
    this.notes3d.update(this.engine.notes, songTime);
    this._updateJudgmentFeedback(dt);
    this._updateCamera(dt, songTime);
    this.particles.update(dt);

    if (this.engine.failed) {
      this._phase = 'gameover';
      this.clock.stop();
      this.onGameOver?.(this._resultPayload());
    } else if (this.engine.finished) {
      this._phase = 'complete';
      this.clock.stop();
      this.onComplete?.(this._resultPayload());
    }
  }

  _updateJudgmentFeedback(dt) {
    this._judgmentFlash = Math.max(0, this._judgmentFlash - dt);
    const last = this.engine.lastJudgment;
    if (last && last !== this._lastJudgmentSeen) {
      this._lastJudgmentSeen = last;
      this._judgmentFlash = JUDGMENT_FLASH_DURATION;
      const color = LANE_COLORS[last.lane % LANE_COLORS.length];
      const count = last.judgment === 'perfect' ? 14 : last.judgment === 'great' ? 9 : last.judgment === 'good' ? 5 : 6;
      const burstColor = last.judgment === 'miss' ? 0x555566 : color;
      this.particles.burst(new THREE.Vector3(laneX(LANE_COUNT, last.lane), 0.4, 0), burstColor, count, { speed: 3.5 });
      if (last.judgment !== 'miss') this.audio.collect();
    }
  }

  // Caméra scriptée : légère plongée fixe sur la piste + un discret balancement au rythme du
  // morceau — jamais assez pour gêner la lecture des notes (voir CLAUDE.md, "Vue et tir",
  // même contrainte que le FOV dynamique du karting/super-héros, mais bornée beaucoup plus
  // serré ici puisque la lisibilité des notes est LA priorité du mode).
  _updateCamera(dt, songTime) {
    const beatDuration = 60 / this.song.bpm;
    const beatPhase = songTime > 0 ? (songTime / beatDuration) % 1 : 0;
    const pulse = Math.pow(1 - beatPhase, 3); // décroissance rapide après chaque temps
    this.camera.position.set(0, 5.4 + pulse * 0.12, 8.2 - pulse * 0.2);
    this.camera.lookAt(0, 0.6, -3);
    const targetFov = DEFAULT_FOV - pulse * 1.5;
    if (Math.abs(this.camera.fov - targetFov) > 0.01) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }
    if (this._pointLight) this._pointLight.intensity = 1.1 + pulse * 1.2;
    if (this._judgmentLineMat) this._judgmentLineMat.color.setScalar(0.7 + pulse * 0.3);
  }

  _resultPayload() {
    return {
      score: this.score.score,
      accuracy: this.score.accuracy,
      maxCombo: this.score.maxCombo,
      counts: { ...this.score.counts },
      rank: this.score.rank(),
      time: this.clock.duration,
      songId: this.songId,
      difficulty: this.difficulty,
    };
  }

  // Etat consommé par RhythmHUD.js (voir ui/RhythmHUD.js) — DOM pur, aucune dépendance
  // Three.js côté HUD (même séparation que HUD.js/KartingHUD.js/etc.).
  getHudState() {
    const judgment = this._judgmentFlash > 0 ? this.engine?.lastJudgment?.judgment ?? null : null;
    return {
      ready: this.ready,
      countdown: this._phase === 'countdown' ? Math.max(0, Math.ceil(this._countdown)) : 0,
      score: this.score.score,
      combo: this.score.combo,
      accuracy: this.score.accuracy,
      life: this.engine ? this.engine.life : 100,
      progress: this.ready && this.clock.duration > 0 ? Math.min(1, Math.max(0, this.clock.getSongTime() / this.clock.duration)) : 0,
      judgment,
      songTitle: this.song.title,
      difficulty: this.difficulty,
    };
  }

  dispose() {
    this.clock.stop();
    this.rhythmInput.dispose();
    this.particles.dispose();
    if (this.camera.fov !== DEFAULT_FOV) {
      this.camera.fov = DEFAULT_FOV;
      this.camera.updateProjectionMatrix();
    }
    disposeObject3D(this.scene);
  }
}
