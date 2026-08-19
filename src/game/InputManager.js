// Abstraction des contrôles : le gameplay ne connaît jamais une touche clavier
// directement. Il interroge uniquement des actions logiques ("moveForward", "jump",
// "attack"...) via isDown(action) / consume(action). Le mapping touche -> action vient
// de KeyBindingsStore (voir KeyBindings.js), rebindable et persisté en localStorage.
//
// Important : on écoute KeyboardEvent.code (position physique de la touche), jamais
// KeyboardEvent.key, pour que les contrôles restent cohérents quel que soit le layout
// clavier (AZERTY, QWERTY, ...).
export class InputManager {
  constructor(domElement, bindingsStore) {
    this.domElement = domElement;
    this.bindings = bindingsStore;

    this._codesDown = new Set();
    this._mouseDown = false; // clic gauche (bouton 0)
    this._mouseDown2 = false; // clic droit (bouton 2) — FPS (tir secondaire), voir `mouse2`
    this._prevDown = new Set(); // actions pressées à la frame précédente (pour consume())
    this._rebindListener = null; // si défini, intercepte la prochaine touche pour le rebinding

    window.addEventListener('keydown', (e) => this._onKeyDown(e));
    window.addEventListener('keyup', (e) => this._codesDown.delete(e.code));
    domElement.addEventListener('mousedown', (e) => {
      if (e.button === 0) this._mouseDown = true;
      else if (e.button === 2) this._mouseDown2 = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this._mouseDown = false;
      else if (e.button === 2) this._mouseDown2 = false;
    });
    window.addEventListener('blur', () => {
      this._codesDown.clear();
      this._mouseDown = false;
      this._mouseDown2 = false;
    });
  }

  _onKeyDown(e) {
    if (this._rebindListener) {
      e.preventDefault();
      if (e.code === 'Escape') {
        this._rebindListener(null, null); // annulation
      } else {
        this._rebindListener(e.code, e.key);
      }
      this._rebindListener = null;
      return;
    }
    this._codesDown.add(e.code);
  }

  // Passe en mode "capture la prochaine touche" pour le rebinding. `callback` reçoit
  // (code, key) : `code` est la position physique (ce qui est stocké/utilisé en jeu),
  // `key` est le caractère réellement produit par le layout du joueur (pour l'affichage).
  // Les deux sont null si l'utilisateur a annulé (Echap).
  captureNextKey(callback) {
    this._rebindListener = callback;
  }

  cancelCapture() {
    this._rebindListener = null;
  }

  // --- Etat brut d'une action (touche(s) + souris + manette) ---
  _actionDownRaw(actionId) {
    const b = this.bindings.bindings[actionId];
    if (!b) return false;
    if (b.code && this._codesDown.has(b.code)) return true;
    if (b.altCode && this._codesDown.has(b.altCode)) return true;
    if (b.mouse && this._mouseDown) return true;
    if (b.mouse2 && this._mouseDown2) return true;
    return this._gamepadActionDown(actionId);
  }

  isDown(actionId) {
    return this._actionDownRaw(actionId);
  }

  // Déclenchement "front montant" : vrai une seule fois au moment où la touche est pressée.
  consume(actionId) {
    const down = this._actionDownRaw(actionId);
    const wasDown = this._prevDown.has(actionId);
    if (down && !wasDown) {
      this._prevDown.add(actionId);
      return true;
    }
    if (!down) this._prevDown.delete(actionId);
    return false;
  }

  // Doit être appelé une fois par frame après avoir consommé les actions "consume()"
  // qui ne le seraient pas naturellement (ici la logique est déjà gérée dans consume(),
  // cette méthode existe pour rester explicite dans la boucle de jeu).
  endFrame() {}

  get moveX() {
    let x = 0;
    if (this.isDown('moveRight')) x += 1;
    if (this.isDown('moveLeft')) x -= 1;
    const gp = this._gamepad();
    if (gp) x += this._deadzone(gp.axes[0]);
    return Math.max(-1, Math.min(1, x));
  }

  get moveY() {
    let y = 0;
    if (this.isDown('moveForward')) y += 1;
    if (this.isDown('moveBackward')) y -= 1;
    const gp = this._gamepad();
    if (gp) y -= this._deadzone(gp.axes[1]);
    return Math.max(-1, Math.min(1, y));
  }

  _deadzone(v, dz = 0.2) {
    return Math.abs(v) < dz ? 0 : v;
  }

  _gamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    return pads && pads[0] ? pads[0] : null;
  }

  // Mapping manette fixe (indépendant du rebinding clavier, standard Gamepad API) :
  // bouton bas (A/Croix) = saut, gâchette droite (R1/RB) = courir, bouton gauche (X/Carré) = attaque.
  _gamepadActionDown(actionId) {
    const gp = this._gamepad();
    if (!gp) return false;
    switch (actionId) {
      case 'jump':
        return !!gp.buttons[0]?.pressed;
      case 'run':
        return !!gp.buttons[10]?.pressed;
      case 'attack':
        return !!gp.buttons[2]?.pressed;
      default:
        return false;
    }
  }
}
