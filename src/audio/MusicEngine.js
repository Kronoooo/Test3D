// Moteur de musique procédurale : aucune boucle audio pré-enregistrée, tout est séquencé en
// direct via WebAudio. Deux familles de morceaux cohabitent dans ce même moteur :
//
// - "legacy" (karting/super-héros/FPS/adventure par défaut) : le moteur "house piano" d'origine
//   (kick/clap/hi-hats/basse/accords de piano arpégés, 8 croches/mesure) — INCHANGÉ, voir
//   `_scheduleStep` et `_config`. Ne jamais toucher ce chemin pour ajouter une identité de
//   niveau Aventure : c'est le socle de 3 autres modes de jeu (règle "ne pas dégrader les jeux
//   existants", voir CLAUDE.md).
// - "themed" (jungle/sewers/space/temple/boss côté Aventure, urban/mountain/night/kartingMenu
//   côté Karting) : identités sonores distinctes (percussions/instruments dédiés, 16
//   doubles-croches/mesure pour plus de vocabulaire rythmique) dont la composition PURE
//   (accords, patterns) vit dans `MusicThemes.js` (testable sous Node sans WebAudio, voir
//   scripts/verify-music.mjs) — ce fichier ne fait que la rendre (dispatch `_playThemedEvent` +
//   voix de synthèse dédiées). Voir CLAUDE.md, "Identité musicale par niveau (Aventure)" et
//   "Identité musicale Karting" pour la direction artistique et comment ajouter un thème de plus.
//
// Comme la musique est générée en continu plutôt que lue depuis un fichier bouclé, il n'y a par
// construction aucune coupure audible entre deux "tours" de boucle, quel que soit le chemin.
//
// Pattern : scheduler "lookahead" classique WebAudio (on planifie les notes un peu à
// l'avance dans le temps du AudioContext plutôt que de les jouer au moment où le
// timer JS se déclenche, ce qui évite le jitter de `setTimeout`).
import {
  getThemedStepEvents, getVictoryJingleEvents, getGameOverJingleEvents, getKartingVictoryJingleEvents,
  THEMED_TRACK_IDS, TRACK_DEFS,
} from './MusicThemes.js';

const SCHEDULE_INTERVAL_MS = 25;
const LOOKAHEAD_SECONDS = 0.12;
const STEPS_PER_BAR = 8; // croches (chemin "legacy" uniquement)
const BARS_PER_LOOP = 4;

// Accords en degrés MIDI relatifs (progression I-V-vi-IV en do majeur : C-G-Am-F),
// choisie pour son caractère positif/entraînant, typique de la house/pop.
const CHORDS = [
  [60, 64, 67], // C
  [55, 59, 62], // G (renversement grave pour rester dans le registre médium)
  [57, 60, 64], // Am
  [53, 57, 60], // F
];
const BASS_ROOTS = [36, 31, 33, 29]; // C1-ish, G, A, F (deux octaves sous les accords)

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class MusicEngine {
  constructor(ctx, destination) {
    this.ctx = ctx;
    this.destination = destination;
    this.timerId = null;
    this.nextNoteTime = 0;
    this.step = 0;
    this.bar = 0;
    this.track = null; // 'adventure' | 'karting'
    this.playing = false;
  }

  _config(track) {
    // Thèmes Aventure (voir MusicThemes.js) : 16 doubles-croches/mesure, 4 mesures/boucle,
    // tempo propre à chaque identité — jamais mélangé avec les presets "legacy" ci-dessous.
    if (THEMED_TRACK_IDS.has(track)) {
      return { bpm: TRACK_DEFS[track].bpm, stepsPerBar: 16, barsPerLoop: 4, themed: true };
    }
    if (track === 'karting') {
      return { bpm: 136, kickGain: 0.55, bassGain: 0.22, hatGain: 0.09, pianoGain: 0.16, extraHats: true, pianoOctaveShift: 12 };
    }
    if (track === 'superhero') {
      // Un peu plus aérien/héroïque : tempo intermédiaire, piano plus présent, moins de
      // grosse caisse que le karting pour laisser de la place à la sensation de vol.
      return { bpm: 130, kickGain: 0.38, bassGain: 0.18, hatGain: 0.08, pianoGain: 0.2, extraHats: false, pianoOctaveShift: 12 };
    }
    if (track === 'fps') {
      // Plus sombre/industriel (voir CLAUDE.md, direction FPS) : tempo nerveux, kick et
      // basse renforcés, piano descendu d'une octave (`pianoOctaveShift`, voir
      // _scheduleStep) au lieu de monter comme les autres presets — un accord identique
      // sonne nettement plus sourd/menaçant joué grave, sans dupliquer le moteur ni
      // toucher aux presets existants.
      return { bpm: 144, kickGain: 0.5, bassGain: 0.26, hatGain: 0.1, pianoGain: 0.1, extraHats: true, pianoOctaveShift: -12 };
    }
    return { bpm: 124, kickGain: 0.42, bassGain: 0.16, hatGain: 0.06, pianoGain: 0.14, extraHats: false, pianoOctaveShift: 12 };
  }

  start(track) {
    if (this.playing && this.track === track) return;
    this.stop();
    this.track = track;
    this.cfg = this._config(track);
    this.step = 0;
    this.bar = 0;
    // Réinitialisé à chaque (re)lancement, y compris pour un track qui n'en tient pas compte
    // (inoffensif — voir setIntensity()) : évite qu'un combat de boss/une course suivante
    // hérite du niveau d'intensité du précédent.
    this.intensityLevel = 1;
    this.nextNoteTime = this.ctx.currentTime + 0.05;
    this.playing = true;
    this._scheduleLoop();
  }

  // Ajuste EN PLACE les couches jouées par le thème "themed" actuellement actif, au prochain pas
  // planifié, sans jamais couper/redémarrer la boucle (voir CLAUDE.md point 6, "pas besoin d'un
  // système audio extrêmement complexe") — deux appelants : AdventureMode (1-3, dérivé de
  // `boss.phase`, voir AdventureBoss.js) et KartingMode (1-2, dernier tour). No-op sur un thème
  // qui ne lit pas ce niveau (jungle/sewers/space/temple/kartingMenu ignorent `level`, voir
  // MusicThemes.js) : jamais d'erreur, juste sans effet audible.
  setIntensity(level) {
    this.intensityLevel = Math.max(1, Math.min(3, level | 0));
  }

  // Jingle court, hors grille/boucle (voir MusicThemes.js) : victoire de campagne ou game over.
  // Indépendant de `playing`/du scheduler — les notes sont planifiées directement en temps
  // absolu, donc jouent même si `stop()` vient d'être appelé juste avant (voir AudioManager.js).
  playOneShot(name) {
    const byName = { victory: getVictoryJingleEvents, gameover: getGameOverJingleEvents, kartingVictory: getKartingVictoryJingleEvents };
    const events = byName[name] ? byName[name]() : [];
    const t0 = this.ctx.currentTime + 0.02;
    for (const ev of events) this._playThemedEvent(ev, t0 + ev.atTime, 0);
  }

  stop() {
    this.playing = false;
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  // Suspend/reprend le AudioContext lui-même : les notes déjà planifiées gardent leur
  // horodatage AudioContext, donc la reprise est parfaitement synchrone (pas de saut).
  pause() {
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.ctx.state === 'running') this.ctx.suspend();
  }

  resume() {
    if (!this.playing) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();
    if (!this.timerId) this._scheduleLoop();
  }

  _scheduleLoop() {
    this.timerId = setInterval(() => {
      while (this.nextNoteTime < this.ctx.currentTime + LOOKAHEAD_SECONDS) {
        this._scheduleStep(this.step, this.bar, this.nextNoteTime);
        // `stepsPerBar`/`barsPerLoop` : 8 croches/4 mesures pour le chemin legacy (valeur par
        // défaut ci-dessous, IDENTIQUE à l'ancien calcul figé `60/bpm/2`), 16 doubles-croches/4
        // mesures pour un thème Aventure (voir _config ci-dessus).
        const stepsPerBar = this.cfg.stepsPerBar || STEPS_PER_BAR;
        const barsPerLoop = this.cfg.barsPerLoop || BARS_PER_LOOP;
        const secondsPerStep = 60 / this.cfg.bpm / (stepsPerBar / 4);
        this.nextNoteTime += secondsPerStep;
        this.step++;
        if (this.step >= stepsPerBar) {
          this.step = 0;
          this.bar = (this.bar + 1) % barsPerLoop;
        }
      }
    }, SCHEDULE_INTERVAL_MS);
  }

  // Dispatch un événement pur (voir MusicThemes.js) vers la voix de synthèse correspondante.
  // `stepDuration` (secondes) ne sert qu'à convertir `offset` (swing, fraction de pas) et
  // `durationSteps` (pad) en temps réel — 0 est un `stepDuration` valide pour un jingle hors
  // grille (playOneShot), qui n'utilise ni l'un ni l'autre.
  _playThemedEvent(event, time, stepDuration) {
    const t = time + (event.offset || 0) * stepDuration;
    switch (event.inst) {
      case 'kick': this._kick(t, event.gain); break;
      case 'clap': this._clap(t, event.gain, event.freq, event.q); break;
      case 'hat': this._hat(t, event.gain, !!event.open); break;
      case 'bass': this._bass(t, event.freq, event.gain); break;
      case 'marimba': this._marimba(t, event.freq, event.gain); break;
      case 'tribalTom': this._tribalTom(t, event.freq, event.gain); break;
      case 'funkBass': this._funkBass(t, event.freq, event.gain, !!event.slap); break;
      case 'clav': this._clavStab(t, event.freqs, event.gain); break;
      case 'metal': this._metalClang(t, event.freq, event.gain); break;
      case 'arp': this._retroArp(t, event.freq, event.gain); break;
      case 'subPulse': this._subPulse(t, event.freq, event.gain); break;
      case 'bell': this._bell(t, event.freq, event.gain); break;
      case 'pad': this._padSwell(t, event.freqs, event.gain, event.durationSteps, stepDuration); break;
      case 'brass': this._brassStab(t, event.freq, event.gain); break;
      case 'boing': this._comicBoing(t, event.freqStart, event.freqEnd, event.duration, event.gain); break;
      case 'pianoStab': this._pianoStab(t, event.freq, event.gain); break;
      case 'acidBass': this._acidBass(t, event.freq, event.gain, !!event.accent); break;
      case 'laserZap': this._laserZap(t, event.freqStart, event.freqEnd, event.duration, event.gain); break;
      default: break; // événement inconnu : ignoré plutôt qu'une exception (défensif)
    }
  }

  _scheduleStep(step, bar, time) {
    if (this.cfg.themed) {
      const stepDuration = 60 / this.cfg.bpm / 4; // toujours 16 pas/mesure côté thèmes
      for (const ev of getThemedStepEvents(this.track, step, bar, this.intensityLevel)) {
        this._playThemedEvent(ev, time, stepDuration);
      }
      return;
    }

    // --- Chemin "legacy" (karting/super-héros/FPS/adventure par défaut) : INCHANGÉ ---
    const cfg = this.cfg;
    const chord = CHORDS[bar];
    const bassRoot = BASS_ROOTS[bar];

    // Kick sur les temps (4 à la suite, "four on the floor" typique house)
    if (step % 2 === 0) this._kick(time, cfg.kickGain);

    // Clap sur les temps 2 et 4
    if (step === 2 || step === 6) this._clap(time, 0.18);

    // Hi-hats en contretemps (+ subdivision supplémentaire en karting pour plus d'énergie)
    if (step % 2 === 1) this._hat(time, cfg.hatGain, false);
    if (cfg.extraHats && step % 2 === 0) this._hat(time + 60 / cfg.bpm / 4, cfg.hatGain * 0.6, true);

    // Basse : joue la fondamentale sur le 1er temps de chaque paire de croches, courte et ronde
    if (step % 2 === 0) this._bass(time, midiToFreq(bassRoot), cfg.bassGain);

    // Piano house : arpège l'accord du bar courant, une note par croche
    const note = chord[step % chord.length];
    const octaveShift = step >= 4 ? cfg.pianoOctaveShift : 0;
    this._pianoStab(time, midiToFreq(note + octaveShift), cfg.pianoGain);
  }

  _kick(time, gain) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, time);
    osc.frequency.exponentialRampToValueAtTime(45, time + 0.11);
    g.gain.setValueAtTime(gain, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.22);
    osc.connect(g).connect(this.destination);
    osc.start(time);
    osc.stop(time + 0.24);
  }

  // `freq`/`q` optionnels (défauts = comportement d'origine, inchangé pour tous les appels
  // existants) : un thème Aventure peut demander un grain de clap légèrement différent (voir
  // sewersStep dans MusicThemes.js) sans dupliquer toute la méthode.
  _clap(time, gain, freq = 1500, q = 1.2) {
    const ctx = this.ctx;
    const noise = this._noiseBuffer(0.2);
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = freq;
    bandpass.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.15);
    src.connect(bandpass).connect(g).connect(this.destination);
    src.start(time);
    src.stop(time + 0.16);
  }

  _hat(time, gain, open) {
    const ctx = this.ctx;
    const noise = this._noiseBuffer(open ? 0.25 : 0.06);
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + (open ? 0.22 : 0.05));
    src.connect(hp).connect(g).connect(this.destination);
    src.start(time);
    src.stop(time + (open ? 0.24 : 0.06));
  }

  _bass(time, freq, gain) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = freq;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 320;
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(gain, time + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.32);
    osc.connect(lp).connect(g).connect(this.destination);
    osc.start(time);
    osc.stop(time + 0.34);
  }

  // Stab de piano "house" : deux oscillateurs légèrement désaccordés (chorus simple)
  // + enveloppe attaque rapide / decay court, filtré passe-bas pour un son plus doux.
  _pianoStab(time, freq, gain) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(gain, time + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.28);
    g.connect(lp).connect(this.destination);

    for (const detune of [-4, 0, 4]) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      osc.detune.value = detune;
      osc.connect(g);
      osc.start(time);
      osc.stop(time + 0.3);
    }
  }

  // ==========================================================================================
  // Voix de synthèse dédiées aux thèmes Aventure (jungle/sewers/space/temple/boss + jingles) —
  // voir MusicThemes.js pour QUAND chacune joue. Jamais utilisées par le chemin legacy
  // ci-dessus (kick/clap/hat/bass/pianoStab suffisent à karting/super-héros/FPS/adventure).
  // ==========================================================================================

  // Mailloche (marimba/xylophone) : fondamentale sinus + partiel triangle une octave au-dessus
  // (plus faible), attaque quasi instantanée, decay court — timbre "bois" franc, différent du
  // _pianoStab feutré (house). Jungle (mélodie), Espace (blip aigu), jingle de victoire.
  _marimba(time, freq, gain) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(gain, time + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.24);
    g.connect(this.destination);
    const fund = ctx.createOscillator();
    fund.type = 'sine';
    fund.frequency.value = freq;
    fund.connect(g);
    fund.start(time);
    fund.stop(time + 0.26);
    const overtone = ctx.createOscillator();
    overtone.type = 'triangle';
    overtone.frequency.value = freq * 2;
    const og = ctx.createGain();
    og.gain.value = 0.35;
    overtone.connect(og).connect(g);
    overtone.start(time);
    overtone.stop(time + 0.26);
  }

  // Tom grave "tribal" : sinus avec chute de pitch rapide (comme _kick, registre plus aigu et
  // plus court) — Jungle (accent tribal), Temple (pouls ominés).
  _tribalTom(time, freq, gain) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 1.6, time);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.7, time + 0.14);
    g.gain.setValueAtTime(gain, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.22);
    osc.connect(g).connect(this.destination);
    osc.start(time);
    osc.stop(time + 0.24);
  }

  // Basse "slap" funk : sawtooth + enveloppe de filtre passe-bas qui s'ouvre vite puis se
  // referme (le "wah" funk classique), plus percussive/claquante que _bass() (house) quand
  // `slap` est vrai. Égouts, Boss (basse "très présente", voir CLAUDE.md).
  _funkBass(time, freq, gain, slap = false) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = freq;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = slap ? 6 : 2;
    filter.frequency.setValueAtTime(freq * (slap ? 8 : 4), time);
    filter.frequency.exponentialRampToValueAtTime(freq * 1.2, time + (slap ? 0.09 : 0.16));
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(gain, time + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, time + (slap ? 0.16 : 0.24));
    osc.connect(filter).connect(g).connect(this.destination);
    osc.start(time);
    osc.stop(time + 0.26);
  }

  // Accord "clavinet" funky : chaque note passe par sa propre onde carrée + filtre passe-bande
  // étroit, attaque immédiate/decay très court — comping funky (Égouts/Boss/jingle game over),
  // texture différente du _pianoStab feutré. `freqs` : tableau de fréquences (accord complet).
  _clavStab(time, freqs, gain) {
    const ctx = this.ctx;
    for (const freq of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.value = freq;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = freq * 2;
      bp.Q.value = 3;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, time);
      g.gain.exponentialRampToValueAtTime(gain, time + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);
      osc.connect(bp).connect(g).connect(this.destination);
      osc.start(time);
      osc.stop(time + 0.16);
    }
  }

  // Percussion métallique (tuyaux/pièces d'armure) : oscillateurs carrés en rapports non
  // harmoniques (timbre "cloche cassée") + souffle de bruit passe-haut très bref pour
  // l'attaque. Égouts (tuyaux), Boss phase 3 (percussion additionnelle).
  _metalClang(time, freq, gain) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.3);
    g.connect(this.destination);
    for (const [ratio, amp] of [[1, 1], [1.41, 0.35], [2.37, 0.35]]) {
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.value = freq * ratio;
      const og = ctx.createGain();
      og.gain.value = amp;
      osc.connect(og).connect(g);
      osc.start(time);
      osc.stop(time + 0.32);
    }
    const noise = this._noiseBuffer(0.04);
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 5000;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(gain * 0.8, time);
    ng.gain.exponentialRampToValueAtTime(0.001, time + 0.04);
    src.connect(hp).connect(ng).connect(this.destination);
    src.start(time);
    src.stop(time + 0.05);
  }

  // Arpégiateur rétro : sawtooth + filtre passe-bas résonant dont la fréquence de coupure
  // redescend vite (attaque brillante -> timbre plus mat), note très courte pour tenir dans un
  // pattern de 16 notes/mesure. Espace uniquement.
  _retroArp(time, freq, gain) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = freq;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 8;
    lp.frequency.setValueAtTime(freq * 6, time);
    lp.frequency.exponentialRampToValueAtTime(freq * 1.5, time + 0.08);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(gain, time + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.09);
    osc.connect(lp).connect(g).connect(this.destination);
    osc.start(time);
    osc.stop(time + 0.1);
  }

  // Sub bass électronique : sinus pur, pas de filtre/distortion — pouls droit (pas funky) qui
  // porte le tempo "driving" d'Espace, en dessous de l'arpège.
  _subPulse(time, freq, gain) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(gain, time + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.3);
    g.connect(this.destination);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    osc.connect(g);
    osc.start(time);
    osc.stop(time + 0.32);
  }

  // Cloche mystérieuse : 3 partiels sinus en rapport non-octave (timbre "cloche" classique),
  // decay long (~0.9s). Temple (arpège ancien), jingle de victoire (scintillement final).
  _bell(time, freq, gain) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(gain, time + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.9);
    g.connect(this.destination);
    for (const [ratio, amp] of [[1, 1], [2.4, 0.5], [3.8, 0.22]]) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq * ratio;
      const og = ctx.createGain();
      og.gain.value = amp;
      osc.connect(og).connect(g);
      osc.start(time);
      osc.stop(time + 0.95);
    }
  }

  // Nappe (pad) : 3 tons x 3 oscillateurs légèrement désaccordés (triangle), attaque lente,
  // tenue puis relâchement — seule voix de ce fichier pensée pour durer plusieurs pas (voir
  // `durationSteps` dans MusicThemes.js). Temple uniquement (ambiance spacieuse/mystérieuse).
  _padSwell(time, freqs, gain, durationSteps, stepDuration) {
    const ctx = this.ctx;
    const duration = Math.max(0.3, durationSteps * stepDuration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(gain, time + Math.min(0.5, duration * 0.3));
    g.gain.setValueAtTime(gain, time + duration * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    g.connect(this.destination);
    for (const freq of freqs) {
      for (const detune of [-5, 0, 5]) {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        osc.detune.value = detune;
        osc.connect(g);
        osc.start(time);
        osc.stop(time + duration + 0.05);
      }
    }
  }

  // Stab de cuivres funky : sawtooth + square à l'unisson à travers un filtre passe-bande,
  // attaque nette/decay court — accents "cuivres" du Boss (phase 2+) et accord final du jingle
  // de victoire.
  _brassStab(time, freq, gain) {
    const ctx = this.ctx;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq * 2.2;
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(gain, time + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.22);
    bp.connect(g).connect(this.destination);
    for (const type of ['sawtooth', 'square']) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      osc.connect(bp);
      osc.start(time);
      osc.stop(time + 0.24);
    }
  }

  // Glissando cartoon ("boing") : sinus dont la fréquence glisse (montante ou descendante) —
  // accent comique Égouts/Boss phase 3, glissandos du jingle game over.
  _comicBoing(time, freqStart, freqEnd, duration, gain) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqStart, time);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), time + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + duration);
    osc.connect(g).connect(this.destination);
    osc.start(time);
    osc.stop(time + duration + 0.03);
  }

  // Basse "acid" (façon TB-303) : sawtooth + filtre passe-bas très résonant dont la coupure
  // fait un pic rapide puis redescend PENDANT que l'amplitude décroît — la signature "squelch"
  // électronique de l'acid house/techno (WipEout/club racing, voir CLAUDE.md "Identité musicale
  // Karting"), un cran plus agressif que _funkBass (funk organique). `accent` : pic de
  // résonance/coupure plus haut, pour les temps forts d'une ligne de basse.
  _acidBass(time, freq, gain, accent = false) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = freq;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = accent ? 14 : 9;
    filter.frequency.setValueAtTime(freq * 1.2, time);
    filter.frequency.linearRampToValueAtTime(freq * (accent ? 10 : 6), time + 0.015);
    filter.frequency.exponentialRampToValueAtTime(freq * 1.3, time + 0.16);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(gain, time + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.18);
    osc.connect(filter).connect(g).connect(this.destination);
    osc.start(time);
    osc.stop(time + 0.2);
  }

  // Accent électronique "laser/riser" : glissando sinus (aigu<->grave selon le sens demandé) +
  // transitoire de bruit passe-haut très bref pour l'attaque — futurisme WipEout (Circuit
  // Nocturne), riser de tension (Circuit Montagne), flourish du jingle de victoire Karting.
  _laserZap(time, freqStart, freqEnd, duration, gain) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqStart, time);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), time + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + duration);
    osc.connect(g).connect(this.destination);
    osc.start(time);
    osc.stop(time + duration + 0.02);

    const noise = this._noiseBuffer(0.02);
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6000;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(gain * 0.6, time);
    ng.gain.exponentialRampToValueAtTime(0.001, time + 0.02);
    src.connect(hp).connect(ng).connect(this.destination);
    src.start(time);
    src.stop(time + 0.03);
  }

  _noiseBuffer(duration) {
    const ctx = this.ctx;
    const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }
}
