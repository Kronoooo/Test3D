import { ACTIONS } from '../game/KeyBindings.js';
import { isMobileDevice } from '../game/DeviceManager.js';

// Actions réellement affichées dans le panneau tactile générique (voir _buildTouchPanel) —
// exclut les actions purement PC sans équivalent tactile pertinent à lister ici
// (`restart` a son propre mécanisme d'appui long documenté ailleurs, pas un bouton tactile
// dédié). Libellés courts, cohérents avec ceux posés par MobileControls.js.
const TOUCH_ACTION_LABELS = {
  attack: 'ATTAQUE / TIR',
  secondaryFire: 'VISER',
  jump: 'SAUT / DRIFT / MONTER',
  descend: 'DESCENDRE',
  run: 'COURIR / BOOST',
  usePower: 'OBJET',
  weaponSlot1: 'ARME 1',
  weaponSlot2: 'ARME 2',
  weaponSlot3: 'ARME 3',
};

// Menu OPTIONS -> CONTRÔLES : affichage des touches actuelles, choix de layout,
// rebinding individuel, restauration des valeurs par défaut. Purement DOM, aucune
// dépendance Three.js — ne connaît que KeyBindingsStore et InputManager.captureNextKey.
//
// Support mobile/tactile (voir CLAUDE.md) : rebinder une touche clavier n'a aucun sens au
// doigt — sur mobile, ce menu affiche un panneau "TOUCH CONTROLS" générique à la place de
// la liste de rebinding/du choix de layout (comportement PC strictement inchangé).
export class ControlsMenu {
  constructor(bindingsStore, inputManager) {
    this.bindings = bindingsStore;
    this.input = inputManager;
    this.root = document.getElementById('screen-controls');
    this.rowsContainer = document.getElementById('controls-rows');
    this.rebindOverlay = document.getElementById('rebind-overlay');
    this.conflictMsg = document.getElementById('controls-conflict-msg');
    this.touchPanel = document.getElementById('controls-touch-panel');
    this.layoutSelect = document.querySelector('.layout-select');
    this.resetBtn = document.getElementById('btn-controls-reset');

    document.getElementById('btn-layout-qwerty').addEventListener('click', () => this._setLayout('qwerty'));
    document.getElementById('btn-layout-azerty').addEventListener('click', () => this._setLayout('azerty'));
    document.getElementById('btn-controls-reset').addEventListener('click', () => this._reset());
    // Note: le bouton "RETOUR" est câblé depuis main.js (il doit aussi ré-afficher
    // l'écran Options, que ControlsMenu ne connaît pas) — inchangé, PC comme mobile.

    this._rows = new Map();
    this._buildRows();
    if (isMobileDevice()) this._buildTouchPanel();
  }

  _buildTouchPanel() {
    // Rebinding clavier/layout QWERTY-AZERTY : sans objet au doigt, masqués plutôt que
    // laissés vides/non-fonctionnels.
    this.layoutSelect.classList.add('hidden');
    this.rowsContainer.classList.add('hidden');
    this.resetBtn.classList.add('hidden');
    this.touchPanel.classList.remove('hidden');

    const actionsEl = document.getElementById('controls-touch-actions');
    actionsEl.innerHTML = '';
    for (const action of ACTIONS) {
      const label = TOUCH_ACTION_LABELS[action.id];
      if (!label) continue; // moveForward/Left/Backward/Right (joystick), restart (hors-jeu) et
      // rhythmLane1-4 (déjà listées comme 4 boutons de lane dédiés en jeu, voir
      // MobileControls.js MODE_LAYOUTS.rhythm — pas la peine de les répéter ici) exclues
      const span = document.createElement('span');
      span.textContent = label;
      actionsEl.appendChild(span);
    }
  }

  _buildRows() {
    this.rowsContainer.innerHTML = '';
    this._rows.clear();
    for (const action of ACTIONS) {
      const row = document.createElement('div');
      row.className = 'controls-row';

      const label = document.createElement('span');
      label.className = 'controls-row-label';
      label.textContent = action.label;

      const keyBtn = document.createElement('button');
      keyBtn.className = 'controls-key-btn';
      keyBtn.addEventListener('click', () => this._startRebind(action.id, keyBtn));

      row.appendChild(label);
      row.appendChild(keyBtn);
      this.rowsContainer.appendChild(row);
      this._rows.set(action.id, keyBtn);
    }
    this._refreshLabels();
  }

  _refreshLabels() {
    for (const action of ACTIONS) {
      const btn = this._rows.get(action.id);
      btn.textContent = this.bindings.getLabel(action.id);
    }
    this._highlightActiveLayout();
  }

  _highlightActiveLayout() {
    document.getElementById('btn-layout-qwerty').classList.toggle('active', this.bindings.layout === 'qwerty');
    document.getElementById('btn-layout-azerty').classList.toggle('active', this.bindings.layout === 'azerty');
  }

  _setLayout(layoutId) {
    this.bindings.applyLayout(layoutId);
    this.conflictMsg.classList.add('hidden');
    this._refreshLabels();
  }

  _reset() {
    this.bindings.restoreDefaults();
    this.conflictMsg.classList.add('hidden');
    this._refreshLabels();
  }

  _startRebind(actionId, btn) {
    btn.textContent = '...';
    btn.classList.add('listening');
    this.rebindOverlay.classList.remove('hidden');
    this.conflictMsg.classList.add('hidden');

    this.input.captureNextKey((code, key) => {
      btn.classList.remove('listening');
      this.rebindOverlay.classList.add('hidden');
      if (!code) {
        // annulé (Echap)
        this._refreshLabels();
        return;
      }
      const label = describeKey(code, key);
      const conflictId = this.bindings.rebind(actionId, code, label);
      this._refreshLabels();
      if (conflictId) {
        const conflictAction = ACTIONS.find((a) => a.id === conflictId);
        this.conflictMsg.textContent = `"${label}" était déjà utilisé pour "${conflictAction.label}" — cette touche a été libérée.`;
        this.conflictMsg.classList.remove('hidden');
      }
    });
  }

  show() {
    this._refreshLabels();
    this.root.classList.remove('hidden');
  }

  hide() {
    this.input.cancelCapture();
    this.rebindOverlay.classList.add('hidden');
    this.root.classList.add('hidden');
  }
}

// Libellé affiché pour une touche rebindée : on préfère le caractère réellement
// produit (`key`, ex: "z" sur un clavier AZERTY pour la touche physique W) car c'est
// ce que le joueur voit sur son propre clavier. On retombe sur un nom générique dérivé
// du `code` physique pour les touches spéciales (Espace, Shift...) ou si `key` est
// inexploitable (touche morte, etc.).
function describeKey(code, key) {
  if (code === 'Space') return 'ESPACE';
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'SHIFT';
  if (code === 'ControlLeft' || code === 'ControlRight') return 'CTRL';
  if (code === 'AltLeft' || code === 'AltRight') return 'ALT';
  if (code.startsWith('Arrow')) return code.replace('Arrow', 'FLÈCHE ').toUpperCase();
  if (key && key.length === 1) return key.toUpperCase();
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code.toUpperCase();
}
