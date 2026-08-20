// Bouton tactile lié à une (ou plusieurs) action(s) InputManager — jamais de logique de
// gameplay ici, juste `input.setTouchAction(id, true/false)` au bon moment (voir CLAUDE.md,
// "Support mobile / tactile" : le tactile passe TOUJOURS par l'abstraction d'actions, même
// règle que le clavier).
//
// Piste chaque `pointerId` séparément (Set) plutôt qu'un simple booléen : si deux doigts
// touchent puis relâchent le même bouton dans un ordre quelconque, l'action ne doit se
// relâcher qu'une fois tous les doigts partis (edge case "plusieurs doigts" de la demande).
// `onDown`/`onUp` (optionnels, additifs) : callback appelé de façon SYNCHRONE dans le
// gestionnaire pointerdown/pointerup lui-même (pas différé), reçoit juste le `pointerId` —
// jamais `event.timeStamp` (référentiel `performance.now()`, non comparable à
// `AudioContext.currentTime`, voir RhythmInput.js pour le piège que ça évite). Utilisé
// uniquement par le mode Rythme (lanes tactiles, voir MobileControls.js/RhythmMode.js) pour
// obtenir un horodatage de frappe aussi précis au doigt qu'au clavier ; les 4 autres modes ne
// passent pas ces callbacks et ne changent donc pas de comportement.
export class TouchButton {
  constructor(input, { actionId, label, slot, onDown, onUp }) {
    this.input = input;
    this.actionIds = actionId ? (Array.isArray(actionId) ? actionId : [actionId]) : [];
    this.onDownCb = onDown || null;
    this.onUpCb = onUp || null;
    this._pointers = new Set();

    this.el = document.createElement('button');
    this.el.type = 'button';
    this.el.className = `mobile-touch-btn mobile-btn-${slot}`;
    this.el.textContent = label;
    // Un bouton ne doit jamais déclencher le comportement natif du navigateur (menu
    // contextuel sur appui long, sélection de texte, zoom double-tap) ni le `click` de
    // secours à ~300ms — voir CLAUDE.md.
    this.el.style.touchAction = 'none';

    this._onDown = this._onDown.bind(this);
    this._onUp = this._onUp.bind(this);

    this.el.addEventListener('pointerdown', this._onDown);
    this.el.addEventListener('pointerup', this._onUp);
    this.el.addEventListener('pointercancel', this._onUp);
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _onDown(e) {
    e.preventDefault();
    // Défense en profondeur : empêche un doigt posé sur le bouton d'atteindre aussi la zone
    // de drag caméra sous-jacente (CameraTouchArea) — en pratique déjà exclu par le hit-test
    // du navigateur (le bouton est l'élément réellement touché, pas la zone), mais explicite
    // plutôt que de compter uniquement sur l'empilement visuel (voir CLAUDE.md).
    e.stopPropagation();
    // `setPointerCapture` peut lever `NotFoundError` si le navigateur ne reconnaît pas ce
    // pointerId comme un pointeur actif (jamais en usage tactile réel, où l'id vient d'un
    // vrai contact matériel — mais possible avec des évènements synthétiques, ex. tests
    // headless/automatisation, voir scripts/verify-rhythm.mjs et son historique). Ne doit
    // JAMAIS empêcher le bouton de fonctionner : la capture n'est qu'un confort (le doigt
    // continue d'être suivi même s'il dérive hors de l'élément), pas une condition du reste
    // de la logique ci-dessous.
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch (err) {
      // ignoré volontairement, voir commentaire ci-dessus
    }
    this._pointers.add(e.pointerId);
    this.el.classList.add('pressed');
    this._setActions(true);
    this.onDownCb?.(e.pointerId);
  }

  _onUp(e) {
    this._pointers.delete(e.pointerId);
    if (this._pointers.size === 0) {
      this.el.classList.remove('pressed');
      this._setActions(false);
    }
    this.onUpCb?.(e.pointerId);
  }

  _setActions(down) {
    for (const id of this.actionIds) this.input.setTouchAction(id, down);
  }

  // Relâchement forcé (changement de mode/écran) — mêmes garanties que VirtualJoystick.release().
  release() {
    if (this._pointers.size === 0) return;
    this._pointers.clear();
    this.el.classList.remove('pressed');
    this._setActions(false);
  }

  dispose() {
    this.release();
    this.el.remove();
  }
}
