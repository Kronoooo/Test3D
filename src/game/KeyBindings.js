// Gère la configuration des touches : presets AZERTY/QWERTY, rebinding, persistance
// localStorage. Le gameplay ne connaît jamais un code clavier directement : il passe
// toujours par InputManager.isDown('actionId') / consume('actionId').
//
// Point clé : les touches de déplacement (avancer/gauche/reculer/droite) et l'attaque
// utilisent les MÊMES touches physiques (KeyboardEvent.code) en AZERTY et en QWERTY —
// "avancer" est toujours la touche physique W (Z en azerty), "attaquer" est toujours la
// touche physique Q (A en azerty). Seul le libellé affiché change selon le preset choisi.
// C'est pourquoi les contrôles fonctionnent immédiatement sur un clavier AZERTY même sans
// détection automatique fiable : on utilise `code`, jamais `key`.

// Actions partagées par tous les modes. En mode karting, `jump` sert de frein à main /
// drift (même touche Espace, ré-interprétée par KartingMode) et `usePower` sert à
// utiliser un power-up ramassé. En mode super-héros, `jump`=monter, `descend`=descendre,
// `run`=boost — voir CLAUDE.md, section "Contrôles multi-modes".
export const ACTIONS = [
  { id: 'moveForward', label: 'Avancer / Accélérer' },
  { id: 'moveLeft', label: 'Gauche' },
  { id: 'moveBackward', label: 'Reculer / Freiner' },
  { id: 'moveRight', label: 'Droite' },
  { id: 'jump', label: 'Saut / Drift / Monter' },
  { id: 'descend', label: 'Descendre' },
  { id: 'run', label: 'Courir / Boost' },
  { id: 'attack', label: 'Attaque / Tir' },
  { id: 'usePower', label: 'Utiliser objet' },
  // FPS uniquement : tir secondaire (clic droit) et sélection d'arme rapide. Réutilisent
  // le même mécanisme que `mouse` (voir `mouse2` dans InputManager._actionDownRaw) plutôt
  // que d'inventer un système clavier dédié — voir CLAUDE.md, "Contrôles multi-modes".
  { id: 'secondaryFire', label: 'Tir secondaire' },
  { id: 'weaponSlot1', label: 'Arme 1' },
  { id: 'weaponSlot2', label: 'Arme 2' },
  { id: 'weaponSlot3', label: 'Arme 3' },
  // Action globale, gérée par main.js (pas par les modes) : recommencer la partie en
  // cours. Maintenue ~0.6s pendant le jeu (anti-appui accidentel), immédiate depuis le
  // menu pause — voir CLAUDE.md, section "Recommencer (R)".
  { id: 'restart', label: 'Recommencer' },
];

// Chaque binding : { code, altCode?, label, mouse?, mouse2? }
// - code / altCode : KeyboardEvent.code accepté pour déclencher l'action.
// - label : texte affiché dans le menu et les indices à l'écran.
// - mouse : si true, le clic gauche déclenche aussi l'action (en plus de la touche).
// - mouse2 : si true, le clic droit déclenche aussi l'action (FPS : tir secondaire).
export const LAYOUT_PRESETS = {
  qwerty: {
    moveForward: { code: 'KeyW', label: 'W' },
    moveLeft: { code: 'KeyA', label: 'A' },
    moveBackward: { code: 'KeyS', label: 'S' },
    moveRight: { code: 'KeyD', label: 'D' },
    jump: { code: 'Space', label: 'ESPACE' },
    descend: { code: 'ControlLeft', altCode: 'ControlRight', label: 'CTRL' },
    run: { code: 'ShiftLeft', altCode: 'ShiftRight', label: 'SHIFT' },
    attack: { code: 'KeyQ', label: 'Q', mouse: true },
    usePower: { code: 'KeyE', label: 'E' },
    restart: { code: 'KeyR', label: 'R' },
    secondaryFire: { code: 'KeyF', label: 'F', mouse2: true },
    weaponSlot1: { code: 'Digit1', label: '1' },
    weaponSlot2: { code: 'Digit2', label: '2' },
    weaponSlot3: { code: 'Digit3', label: '3' },
  },
  azerty: {
    moveForward: { code: 'KeyW', label: 'Z' },
    moveLeft: { code: 'KeyA', label: 'Q' },
    moveBackward: { code: 'KeyS', label: 'S' },
    moveRight: { code: 'KeyD', label: 'D' },
    jump: { code: 'Space', label: 'ESPACE' },
    descend: { code: 'ControlLeft', altCode: 'ControlRight', label: 'CTRL' },
    run: { code: 'ShiftLeft', altCode: 'ShiftRight', label: 'SHIFT' },
    attack: { code: 'KeyQ', label: 'A', mouse: true },
    usePower: { code: 'KeyE', label: 'E' },
    restart: { code: 'KeyR', label: 'R' },
    secondaryFire: { code: 'KeyF', label: 'F', mouse2: true },
    weaponSlot1: { code: 'Digit1', label: '1' },
    weaponSlot2: { code: 'Digit2', label: '2' },
    weaponSlot3: { code: 'Digit3', label: '3' },
  },
};

// Version du schéma de sauvegarde : à incrémenter chaque fois qu'un changement du
// pipeline d'input (mapping par défaut, calcul du mouvement...) peut rendre d'anciennes
// données sauvegardées incorrectes. Sans ce versioning, un joueur ayant déjà persisté des
// réglages (même juste un rebind sur une touche annexe, ce qui réécrit TOUT l'objet
// `bindings`, pas seulement la touche modifiée — voir `rebind()`) resterait bloqué
// indéfiniment sur d'anciennes valeurs figées dans son `localStorage`, même après
// correction du code : un bug "données" invisible à la relecture de code, mais capable de
// reproduire à l'identique un symptôme comme "Z/S inversés" pour le joueur concerné, y
// compris sur du code par ailleurs correct (vérifié par simulation headless — voir
// CLAUDE.md "Pièges connus"). Bump vers v2 lors de l'audit qui a ajouté ce commentaire :
// toute donnée v1 est abandonnée (clé simplement orpheline en localStorage, sans risque)
// et chaque joueur repart une fois sur les presets par défaut vérifiés corrects.
const STORAGE_KEY = 'retro-adventure-controls-v2';

function cloneBindings(bindings) {
  const out = {};
  for (const action of ACTIONS) {
    out[action.id] = { ...bindings[action.id] };
  }
  return out;
}

// Best-effort, non agressif : on ne devine le layout que si le navigateur expose
// une API fiable (Keyboard API) permettant de savoir ce que produit réellement la
// touche physique "Q" du clavier. Sans ça, on reste sur QWERTY par défaut (les
// touches physiques restent correctes en AZERTY grâce aux `code`, seul le libellé
// affiché sera potentiellement à corriger par le joueur dans le menu).
async function detectLayout() {
  try {
    if (navigator.keyboard && navigator.keyboard.getLayoutMap) {
      const map = await navigator.keyboard.getLayoutMap();
      const producedByPhysicalQ = map.get('KeyQ');
      if (producedByPhysicalQ === 'a') return 'azerty';
      if (producedByPhysicalQ === 'q') return 'qwerty';
    }
  } catch (e) {
    // API non disponible / bloquée (contexte non sécurisé, permission...) : on abandonne
    // la détection plutôt que de deviner de façon hasardeuse.
  }
  return null;
}

export class KeyBindingsStore {
  constructor() {
    this.layout = 'qwerty';
    this.bindings = cloneBindings(LAYOUT_PRESETS.qwerty);
    this._load();
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const data = JSON.parse(raw);
        if (data && data.bindings) {
          this.layout = data.layout || 'custom';
          this.bindings = { ...cloneBindings(LAYOUT_PRESETS.qwerty), ...data.bindings };
          this.ready = Promise.resolve();
          return;
        }
      }
    } catch (e) {
      // localStorage indisponible ou données corrompues : on repart sur les valeurs par défaut
    }
    // Pas de préférence sauvegardée : tentative de détection auto (silencieuse, non bloquante)
    this._hasNeverBeenConfigured = true;
    this.ready = detectLayout().then((detected) => {
      if (detected && this._hasNeverBeenConfigured) {
        this.applyLayout(detected, { persist: false });
      }
    });
  }

  save() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ layout: this.layout, bindings: this.bindings })
      );
    } catch (e) {
      // Stockage indisponible (mode privé strict...) : on continue sans persister.
    }
  }

  applyLayout(layoutId, { persist = true } = {}) {
    if (!LAYOUT_PRESETS[layoutId]) return;
    this.layout = layoutId;
    this.bindings = cloneBindings(LAYOUT_PRESETS[layoutId]);
    if (persist) this.save();
  }

  restoreDefaults() {
    this.applyLayout('qwerty');
  }

  // Retourne l'id d'action déjà lié à ce code, ou null.
  findConflict(code, excludeActionId) {
    for (const action of ACTIONS) {
      if (action.id === excludeActionId) continue;
      const b = this.bindings[action.id];
      if (b.code === code || b.altCode === code) return action.id;
    }
    return null;
  }

  // Assigne une nouvelle touche physique à une action. En cas de conflit avec une autre
  // action, celle-ci perd la touche (comportement "swap" simple et prévisible).
  rebind(actionId, code, label) {
    const conflictId = this.findConflict(code, actionId);
    if (conflictId) {
      const conflictBinding = this.bindings[conflictId];
      if (conflictBinding.code === code) conflictBinding.code = null;
      if (conflictBinding.altCode === code) conflictBinding.altCode = null;
    }
    this.bindings[actionId] = { ...this.bindings[actionId], code, label };
    this.layout = 'custom';
    this.save();
    return conflictId;
  }

  getLabel(actionId) {
    const b = this.bindings[actionId];
    if (!b || !b.code) return '—';
    return b.label || b.code;
  }
}
