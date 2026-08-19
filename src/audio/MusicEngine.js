// Moteur de musique procédurale "house piano" : aucune boucle audio pré-enregistrée,
// tout est séquencé en direct via WebAudio (kick, clap, hi-hats, basse, accords de
// piano arpégés). Comme la musique est générée en continu plutôt que lue depuis un
// fichier bouclé, il n'y a par construction aucune coupure audible entre deux "tours"
// de boucle. Quatre morceaux, même moteur, réglages différents (BPM, énergie, registre
// du piano) : calme pour l'exploration (aventure), intense pour la course (karting),
// aérien pour le vol (super-héros), sombre/industriel pour le FPS (voir `pianoOctaveShift`
// dans `_config` — descendre le piano d'une octave plutôt que le monter suffit à rendre
// le même accord nettement plus menaçant, sans dupliquer le moteur).
//
// Pattern : scheduler "lookahead" classique WebAudio (on planifie les notes un peu à
// l'avance dans le temps du AudioContext plutôt que de les jouer au moment où le
// timer JS se déclenche, ce qui évite le jitter de `setTimeout`).

const SCHEDULE_INTERVAL_MS = 25;
const LOOKAHEAD_SECONDS = 0.12;
const STEPS_PER_BAR = 8; // croches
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
    this.nextNoteTime = this.ctx.currentTime + 0.05;
    this.playing = true;
    this._scheduleLoop();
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
        const secondsPerStep = 60 / this.cfg.bpm / 2; // croches
        this.nextNoteTime += secondsPerStep;
        this.step++;
        if (this.step >= STEPS_PER_BAR) {
          this.step = 0;
          this.bar = (this.bar + 1) % BARS_PER_LOOP;
        }
      }
    }, SCHEDULE_INTERVAL_MS);
  }

  _scheduleStep(step, bar, time) {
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

  _clap(time, gain) {
    const ctx = this.ctx;
    const noise = this._noiseBuffer(0.2);
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 1500;
    bandpass.Q.value = 1.2;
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

  _noiseBuffer(duration) {
    const ctx = this.ctx;
    const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }
}
