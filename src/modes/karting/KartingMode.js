import * as THREE from 'three';
import { createSceneWithFog, disposeObject3D } from '../../game/SceneSetup.js';
import { ThirdPersonCamera } from '../../game/ThirdPersonCamera.js';
import { buildCircuit } from './Circuit.js';
import { getTrack } from './TrackManager.js';
import { Kart, MAX_SPEED } from './Kart.js';
import { AIController } from './AIController.js';
import { RaceManager, TOTAL_LAPS } from './RaceManager.js';
import { PowerUpSystem } from './PowerUps.js';
import { TireTrailSystem } from './TireTrail.js';
import { AI_ROSTER, AI_PROFILES, PLAYER_NAME } from './Racers.js';
import { ParticleSystem } from '../../game/Particles.js';

const DUST_INTERVAL = 0.12; // secondes entre deux bursts de poussière hors piste

const COUNTDOWN_DURATION = 3;
const SPEED_TO_KMH = 10; // facteur cosmétique pour l'affichage HUD (voir SuperHeroMode.js, même patron)

// Mode "karting" : encapsule tout ce qui lui est propre (circuit, karts, IA, power-ups, course)
// derrière une interface commune avec les 3 autres modes (start/update/dispose) pour que
// main.js puisse orchestrer sans les connaître en détail. Réutilise InputManager,
// ThirdPersonCamera, AudioManager, SceneSetup — voir CLAUDE.md.
//
// `trackId` sélectionne le circuit (voir TrackManager.js). `raceContext` (facultatif,
// `{ raceNumber, totalRaces }`) n'est utilisé que pour l'affichage HUD ("COURSE 2/3") — le
// mode ne connaît PAS le classement du championnat : celui-ci est possédé par main.js
// (ChampionshipManager.js), qui recrée une instance fraîche de KartingMode à chaque course
// (voir "Architecture multi-mode" dans CLAUDE.md, une instance de mode ne survit jamais à
// plusieurs courses).
export class KartingMode {
  constructor({ camera, canvas, input, audio, keyBindings, trackId = 'track1', raceContext = null }) {
    this.camera = camera;
    this.input = input;
    this.audio = audio;
    this.keyBindings = keyBindings;
    this.raceContext = raceContext;

    const trackDef = getTrack(trackId);
    this.trackDef = trackDef;
    this.trackName = trackDef.name;

    const theme = trackDef.theme;
    const { scene } = createSceneWithFog(theme.sky, theme.fogNear, theme.fogFar, {
      ambientIntensity: theme.ambientIntensity,
      sunIntensity: theme.sunIntensity,
    });
    this.scene = scene;

    this.circuit = buildCircuit(scene, trackDef);
    this.powerUps = new PowerUpSystem(scene, this.circuit, audio);
    this.tireTrails = new TireTrailSystem(scene);
    this.particles = new ParticleSystem(scene); // poussière hors-piste, étincelles de choc, flash de boost
    this._dustTimer = 0;

    // Les karts doivent exister AVANT la caméra (voir AdventureMode.js pour la même remarque)
    // pour lui passer `initialYaw` et éviter un cadrage de départ désaligné.
    this.racers = [];
    this._buildRacers();

    this.baseCameraFov = camera.fov; // restauré dans dispose() (voir SuperHeroMode.js, même piège)
    this.tpCamera = new ThirdPersonCamera(camera, canvas, {
      distance: 9,
      minDistance: 5,
      maxDistance: 15,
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
    this._shakeStrength = 0;

    this.audio.startMusic('karting');
    this.audio.startEngine();
  }

  _buildRacers() {
    const positions = this.circuit.startPositions;

    // `number: 1` (pastille de flanc, voir Kart.js/RetroTextures.js) — le joueur n'a pas de
    // `variant` (garde la silhouette "équilibrée" par défaut, il n'a pas de profil IA).
    const playerKart = new Kart(this.scene, 0xff3b3b, positions[0], { isPlayer: true, number: 1 });
    this.playerKart = playerKart;
    this.racers.push({ kart: playerKart, isPlayer: true, name: PLAYER_NAME });

    // Roster fixe (voir Racers.js) : même 7 rivaux, même ordre, sur les 3 circuits — leur
    // identité reste cohérente d'une course à l'autre au sein d'un championnat. Une petite
    // variance individuelle (`skill`) s'ajoute par-dessus le profil de personnalité pour que
    // deux IA du même profil ne soient jamais parfaitement identiques. `variant`/`number` (voir
    // Kart.js) réutilisent directement `rival.profile` et l'ordre du roster plutôt que
    // d'inventer un système de personnalisation visuelle séparé.
    AI_ROSTER.forEach((rival, i) => {
      const spawn = positions[i + 1] || positions[0];
      const kart = new Kart(this.scene, rival.color, spawn, { isPlayer: false, variant: rival.profile, number: i + 2 });
      const skill = 0.94 + Math.random() * 0.16;
      const ai = new AIController(kart, this.circuit, skill, AI_PROFILES[rival.profile]);
      this.racers.push({ kart, isPlayer: false, name: rival.name, ai });
    });
  }

  update(dt) {
    // Garde de fin de course (voir AdventureMode/SuperHeroMode/FPSMode, même garde-fou).
    if (this.phase === 'finished') return;
    if (this.phase === 'countdown') {
      const wasPositive = this.countdownTimer > 0;
      this.countdownTimer -= dt;
      if (this.countdownTimer <= 0) {
        this.phase = 'racing';
        for (const r of this.racers) r.kart.lapStartTime = 0;
        if (wasPositive) this.audio.raceStart();
      }
      for (const r of this.racers) r.kart.update(0, this.circuit);
      this._updateCamera(dt);
      this.audio.updateEngine(0);
      return;
    }

    // --- Contrôle du joueur (abstraction d'actions, jamais de touche en dur) ---
    const throttle = (this.input.isDown('moveForward') ? 1 : 0) - (this.input.isDown('moveBackward') ? 1 : 0);
    // moveLeft - moveRight (pas l'inverse) — voir CLAUDE.md, "Pièges connus" (convention de cap
    // du projet : braquer à droite = diminution du yaw). Même correctif que Player.js/
    // SuperHeroMode.js. Le joystick tactile (axe X, verrouillé à l'horizontale en karting —
    // voir MobileControls.js) prend le pas sur le clavier/la manette (purement digitaux)
    // quand il est réellement poussé : Kart.js accepte déjà un `steerInput` analogique (taux
    // de braquage proportionnel, voir CLAUDE.md "Système de course (karting)"), donc un
    // doigt donne un virage progressif — pas juste une touche simulée (demande explicite,
    // voir CLAUDE.md "Support mobile / tactile").
    const touchSteerX = this.input.touchAxisX;
    const steerInput =
      Math.abs(touchSteerX) > 0.02
        ? -touchSteerX
        : (this.input.isDown('moveLeft') ? 1 : 0) - (this.input.isDown('moveRight') ? 1 : 0);
    const drift = this.input.isDown('jump');
    this.playerKart.setControls(throttle, steerInput, drift);

    if (this.playerKart.drifting && !this._wasDrifting) this.audio.drift();
    this._wasDrifting = this.playerKart.drifting;

    if (this.input.consume('usePower')) {
      const type = this.playerKart.heldPowerUp;
      if (this.powerUps.use(this.playerKart)) {
        if (type === 'boost') {
          this.audio.boost();
          // Flash de particules derrière le kart, en plus de la PointLight qui pulse déjà sur
          // le châssis (voir Kart.js `boostGlow`) — un peu de "punch" supplémentaire au
          // déclenchement, pas un nouveau système d'effet séparé (voir Particles.js).
          const back = new THREE.Vector3(-Math.sin(this.playerKart.yaw), 0, -Math.cos(this.playerKart.yaw));
          const burstPos = this.playerKart.position.clone().addScaledVector(back, 1.2).setY(this.playerKart.position.y + 0.4);
          this.particles.burst(burstPos, 0x4dd2ff, 14, { speed: 6 });
        } else this.audio.powerUp();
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

    if (this.playerKart.hitWall) {
      this.audio.collision();
      this._shakeStrength = Math.max(this._shakeStrength, 0.4);
    }

    // --- Traces de pneus (tout kart en drift) + étincelles de choc + poussière hors-piste ---
    // (tout kart, pas seulement le joueur — un rival qui percute une barrière ou coupe dans
    // l'herbe doit se voir depuis la caméra du joueur, pas juste s'entendre pour le joueur).
    for (const r of this.racers) {
      if (r.kart.drifting) this.tireTrails.emit(r.kart, dt);
      if (r.kart.hitWall) {
        this.particles.burst(r.kart.position.clone().setY(r.kart.position.y + 0.4), 0xffcf5c, 8, { speed: 5 });
      }
    }
    this.tireTrails.update(dt);

    this._dustTimer -= dt;
    if (this.playerKart.offTrack && Math.abs(this.playerKart.speed) > 3 && this._dustTimer <= 0) {
      this._dustTimer = DUST_INTERVAL;
      const back = new THREE.Vector3(-Math.sin(this.playerKart.yaw), 0, -Math.cos(this.playerKart.yaw));
      const dustPos = this.playerKart.position.clone().addScaledVector(back, 0.9).setY(this.playerKart.position.y + 0.1);
      this.particles.burst(dustPos, 0xcbb98a, 3, { speed: 1.5 });
    }
    this.particles.update(dt);

    this.powerUps.update(dt, this.racers);
    this.raceManager.update(dt);

    const speedRatio = Math.min(1, Math.abs(this.playerKart.speed) / MAX_SPEED);
    this.audio.updateEngine(speedRatio);

    if (this.raceManager.finished && this.phase !== 'finished') {
      this.phase = 'finished';
      this.audio.stopMusic();
      this.audio.stopEngine();
      this.audio.victory();
      if (this.onFinish) this.onFinish(this._buildResults());
    }

    this._updateCamera(dt);
  }

  _updateCamera(dt) {
    const speedRatio = Math.min(1, Math.abs(this.playerKart.speed) / MAX_SPEED);

    // Sensation de vitesse : la caméra recule et le FOV s'élargit légèrement avec la vitesse
    // (même patron que SuperHeroMode._updateCamera — voir CLAUDE.md, "Vol et missions", et
    // section Karting/Vitesse). Reste dans le style PS1 : pas de post-processing, juste
    // distance/FOV + un léger tremblement lors des chocs, restauré dans dispose().
    const targetDistance = THREE.MathUtils.lerp(9, 12.5, speedRatio);
    this.tpCamera.distance = THREE.MathUtils.lerp(this.tpCamera.distance, targetDistance, Math.min(1, dt * 3));
    const targetFov = THREE.MathUtils.lerp(this.baseCameraFov, this.baseCameraFov + 9, speedRatio);
    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 4));
    this.camera.updateProjectionMatrix();

    const occluders = [this.circuit.group];
    this.tpCamera.update(dt, this.playerKart.position, this.playerKart.yaw, occluders);

    if (this._shakeStrength > 0) {
      this._shakeStrength = Math.max(0, this._shakeStrength - dt * 1.8);
      const s = this._shakeStrength;
      this.camera.position.x += (Math.random() - 0.5) * s * 0.5;
      this.camera.position.y += (Math.random() - 0.5) * s * 0.3;
    }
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
      speedRatio: Math.min(1, Math.abs(player.speed) / MAX_SPEED),
      speedKmh: Math.round(Math.abs(player.speed) * SPEED_TO_KMH),
      raceContext: this.raceContext,
      trackName: this.trackName,
    };
  }

  dispose() {
    this.audio.stopMusic();
    this.audio.stopEngine();
    this.powerUps.dispose();
    this.tireTrails.dispose();
    this.particles.dispose();
    this.tpCamera.dispose();
    this.camera.fov = this.baseCameraFov;
    this.camera.updateProjectionMatrix();
    // Libère les géométries/matériaux/shadow maps de toute la scène (circuit, karts, décor,
    // pads/projectiles restants...) avant de l'abandonner — voir SceneSetup.js.
    disposeObject3D(this.scene);
  }
}
