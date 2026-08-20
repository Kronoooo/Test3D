// Calibration AUDIO OFFSET / INPUT OFFSET (voir demande produit, "Calibration") — deux
// réglages globaux (pas par chanson : `song.audioOffset` dans shared/rhythmSongs.js reste le
// décalage AUTEUR par chanson, celui-ci est le décalage JOUEUR, qui s'ajoute par-dessus).
// Persisté comme le reste des réglages du projet (KeyBindings.js/AudioManager.js) : une seule
// clé versionnée en localStorage.
//
// AUDIO OFFSET : compense un délai de sortie audio perçu (casque/haut-parleurs différents) —
// appliqué à l'horloge de lecture (voir RhythmClock.getSongTime()).
// INPUT OFFSET : compense un biais de réaction du joueur (appuie systématiquement trop tôt ou
// trop tard) — appliqué au timestamp de chaque frappe (voir RhythmInput.js). Utile en
// particulier sur mobile (latence tactile), voir CLAUDE.md "Mode Rythme".
// Les deux sont en millisecondes dans l'UI, convertis en secondes pour le moteur.

const STORAGE_KEY = 'retro-adventure-rhythm-calibration-v1';
const DEFAULTS = { audioOffsetMs: 0, inputOffsetMs: 0 };
const STEP_MS = 10;
const MAX_MS = 300;

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      return {
        audioOffsetMs: Number.isFinite(data.audioOffsetMs) ? data.audioOffsetMs : DEFAULTS.audioOffsetMs,
        inputOffsetMs: Number.isFinite(data.inputOffsetMs) ? data.inputOffsetMs : DEFAULTS.inputOffsetMs,
      };
    }
  } catch (e) {
    // localStorage indisponible/corrompu : on repart des valeurs par défaut
  }
  return { ...DEFAULTS };
}

export class RhythmCalibration {
  constructor() {
    this.values = load();
  }

  get audioOffsetSeconds() {
    return this.values.audioOffsetMs / 1000;
  }

  get inputOffsetSeconds() {
    return this.values.inputOffsetMs / 1000;
  }

  adjustAudio(deltaMs) {
    this.values.audioOffsetMs = clamp(this.values.audioOffsetMs + deltaMs);
    this._save();
  }

  adjustInput(deltaMs) {
    this.values.inputOffsetMs = clamp(this.values.inputOffsetMs + deltaMs);
    this._save();
  }

  _save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.values));
    } catch (e) {
      // stockage indisponible : on continue sans persister
    }
  }
}

function clamp(ms) {
  return Math.max(-MAX_MS, Math.min(MAX_MS, ms));
}

export { STEP_MS };
