import { isMobileDevice } from '../../game/DeviceManager.js';
import { VirtualJoystick } from './VirtualJoystick.js';
import { TouchButton } from './TouchButton.js';
import { CameraTouchArea } from './CameraTouchArea.js';

// Layout par mode : uniquement les boutons qui correspondent à une action RÉELLEMENT
// utilisée par ce mode (voir CLAUDE.md, "Contrôles multi-modes" — même table que celle qui
// pilote déjà OPTIONS -> CONTRÔLES). `slot` pilote le placement CSS (voir style.css,
// `.mobile-btn-*`) : primary/secondary/tertiary/quaternary forment le cluster bottom-right,
// weapon1-3 une petite rangée dédiée (FPS uniquement).
//
// Karting : le joystick (axisLock: 'x') ne pilote QUE le braquage — accélérer/freiner sont
// des boutons dédiés (moveForward/moveBackward), comme demandé ("Droite: ACCÉLÉRER /
// FREINER") plutôt qu'en poussant le joystick vers l'avant/l'arrière. Sans cet axisLock, un
// tremblement vertical du pouce en steering déclencherait moveForward/moveBackward malgré
// tout (InputManager dérive ces actions du joystick par seuil, voir InputManager.js) — piège
// trouvé en concevant ce layout, voir CLAUDE.md.
const MODE_LAYOUTS = {
  adventure: {
    joystickAxisLock: 'both',
    buttons: [
      { actionId: 'attack', label: 'ATTAQUE', slot: 'primary' },
      { actionId: 'jump', label: 'SAUT', slot: 'secondary' },
      { actionId: 'run', label: 'COURIR', slot: 'tertiary' },
    ],
  },
  karting: {
    joystickAxisLock: 'x',
    buttons: [
      { actionId: 'moveForward', label: 'GAZ', slot: 'primary' },
      { actionId: 'moveBackward', label: 'FREIN', slot: 'secondary' },
      { actionId: 'jump', label: 'DRIFT', slot: 'tertiary' },
      { actionId: 'usePower', label: 'OBJET', slot: 'quaternary' },
      // Saut (voir CLAUDE.md, "REFONTE GAMEPLAY KARTING") : `attack`, même action que le clavier
      // (Q/A, voir KartingMode.js) — pas de bouton dédié au boost, obtenu automatiquement au
      // relâchement du drift (voir CLAUDE.md point 23, "ne devrait pas nécessiter un bouton
      // supplémentaire").
      { actionId: 'attack', label: 'SAUT', slot: 'quinary' },
    ],
  },
  superhero: {
    joystickAxisLock: 'both',
    buttons: [
      { actionId: 'jump', label: 'MONTER', slot: 'primary' },
      { actionId: 'descend', label: 'DESCENDRE', slot: 'secondary' },
      { actionId: 'run', label: 'BOOST', slot: 'tertiary' },
    ],
  },
  fps: {
    joystickAxisLock: 'both',
    buttons: [
      { actionId: 'attack', label: 'TIR', slot: 'primary' },
      { actionId: 'secondaryFire', label: 'VISER', slot: 'secondary' },
      { actionId: 'jump', label: 'SAUT', slot: 'tertiary' },
      { actionId: 'weaponSlot1', label: '1', slot: 'weapon1' },
      { actionId: 'weaponSlot2', label: '2', slot: 'weapon2' },
      { actionId: 'weaponSlot3', label: '3', slot: 'weapon3' },
    ],
  },
  // Mode Rythme (voir CLAUDE.md, "Mode Rythme") : ni déplacement ni caméra pilotable, donc
  // `disableJoystick`/`disableCameraZone` (voir showForMode ci-dessous — flags additifs,
  // absents des 4 autres layouts donc aucune régression pour eux). 4 boutons "lane" en
  // rangée basse plutôt que le cluster diagonal habituel des .mobile-btn-primary/secondary/...
  // (voir style.css, .mobile-btn-lane1-4) — chacun garde son propre Set de pointerId
  // (TouchButton) donc le multitouch inter-lanes fonctionne "gratuitement" (plusieurs doigts
  // sur des boutons différents en même temps, voir CLAUDE.md "Support mobile / tactile").
  // `lane` (pas `actionId`) : câblé par _rebuildButtons ci-dessous directement vers
  // RhythmInput.pressLane(lane), pas vers input.setTouchAction() — un jeu de rythme a besoin
  // de l'horodatage précis de TouchButton.onDown, pas d'un isDown() sondé à la frame (voir
  // RhythmInput.js).
  rhythm: {
    disableJoystick: true,
    disableCameraZone: true,
    buttons: [
      { lane: 0, label: '1', slot: 'lane1' },
      { lane: 1, label: '2', slot: 'lane2' },
      { lane: 2, label: '3', slot: 'lane3' },
      { lane: 3, label: '4', slot: 'lane4' },
    ],
  },
};

// Orchestrateur unique, construit une fois par main.js (voir CLAUDE.md, "Support mobile /
// tactile"). Toutes les méthodes publiques sont des no-op si l'appareil n'est pas détecté
// comme mobile (`isMobileDevice()`, testé une seule fois ici) — main.js n'a donc jamais
// besoin de re-tester la détection à chaque site d'appel.
export class MobileControls {
  constructor(input, rootEl) {
    this.input = input;
    this.enabled = isMobileDevice();
    this.root = rootEl;
    this._buttons = [];
    this._cameraTarget = null; // { begin, apply, end } — voir _wireCameraDrag()
    this._currentKind = null;

    if (!this.enabled) return;

    this.root.classList.remove('hidden');

    this.joystickZone = document.createElement('div');
    this.joystickZone.className = 'mobile-joystick-zone';
    this.cameraZone = document.createElement('div');
    this.cameraZone.className = 'mobile-camera-zone';
    this.buttonsLayer = document.createElement('div');
    this.buttonsLayer.className = 'mobile-buttons-layer';
    // Ordre DOM important : buttonsLayer en dernier -> peint au-dessus de cameraZone, donc
    // le hit-test d'un tap sur un bouton résout vers le bouton, jamais vers la zone de drag
    // caméra sous-jacente (voir CameraTouchArea.js).
    this.root.append(this.joystickZone, this.cameraZone, this.buttonsLayer);

    this.joystick = new VirtualJoystick(this.joystickZone, input, { axisLock: 'both' });
    this.cameraTouch = new CameraTouchArea(this.cameraZone);
    this.cameraTouch.onDragStart = () => this._cameraTarget?.begin?.();
    this.cameraTouch.onDrag = (dx, dy) => this._cameraTarget?.apply?.(dx, dy);
    this.cameraTouch.onDragEnd = () => this._cameraTarget?.end?.();

    // Bouton pause universel (voir CLAUDE.md, "Support mobile / tactile") : sans clavier,
    // rien d'autre ne peut ouvrir le menu pause au doigt (Échap n'existe pas) — sans lui, une
    // partie mobile serait tout simplement impossible à mettre en pause. Un simple `click`
    // (pas de logique continue/pointerId à suivre, contrairement à TouchButton) suffit ; câblé
    // par main.js vers exactement le même `togglePause()` que la touche Échap, donc le même
    // comportement (musique suspendue, mode mis de côté sans update()...) sans le dupliquer.
    this.pauseButton = document.createElement('button');
    this.pauseButton.type = 'button';
    this.pauseButton.className = 'mobile-pause-btn';
    this.pauseButton.textContent = '❚❚';
    this.pauseButton.addEventListener('click', () => this.onPauseRequested?.());
    this.onPauseRequested = null;
    this.buttonsLayer.appendChild(this.pauseButton);

    this.root.classList.add('hidden'); // masqué tant qu'aucun mode n'est actif (voir showForMode)
  }

  // `kind` : 'adventure' | 'karting' | 'superhero' | 'fps'. `mode` : l'instance de mode
  // fraîchement construite (voir main.js, startXxx()) — sert uniquement à retrouver
  // l'instance de caméra à orienter (tpCamera pour les 3 modes 3e personne, fpCamera pour le
  // FPS), jamais touchée pour autre chose.
  showForMode(kind, mode) {
    if (!this.enabled) return;
    const layout = MODE_LAYOUTS[kind];
    if (!layout) return;

    this._currentKind = kind;
    // `disableJoystick`/`disableCameraZone` (mode Rythme uniquement, voir MODE_LAYOUTS) :
    // masque la zone ET coupe ses évènements pointeur (`pointer-events`, pas seulement
    // visuel) — sans ça un doigt posé en dehors des boutons de lane dans la zone gauche
    // ferait quand même apparaître le joystick flottant par-dessous (voir
    // VirtualJoystick.js, "flottant" = se positionne sous le premier pointerdown reçu par sa
    // zone). Les 4 layouts existants ne passent jamais ces flags -> comportement inchangé
    // (le `false` par défaut de `?? false` restaure explicitement les zones actives si un
    // mode précédent les avait désactivées).
    this.joystickZone.classList.toggle('hidden', !!layout.disableJoystick);
    this.cameraZone.classList.toggle('hidden', !!layout.disableCameraZone);
    this.joystick.axisLock = layout.joystickAxisLock ?? 'both';
    this._rebuildButtons(layout.buttons, mode);
    this._wireCameraDrag(kind, mode, layout);

    this.root.classList.remove('hidden');
  }

  _rebuildButtons(buttonDefs, mode) {
    for (const btn of this._buttons) btn.dispose();
    this._buttons = buttonDefs.map((def) => {
      // Boutons de lane (mode Rythme, voir MODE_LAYOUTS.rhythm) : pas d'actionId, câblés
      // directement vers RhythmInput.pressLane(lane) pour un horodatage précis (voir
      // TouchButton.js, callback onDown, et RhythmInput.js) plutôt que via
      // input.setTouchAction()/isDown() comme les autres modes.
      const opts = def.lane !== undefined ? { ...def, onDown: () => mode.rhythmInput.pressLane(def.lane) } : def;
      const btn = new TouchButton(this.input, opts);
      this.buttonsLayer.appendChild(btn.el);
      return btn;
    });
  }

  _wireCameraDrag(kind, mode, layout) {
    if (layout?.disableCameraZone) {
      this._cameraTarget = null; // mode Rythme : pas de caméra pilotable au doigt (voir RhythmMode.js)
    } else if (kind === 'fps') {
      const fpCamera = mode.player.fpCamera;
      this._cameraTarget = { apply: (dx, dy) => fpCamera.applyTouchLook(dx, dy) };
    } else {
      const tpCamera = mode.tpCamera;
      this._cameraTarget = {
        begin: () => tpCamera.beginTouchOrbit(),
        apply: (dx, dy) => tpCamera.applyTouchOrbit(dx, dy),
        end: () => tpCamera.endTouchOrbit(),
      };
    }
  }

  // Cache les contrôles ET relâche tout état actif (joystick, boutons, drag caméra en
  // cours) — appelé au même endroit que les 4 HUD dans main.js (hideAllScreens()), pour
  // qu'aucune action tactile ne reste "collée" en changeant d'écran (menu, pause, écran de
  // fin...). `input.clearTouch()` en filet de sécurité final.
  hide() {
    if (!this.enabled) return;
    this.root.classList.add('hidden');
    this.joystick.release();
    for (const btn of this._buttons) btn.release();
    this.cameraTouch.release();
    this._cameraTarget = null;
    this._currentKind = null;
    this.input.clearTouch();
  }
}
