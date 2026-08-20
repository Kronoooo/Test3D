import * as THREE from 'three';
import { createSceneWithFog, disposeObject3D } from '../../game/SceneSetup.js';
import { ThirdPersonCamera } from '../../game/ThirdPersonCamera.js';
import { ParticleSystem } from '../../game/Particles.js';
import { buildCityVisuals } from './City.js';
import { Hero } from './Hero.js';
import { MissionManager } from './MissionManager.js';
import { generateCityData, DEFAULT_CITY_SEED } from '../../../shared/cityGenerator.js';

const SPEED_TO_KMH = 12; // facteur cosmétique pour l'affichage HUD ("vitesse en km/h")
const BASE_FOV = 62;
const BOOST_FOV = 74;

// Mode "super-héros" : vol 3D rétro inspiré des jeux de héros volants N64, avec sa
// propre ville, son héros original, ses missions (anneaux puis secours). Même interface
// que AdventureMode/KartingMode (update/scene/dispose) — voir CLAUDE.md, "Architecture
// multi-mode". Réutilise SceneSetup/ThirdPersonCamera/Particles/InputManager/AudioManager.
export class SuperHeroMode {
  // `cityData` : données de ville déjà résolues (voir shared/cityGenerator.js et
  // src/net/CityClient.js) — locales ou reçues du serveur optionnel, main.js les résout
  // AVANT de construire le mode (voir startSuperHero()) pour que ce constructeur reste 100%
  // synchrone. Valeur par défaut fournie pour tout appelant qui ne passerait rien
  // explicitement (scripts de vérification, robustesse).
  constructor({ camera, canvas, input, audio, cityData = generateCityData(DEFAULT_CITY_SEED) }) {
    this.camera = camera;
    this.baseCameraFov = camera.fov;
    this.input = input;
    this.audio = audio;

    const { scene } = createSceneWithFog(0x6ec6ff, 60, 220, { ambientIntensity: 0.8, sunIntensity: 1.0 });
    this.scene = scene;

    this.city = buildCityVisuals(scene, cityData);
    this.hero = new Hero(scene, new THREE.Vector3(0, 6, this.city.cityHalf * 0.85));
    this.hero.yaw = Math.PI; // fait face au centre de la ville au décollage

    this.tpCamera = new ThirdPersonCamera(camera, canvas, {
      distance: 8,
      minDistance: 6,
      maxDistance: 16,
      pitch: 0.22,
      followLerp: 6,
      turnLerp: 4,
      targetOffset: new THREE.Vector3(0, 1, 0),
      initialYaw: this.hero.yaw,
    });

    this.particles = new ParticleSystem(scene);
    this.missions = new MissionManager(scene, this.city);

    this.phase = 'flying'; // flying -> failed -> complete
    this.onFailed = null;
    this.onComplete = null;
    this._trailTimer = 0;
    this._lastRingsPassed = 0;

    this.audio.startMusic('superhero');
  }

  update(dt) {
    if (this.phase !== 'flying') return;

    // --- Contrôles (abstraction d'actions commune, jamais de touche en dur) ---
    // Le joystick tactile (voir MobileControls.js, axes libres en super-héros) prend le pas
    // sur le clavier/la manette quand il est réellement poussé, pour un vol réellement
    // analogique au doigt plutôt qu'une simulation de touches — même raisonnement que
    // KartingMode.js, voir CLAUDE.md "Support mobile / tactile".
    const touchThrottleY = this.input.touchAxisY;
    const throttle =
      Math.abs(touchThrottleY) > 0.02
        ? touchThrottleY
        : (this.input.isDown('moveForward') ? 1 : 0) - (this.input.isDown('moveBackward') ? 1 : 0);
    // moveLeft - moveRight (pas l'inverse) : même correctif que KartingMode.js/Player.js
    // (voir CLAUDE.md, "Pièges connus") — la convention de cap du projet fait que braquer
    // à droite correspond à une diminution du yaw (Hero.update() fait
    // `this.yaw += steerInput * ...`), donc `moveRight` doit apporter -1.
    const touchSteerX = this.input.touchAxisX;
    const steer =
      Math.abs(touchSteerX) > 0.02
        ? -touchSteerX
        : (this.input.isDown('moveLeft') ? 1 : 0) - (this.input.isDown('moveRight') ? 1 : 0);
    const vertical = (this.input.isDown('jump') ? 1 : 0) - (this.input.isDown('descend') ? 1 : 0);
    const boosting = this.input.isDown('run');
    this.hero.setControls(throttle, steer, vertical, boosting);

    this.hero.update(dt, this.city.buildings);

    // --- Effets de vitesse : traînée de particules + son de vent en boost ---
    this._trailTimer -= dt;
    const speedRatio = Math.abs(this.hero.speed) / 26;
    if (this._trailTimer <= 0 && speedRatio > 0.5) {
      this._trailTimer = 0.03;
      const behind = new THREE.Vector3(Math.sin(this.hero.yaw + Math.PI), 0, Math.cos(this.hero.yaw + Math.PI));
      const pos = this.hero.position.clone().addScaledVector(behind, 0.5);
      this.particles.burst(pos, boosting ? 0xffd400 : 0xbfe9ff, boosting ? 3 : 1, { speed: 1.5 });
    }

    this.particles.update(dt);
    this.missions.update(dt, this.hero.position);

    if (this.missions.failed && this.phase === 'flying') {
      this.phase = 'failed';
      if (this.onFailed) this.onFailed(this.missions.phase);
    } else if (this.missions.phase === 'complete' && this.phase === 'flying') {
      this.phase = 'complete';
      this.audio.stopMusic();
      this.audio.victory();
      if (this.onComplete) this.onComplete();
    }

    // Feedback sonore/particules au passage d'un anneau
    const passedNow = this.missions.nextRingIndex ?? 0;
    if (passedNow > this._lastRingsPassed) {
      this.audio.checkpoint();
      this.particles.burst(this.hero.position.clone(), 0x4dd2ff, 16, { speed: 5 });
    }
    this._lastRingsPassed = passedNow;

    this._updateCamera(dt, speedRatio, boosting);
  }

  _updateCamera(dt, speedRatio, boosting) {
    // La caméra s'éloigne légèrement et le FOV augmente avec la vitesse -> sensation de
    // vitesse sans dépendre d'un shader/post-processing custom.
    this.tpCamera.distance = THREE.MathUtils.lerp(8, 12, speedRatio);
    const targetFov = boosting ? BOOST_FOV : THREE.MathUtils.lerp(BASE_FOV, BASE_FOV + 5, speedRatio);
    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 4));
    this.camera.updateProjectionMatrix();

    this.tpCamera.update(dt, this.hero.position, this.hero.yaw, [this.city.group]);
  }

  getHudState() {
    const s = this.missions.getHudState();
    return {
      ...s,
      speedKmh: Math.round(Math.abs(this.hero.speed) * SPEED_TO_KMH),
      altitude: Math.round(this.hero.position.y),
      boosting: this.hero.boosting,
    };
  }

  dispose() {
    this.audio.stopMusic();
    this.missions.dispose();
    this.particles.dispose();
    this.tpCamera.dispose();
    this.camera.fov = this.baseCameraFov;
    this.camera.updateProjectionMatrix();
    // Libère les géométries/matériaux/shadow maps de toute la scène (ville, héros,
    // anneaux, civil/base de secours...) avant de l'abandonner — voir SceneSetup.js.
    disposeObject3D(this.scene);
  }
}
