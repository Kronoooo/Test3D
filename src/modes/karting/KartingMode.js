import * as THREE from 'three';
import { createSceneWithFog, disposeObject3D } from '../../game/SceneSetup.js';
import { ThirdPersonCamera } from '../../game/ThirdPersonCamera.js';
import { buildCircuit } from './Circuit.js';
import { getTrack } from './TrackManager.js';
import { Kart, MAX_SPEED, KART_TIER_GLOW_COLOR } from './Kart.js';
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
    this._wasBraking = false;
    this._lastLapActive = false;
    this._shakeStrength = 0;

    // Une identité musicale par circuit (voir CLAUDE.md, "Identité musicale Karting") :
    // `trackDef.theme.decorSet` ('urban'/'mountain'/'night') EST directement la clé de thème
    // dans MusicEngine.js — déjà utilisé par CircuitDecor pour choisir le décor, réutilisé tel
    // quel ici plutôt que d'inventer une seconde table de correspondance. `transitionToMusic`
    // (fondu, pas un démarrage "à froid" en plein volume) plutôt que `startMusic` : la musique
    // monte pendant le décompte 3-2-1 et arrive à pleine intensité vers le "GO !" (voir CLAUDE.md
    // point 11) — fonctionne aussi bien en sortant de la musique de menu Karting (voir
    // openKartingMenu() dans main.js) qu'en sortant du silence (course suivante d'un
    // championnat) : fondu depuis un volume quasi nul n'a aucun effet audible.
    this.audio.transitionToMusic(theme.decorSet, { fadeOut: 0.3, fadeIn: 0.9 });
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
      // Palier de raccourci selon le profil (voir CLAUDE.md "IA ET RACCOURCIS", Racers.js
      // `shortcutTier` — "les adversaires les plus avancés doivent pouvoir utiliser les meilleurs
      // raccourcis", pas besoin que toute l'IA fasse tout) : steady=0 (jamais), balanced=1
      // (raccourcis simples), aggressive=2 (tout, y compris technique/risqué/boost).
      const shortcutTier = AI_PROFILES[rival.profile].shortcutTier ?? 0;
      const ai = new AIController(kart, this.circuit, skill, AI_PROFILES[rival.profile], shortcutTier);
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
    // Saut : action `attack` (voir CLAUDE.md, "Gameplay Karting" et KeyBindings.js — `jump`
    // reste le drift, convention existante préservée). État brut (pas consume()) : Kart.js gère
    // lui-même le front montant + le fait de ne pas re-déclencher tant qu'en l'air (voir
    // Kart.setControls/jump()), même patron que `driftHeld` juste au-dessus.
    const jumpPressed = this.input.isDown('attack');
    this.playerKart.setControls(throttle, steerInput, drift, jumpPressed);

    if (this.playerKart.drifting && !this._wasDrifting) this.audio.drift();
    this._wasDrifting = this.playerKart.drifting;

    // Crissement au freinage appuyé (voir CLAUDE.md, revue SFX Karting) : front montant
    // uniquement (comme `_wasDrifting` ci-dessus), pas à chaque frame de freinage maintenu —
    // seuil de vitesse pour ne pas déclencher un crissement à l'arrêt/en marche arrière.
    const brakingHard = this.playerKart.braking && Math.abs(this.playerKart.speed) > 6;
    if (brakingHard && !this._wasBraking) this.audio.brakeScreech();
    this._wasBraking = brakingHard;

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

    // --- Feedback saut / atterrissage / boost de drift / respawn anti-perte (joueur
    // uniquement — même choix que le flash de boost "objet" ci-dessus, voir CLAUDE.md point 4
    // "FEEDBACK DU DRIFT" : plus le palier est élevé, plus le nombre de particules/la vitesse
    // du burst augmentent). Les flags `justXxx` sont remis à faux par Kart.update() à chaque
    // frame (voir Kart.js) — jamais consommés deux fois.
    {
      const pk = this.playerKart;
      if (pk.justJumped) this.audio.jump();
      if (pk.justLanded) {
        this.audio.land();
        this.particles.burst(pk.position.clone().setY(pk.position.y + 0.1), 0xd9c9a3, 8, { speed: 2 });
      }
      if (pk.justRespawned) {
        this.audio.kartReset();
        this._shakeStrength = Math.max(this._shakeStrength, 0.3);
      }
      if (pk.justBoostedFromDrift > 0) {
        this.audio.boost();
        const tier = pk.justBoostedFromDrift;
        const back = new THREE.Vector3(-Math.sin(pk.yaw), 0, -Math.cos(pk.yaw));
        const burstPos = pk.position.clone().addScaledVector(back, 1.2).setY(pk.position.y + 0.4);
        this.particles.burst(burstPos, KART_TIER_GLOW_COLOR[tier], 8 + tier * 4, { speed: 4 + tier });
      }
    }

    // --- Tremplins / boost pads de circuit (voir Circuit.js trackDef.ramps/boostPads) : pour
    // TOUS les karts, comme les pads de power-up déjà existants (PowerUpSystem) — un tremplin
    // est un élément de circuit, pas une aide réservée au joueur ; l'IA en profite "gratuitement"
    // (voir CLAUDE.md, "Raccourcis" — l'IA ne cherche jamais les raccourcis elle-même, mais un
    // tremplin sur le tracé principal la fait sauter comme n'importe quel kart).
    for (const r of this.racers) {
      const kart = r.kart;
      for (const ramp of this.circuit.ramps || []) {
        const dx = kart.position.x - ramp.position.x, dz = kart.position.z - ramp.position.z;
        if (!kart.jumping && Math.abs(kart.speed) > 3 && dx * dx + dz * dz < ramp.radius * ramp.radius) {
          kart.rampLaunch();
          if (r.isPlayer) this.audio.jump();
        }
      }
      for (const pad of this.circuit.boostPads || []) {
        if (pad.cooldown > 0) continue;
        const dx = kart.position.x - pad.position.x, dz = kart.position.z - pad.position.z;
        if (dx * dx + dz * dz < pad.radius * pad.radius) {
          kart.padBoost();
          pad.cooldown = 1; // évite un re-déclenchement immédiat tant que le kart reste dessus
          if (r.isPlayer) {
            this.audio.boost();
            const back = new THREE.Vector3(-Math.sin(kart.yaw), 0, -Math.cos(kart.yaw));
            const burstPos = kart.position.clone().addScaledVector(back, 1).setY(kart.position.y + 0.4);
            this.particles.burst(burstPos, 0xffb84d, 12, { speed: 5 });
          }
        }
      }
    }
    for (const pad of this.circuit.boostPads || []) {
      if (pad.cooldown > 0) pad.cooldown = Math.max(0, pad.cooldown - dt);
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

    // Dernier tour (voir CLAUDE.md point 7) : une seule transition, jamais redéclenchée — la
    // musique s'intensifie EN PLACE (voir MusicEngine.setIntensity), pas de changement de
    // morceau. `!this.playerKart.finished` : ne se déclenche pas rétroactivement si `lap` est
    // déjà à TOTAL_LAPS au moment où la course se termine sur ce même frame.
    if (!this._lastLapActive && this.playerKart.lap === TOTAL_LAPS && !this.playerKart.finished) {
      this._lastLapActive = true;
      this.audio.setIntensity(2);
      this.audio.lastLap();
    }

    const speedRatio = Math.min(1, Math.abs(this.playerKart.speed) / MAX_SPEED);
    this.audio.updateEngine(speedRatio, { boosting: this.playerKart.boostTimer > 0, offTrack: this.playerKart.offTrack });

    if (this.raceManager.finished && this.phase !== 'finished') {
      this.phase = 'finished';
      // Fondu plutôt qu'une coupure nette (voir CLAUDE.md, "transition vers le jingle de
      // victoire") — la fanfare/le jingle démarre pendant que la musique de course s'efface.
      this.audio.fadeOutMusic(0.5);
      this.audio.stopEngine();
      const results = this._buildResults();
      const playerResult = results.find((r) => r.isPlayer);
      // Jingle Karting dédié UNIQUEMENT pour une victoire de course (1re place, voir CLAUDE.md
      // point 8) — sinon la fanfare générique `victory()` (déjà utilisée par les autres modes)
      // reste le feedback "course terminée", cohérent avec le fait que finir 4e n'est pas une
      // vraie victoire à célébrer au même niveau.
      if (playerResult && playerResult.position === 1) this.audio.playKartingVictoryJingle();
      else this.audio.victory();
      if (this.onFinish) this.onFinish(results);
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
    // Cible = position réellement RENDUE du kart (sol + airHeight, voir Kart.js "Saut"), pas
    // seulement `position` (le sol de référence) — sans ça la caméra resterait au niveau du sol
    // pendant qu'un saut/tremplin envoie le kart nettement au-dessus, et le cadrage se
    // désynchroniserait visiblement du mesh (voir CLAUDE.md, "CAMÉRA" : rester stable ET
    // cohérente avec ce qui est réellement affiché). `position` lui-même n'est jamais modifié
    // (toujours le sol, voir Kart.js) — un nouveau Vector3 à chaque frame, comme les autres
    // vecteurs déjà construits ailleurs dans cette méthode/ce fichier.
    this._camTarget = (this._camTarget || new THREE.Vector3()).set(
      this.playerKart.position.x,
      this.playerKart.position.y + this.playerKart.airHeight,
      this.playerKart.position.z
    );
    this.tpCamera.update(dt, this._camTarget, this.playerKart.yaw, occluders);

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
      // Détail tour par tour (voir CLAUDE.md point 19, "LAP 1/2/3 + TOTAL") : `kart.lapTimes`
      // existait déjà (RaceManager._completeLap le remplit), simplement jamais exposé jusqu'ici
      // au-delà du meilleur tour — copié (pas la référence) pour ne jamais risquer qu'un futur
      // accès à `results` mute l'état interne du kart.
      lapTimes: [...r.kart.lapTimes],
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
