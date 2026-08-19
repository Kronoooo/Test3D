import * as THREE from 'three';
import { createSceneWithFog, disposeObject3D } from '../../game/SceneSetup.js';
import { ThirdPersonCamera } from '../../game/ThirdPersonCamera.js';
import { buildCircuit } from './Circuit.js';
import { Kart } from './Kart.js';
import { AIController } from './AIController.js';
import { RaceManager, TOTAL_LAPS } from './RaceManager.js';
import { PowerUpSystem } from './PowerUps.js';

const COUNTDOWN_DURATION = 3;
const AI_COLORS = [0x4dd2ff, 0xffd400, 0x8c52ff];
const AI_NAMES = ['Rox', 'Mira', 'Doc'];

// Mode "karting" : encapsule tout ce qui lui est propre (circuit, karts, IA,
// power-ups, course) derrière une interface commune avec AdventureMode
// (start/update/dispose) pour que main.js puisse orchestrer les deux modes sans les
// connaître en détail. Réutilise InputManager, ThirdPersonCamera, AudioManager,
// SceneSetup — voir CLAUDE.md.
export class KartingMode {
  constructor({ camera, canvas, input, audio, keyBindings }) {
    this.camera = camera;
    this.input = input;
    this.audio = audio;
    this.keyBindings = keyBindings;

    const { scene } = createSceneWithFog(0x8fd6ff, 30, 90, { ambientIntensity: 0.75, sunIntensity: 1.0 });
    this.scene = scene;

    this.circuit = buildCircuit(scene);
    this.powerUps = new PowerUpSystem(scene, this.circuit, audio);

    // Les karts doivent exister AVANT la caméra (voir AdventureMode.js pour la même
    // remarque) pour lui passer `initialYaw` et éviter un cadrage de départ désaligné.
    this.racers = [];
    this._buildRacers();

    this.tpCamera = new ThirdPersonCamera(camera, canvas, {
      distance: 9,
      minDistance: 5,
      maxDistance: 14,
      pitch: 0.32,
      followLerp: 7,
      turnLerp: 5,
      targetOffset: new THREE.Vector3(0, 1.4, 0),
      initialYaw: this.playerKart.yaw,
    });

    this.raceManager = new RaceManager(this.circuit, this.racers);
    this.phase = 'countdown'; // countdown -> racing -> finished
    this.countdownTimer = COUNTDOWN_DURATION;
    this.onFinish = null;
    this._wasDrifting = false;

    this.audio.startMusic('karting');
  }

  _buildRacers() {
    const positions = this.circuit.startPositions;

    const playerKart = new Kart(this.scene, 0xff3b3b, positions[0], { isPlayer: true });
    this.playerKart = playerKart;
    this.racers.push({ kart: playerKart, isPlayer: true, name: 'Vous' });

    for (let i = 0; i < 3; i++) {
      const spawn = positions[i + 1] || positions[0];
      const kart = new Kart(this.scene, AI_COLORS[i], spawn, { isPlayer: false });
      const ai = new AIController(kart, this.circuit, 0.86 + Math.random() * 0.3);
      this.racers.push({ kart, isPlayer: false, name: AI_NAMES[i], ai });
    }
  }

  update(dt) {
    // Garde de fin de course : sans elle, karts/IA continuaient d'être simulés indéfiniment
    // derrière l'écran de résultats une fois la course terminée (les 3 autres modes ont
    // chacun ce même garde-fou en tête d'update(), voir AdventureMode/SuperHeroMode/FPSMode).
    if (this.phase === 'finished') return;
    if (this.phase === 'countdown') {
      const wasPositive = this.countdownTimer > 0;
      this.countdownTimer -= dt;
      if (this.countdownTimer <= 0) {
        this.phase = 'racing';
        for (const r of this.racers) r.kart.lapStartTime = 0;
        if (wasPositive) this.audio.raceStart();
      }
      // Karts immobiles pendant le décompte, caméra déjà en place
      for (const r of this.racers) r.kart.update(0, this.circuit);
      this._updateCamera(dt);
      return;
    }

    // --- Contrôle du joueur (abstraction d'actions, jamais de touche en dur) ---
    const throttle = (this.input.isDown('moveForward') ? 1 : 0) - (this.input.isDown('moveBackward') ? 1 : 0);
    // moveLeft - moveRight (pas l'inverse) : dans la convention de cap du projet
    // (forward(yaw) = (sin(yaw), 0, cos(yaw))), braquer à droite correspond à une
    // DIMINUTION du yaw (Kart.update() fait `this.yaw += steerInput * ...`), donc
    // `moveRight` doit apporter -1 à `steerInput`. Vérifié avec la vraie matrice caméra
    // Three.js — sans ce signe, Q/D sont inversés bien que le mapping clavier -> action
    // soit correct. Même correctif à la même conversion action -> angle dans Player.js/
    // SuperHeroMode.js — voir CLAUDE.md, "Pièges connus".
    const steerInput = (this.input.isDown('moveLeft') ? 1 : 0) - (this.input.isDown('moveRight') ? 1 : 0);
    const drift = this.input.isDown('jump');
    this.playerKart.setControls(throttle, steerInput, drift);

    if (this.playerKart.drifting && !this._wasDrifting) this.audio.drift();
    this._wasDrifting = this.playerKart.drifting;

    if (this.input.consume('usePower')) {
      const type = this.playerKart.heldPowerUp;
      if (this.powerUps.use(this.playerKart)) {
        if (type === 'boost') this.audio.boost();
        else this.audio.powerUp();
      }
    }

    // --- IA ---
    for (const r of this.racers) {
      if (r.ai) {
        r.ai.update(dt);
        if (r.ai.consumePendingPowerUpUse()) this.powerUps.use(r.kart);
      }
    }

    // --- Physique des karts ---
    for (const r of this.racers) r.kart.update(dt, this.circuit);

    if (this.playerKart.hitWall) this.audio.collision();

    this.powerUps.update(dt, this.racers);
    this.raceManager.update(dt);

    if (this.raceManager.finished && this.phase !== 'finished') {
      this.phase = 'finished';
      this.audio.stopMusic();
      this.audio.victory();
      if (this.onFinish) this.onFinish(this._buildResults());
    }

    this._updateCamera(dt);
  }

  _updateCamera(dt) {
    const occluders = [this.circuit.group];
    this.tpCamera.update(dt, this.playerKart.position, this.playerKart.yaw, occluders);
  }

  _buildResults() {
    return this.raceManager.results.map((r, i) => ({
      position: i + 1,
      name: r.name,
      isPlayer: r.isPlayer,
      bestLap: r.kart.bestLap,
      finishTime: r.kart.finishTime,
    }));
  }

  getHudState() {
    const player = this.playerKart;
    return {
      phase: this.phase,
      countdown: Math.ceil(Math.max(0, this.countdownTimer)),
      lap: Math.min(player.lap, TOTAL_LAPS),
      totalLaps: TOTAL_LAPS,
      raceTime: this.raceManager.raceTime,
      bestLap: player.bestLap,
      position: player.position_ || 1,
      totalRacers: this.racers.length,
      heldPowerUp: player.heldPowerUp,
      offTrack: player.offTrack,
    };
  }

  dispose() {
    this.audio.stopMusic();
    this.powerUps.dispose();
    this.tpCamera.dispose();
    // Libère les géométries/matériaux/shadow maps de toute la scène (circuit, karts,
    // décor, pads/projectiles restants...) avant de l'abandonner — voir SceneSetup.js.
    disposeObject3D(this.scene);
  }
}
