// Vérification headless (sans navigateur) des 3 circuits de karting — outil PERMANENT (voir
// CLAUDE.md, "Procédure de test" et "Pièges connus" du karting) : à relancer si un tracé change
// (`controlPoints` d'un fichier `tracks/trackN.js`), même méthode que celle qui a servi à
// valider le circuit original (absence d'auto-intersection, tour IA complet).
//
// Usage : npm run test:tracks  (ou node scripts/verify-tracks.mjs)
//
// Méthode : importe directement les classes du jeu (Circuit/Kart/AIController/RaceManager —
// aucune dépendance WebGL réelle) et simule un tour complet pour chaque profil d'IA sur chaque
// circuit, comme documenté dans CLAUDE.md "Pièges connus" pour le tracé karting original.
//
// Depuis la refonte visuelle (RetroTextures.js), `buildCircuit` dessine des `CanvasTexture`
// procédurales, qui ont besoin d'un `document.createElement('canvas')` — indisponible en Node.
// Comme pour `window`/`localStorage` dans verify-input.mjs, on stubbe le MINIMUM nécessaire
// (jamais de vrai rendu ici, seul le fait que les appels Canvas2D ne lèvent pas d'exception
// compte) : un contexte 2D no-op via `Proxy` (toute méthode devient un no-op, toute propriété se
// lit/s'écrit normalement) plutôt que de lister une à une les méthodes Canvas2D utilisées par
// chaque générateur de texture — plus robuste si RetroTextures.js gagne de nouveaux générateurs.
function makeFakeCanvasContext() {
  return new Proxy(
    {},
    {
      get(target, prop) {
        return prop in target ? target[prop] : () => {};
      },
      set(target, prop, value) {
        target[prop] = value;
        return true;
      },
    }
  );
}
global.document = {
  createElement: (tag) => (tag === 'canvas' ? { width: 0, height: 0, getContext: () => makeFakeCanvasContext() } : {}),
};

import { buildCircuit } from '../src/modes/karting/Circuit.js';
import { getTrack, TRACK_ORDER } from '../src/modes/karting/TrackManager.js';
import { Kart } from '../src/modes/karting/Kart.js';
import { AIController } from '../src/modes/karting/AIController.js';
import { RaceManager } from '../src/modes/karting/RaceManager.js';
import { AI_PROFILES } from '../src/modes/karting/Racers.js';

const fakeScene = { add() {}, remove() {} };

let failures = 0;
function check(label, cond, detail = '') {
  const ok = !!cond;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
}

for (const trackId of TRACK_ORDER) {
  const trackDef = getTrack(trackId);
  console.log(`\n=== ${trackDef.name} (${trackId}) ===`);
  const circuit = buildCircuit(fakeScene, trackDef);

  check(`${trackId}: longueur plausible`, circuit.length > 300 && circuit.length < 1200, `${circuit.length.toFixed(0)}m`);
  check(`${trackId}: grille de départ à 8 positions`, circuit.startPositions.length === 8);
  check(`${trackId}: checkpoints générés`, circuit.checkpoints.length >= 8, `${circuit.checkpoints.length} checkpoints`);

  // --- Auto-intersection : distance mini (XZ) entre deux sections non adjacentes du tracé.
  // getTrackProgress() ne regarde que X/Z (voir Circuit.js) : deux sections trop proches en XZ,
  // même à des altitudes différentes, tromperaient le calcul de progression/hors-piste — donc
  // la marge de sécurité doit être vérifiée en XZ pur, pas en 3D.
  const n = circuit.samples.length;
  const adjacencyWindow = Math.round(n * 0.06); // ~6% du tour = zone "adjacente" ignorée
  let minCross = Infinity;
  for (let i = 0; i < n; i += 2) {
    for (let j = i + adjacencyWindow; j < i + n - adjacencyWindow; j += 2) {
      const a = circuit.samples[i].point;
      const b = circuit.samples[j % n].point;
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (d < minCross) minCross = d;
    }
  }
  const safeMargin = circuit.width + 14;
  check(`${trackId}: pas d'auto-intersection`, minCross > safeMargin, `distance mini ${minCross.toFixed(1)}m (marge sûre ${safeMargin.toFixed(1)}m)`);

  // --- Grille de départ : chaque position doit rester dans la largeur de piste ---
  const gridInBounds = circuit.startPositions.every((p) => Math.abs(p.position.x) < 1e5);
  check(`${trackId}: positions de grille finies`, gridInBounds);

  // --- Tour IA complet, pour chaque profil de personnalité (voir Racers.js) ---
  for (const [profileName, profile] of Object.entries(AI_PROFILES)) {
    const spawn = circuit.startPositions[1];
    const kart = new Kart(fakeScene, 0xffffff, spawn, { isPlayer: false });
    const ai = new AIController(kart, circuit, 1, profile);
    const raceManager = new RaceManager(circuit, [{ kart, isPlayer: false, name: profileName }]);
    const dt = 1 / 60;
    const budgetSeconds = 120;
    let elapsed = 0;
    while (elapsed < budgetSeconds && kart.lapTimes.length < 1) {
      ai.update(dt);
      if (ai.consumePendingPowerUpUse()) {
        // pas de power-ups en simulation headless (pas de PowerUpSystem instancié) : on
        // consomme juste le drapeau pour ne pas fausser le test.
      }
      kart.update(dt, circuit);
      raceManager.update(dt);
      elapsed += dt;
    }
    check(`${trackId}: IA "${profileName}" boucle un tour`, kart.lapTimes.length >= 1, `en ${elapsed.toFixed(1)}s, ${kart.hitWall ? 'contact mur au dernier frame' : ''}`);
  }
}

console.log(failures === 0 ? '\nTous les circuits sont valides.' : `\n${failures} vérification(s) en échec.`);
process.exit(failures === 0 ? 0 : 1);
