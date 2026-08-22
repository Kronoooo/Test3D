// Abstraction des contrôles : le gameplay ne connaît jamais une touche clavier
// directement. Il interroge uniquement des actions logiques ("moveForward", "jump",
// "attack"...) via isDown(action) / consume(action). Le mapping touche -> action vient
// de KeyBindingsStore (voir KeyBindings.js), rebindable et persisté en localStorage.
//
// Important : on écoute KeyboardEvent.code (position physique de la touche), jamais
// KeyboardEvent.key, pour que les contrôles restent cohérents quel que soit le layout
// clavier (AZERTY, QWERTY, ...).
//
// Support mobile/tactile (voir CLAUDE.md, "Support mobile / tactile") : `src/ui/mobile/`
// (VirtualJoystick/TouchButton) alimente ce même InputManager via `setTouchAxis()`/
// `setTouchAction()` plutôt que d'inventer un pipeline séparé — c'est ce qui permet à tous
// les modes de rester inchangés (ils continuent à lire isDown()/consume()/moveX/moveY sans
// savoir si la source est un clavier, une manette ou un doigt).
const TOUCH_MOVE_DEADZONE = 0.35;

export class InputManager {
  constructor(domElement, bindingsStore) {
    this.domElement = domElement;
    this.bindings = bindingsStore;

    this._codesDown = new Set();
    this._mouseDown = false; // clic gauche (bouton 0)
    this._mouseDown2 = false; // clic droit (bouton 2) — FPS (tir secondaire), voir `mouse2`
    this._prevDown = new Set(); // actions pressées à la frame précédente (pour consume())
    this._rebindListener = null; // si défini, intercepte la prochaine touche pour le rebinding

    this._touchAxis = { x: 0, y: 0 }; // joystick virtuel (voir VirtualJoystick.js)
    this._touchActionsDown = new Set(); // boutons tactiles (voir TouchButton.js)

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
      // Filet de sécurité en plus du relâchement individuel de chaque widget tactile
      // (chaque VirtualJoystick/TouchButton se réinitialise déjà sur pointerup/cancel) :
      // un changement d'app/onglet pendant qu'un doigt est posé ne doit jamais laisser une
      // action tactile "collée" — voir CLAUDE.md.
      this.clearTouch();
    });
  }

  // --- Pont tactile (voir src/ui/mobile/) — jamais appelé directement par le gameplay,
  // seulement par les composants tactiles eux-mêmes. ---

  // `x`/`y` normalisés (-1..1), typiquement issus d'un joystick virtuel.
  setTouchAxis(x, y) {
    this._touchAxis.x = Math.max(-1, Math.min(1, x));
    this._touchAxis.y = Math.max(-1, Math.min(1, y));
  }

  // `down=true/false` : un TouchButton simule ainsi la même chose qu'une touche
  // maintenue/relâchée pour l'action logique correspondante.
  setTouchAction(actionId, down) {
    if (down) this._touchActionsDown.add(actionId);
    else this._touchActionsDown.delete(actionId);
  }

  // Relâche tout état tactile d'un coup (changement d'écran, pause, doigt perdu...).
  clearTouch() {
    this._touchAxis.x = 0;
    this._touchAxis.y = 0;
    this._touchActionsDown.clear();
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

  // --- Etat brut d'une action (touche(s) + souris + manette + tactile) ---
  _actionDownRaw(actionId) {
    if (this._touchActionsDown.has(actionId)) return true;
    if (this._touchDirectionDown(actionId)) return true;
    const b = this.bindings.bindings[actionId];
    if (!b) return false;
    if (b.code && this._codesDown.has(b.code)) return true;
    if (b.altCode && this._codesDown.has(b.altCode)) return true;
    if (b.mouse && this._mouseDown) return true;
    if (b.mouse2 && this._mouseDown2) return true;
    return this._gamepadActionDown(actionId);
  }

  // Le joystick virtuel pilote un axe analogique (`_touchAxis`), mais Karting/Super-héros/
  // FPS lisent les 4 actions directionnelles en isDown() discret (pas moveX/moveY, voir
  // KartingMode.js/SuperHeroMode.js/FPSPlayer.js) : un seuil de zone morte les dérive donc
  // ici de l'axe, pour que ces 3 modes fonctionnent au joystick sans le moindre changement
  // de leur côté. `moveX`/`moveY` (utilisés par Player.js) donnent eux la priorité à
  // `_touchAxis` brut dès qu'il est actif (voir plus bas), pour un mouvement analogique
  // fluide en diagonale plutôt que le digital dérivé ici.
  _touchDirectionDown(actionId) {
    switch (actionId) {
      case 'moveForward':
        return this._touchAxis.y > TOUCH_MOVE_DEADZONE;
      case 'moveBackward':
        return this._touchAxis.y < -TOUCH_MOVE_DEADZONE;
      case 'moveRight':
        return this._touchAxis.x > TOUCH_MOVE_DEADZONE;
      case 'moveLeft':
        return this._touchAxis.x < -TOUCH_MOVE_DEADZONE;
      default:
        return false;
    }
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
    // Le joystick tactile actif remplace (plutôt que s'ajouter à) la contribution
    // clavier/manette : `isDown('moveRight'/'moveLeft')` inclut déjà `_touchAxis` via le
    // seuil de zone morte de `_touchDirectionDown` (voir plus haut), donc additionner encore
    // la valeur analogique brute compterait le tactile deux fois et écraserait la nuance
    // analogique dès que le seuil est franchi (tout looperait à ±1). Priorité au signal
    // analogique brut tant qu'il est réellement actif.
    if (Math.abs(this._touchAxis.x) > 0.02) return this._touchAxis.x;
    let x = 0;
    if (this.isDown('moveRight')) x += 1;
    if (this.isDown('moveLeft')) x -= 1;
    const gp = this._gamepad();
    if (gp) x += this._deadzone(gp.axes[0]);
    return Math.max(-1, Math.min(1, x));
  }

  get moveY() {
    if (Math.abs(this._touchAxis.y) > 0.02) return this._touchAxis.y;
    let y = 0;
    if (this.isDown('moveForward')) y += 1;
    if (this.isDown('moveBackward')) y -= 1;
    const gp = this._gamepad();
    if (gp) y -= this._deadzone(gp.axes[1]);
    return Math.max(-1, Math.min(1, y));
  }

  // Axe brut du joystick tactile (-1..1, sans zone morte), pour les modes dont la physique
  // profite d'un signal réellement analogique plutôt que du isDown() discret dérivé plus
  // haut (voir _touchDirectionDown) — aujourd'hui KartingMode.js (braquage proportionnel,
  // voir Kart.js `steerInput * turnRate`) et SuperHeroMode.js (vol). `y` suit la même
  // convention que moveY (haut du joystick = +1 = "avancer").
  get touchAxisX() {
    return this._touchAxis.x;
  }

  get touchAxisY() {
    return this._touchAxis.y;
  }

  _deadzone(v, dz = 0.2) {
    return Math.abs(v) < dz ? 0 : v;
  }

  _gamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    return pads && pads[0] ? pads[0] : null;
  }

  // Mapping manette fixe (indépendant du rebinding clavier, "standard gamepad" layout du
  // W3C Gamepad API — voir https://w3c.github.io/gamepad/#remapping) :
  // bouton bas (A/Croix) = saut, gâchette droite (R1/RB) = courir, bouton gauche (X/Carré) = attaque.
  // Audit doc (Context7 + MDN/W3C, voir CLAUDE.md) : index 5 = right shoulder (R1/RB), index 10 =
  // left stick press (L3) — l'ancien code lisait buttons[10] (L3) alors que le commentaire déjà
  // en place documentait l'intention réelle (R1/RB) ; corrigé pour matcher l'intention documentée.
  _gamepadActionDown(actionId) {
    const gp = this._gamepad();
    if (!gp) return false;
    switch (actionId) {
      case 'jump':
        return !!gp.buttons[0]?.pressed;
      case 'run':
        return !!gp.buttons[5]?.pressed;
      case 'attack':
        return !!gp.buttons[2]?.pressed;
      default:
        return false;
    }
  }
}
