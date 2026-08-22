// Vérification headless (sans navigateur) du pipeline d'input, du clavier physique
// jusqu'au déplacement effectif dans les trois modes. Outil PERMANENT (contrairement aux
// scripts de diagnostic ponctuels, voir .claude/skills/testing/SKILL.md) : garde-fou
// contre le retour du bug "Z/S inversés" documenté dans CLAUDE.md ("Pièges connus"),
// notamment pour tout futur 4e mode qui réutiliserait InputManager/KeyBindings.
//
// Usage : npm run test:input  (ou node scripts/verify-input.mjs)
//
// Méthode : importe directement les classes du jeu (aucune dépendance WebGL/DOM réelle,
// seuls `window`/`navigator`/`localStorage` sont stubbés) et simule des entrées
// synthétiques sur plusieurs frames, comme documenté dans CLAUDE.md "Pièges connus" —
// plus fiable qu'une relecture de code pour ce genre de bug dynamique.

import * as THREE from 'three';

function makeFakeWindow() {
  const listeners = {};
  return {
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) {
      if (listeners[type]) listeners[type] = listeners[type].filter((f) => f !== fn);
    },
    _trigger(type, evt) { for (const fn of listeners[type] || []) fn(evt); },
  };
}
const fakeWindow = makeFakeWindow();
global.window = fakeWindow;
// Node 20+ expose un `navigator` global en lecture seule : on le redéfinit pour simuler
// un navigateur sans Keyboard API (détection de layout ignorée, comme sur Firefox/Safari).
Object.defineProperty(global, 'navigator', { value: {}, configurable: true, writable: true });
const store = {};
global.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
};
const fakeDomElement = () => ({ addEventListener() {}, removeEventListener() {} });
const fakeScene = () => ({ add() {}, remove() {} });
// Le karting construit désormais des CanvasTexture procédurales (RetroTextures.js, voir
// CLAUDE.md "Conventions de code" — la partie E ci-dessous construit un vrai KartingMode) : un
// `document.createElement('canvas')` minimal, même patron que verify-tracks.mjs (contexte 2D
// no-op via Proxy, aucun vrai rendu ici, seul l'absence d'exception compte).
function makeFakeCanvasContext() {
  return new Proxy({}, {
    get(target, prop) { return prop in target ? target[prop] : () => {}; },
    set(target, prop, value) { target[prop] = value; return true; },
  });
}
global.document = {
  createElement: (tag) => (tag === 'canvas' ? { width: 0, height: 0, getContext: () => makeFakeCanvasContext() } : {}),
};

let failures = 0;
function check(label, cond, detail = '') {
  const ok = !!cond;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
}

// ============================================================================
// A — clavier physique -> action (AZERTY: Z/S/Q/D, QWERTY: W/S/A/D -> mêmes `code`)
// ============================================================================
console.log('=== A. KeyBindings + InputManager : touche physique -> action ===');
{
  const { KeyBindingsStore } = await import('../src/game/KeyBindings.js');
  const { InputManager } = await import('../src/game/InputManager.js');

  // { code KeyboardEvent physique : [action attendue ON, action attendue OFF] }
  const EXPECTED = {
    KeyW: ['moveForward', 'moveBackward'], // Z en AZERTY, W en QWERTY (même position physique)
    KeyS: ['moveBackward', 'moveForward'], // S dans les deux layouts
    KeyA: ['moveLeft', 'moveRight'],        // Q en AZERTY, A en QWERTY
    KeyD: ['moveRight', 'moveLeft'],        // D dans les deux layouts
  };

  for (const layout of ['azerty', 'qwerty']) {
    const kb = new KeyBindingsStore();
    kb.applyLayout(layout, { persist: false });
    const input = new InputManager(fakeDomElement(), kb);

    for (const [code, [onAction, offAction]] of Object.entries(EXPECTED)) {
      fakeWindow._trigger('keydown', { code });
      check(`[${layout}] code ${code} -> isDown('${onAction}')`, input.isDown(onAction));
      check(`[${layout}] code ${code} -> PAS isDown('${offAction}')`, !input.isDown(offAction));
      fakeWindow._trigger('keyup', { code });
    }
  }
}

// ============================================================================
// B — Player + ThirdPersonCamera (Aventure) : direction réelle, pas de résonance
// ============================================================================
console.log('\n=== B. Player + ThirdPersonCamera (Aventure) : direction du déplacement ===');
{
  const { Player } = await import('../src/game/Player.js');
  const { ThirdPersonCamera } = await import('../src/game/ThirdPersonCamera.js');
  const { Box } = await import('../src/game/Collision.js');

  const platforms = [{ solid: true, wall: false, box: new Box(0, 0, 0, 2000, 1, 2000) }];

  function simulate(moveX, moveY, seconds) {
    const player = new Player(fakeScene(), new THREE.Vector3(0, 1, 0));
    const tpCamera = new ThirdPersonCamera(new THREE.PerspectiveCamera(60, 1, 0.1, 1000), fakeDomElement(), {
      initialYaw: player.yaw,
    });
    const input = { moveX, moveY, isDown: () => false, consume: () => false };
    const dt = 1 / 60;
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      player.update(dt, input, tpCamera.effectiveYaw, platforms);
      tpCamera.update(dt, player.position, player.mesh.rotation.y, null, { freezeYaw: player.hasMoveInput });
    }
    return player;
  }

  const fwdYaw = simulate(0, 1, 3).yaw;
  const backYaw = simulate(0, -1, 3).yaw;
  const leftYaw = simulate(-1, 0, 2).yaw;
  const rightYaw = simulate(1, 0, 2).yaw;
  const angleDiff = (a, b) => Math.abs(((a - b + Math.PI) % (Math.PI * 2)) - Math.PI);

  check('avancer/reculer : yaw convergé exactement opposé (180°)', Math.abs(angleDiff(fwdYaw, backYaw) - Math.PI) < 0.01);
  check('avancer/gauche : yaw convergé à 90°', Math.abs(angleDiff(fwdYaw, leftYaw) - Math.PI / 2) < 0.01);
  check('avancer/droite : yaw convergé à 90°, côté opposé à gauche', Math.abs(angleDiff(fwdYaw, rightYaw) - Math.PI / 2) < 0.01 && Math.abs(angleDiff(leftYaw, rightYaw) - Math.PI) < 0.01);

  // Pas de rotation perpétuelle (résonance caméra/joueur) sur un recul prolongé.
  const p = new Player(fakeScene(), new THREE.Vector3(0, 1, 0));
  const cam = new ThirdPersonCamera(new THREE.PerspectiveCamera(60, 1, 0.1, 1000), fakeDomElement(), { initialYaw: p.yaw });
  const input = { moveX: 0, moveY: -1, isDown: () => false, consume: () => false };
  const dt = 1 / 60;
  let yawAt3s = null;
  for (let i = 0; i < 360; i++) {
    p.update(dt, input, cam.effectiveYaw, platforms);
    cam.update(dt, p.position, p.mesh.rotation.y, null, { freezeYaw: p.hasMoveInput });
    if (i === 179) yawAt3s = p.yaw;
  }
  check('reculer 6s : yaw stable après 3s (pas de spin perpétuel)', Math.abs(p.yaw - yawAt3s) < 0.01, `dérive=${Math.abs(p.yaw - yawAt3s).toFixed(5)}rad`);
}

// ============================================================================
// C — Kart (Karting) : throttle avant/arrière
// ============================================================================
console.log('\n=== C. Kart (Karting) : direction du déplacement ===');
{
  const { Kart } = await import('../src/modes/karting/Kart.js');
  const dt = 1 / 60;

  const fwd = new Kart(fakeScene(), 0xff0000, { position: new THREE.Vector3(), yaw: 0 }, { isPlayer: true });
  fwd.setControls(1, 0, false);
  for (let i = 0; i < 120; i++) fwd.update(dt, null);
  check('Kart moveForward -> vitesse positive', fwd.speed > 0, `speed=${fwd.speed.toFixed(2)}`);

  const back = new Kart(fakeScene(), 0xff0000, { position: new THREE.Vector3(), yaw: 0 }, { isPlayer: true });
  back.setControls(-1, 0, false);
  for (let i = 0; i < 180; i++) back.update(dt, null);
  check('Kart moveBackward (depuis arrêt) -> vitesse négative', back.speed < 0, `speed=${back.speed.toFixed(2)}`);
}

// ============================================================================
// D — Hero (Super-héros) : avant/arrière + montée/descente
// ============================================================================
console.log('\n=== D. Hero (Super-héros) : direction du déplacement ===');
{
  const { Hero } = await import('../src/modes/superhero/Hero.js');
  const dt = 1 / 60;

  const fwd = new Hero(fakeScene(), new THREE.Vector3(0, 10, 0));
  fwd.setControls(1, 0, 0, false);
  for (let i = 0; i < 120; i++) fwd.update(dt, null);
  check('Hero moveForward -> vitesse positive', fwd.speed > 0, `speed=${fwd.speed.toFixed(2)}`);

  const back = new Hero(fakeScene(), new THREE.Vector3(0, 10, 0));
  back.setControls(-1, 0, 0, false);
  for (let i = 0; i < 120; i++) back.update(dt, null);
  check('Hero moveBackward -> vitesse négative', back.speed < 0, `speed=${back.speed.toFixed(2)}`);

  const up = new Hero(fakeScene(), new THREE.Vector3(0, 10, 0));
  up.setControls(0, 0, 1, false); // jump = monter
  for (let i = 0; i < 60; i++) up.update(dt, null);
  check('Hero "monter" (jump) -> altitude augmente', up.position.y > 10, `y=${up.position.y.toFixed(2)}`);

  const down = new Hero(fakeScene(), new THREE.Vector3(0, 10, 0));
  down.setControls(0, 0, -1, false); // descend = descendre
  for (let i = 0; i < 60; i++) down.update(dt, null);
  check('Hero "descendre" (Ctrl) -> altitude diminue', down.position.y < 10, `y=${down.position.y.toFixed(2)}`);
}

// ============================================================================
// E — Direction ABSOLUE gauche/droite (miroir), via les 3 modes réels de bout en bout
// ============================================================================
// Les parties B/C/D ci-dessus (et l'historique du bug "Z/S") ne vérifient que la
// cohérence RELATIVE (gauche/droite à 90° l'un de l'autre, opposés entre eux) : un miroir
// global cohérent en interne (tout inversé par rapport à l'écran réel, mais internement
// consistant) passerait ces tests sans problème — c'est exactement le bug "Q/D inversés"
// trouvé après coup lors de l'audit (voir CLAUDE.md, "Pièges connus"). Cette partie
// calcule la vraie "droite écran" de la caméra via sa matrice Three.js réelle
// (camera.matrixWorld après lookAt()) et vérifie que moveRight/moveLeft déplacent bien de
// CE côté-là, en passant par les vraies classes de mode (pas juste Kart.js/Hero.js) car le
// bug vivait dans la conversion action -> steerInput faite par KartingMode.js/
// SuperHeroMode.js, pas dans leur physique interne.
console.log('\n=== E. Direction ABSOLUE gauche/droite (miroir), 3 modes réels ===');
{
  const { AdventureMode } = await import('../src/modes/adventure/AdventureMode.js');
  const { KartingMode } = await import('../src/modes/karting/KartingMode.js');
  const { SuperHeroMode } = await import('../src/modes/superhero/SuperHeroMode.js');

  const fakeHud = () => ({ show() {}, hide() {}, update() {}, showMessage() {} });
  const fakeAudio = () => new Proxy({}, { get: () => () => {} });

  function screenRightOf(camera) {
    camera.updateMatrixWorld(true);
    return new THREE.Vector3(1, 0, 0).transformDirection(camera.matrixWorld).setY(0).normalize();
  }

  function makeMutableInput() {
    const down = {};
    // moveX/moveY en getters vivants : Player.js les lit directement (contrairement à
    // Kart/Hero, qui lisent isDown() eux-mêmes) — des valeurs statiques figeraient
    // hasMoveInput à false et le joueur ne bougerait jamais dans ce test.
    const input = {
      isDown: (a) => !!down[a],
      consume: () => false,
      get moveX() { return (down.moveRight ? 1 : 0) - (down.moveLeft ? 1 : 0); },
      get moveY() { return (down.moveForward ? 1 : 0) - (down.moveBackward ? 1 : 0); },
    };
    return { input, down };
  }

  // direction: 'moveRight' ou 'moveLeft'. expectSign: +1 (doit finir à droite écran) ou -1 (gauche).
  function checkDirection(label, build, getPos, direction, expectSign, settleFrames, testFrames) {
    const camera = new THREE.PerspectiveCamera(62, 1.6, 0.1, 140);
    const { input, down } = makeMutableInput();
    const mode = build(camera, input);
    // Phase 1 : aucune touche, laisse la caméra se stabiliser (position ET rotation)
    // derrière la cible avant de mesurer sa vraie "droite écran".
    for (let i = 0; i < settleFrames; i++) mode.update(1 / 60, i / 60);
    const camRight = screenRightOf(camera);
    const start = getPos(mode).clone();
    // Phase 2 : la touche testée est pressée (+ avancer, pour karting/super-héros qui ont
    // besoin de vitesse pour braquer).
    down.moveForward = true;
    down[direction] = true;
    for (let i = 0; i < testFrames; i++) mode.update(1 / 60, i / 60);
    const delta = getPos(mode).clone().sub(start).setY(0).normalize();
    mode.dispose();
    const dot = delta.dot(camRight);
    check(`[${label}] ${direction} -> ${expectSign > 0 ? 'DROITE' : 'GAUCHE'} écran réelle`, dot * expectSign > 0.3, `dot=${dot.toFixed(3)}`);
  }

  checkDirection('Aventure', (camera, input) => new AdventureMode({ camera, canvas: fakeDomElement(), input, audio: fakeAudio(), hud: fakeHud() }), (m) => m.player.position, 'moveRight', +1, 60, 120);
  checkDirection('Aventure', (camera, input) => new AdventureMode({ camera, canvas: fakeDomElement(), input, audio: fakeAudio(), hud: fakeHud() }), (m) => m.player.position, 'moveLeft', -1, 60, 120);

  const buildKarting = (camera, input) => {
    const m = new KartingMode({ camera, canvas: fakeDomElement(), input, audio: fakeAudio(), keyBindings: {} });
    m.countdownTimer = 0; // roule immédiatement, sans attendre le décompte 3-2-1-GO
    return m;
  };
  // testFrames relevé à 120 -> 80 (voir docs/architecture.md "Fenêtre du test de direction
  // Karting") : plein braquage + accélération depuis l'arrêt fait décrire au kart un virage très
  // serré qui, maintenu 2s pleines (120 frames), a le temps de boucler sur plus d'un demi-tour —
  // passé ce point le kart peut se retrouver à re-pointer vers un cap qui n'est plus franchement
  // "à droite écran" au sens de ce test (déplacement net dominé par la boucle plutôt que par le
  // premier virage), un artefact de la fenêtre choisie plutôt qu'un problème de direction (vérifié
  // par balayage image par image : dot croît proprement de 30 à 100 frames, pic à 0.96 vers
  // 60-80 frames, puis SEULEMENT au-delà de ~110 frames redescend voire s'inverse une fois le tour
  // complété). 80 frames (1.33s) reste une fenêtre substantielle, dans la zone stable, et plus
  // représentative de "la touche tourne bien le kart à droite" qu'un test qui dépend de l'instant
  // précis où une boucle complète en cours.
  checkDirection('Karting', buildKarting, (m) => m.playerKart.position, 'moveRight', +1, 90, 80);
  checkDirection('Karting', buildKarting, (m) => m.playerKart.position, 'moveLeft', -1, 90, 80);

  // Altitude relevée après construction : hors de portée des collisions immeubles, pour
  // isoler le braquage pur (sinon un immeuble proche du point d'envol peut dévier la
  // trajectoire et fausser la mesure — piège rencontré en écrivant ce test).
  const buildSuperHero = (camera, input) => {
    const m = new SuperHeroMode({ camera, canvas: fakeDomElement(), input, audio: fakeAudio() });
    m.hero.position.y = 60;
    m.hero.mesh.position.copy(m.hero.position);
    return m;
  };
  checkDirection('Super-héros', buildSuperHero, (m) => m.hero.position, 'moveRight', +1, 90, 120);
  checkDirection('Super-héros', buildSuperHero, (m) => m.hero.position, 'moveLeft', -1, 90, 120);
}

console.log(`\n${failures === 0 ? `✅ TOUS LES TESTS PASSENT` : `❌ ${failures} ÉCHEC(S)`}`);
process.exit(failures === 0 ? 0 : 1);
