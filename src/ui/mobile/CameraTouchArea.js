// Zone de drag DÉDIÉE au regard/à l'orbite caméra (moitié droite de l'écran, sous les
// boutons d'action) — délibérément pas "tout l'écran fait tourner la caméra" : le point le
// plus délicat du support tactile signalé par la demande. Un bouton d'action (TIR, SAUT...)
// est un élément DOM séparé peint AU-DESSUS de cette zone ; le hit-test du navigateur route
// donc un appui sur un bouton vers le bouton lui-même, jamais vers cette zone — voir
// TouchButton.js et CLAUDE.md, "Support mobile / tactile".
//
// Ne connaît rien de Three.js/caméra : expose seulement des callbacks (`onDragStart`/
// `onDrag(dx,dy)`/`onDragEnd`), câblés par MobileControls vers
// ThirdPersonCamera.applyTouchOrbit / FirstPersonCamera.applyTouchLook selon le mode actif.
export class CameraTouchArea {
  constructor(zoneEl) {
    this.zoneEl = zoneEl;
    this._pointerId = null;
    this._lastX = 0;
    this._lastY = 0;

    this.onDragStart = null;
    this.onDrag = null;
    this.onDragEnd = null;

    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);

    zoneEl.addEventListener('pointerdown', this._onPointerDown);
    zoneEl.addEventListener('pointermove', this._onPointerMove);
    zoneEl.addEventListener('pointerup', this._onPointerUp);
    zoneEl.addEventListener('pointercancel', this._onPointerUp);
  }

  _onPointerDown(e) {
    if (this._pointerId !== null) return;
    this._pointerId = e.pointerId;
    this.zoneEl.setPointerCapture(e.pointerId);
    this._lastX = e.clientX;
    this._lastY = e.clientY;
    e.preventDefault();
    this.onDragStart?.();
  }

  _onPointerMove(e) {
    if (e.pointerId !== this._pointerId) return;
    const dx = e.clientX - this._lastX;
    const dy = e.clientY - this._lastY;
    this._lastX = e.clientX;
    this._lastY = e.clientY;
    this.onDrag?.(dx, dy);
  }

  _onPointerUp(e) {
    if (e.pointerId !== this._pointerId) return;
    this._pointerId = null;
    this.onDragEnd?.();
  }

  // Relâchement forcé (changement de mode/écran) — mêmes garanties que VirtualJoystick.release().
  release() {
    if (this._pointerId === null) return;
    this._pointerId = null;
    this.onDragEnd?.();
  }

  dispose() {
    this.zoneEl.removeEventListener('pointerdown', this._onPointerDown);
    this.zoneEl.removeEventListener('pointermove', this._onPointerMove);
    this.zoneEl.removeEventListener('pointerup', this._onPointerUp);
    this.zoneEl.removeEventListener('pointercancel', this._onPointerUp);
  }
}
