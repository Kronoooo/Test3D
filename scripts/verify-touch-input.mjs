// Vérification headless (sans navigateur) du pont tactile : détection d'appareil
// (isMobileDevice) et injection dans InputManager (setTouchAxis/setTouchAction ->
// isDown/consume/moveX/moveY), combinée à des entrées clavier simultanées. Outil PERMANENT
// (même patron que scripts/verify-input.mjs, voir CLAUDE.md "Pièges connus" pour pourquoi
// une vérification dynamique/headless est plus fiable qu'une relecture de code pour ce
// genre de pipeline d'input) — garde-fou contre une régression du support mobile/tactile
// documenté dans CLAUDE.md, "Support mobile / tactile".
//
// Usage : npm run test:touch  (ou node scripts/verify-touch-input.mjs)
//
// À relancer systématiquement si InputManager.js ou DeviceManager.js changent.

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

function setNavigator(props) {
  Object.defineProperty(global, 'navigator', { value: { ...props }, configurable: true, writable: true });
}
setNavigator({}); // par défaut : pas de Keyboard API, pas de tactile (comme verify-input.mjs)

const store = {};
global.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
};
const fakeDomElement = () => ({ addEventListener() {}, removeEventListener() {} });

// `matchMedia` : stub configurable par test, jamais fourni par Node — DeviceManager.js le
// vérifie via `typeof matchMedia === 'function'`, donc une simple fonction globale suffit
// (pas besoin de la poser sur `window`).
let mediaState = { coarse: false, noHover: false };
global.matchMedia = (query) => ({
  matches: query.includes('coarse') ? mediaState.coarse : query.includes('hover: none') ? mediaState.noHover : false,
});

let failures = 0;
function check(label, cond, detail = '') {
  const ok = !!cond;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
}

// ============================================================================
// A — isMobileDevice() : quelques profils d'appareil représentatifs
// ============================================================================
console.log('=== A. isMobileDevice() : profils d\'appareil ===');
{
  const { isMobileDevice } = await import('../src/game/DeviceManager.js');

  function profile({ ua = '', maxTouchPoints = 0, coarse = false, noHover = false }) {
    setNavigator({ userAgent: ua, maxTouchPoints });
    mediaState = { coarse, noHover };
    return isMobileDevice();
  }

  check(
    'PC desktop (pas de tactile, souris fine, UA desktop) -> PAS mobile',
    profile({ ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120', maxTouchPoints: 0, coarse: false, noHover: false }) === false
  );
  check(
    'Laptop à écran tactile MAIS piloté à la souris (pointeur fin, hover dispo) -> PAS mobile',
    profile({ ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120', maxTouchPoints: 10, coarse: false, noHover: false }) === false
  );
  check(
    'iPhone (Safari, pointeur grossier, pas de hover, UA iPhone) -> mobile',
    profile({ ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1', maxTouchPoints: 5, coarse: true, noHover: true }) === true
  );
  check(
    'iPad récent (iPadOS 13+, UA "Macintosh" déguisé, maxTouchPoints > 1) -> mobile',
    profile({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit Safari/605.1', maxTouchPoints: 5, coarse: true, noHover: true }) === true
  );
  check(
    'Vrai Mac de bureau (UA "Macintosh", pas de points de contact) -> PAS mobile',
    profile({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit Safari/605.1', maxTouchPoints: 0, coarse: false, noHover: false }) === false
  );
  check(
    'Android (pointeur grossier, pas de hover, UA Android) -> mobile',
    profile({ ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120 Mobile', maxTouchPoints: 5, coarse: true, noHover: true }) === true
  );

  // Reset pour les sections suivantes.
  setNavigator({});
  mediaState = { coarse: false, noHover: false };
}

// ============================================================================
// B — InputManager : pont tactile (setTouchAxis/setTouchAction) vs clavier, simultanés
// ============================================================================
console.log('\n=== B. InputManager : setTouchAxis/setTouchAction ===');
{
  const { KeyBindingsStore } = await import('../src/game/KeyBindings.js');
  const { InputManager } = await import('../src/game/InputManager.js');

  function freshInput() {
    const kb = new KeyBindingsStore();
    kb.applyLayout('qwerty', { persist: false });
    return new InputManager(fakeDomElement(), kb);
  }

  // --- Axe du joystick -> les 4 actions directionnelles discrètes (seuil de zone morte),
  // utilisé tel quel par KartingMode/SuperHeroMode/FPSPlayer (isDown(), pas moveX/moveY). ---
  {
    const input = freshInput();
    input.setTouchAxis(0, 0.2); // sous le seuil (0.35) : aucune action déclenchée
    check('axe tactile sous le seuil -> PAS moveForward', !input.isDown('moveForward'));

    input.setTouchAxis(0, 0.6); // au-dessus du seuil : avancer
    check('axe tactile (0, 0.6) -> moveForward', input.isDown('moveForward'));
    check('axe tactile (0, 0.6) -> PAS moveBackward', !input.isDown('moveBackward'));

    input.setTouchAxis(-0.6, 0); // gauche
    check('axe tactile (-0.6, 0) -> moveLeft', input.isDown('moveLeft'));
    check('axe tactile (-0.6, 0) -> PAS moveRight', !input.isDown('moveRight'));

    input.setTouchAxis(0.6, 0); // droite
    check('axe tactile (0.6, 0) -> moveRight', input.isDown('moveRight'));

    input.setTouchAxis(0, 0); // relâché : plus aucune action directionnelle
    check(
      'axe tactile relâché -> aucune action directionnelle active',
      !input.isDown('moveForward') && !input.isDown('moveBackward') && !input.isDown('moveLeft') && !input.isDown('moveRight')
    );
  }

  // --- moveX/moveY : priorité au signal analogique brut tant qu'il est actif (pas de
  // double comptage avec la dérivation digitale ci-dessus, voir InputManager.js). ---
  {
    const input = freshInput();
    input.setTouchAxis(0.4, -0.7);
    check('moveX analogique = valeur brute du joystick (0.4)', Math.abs(input.moveX - 0.4) < 1e-9, `moveX=${input.moveX}`);
    check('moveY analogique = valeur brute du joystick (-0.7)', Math.abs(input.moveY - (-0.7)) < 1e-9, `moveY=${input.moveY}`);

    input.setTouchAxis(0, 0);
    check('joystick relâché -> moveX/moveY retombent au clavier (0 ici, rien pressé)', input.moveX === 0 && input.moveY === 0);
  }

  // --- touchAxisX/touchAxisY : accès brut, pour Karting/Super-héros (steering analogique). ---
  {
    const input = freshInput();
    input.setTouchAxis(-0.33, 0.81);
    check('touchAxisX renvoie la valeur brute', Math.abs(input.touchAxisX - (-0.33)) < 1e-9);
    check('touchAxisY renvoie la valeur brute', Math.abs(input.touchAxisY - 0.81) < 1e-9);
  }

  // --- setTouchAction : bouton tactile <-> action, comme une touche maintenue/relâchée. ---
  {
    const input = freshInput();
    check('avant appui tactile -> PAS attack', !input.isDown('attack'));
    input.setTouchAction('attack', true);
    check('setTouchAction(attack, true) -> isDown(attack)', input.isDown('attack'));
    check('consume(attack) se déclenche une fois (front montant)', input.consume('attack'));
    check('consume(attack) ne se redéclenche pas tant que maintenu', !input.consume('attack'));
    input.setTouchAction('attack', false);
    check('setTouchAction(attack, false) -> PAS isDown(attack)', !input.isDown('attack'));
  }

  // --- Touche clavier ET tactile simultanées sur des actions différentes : aucune
  // interférence (chaque source reste indépendante, comme clavier+manette aujourd'hui). ---
  {
    const input = freshInput();
    fakeWindow._trigger('keydown', { code: 'KeyW' }); // avancer au clavier
    input.setTouchAction('attack', true); // tirer au doigt
    check('clavier moveForward + tactile attack -> les deux actives simultanément', input.isDown('moveForward') && input.isDown('attack'));
    fakeWindow._trigger('keyup', { code: 'KeyW' });
    input.setTouchAction('attack', false);
    check('relâchement des deux -> plus aucune active', !input.isDown('moveForward') && !input.isDown('attack'));
  }

  // --- clearTouch() : relâchement global (changement d'écran/mode). ---
  {
    const input = freshInput();
    input.setTouchAxis(0.5, 0.5);
    input.setTouchAction('jump', true);
    input.clearTouch();
    check(
      'clearTouch() -> axe et actions tactiles remis à zéro',
      input.touchAxisX === 0 && input.touchAxisY === 0 && !input.isDown('jump')
    );
  }

  // --- blur (changement d'app/onglet) : filet de sécurité, même garantie que clearTouch(). ---
  {
    const input = freshInput();
    input.setTouchAxis(0.5, 0.5);
    input.setTouchAction('jump', true);
    fakeWindow._trigger('blur', {});
    check(
      'blur -> état tactile aussi relâché (pas seulement clavier/souris)',
      input.touchAxisX === 0 && input.touchAxisY === 0 && !input.isDown('jump')
    );
  }
}

console.log(`\n${failures === 0 ? '✅ TOUS LES TESTS PASSENT' : `❌ ${failures} ÉCHEC(S)`}`);
process.exit(failures === 0 ? 0 : 1);
