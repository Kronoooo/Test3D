// Overlay DOM/CSS de sensation de vitesse (vignette + traits) pour le karting — voir CLAUDE.md,
// section Karting / Vitesse. Volontairement en DOM/CSS plutôt qu'un pipeline de post-traitement
// Three.js (EffectComposer) : reste dans l'esprit "PS1, effet maîtrisé" du brief, coût de rendu
// nul (juste une opacité CSS pilotée par variable), et cohérent avec le reste du HUD (déjà DOM).
// Purement passif : ne connaît ni Three.js ni KartingMode, juste un ratio [0,1].
export class SpeedOverlay {
  constructor() {
    this.root = document.getElementById('speed-overlay');
  }

  show() {
    this.root.classList.remove('hidden');
  }

  hide() {
    this.root.classList.add('hidden');
    this.root.style.setProperty('--speed-ratio', '0');
  }

  // `speedRatio` in [0, 1] : vitesse actuelle / vitesse max (voir KartingMode.getHudState()).
  update(speedRatio) {
    const clamped = Math.max(0, Math.min(1, speedRatio));
    this.root.style.setProperty('--speed-ratio', clamped.toFixed(3));
  }
}
