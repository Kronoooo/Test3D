// Capture précise des 4 lanes (clavier + tactile), horodatée sur l'horloge audio plutôt que
// lue par sondage à la frame (voir CLAUDE.md, "Mode Rythme" — priorité absolue de
// synchronisation). Pose ses PROPRES listeners `keydown` (actifs uniquement pendant la durée
// de vie du mode, retirés dans dispose() — même cycle de vie que les listeners `window` de
// ThirdPersonCamera), résout `code` -> lane via KeyBindingsStore (donc respecte tout
// rebinding fait dans OPTIONS -> CONTRÔLES, voir KeyBindings.js) sans jamais dupliquer la
// logique touche -> action de InputManager.
//
// Ne remplace PAS InputManager : c'est un canal SUPPLÉMENTAIRE, utilisé uniquement pour son
// horodatage plus précis qu'un isDown()/consume() sondé une fois par frame (jusqu'à ~16ms de
// gigue à 60 FPS, une fraction non négligeable de la fenêtre PERFECT de ±50ms). Le reste du
// mode Rythme (pause, restart...) continue de passer par l'InputManager partagé comme tous
// les autres modes.
//
// Piège évité : ni `KeyboardEvent.timeStamp` ni `PointerEvent.timeStamp` (référentiel
// `performance.now()`) ne sont comparables à `AudioContext.currentTime` (référentiel propre à
// l'AudioContext, sans relation garantie avec `performance.timeOrigin`) — les mélanger
// produirait un décalage constant mais non documenté selon le navigateur. On ne lit donc
// JAMAIS ces timestamps : `clock.getSongTime()` est appelé de façon SYNCHRONE à l'intérieur
// même du gestionnaire d'évènement (keydown/pointerdown sont dispatchés quasi immédiatement
// par le navigateur, avant la prochaine frame) — c'est ce qui donne la précision recherchée,
// pas la lecture d'un timestamp après coup.
const LANE_ACTIONS = ['rhythmLane1', 'rhythmLane2', 'rhythmLane3', 'rhythmLane4'];

export class RhythmInput {
  constructor(keyBindings, clock, calibration) {
    this.keyBindings = keyBindings;
    this.clock = clock;
    this.calibration = calibration || { inputOffsetSeconds: 0 };
    this._queue = []; // { lane, time }
    this._codeToLane = new Map();
    this._onKeyDown = this._onKeyDown.bind(this);
    this._refreshCodeMap();
    window.addEventListener('keydown', this._onKeyDown);
  }

  _refreshCodeMap() {
    this._codeToLane.clear();
    LANE_ACTIONS.forEach((actionId, lane) => {
      const b = this.keyBindings.bindings[actionId];
      if (!b) return;
      if (b.code) this._codeToLane.set(b.code, lane);
      if (b.altCode) this._codeToLane.set(b.altCode, lane);
    });
  }

  _onKeyDown(e) {
    if (e.repeat) return; // ignore la répétition auto du clavier (touche maintenue) : une
    // frappe physique = un seul hit, pas une rafale.
    const lane = this._codeToLane.get(e.code);
    if (lane === undefined) return;
    this._push(lane);
  }

  // Appelée par les TouchButton dédiés aux lanes (voir RhythmMode.js/MobileControls.js) —
  // même chemin de horodatage synchrone que le clavier (voir TouchButton.js, callback
  // onDown, lui aussi appelé de façon synchrone sur pointerdown).
  pressLane(lane) {
    this._push(lane);
  }

  _push(lane) {
    this._queue.push({ lane, time: this.clock.getSongTime() + this.calibration.inputOffsetSeconds });
  }

  // Vide et retourne tous les hits en attente — appelé une fois par frame par
  // RhythmEngine.update().
  drain() {
    if (this._queue.length === 0) return this._queue;
    const out = this._queue;
    this._queue = [];
    return out;
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
  }
}
