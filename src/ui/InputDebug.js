import { ACTIONS } from '../game/KeyBindings.js';

// Petit panneau de debug des actions d'input, pour diagnostiquer rapidement ce genre de
// bug (mapping clavier vs logique de mouvement) sans devoir deviner. Actif uniquement en
// développement (`import.meta.env.DEV`, désactivé au build de production par Vite via
// tree-shaking du bloc conditionnel dans main.js) ou après activation manuelle. Bascule
// avec F1. N'affiche que l'état des actions ; ne contient aucune logique de gameplay.
const WATCHED = ['moveForward', 'moveBackward', 'moveLeft', 'moveRight', 'jump', 'run', 'attack', 'usePower', 'restart'];

export class InputDebug {
  constructor(input, keyBindings) {
    this.input = input;
    this.keyBindings = keyBindings;
    this.visible = false;

    this.root = document.createElement('div');
    this.root.id = 'input-debug';
    this.root.className = 'hidden';
    this.root.innerHTML =
      '<div class="input-debug-title">INPUT DEBUG (F1)</div>' +
      WATCHED.map((a) => `<div class="input-debug-row" data-action="${a}"><span class="input-debug-label"></span><span class="input-debug-state">OFF</span></div>`).join('');
    document.body.appendChild(this.root);

    this.rows = {};
    for (const a of WATCHED) {
      const row = this.root.querySelector(`[data-action="${a}"]`);
      this.rows[a] = row.querySelector('.input-debug-state');
      row.querySelector('.input-debug-label').textContent = a;
    }

    window.addEventListener('keydown', (e) => {
      if (e.code === 'F1') {
        e.preventDefault();
        this.toggle();
      }
    });
  }

  toggle() {
    this.visible = !this.visible;
    this.root.classList.toggle('hidden', !this.visible);
  }

  update() {
    if (!this.visible) return;
    for (const a of WATCHED) {
      const on = this.input.isDown(a);
      const el = this.rows[a];
      el.textContent = on ? 'ON' : 'OFF';
      el.classList.toggle('on', on);
    }
    // Les libellés peuvent changer (rebinding en direct) : on les rafraîchit à chaque frame,
    // coût négligeable pour un panneau de debug affiché occasionnellement.
    for (const a of WATCHED) {
      this.root.querySelector(`[data-action="${a}"] .input-debug-label`).textContent = this.keyBindings.getLabel(a);
    }
  }
}
