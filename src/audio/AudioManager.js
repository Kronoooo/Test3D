import { MusicEngine } from './MusicEngine.js';

const STORAGE_KEY = 'retro-adventure-audio-v1';

// Sons + musique générés procéduralement via WebAudio (aucun asset externe requis, voir
// ASSETS.md). Deux bus de volume séparés (musique / effets), persistés en localStorage,
// réglables depuis OPTIONS → AUDIO (voir ui/AudioMenu.js). La musique est un moteur
// "house piano" qui tourne en direct (MusicEngine) — pas un fichier bouclé.
export class AudioManager {
  constructor() {
    this.ctx = null;
    this.musicGainNode = null;
    this.sfxGainNode = null;
    this.music = null;
    this.musicVolume = 0.7;
    this.sfxVolume = 1.0;
    this._loadSettings();
  }

  _loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const data = JSON.parse(raw);
        if (typeof data.musicVolume === 'number') this.musicVolume = data.musicVolume;
        if (typeof data.sfxVolume === 'number') this.sfxVolume = data.sfxVolume;
      }
    } catch (e) {
      // ignore : on repart sur les valeurs par défaut
    }
  }

  _saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ musicVolume: this.musicVolume, sfxVolume: this.sfxVolume }));
    } catch (e) {
      // stockage indisponible : on continue sans persister
    }
  }

  _ensureContext() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx();
      this.musicGainNode = this.ctx.createGain();
      this.musicGainNode.gain.value = this.musicVolume;
      this.musicGainNode.connect(this.ctx.destination);
      this.sfxGainNode = this.ctx.createGain();
      this.sfxGainNode.gain.value = this.sfxVolume;
      this.sfxGainNode.connect(this.ctx.destination);
      this.music = new MusicEngine(this.ctx, this.musicGainNode);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  // Accès direct au AudioContext partagé + à son bus musique (voir RhythmClock.js, mode
  // Rythme) : contrairement aux autres modes, qui ne font que déclencher des SFX/la musique
  // via les méthodes de cette classe, le mode Rythme a besoin de lire `ctx.currentTime`
  // lui-même (horloge de jugement des notes, voir CLAUDE.md "Mode Rythme") et de brancher sa
  // propre lecture audio (AudioBufferSourceNode, pas MusicEngine) sur le même bus volume
  // "Musique" que les 4 autres modes plutôt que d'en créer un troisième séparé.
  getContext() {
    return this._ensureContext();
  }

  setMusicVolume(v) {
    this.musicVolume = Math.max(0, Math.min(1, v));
    if (this.musicGainNode) this.musicGainNode.gain.value = this.musicVolume;
    this._saveSettings();
  }

  setSfxVolume(v) {
    this.sfxVolume = Math.max(0, Math.min(1, v));
    if (this.sfxGainNode) this.sfxGainNode.gain.value = this.sfxVolume;
    this._saveSettings();
  }

  _tone(freq, duration, type = 'square', gainValue = 0.15, delay = 0) {
    const ctx = this._ensureContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.value = gainValue;
    osc.connect(gain);
    gain.connect(this.sfxGainNode);
    const t0 = ctx.currentTime + delay;
    osc.start(t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
    osc.stop(t0 + duration + 0.02);
  }

  // Glissando de fréquence (montant ou descendant) : réutilise le même patron que le kick
  // de MusicEngine.js (setValueAtTime + exponentialRampToValueAtTime), exposé ici comme
  // primitive générique pour les effets FPS (tir énergie, ascenseur...) plutôt que
  // dupliqué inline à chaque son.
  _sweep(freqStart, freqEnd, duration, type = 'sawtooth', gainValue = 0.15, delay = 0) {
    const ctx = this._ensureContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    const t0 = ctx.currentTime + delay;
    osc.frequency.setValueAtTime(freqStart, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), t0 + duration);
    gain.gain.setValueAtTime(gainValue, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
    osc.connect(gain);
    gain.connect(this.sfxGainNode);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  _noiseHit(duration, gainValue, filterFreq = 4000, filterType = 'highpass') {
    const ctx = this._ensureContext();
    const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = filterFreq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainValue, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    src.connect(filter).connect(gain).connect(this.sfxGainNode);
    src.start();
    src.stop(ctx.currentTime + duration + 0.02);
  }

  // Buffer de bruit blanc RÉUTILISABLE en boucle (`loop = true` côté appelant) — contrairement
  // à `_noiseHit`, qui crée un buffer jetable pour un seul tir court. Sert au rumble hors-piste
  // du moteur (voir startEngine ci-dessous) : une seule boucle de 0.5s tenue vivante pour toute
  // la course plutôt qu'un nouveau `AudioBufferSourceNode` par frame.
  _noiseLoopBuffer(duration) {
    const ctx = this._ensureContext();
    const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  // --- SFX gameplay ---
  jump() {
    this._tone(440, 0.15, 'square', 0.12);
    this._tone(660, 0.1, 'square', 0.08, 0.05);
    this._noiseHit(0.08, 0.05, 3000);
  }

  land() {
    this._noiseHit(0.12, 0.09, 900, 'lowpass');
  }

  collect() {
    this._tone(880, 0.08, 'triangle', 0.15);
    this._tone(1320, 0.12, 'triangle', 0.12, 0.06);
  }

  attack() {
    this._tone(220, 0.1, 'sawtooth', 0.12);
  }

  death() {
    this._tone(300, 0.3, 'sawtooth', 0.15);
    this._tone(150, 0.4, 'sawtooth', 0.15, 0.15);
  }

  hitEnemy() {
    this._tone(180, 0.15, 'square', 0.15);
  }

  enemyDefeated() {
    this._tone(140, 0.1, 'square', 0.14);
    this._tone(90, 0.2, 'square', 0.12, 0.08);
  }

  checkpoint() {
    this._tone(523, 0.1, 'triangle', 0.12);
    this._tone(659, 0.1, 'triangle', 0.12, 0.1);
    this._tone(784, 0.15, 'triangle', 0.12, 0.2);
  }

  victory() {
    [523, 659, 784, 1046].forEach((f, i) => this._tone(f, 0.25, 'triangle', 0.15, i * 0.15));
  }

  // --- SFX menus ---
  menuHover() {
    this._tone(660, 0.05, 'square', 0.05);
  }

  menuSelect() {
    this._tone(523, 0.06, 'square', 0.1);
    this._tone(784, 0.08, 'square', 0.08, 0.04);
  }

  // --- SFX karting ---
  raceStart() {
    this._tone(392, 0.15, 'square', 0.14);
    this._tone(523, 0.15, 'square', 0.14, 0.18);
    this._tone(784, 0.3, 'square', 0.16, 0.36);
  }

  drift() {
    this._noiseHit(0.1, 0.04, 1800, 'bandpass');
  }

  boost() {
    this._tone(220, 0.3, 'sawtooth', 0.16);
    this._tone(440, 0.25, 'sawtooth', 0.12, 0.05);
  }

  collision() {
    this._noiseHit(0.15, 0.14, 500, 'lowpass');
  }

  powerUp() {
    this._tone(660, 0.08, 'triangle', 0.13);
    this._tone(990, 0.1, 'triangle', 0.12, 0.05);
    this._tone(1320, 0.12, 'triangle', 0.1, 0.1);
  }

  // Moteur continu du kart joueur, pitch/gain liés à la vitesse (voir CLAUDE.md, section
  // Karting / Vitesse) — 3 voix tenues vivantes pour la durée de la course (start/update/stop),
  // pas un son déclenché par frame comme le reste des SFX de ce fichier :
  //  - `osc`/`lp`/`gain` : le moteur principal (inchangé) ;
  //  - `boostOsc`/`boostGain` : une octave au-dessus, silencieuse hors boost — un vrai "whine"
  //    distinct pendant un boost plutôt qu'un simple gain plus fort sur le moteur principal
  //    (voir CLAUDE.md, "MOTEUR ET MUSIQUE" — "son différent pendant un boost") ;
  //  - `rumbleSrc`/`rumbleGain` : bruit filtré grave en boucle, silencieux sur piste — retour
  //    audible "je roule hors piste" en plus du ralentissement physique et de la poussière
  //    visuelle (voir "passage sur les surfaces").
  startEngine() {
    const ctx = this._ensureContext();
    if (this._engine) return;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 55;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 300;
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    osc.connect(lp).connect(gain).connect(this.sfxGainNode);
    osc.start();

    const boostOsc = ctx.createOscillator();
    boostOsc.type = 'sawtooth';
    boostOsc.frequency.value = 110;
    const boostGain = ctx.createGain();
    boostGain.gain.value = 0.0001;
    boostOsc.connect(boostGain).connect(this.sfxGainNode);
    boostOsc.start();

    const rumbleSrc = ctx.createBufferSource();
    rumbleSrc.buffer = this._noiseLoopBuffer(0.5);
    rumbleSrc.loop = true;
    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'bandpass';
    rumbleFilter.frequency.value = 140;
    rumbleFilter.Q.value = 0.7;
    const rumbleGain = ctx.createGain();
    rumbleGain.gain.value = 0.0001;
    rumbleSrc.connect(rumbleFilter).connect(rumbleGain).connect(this.sfxGainNode);
    rumbleSrc.start();

    this._engine = { osc, gain, lp, boostOsc, boostGain, rumbleGain, rumbleSrc };
  }

  // `speedRatio` in [0, 1]. `boosting`/`offTrack` : état courant du kart joueur (voir
  // KartingMode.js) — piloté frame par frame, jamais mémorisé ici.
  updateEngine(speedRatio, { boosting = false, offTrack = false } = {}) {
    if (!this._engine || !this.ctx) return;
    const r = Math.max(0, Math.min(1, speedRatio));
    const now = this.ctx.currentTime;
    this._engine.osc.frequency.setTargetAtTime(55 + r * 190 + (boosting ? 55 : 0), now, 0.06);
    this._engine.lp.frequency.setTargetAtTime(280 + r * 900, now, 0.06);
    this._engine.gain.gain.setTargetAtTime(0.045 + r * 0.05 + (boosting ? 0.02 : 0), now, 0.06);

    this._engine.boostOsc.frequency.setTargetAtTime(110 + r * 260, now, 0.06);
    this._engine.boostGain.gain.setTargetAtTime(boosting ? 0.05 : 0.0001, now, 0.05);

    this._engine.rumbleGain.gain.setTargetAtTime(offTrack && r > 0.15 ? 0.05 : 0.0001, now, 0.08);
  }

  stopEngine() {
    if (!this._engine || !this.ctx) return;
    const { osc, gain, boostOsc, boostGain, rumbleSrc, rumbleGain } = this._engine;
    const t = this.ctx.currentTime;
    gain.gain.setTargetAtTime(0.0001, t, 0.05);
    boostGain.gain.setTargetAtTime(0.0001, t, 0.05);
    rumbleGain.gain.setTargetAtTime(0.0001, t, 0.05);
    osc.stop(t + 0.3);
    boostOsc.stop(t + 0.3);
    rumbleSrc.stop(t + 0.3);
    this._engine = null;
  }

  // Sons Karting additionnels (voir CLAUDE.md, "SFX Karting — revue audio") : freinage appuyé,
  // missile/piège qui touche le joueur, bouclier qui absorbe un effet, entrée en dernier tour.
  brakeScreech() {
    this._noiseHit(0.22, 0.07, 2600, 'bandpass');
  }

  powerUpHit() {
    this._tone(200, 0.12, 'sawtooth', 0.12);
    this._noiseHit(0.1, 0.08, 1200, 'lowpass');
  }

  shieldBlock() {
    this._tone(700, 0.06, 'triangle', 0.12);
    this._tone(1050, 0.08, 'triangle', 0.1, 0.04);
  }

  lastLap() {
    this._tone(660, 0.1, 'square', 0.13);
    this._tone(880, 0.14, 'square', 0.13, 0.09);
  }

  // Kart ramené à sa dernière position sûre après s'être trop égaré (voir Kart.js,
  // "Sécurité anti-perte") — un bref "wobble" descendant, ni alarmant ni une pénalité sonore
  // agressive (ça reste un filet de sécurité, pas une faute grave).
  kartReset() {
    this._tone(500, 0.08, 'triangle', 0.11);
    this._tone(350, 0.12, 'triangle', 0.1, 0.07);
  }

  // Fanfare de victoire au championnat (un-shot, pas un 5e morceau MusicEngine — voir
  // CLAUDE.md, "Portée assumée").
  championshipWin() {
    [523, 659, 784, 1046, 1318].forEach((f, i) => this._tone(f, 0.3, 'triangle', 0.17, i * 0.16));
  }

  // --- SFX FPS ---
  pistolShot() {
    this._tone(680, 0.05, 'square', 0.14);
    this._noiseHit(0.05, 0.1, 3200);
  }

  shotgunBlast() {
    this._noiseHit(0.16, 0.22, 1400, 'lowpass');
    this._tone(140, 0.14, 'sawtooth', 0.16);
  }

  energyShot() {
    this._sweep(300, 1400, 0.16, 'sawtooth', 0.13);
    this._sweep(900, 2200, 0.1, 'sine', 0.06, 0.02);
  }

  weaponSwitch() {
    this._tone(500, 0.04, 'square', 0.06);
    this._tone(700, 0.03, 'square', 0.05, 0.05);
  }

  emptyClick() {
    this._tone(220, 0.03, 'square', 0.05);
  }

  enemyHitFps() {
    this._noiseHit(0.06, 0.1, 700, 'lowpass');
  }

  enemyDeathFps() {
    this._sweep(260, 60, 0.35, 'sawtooth', 0.15);
  }

  // Tir de l'ennemi "ranged" (bolt visible, voir Enemies.js _fireProjectile) : signal audio
  // synchronisé avec le tir lui-même (pas le windup, déjà signalé visuellement par la
  // montée d'intensité de l'oeil) — voir CLAUDE.md point 6, "TIR" dans la séquence
  // ANIMATION -> TIR -> IMPACT.
  enemyRangedFire() {
    this._sweep(700, 1600, 0.12, 'sawtooth', 0.11);
    this._noiseHit(0.05, 0.06, 2000, 'highpass');
  }

  playerHurt() {
    this._tone(180, 0.12, 'sawtooth', 0.14);
  }

  playerDeathFps() {
    this._sweep(220, 40, 0.9, 'sawtooth', 0.18);
  }

  doorSound(opening) {
    this._sweep(opening ? 140 : 260, opening ? 260 : 140, 0.4, 'triangle', 0.08);
    this._noiseHit(0.15, 0.04, 500, 'lowpass');
  }

  elevatorStart() {
    this._sweep(80, 160, 0.6, 'triangle', 0.09);
  }

  keyPickupFps() {
    this._tone(784, 0.1, 'triangle', 0.13);
    this._tone(1046, 0.14, 'triangle', 0.13, 0.08);
  }

  healthPickup() {
    this._tone(523, 0.08, 'sine', 0.13);
    this._tone(659, 0.1, 'sine', 0.12, 0.05);
  }

  armorPickup() {
    this._tone(330, 0.1, 'square', 0.1);
    this._tone(440, 0.08, 'square', 0.09, 0.04);
  }

  ammoPickup() {
    this._tone(392, 0.06, 'triangle', 0.1);
  }

  weaponPickup() {
    this._tone(523, 0.12, 'sawtooth', 0.12);
    this._tone(784, 0.16, 'sawtooth', 0.12, 0.08);
    this._tone(1046, 0.2, 'sawtooth', 0.12, 0.16);
  }

  secretFound() {
    [659, 880, 1108, 1318].forEach((f, i) => this._tone(f, 0.12, 'triangle', 0.12, i * 0.06));
  }

  hazardTick() {
    this._noiseHit(0.08, 0.05, 2500, 'bandpass');
  }

  // --- SFX boss (fin du niveau FPS) ---
  bossRoar() {
    this._sweep(90, 45, 0.7, 'sawtooth', 0.2);
    this._noiseHit(0.5, 0.12, 300, 'lowpass');
  }

  bossHitFps() {
    this._noiseHit(0.09, 0.14, 900, 'lowpass');
    this._tone(120, 0.08, 'square', 0.08);
  }

  bossDeathFps() {
    this._sweep(180, 30, 1.3, 'sawtooth', 0.22);
    this._noiseHit(0.7, 0.18, 600, 'lowpass');
    [80, 60, 45].forEach((f, i) => this._tone(f, 0.4, 'sawtooth', 0.14, 0.15 + i * 0.2));
  }

  // --- SFX boss (Temple final, mode Aventure) — `bossRoar()` ci-dessus déjà générique,
  // réutilisé tel quel à l'activation du boss ; ces deux-ci ont un grain "pierre/cristal" (plus
  // de triangle/square, moins de sawtooth métallique) pour rester cohérent avec un golem de
  // pierre plutôt que le colosse blindé du FPS, voir AdventureBoss.js.
  bossHitAdventure() {
    this._noiseHit(0.1, 0.13, 700, 'bandpass');
    this._tone(220, 0.09, 'triangle', 0.09);
  }

  bossDeathAdventure() {
    this._sweep(200, 40, 1.1, 'triangle', 0.2);
    this._noiseHit(0.6, 0.16, 500, 'lowpass');
    [523, 392, 261].forEach((f, i) => this._tone(f, 0.35, 'triangle', 0.12, 0.15 + i * 0.18));
  }

  // --- SFX leaderboard arcade ---
  highScore() {
    [523, 659, 784, 1046, 1318].forEach((f, i) => this._tone(f, 0.16, 'square', 0.13, i * 0.09));
  }

  nameEntryType() {
    this._tone(880, 0.03, 'square', 0.06);
  }

  nameEntryConfirm() {
    this._tone(659, 0.08, 'triangle', 0.12);
    this._tone(988, 0.14, 'triangle', 0.12, 0.07);
  }

  // --- Musique ---
  startMusic(track = 'adventure') {
    this._ensureContext();
    this.music.start(track);
  }

  // Défensif : annule tout fondu/transition en cours (voir transitionToMusic/fadeOutMusic) et
  // remet le gain musique à son niveau normal AVANT de couper — sans ça, quitter un niveau en
  // pleine transition (ex. juste après l'activation du boss) laisserait un `setTimeout` en
  // attente déclencher plus tard le démarrage d'un track qui n'a plus lieu d'être, ou le gain
  // pourrait rester bloqué proche de 0 pour la musique du mode suivant.
  stopMusic() {
    if (this._transitionTimer) {
      clearTimeout(this._transitionTimer);
      this._transitionTimer = null;
    }
    if (this.ctx && this.musicGainNode) {
      this.musicGainNode.gain.cancelScheduledValues(this.ctx.currentTime);
      this.musicGainNode.gain.setValueAtTime(this.musicVolume, this.ctx.currentTime);
    }
    if (this.music) this.music.stop();
  }

  // Fondu propre vers le silence, sans changer de morceau (voir CLAUDE.md, "Transitions") —
  // utilisé en fin de niveau Aventure (victoire/game over) pour éviter la coupure brutale que
  // `stopMusic()` seul produirait. Le gain est remis à `musicVolume` juste après le stop (voir
  // même raisonnement que `stopMusic`) : silencieux puisque plus rien ne joue, mais prêt pour
  // le prochain `startMusic()`/`transitionToMusic()`.
  fadeOutMusic(duration = 0.5) {
    const ctx = this._ensureContext();
    const now = ctx.currentTime;
    this.musicGainNode.gain.cancelScheduledValues(now);
    this.musicGainNode.gain.setValueAtTime(this.musicGainNode.gain.value, now);
    this.musicGainNode.gain.linearRampToValueAtTime(0.0001, now + duration);
    if (this._transitionTimer) clearTimeout(this._transitionTimer);
    this._transitionTimer = setTimeout(() => {
      this._transitionTimer = null;
      if (this.music) this.music.stop();
      if (this.ctx && this.musicGainNode) this.musicGainNode.gain.setValueAtTime(this.musicVolume, this.ctx.currentTime);
    }, duration * 1000);
  }

  // Transition propre entre deux morceaux (voir CLAUDE.md, "Transitions" — ex. NIVEAU -> BOSS) :
  // fondu vers le silence, changement de track, fondu vers `musicVolume`. Jamais de coupure/clic
  // audible ni de redémarrage "à froid" en plein volume.
  transitionToMusic(track, { fadeOut = 0.5, fadeIn = 0.5 } = {}) {
    const ctx = this._ensureContext();
    const now = ctx.currentTime;
    this.musicGainNode.gain.cancelScheduledValues(now);
    this.musicGainNode.gain.setValueAtTime(this.musicGainNode.gain.value, now);
    this.musicGainNode.gain.linearRampToValueAtTime(0.0001, now + fadeOut);
    if (this._transitionTimer) clearTimeout(this._transitionTimer);
    this._transitionTimer = setTimeout(() => {
      this._transitionTimer = null;
      this.music.start(track);
      const t2 = this.ctx.currentTime;
      this.musicGainNode.gain.cancelScheduledValues(t2);
      this.musicGainNode.gain.setValueAtTime(0.0001, t2);
      this.musicGainNode.gain.linearRampToValueAtTime(this.musicVolume, t2 + fadeIn);
    }, fadeOut * 1000);
  }

  // Ajuste les couches du thème EN PLACE, sans redémarrer la boucle (voir MusicEngine.setIntensity)
  // — combat de boss Aventure (1-3, voir AdventureBoss.phase) ou dernier tour Karting (1-2).
  // No-op si le thème en cours ne lit pas ce niveau.
  setIntensity(level) {
    if (this.music) this.music.setIntensity(level);
  }

  // Jingle de victoire de campagne (voir CLAUDE.md point 9) et de game over (point 10) — courts,
  // hors boucle, jouent sur le bus MUSIQUE (respectent le volume musique, pas SFX) via le même
  // AudioContext partagé.
  playVictoryJingle() {
    this._ensureContext();
    this.music.playOneShot('victory');
  }

  playGameOverJingle() {
    this._ensureContext();
    this.music.playOneShot('gameover');
  }

  // Victoire d'une course Karting (1re place, voir KartingMode.js) — voir CLAUDE.md point 8 :
  // arcade/funk/électronique, volontairement différent du jingle de victoire Aventure.
  playKartingVictoryJingle() {
    this._ensureContext();
    this.music.playOneShot('kartingVictory');
  }

  pauseMusic() {
    if (this.music) this.music.pause();
  }

  resumeMusic() {
    if (this.music) this.music.resume();
  }
}
