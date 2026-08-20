// Joystick virtuel "flottant" : plutôt qu'une position strictement fixe (qui punit un doigt
// posé légèrement à côté), la base se repositionne sous le point de contact initial dans sa
// zone, puis le stick reste clampé à un rayon max autour de cette base — patron standard des
// jeux mobiles, plus confortable au pouce qu'une cible fixe minuscule.
//
// Pointer Events uniquement (pas de mélange touch/mouse séparé) : un seul pointerId actif à
// la fois par joystick, capturé via setPointerCapture pour continuer à recevoir
// pointermove/pointerup même si le doigt dérive hors de l'élément (voir CLAUDE.md, "un doigt
// qui quitte l'écran ne doit pas laisser une touche bloquée").
//
// `axisLock` ('both' | 'x' | 'y') : le karting a besoin d'un axe purement horizontal
// (braquage) — voir CLAUDE.md, "Support mobile / tactile" — sans quoi un léger tremblement
// vertical du pouce pourrait déclencher `moveForward`/`moveBackward` (dérivées de l'axe par
// InputManager._touchDirectionDown) alors que l'accélération/le frein du karting passent par
// des boutons dédiés, pas le joystick.
export class VirtualJoystick {
  constructor(zoneEl, input, { axisLock = 'both' } = {}) {
    this.zoneEl = zoneEl;
    this.input = input;
    this.axisLock = axisLock;
    this._pointerId = null;
    this._origin = { x: 0, y: 0 };

    this.baseEl = document.createElement('div');
    this.baseEl.className = 'mobile-joystick-base';
    this.stickEl = document.createElement('div');
    this.stickEl.className = 'mobile-joystick-stick';
    this.baseEl.appendChild(this.stickEl);
    zoneEl.appendChild(this.baseEl);

    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);

    zoneEl.addEventListener('pointerdown', this._onPointerDown);
    zoneEl.addEventListener('pointermove', this._onPointerMove);
    zoneEl.addEventListener('pointerup', this._onPointerUp);
    zoneEl.addEventListener('pointercancel', this._onPointerUp);
  }

  _onPointerDown(e) {
    if (this._pointerId !== null) return; // un seul doigt piloté à la fois
    this._pointerId = e.pointerId;
    this.zoneEl.setPointerCapture(e.pointerId);
    e.preventDefault();

    // Repositionne la base sous le doigt, clampée pour rester entièrement dans la zone.
    const zoneRect = this.zoneEl.getBoundingClientRect();
    const half = this.baseEl.offsetWidth / 2 || 55;
    const cx = Math.min(Math.max(e.clientX, zoneRect.left + half), zoneRect.right - half);
    const cy = Math.min(Math.max(e.clientY, zoneRect.top + half), zoneRect.bottom - half);
    this.baseEl.style.left = `${cx - zoneRect.left}px`;
    this.baseEl.style.top = `${cy - zoneRect.top}px`;
    this._origin = { x: cx, y: cy };
    this.baseEl.classList.add('active');

    this._update(e);
  }

  _onPointerMove(e) {
    if (e.pointerId !== this._pointerId) return;
    this._update(e);
  }

  _onPointerUp(e) {
    if (e.pointerId !== this._pointerId) return;
    this._pointerId = null;
    this.baseEl.classList.remove('active');
    this.stickEl.style.transform = 'translate(-50%, -50%)';
    this.input.setTouchAxis(0, 0);
  }

  _update(e) {
    const half = this.baseEl.offsetWidth / 2 || 55;
    const dx = e.clientX - this._origin.x;
    const dy = e.clientY - this._origin.y;
    const dist = Math.hypot(dx, dy);
    const travel = half; // rayon max de déplacement visuel du stick == rayon de la base
    const clamped = Math.min(dist, travel);
    const angle = Math.atan2(dy, dx);
    const stickX = Math.cos(angle) * clamped;
    const stickY = Math.sin(angle) * clamped;
    this.stickEl.style.transform = `translate(calc(-50% + ${stickX}px), calc(-50% + ${stickY}px))`;

    let nx = travel > 0 ? stickX / travel : 0;
    let ny = travel > 0 ? -stickY / travel : 0; // écran Y vers le bas -> "haut du joystick" = +1 = avancer
    if (this.axisLock === 'x') ny = 0;
    if (this.axisLock === 'y') nx = 0;
    this.input.setTouchAxis(nx, ny);
  }

  // Relâche l'état comme un pointerup — utilisé par MobileControls au changement de mode/
  // écran, pour ne jamais laisser un axe figé après un `pointercancel` manqué (changement
  // d'app, alerte système...).
  release() {
    if (this._pointerId === null) return;
    this._pointerId = null;
    this.baseEl.classList.remove('active');
    this.stickEl.style.transform = 'translate(-50%, -50%)';
    this.input.setTouchAxis(0, 0);
  }

  dispose() {
    this.zoneEl.removeEventListener('pointerdown', this._onPointerDown);
    this.zoneEl.removeEventListener('pointermove', this._onPointerMove);
    this.zoneEl.removeEventListener('pointerup', this._onPointerUp);
    this.zoneEl.removeEventListener('pointercancel', this._onPointerUp);
    this.baseEl.remove();
  }
}
