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
// drift (même touche Espace, ré-interprétée par KartingMode — convention EXISTANTE,
// délibérément conservée telle quelle à l'ajout d'un vrai saut karting, voir juste en
// dessous), et `usePower` sert à utiliser un power-up ramassé. En mode super-héros,
// `jump`=monter, `descend`=descendre, `run`=boost — voir CLAUDE.md, section "Contrôles
// multi-modes".
//
// Saut karting (voir CLAUDE.md, "Gameplay Karting — drift/boost/saut") : `attack` (Q/A,
// totalement inutilisée en karting jusqu'ici) plutôt que de déplacer le drift hors de
// `jump`/Espace — l'ancienne touche de drift est une convention déjà établie, ne pas la
// perturber pour un mécanisme qui n'existait pas encore (voir aussi Kart.js/KartingMode.js).
export const ACTIONS = [
  { id: 'moveForward', label: 'Avancer / Accélérer' },
  { id: 'moveLeft', label: 'Gauche' },
  { id: 'moveBackward', label: 'Reculer / Freiner' },
  { id: 'moveRight', label: 'Droite' },
  { id: 'jump', label: 'Saut / Drift / Monter' },
  { id: 'descend', label: 'Descendre' },
  { id: 'run', label: 'Courir / Boost' },
  { id: 'attack', label: 'Attaque / Tir / Saut (Karting)' },
  { id: 'usePower', label: 'Utiliser objet' },
  // FPS uniquement : tir secondaire (clic droit) et sélection d'arme rapide. Réutilisent
  // le même mécanisme que `mouse` (voir `mouse2` dans InputManager._actionDownRaw) plutôt
  // que d'inventer un système clavier dédié — voir CLAUDE.md, "Contrôles multi-modes".
  { id: 'secondaryFire', label: 'Tir secondaire' },
  { id: 'weaponSlot1', label: 'Arme 1' },
  { id: 'weaponSlot2', label: 'Arme 2' },
  { id: 'weaponSlot3', label: 'Arme 3' },
  // Mode Rythme uniquement (voir CLAUDE.md, section "Mode Rythme") : 4 lanes. `code`
  // identique dans les deux presets (comme le reste de ce fichier) choisi pour que la touche
  // AZERTY affichée soit exactement Q/S/D/F (demande explicite) — voir le commentaire sur
  // LAYOUT_PRESETS.azerty.rhythmLane1 plus bas pour le détail du mapping physique. Ne sont
  // JAMAIS lues par polling isDown()/consume() pour le jugement des notes (voir
  // RhythmInput.js — timestamp précis requis, pas un sondage par frame) ; seul le rebinding
  // (ce fichier + ControlsMenu.js) passe par l'abstraction standard, comme toute autre action.
  { id: 'rhythmLane1', label: 'Rythme — Lane 1' },
  { id: 'rhythmLane2', label: 'Rythme — Lane 2' },
  { id: 'rhythmLane3', label: 'Rythme — Lane 3' },
  { id: 'rhythmLane4', label: 'Rythme — Lane 4' },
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
    // Mode Rythme : `code:'KeyA'` est la touche physique qui affiche "A" sur un clavier
    // QWERTY (référentiel de `code`, voir en-tête de fichier) — le schéma QWERTY obtenu est
    // donc A/S/D/F, la disposition "maison" standard des jeux de rythme sur ce layout.
    rhythmLane1: { code: 'KeyA', label: 'A' },
    rhythmLane2: { code: 'KeyS', label: 'S' },
    rhythmLane3: { code: 'KeyD', label: 'D' },
    rhythmLane4: { code: 'KeyF', label: 'F' },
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
    // Mode Rythme (voir CLAUDE.md, section "Mode Rythme") : demande explicite du projet —
    // Q/S/D/F en AZERTY. `code:'KeyA'` est la touche physique qui affiche "Q" sur un clavier
    // AZERTY (même règle que `moveLeft` ci-dessus : `code:'KeyA'` -> label "Q" en azerty) ;
    // S/D/F sont à la même position physique dans les deux layouts (rangée du milieu
    // identique QWERTY/AZERTY), d'où `code:'KeyS'/'KeyD'/'KeyF'` inchangés. Même `code` que
    // le preset qwerty ci-dessus pour rhythmLane1 (KeyA) : seule la touche physique compte,
    // voir la règle générale en tête de fichier ("Z/S inversés"). Note : `code:'KeyA'` est
    // AUSSI le binding par défaut de `moveLeft` (label "Q" en azerty également, voir plus
    // haut) — chevauchement inévitable et sans conséquence pratique : ce n'est jamais la
    // même touche physique "Q" qui est *demandée* pour deux rôles à la fois, c'est que
    // "tourner à gauche" (3 autres modes) et "lane 1" (mode Rythme) ne sont JAMAIS lus par le
    // même mode en même temps. Pas un conflit à corriger (findConflict()/rebind() dans
    // KeyBindingsStore le géreraient de toute façon si le joueur rebindait manuellement l'une
    // des deux actions sur une touche déjà prise).
    rhythmLane1: { code: 'KeyA', label: 'Q' },
    rhythmLane2: { code: 'KeyS', label: 'S' },
    rhythmLane3: { code: 'KeyD', label: 'D' },
    rhythmLane4: { code: 'KeyF', label: 'F' },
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
