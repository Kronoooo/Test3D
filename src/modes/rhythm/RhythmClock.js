import { renderTrackBuffer } from './ProceduralTrack.js';

// Horloge de lecture d'une chanson — voir CLAUDE.md, "Mode Rythme", priorité absolue de
// synchronisation : basée EXCLUSIVEMENT sur `AudioContext.currentTime`, jamais sur
// setInterval/setTimeout/un compteur de frames. Réutilise le AudioContext déjà géré par
// AudioManager (`audio.getContext()`, voir AudioManager.js) — un seul AudioContext pour toute
// la page, comme le reste du jeu — plutôt que d'en créer un second.
//
// Pas de pause()/resume() ici volontairement : la pause du jeu (voir CLAUDE.md, section
// "Pause") passe par `audio.pauseMusic()/resumeMusic()`, qui suspend/reprend CE MÊME
// AudioContext partagé (voir MusicEngine.pause()) — `ctx.currentTime` gèle donc déjà tout
// seul pendant la pause, et RhythmMode.update() n'est de toute façon plus appelé pendant ce
// temps (voir main.js, togglePause()). Ajouter une pause locale ici dupliquerait cette
// garantie sans rien changer au comportement.
export class RhythmClock {
  constructor(audioManager) {
    this.audio = audioManager;
    this.ctx = null;
    this.source = null;
    this.buffer = null;
    this.startedAt = 0; // ctx.currentTime au lancement de start()
    this.audioOffset = 0; // décalage AUTEUR (song.audioOffset) + JOUEUR (calibration), en secondes
    this._playing = false;
  }

  // Charge l'audio d'une chanson : synthétisé pour les morceaux intégrés (song.builtin, voir
  // ProceduralTrack.js), ou décodé depuis un vrai fichier pour un morceau ajouté par
  // l'utilisateur (voir docs/rhythm.md) — RhythmEngine/RhythmMode ne font ensuite plus AUCUNE
  // différence entre les deux, un seul et même AudioBuffer dans les deux cas.
  async load(song, calibrationAudioOffsetSeconds = 0) {
    this.ctx = this.audio.getContext();
    this.audioOffset = (song.audioOffset || 0) + calibrationAudioOffsetSeconds;
    this.buffer = song.builtin ? await renderTrackBuffer(song) : await this._decodeFile(song.audio);
    return this.buffer.duration;
  }

  async _decodeFile(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`audio introuvable: ${url} (${res.status})`);
    const arrayBuffer = await res.arrayBuffer();
    return this.ctx.decodeAudioData(arrayBuffer);
  }

  start() {
    this.source = this.ctx.createBufferSource();
    this.source.buffer = this.buffer;
    this.source.connect(this.audio.musicGainNode); // bus "Musique" partagé (OPTIONS -> AUDIO)
    this.startedAt = this.ctx.currentTime + 0.05; // court délai, laisse le temps au scheduling
    this.source.start(this.startedAt);
    this._playing = true;
  }

  // Position de lecture en secondes — base de vérité de TOUT le jugement de notes (voir
  // RhythmEngine.js). Jamais dérivée d'un timer ni du framerate : `dt`/le nombre de frames
  // écoulées n'entrent jamais dans ce calcul.
  getSongTime() {
    if (!this._playing) return -Infinity; // avant le lancement : aucune note n'est "en retard"
    return this.ctx.currentTime - this.startedAt + this.audioOffset;
  }

  get duration() {
    return this.buffer ? this.buffer.duration : 0;
  }

  get playing() {
    return this._playing;
  }

  stop() {
    if (this.source) {
      try {
        this.source.stop();
      } catch (e) {
        // déjà arrêté / jamais démarré : sans conséquence
      }
      this.source.disconnect();
      this.source = null;
    }
    this._playing = false;
  }
}
