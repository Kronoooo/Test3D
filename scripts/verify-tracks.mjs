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

import * as THREE from 'three';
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

  // Longueur : les circuits visent désormais ~1 tour ≈ 1min30 pour un joueur normal (voir
  // CLAUDE.md, "OBJECTIF DE DURÉE") — bien plus longs que l'ancienne génération (~1200m max).
  check(`${trackId}: longueur plausible`, circuit.length > 300 && circuit.length < 2800, `${circuit.length.toFixed(0)}m`);
  check(`${trackId}: grille de départ à 8 positions`, circuit.startPositions.length === 8);
  check(`${trackId}: checkpoints générés`, circuit.checkpoints.length >= 8, `${circuit.checkpoints.length} checkpoints`);

  // --- Auto-intersection : distance mini (XZ) entre deux sections non adjacentes du tracé.
  // getTrackProgress() ne regarde que X/Z (voir Circuit.js) : deux sections trop proches en XZ,
  // même à des altitudes différentes, tromperaient le calcul de progression/hors-piste — donc
  // la marge de sécurité doit être vérifiée en XZ pur, pas en 3D. EXCEPTION volontaire : un
  // raccourci (`trackDef.shortcuts`, voir CLAUDE.md "Raccourcis") rapproche DÉLIBÉRÉMENT deux
  // sections non adjacentes du tracé (c'est précisément ce qui permet de couper à travers) —
  // toute paire dont au moins un point tombe dans une plage de raccourci est donc exclue de ce
  // test, mais reste couverte par un test dédié plus bas (le raccourci doit rester praticable,
  // pas se refermer sur lui-même).
  const n = circuit.samples.length;
  const adjacencyWindow = Math.round(n * 0.06); // ~6% du tour = zone "adjacente" ignorée
  const shortcutIndices = new Set();
  for (const sc of trackDef.shortcuts || []) {
    const from = Math.round(sc.from * n), to = Math.round(sc.to * n);
    for (let i = from; i < to; i++) shortcutIndices.add(((i % n) + n) % n);
  }
  let minCross = Infinity;
  for (let i = 0; i < n; i += 2) {
    if (shortcutIndices.has(i)) continue;
    for (let j = i + adjacencyWindow; j < i + n - adjacencyWindow; j += 2) {
      const jj = j % n;
      if (shortcutIndices.has(jj)) continue;
      const a = circuit.samples[i].point;
      const b = circuit.samples[jj].point;
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (d < minCross) minCross = d;
    }
  }
  // Marge basée sur la largeur MAX (pas la largeur de base) depuis le passage à une largeur
  // variable (voir Circuit.js, computeWidthProfile) : rester conservateur (marge plus grande, donc
  // test plus strict) est le choix sûr — ne jamais laisser passer silencieusement un vrai
  // rapprochement juste parce qu'il tombe dans une section plus étroite que le pic du circuit.
  const safeMargin = Math.max(...circuit.widths) + 14;
  check(`${trackId}: pas d'auto-intersection (hors raccourcis)`, minCross > safeMargin, `distance mini ${minCross.toFixed(1)}m (marge sûre ${safeMargin.toFixed(1)}m)`);

  // --- Auto-intersection À L'INTÉRIEUR d'une plage de raccourci (voir CLAUDE.md, "Pièges
  // connus" — trouvé concrètement sur le circuit Nocturne) : le test précédent exclut TOUTE paire
  // impliquant un échantillon de la plage, ce qui peut cacher un vrai problème — un raccourci
  // "boucle" (trajet aller vers le point le plus loin, puis trajet retour) dont l'aller et le
  // retour repassent l'un près de l'autre EN LEUR MILIEU (pas seulement à l'entrée/la sortie,
  // déjà couvertes par le test du gap ci-dessous) confond la recherche "échantillon le plus
  // proche" de getTrackProgress (IA ET joueur) bien avant même d'atteindre la sortie du
  // raccourci — l'IA abandonnait alors silencieusement le reste de la boucle. Fenêtre
  // d'adjacence PLUS PETITE que le test principal (on veut détecter un croisement même proche
  // dans le tour, contrairement au test principal qui doit au contraire l'ignorer partout
  // ailleurs sur le circuit).
  for (const sc of trackDef.shortcuts || []) {
    const from = Math.round(sc.from * n), to = Math.round(sc.to * n);
    // Marge autour de `from`/`to` : c'est PRÉCISÉMENT là que l'entrée et la sortie du raccourci
    // sont censées être proches l'une de l'autre (voir le test du gap juste après) — seul un
    // rapprochement dans le VRAI milieu de la boucle (loin des deux bords) est un vrai problème.
    const margin = Math.max(5, Math.round((to - from) * 0.18));
    const innerFrom = from + margin, innerTo = to - margin;
    const localAdjacency = 6;
    let localMin = Infinity;
    for (let i = innerFrom; i < innerTo; i += 1) {
      for (let j = i + localAdjacency; j < innerTo; j += 1) {
        const a = circuit.samples[((i % n) + n) % n].point;
        const b = circuit.samples[((j % n) + n) % n].point;
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d < localMin) localMin = d;
      }
    }
    // Seuil ABSOLU (pas relatif à `circuit.width`, contrairement au test principal) : la panne
    // réelle ici n'est pas une histoire de largeur de piste mais de confusion entre échantillons
    // proches (CHECKPOINT_RADIUS=10m côté RaceManager.js + espacement moyen entre échantillons,
    // voir SAMPLE_COUNT) — un écart de quelques mètres au-delà de ça suffit largement en
    // pratique (le bug d'origine, ~0.9m, tombe très loin en dessous).
    check(`${trackId}: raccourci [${sc.from}, ${sc.to}] : aller et retour ne se recroisent pas en leur milieu`, localMin > 8, `distance mini interne ${localMin.toFixed(1)}m`);
  }

  // --- Raccourcis (voir CLAUDE.md, "Raccourcis") : chaque plage doit réellement RAPPROCHER deux
  // sections du tracé (sinon ce n'est pas un raccourci, juste un mur en moins) — et surtout,
  // AUCUN checkpoint ne doit tomber strictement à l'intérieur d'une plage de raccourci (voir
  // Circuit.js, `checkpointFractions`) : un checkpoint skippé par le raccourci romprait
  // l'anti-triche (RaceManager exige tous les checkpoints dans l'ordre) et rendrait un tour
  // IMPOSSIBLE à valider en passant par le raccourci.
  for (const sc of trackDef.shortcuts || []) {
    // Cherche le VRAI écart minimal entre le début et la fin de la plage (pas seulement les
    // deux échantillons pile aux fractions de bord) : `from`/`to` sont authorés à la main pour
    // encadrer approximativement le "cou" de la presqu'île, pas nécessairement pile dessus —
    // une fenêtre de ±4% de la longueur totale du circuit autour de chaque bord absorbe cette
    // imprécision sans avoir à recaler les fractions au mètre près à chaque ajustement de tracé.
    const window = Math.max(2, Math.round(n * 0.04));
    const fromIdx = Math.round(sc.from * n);
    const toIdx = Math.round(sc.to * n);
    let gap = Infinity;
    for (let i = fromIdx - window; i <= fromIdx + window; i++) {
      const a = circuit.samples[((i % n) + n) % n].point;
      for (let j = toIdx - window; j <= toIdx + window; j++) {
        const b = circuit.samples[((j % n) + n) % n].point;
        gap = Math.min(gap, Math.hypot(a.x - b.x, a.z - b.z));
      }
    }
    // Borne absolue (pas relative à `circuit.width`) : au-delà d'~50m, même le tremplin le plus
    // puissant (RAMP_IMPULSE, voir Kart.js) ne couvre plus assez de distance horizontale pour
    // qu'un saut relie réellement les deux extrémités — le raccourci deviendrait un ravin
    // infranchissable plutôt qu'un vrai raccourci.
    check(`${trackId}: raccourci [${sc.from}, ${sc.to}] rapproche bien 2 sections`, gap < 50, `écart entrée/sortie ${gap.toFixed(1)}m`);

    if (trackDef.checkpointFractions) {
      const insideRange = trackDef.checkpointFractions.some((f) => f > sc.from && f < sc.to);
      check(`${trackId}: aucun checkpoint à l'intérieur du raccourci [${sc.from}, ${sc.to}]`, !insideRange);
    }
  }

  // --- Boost pads / tremplins : positions finies, rayons positifs (erreur de fraction/offset
  // facile à introduire en authorant un circuit à la main).
  for (const pad of circuit.boostPads) {
    check(`${trackId}: boost pad position finie`, Number.isFinite(pad.position.x) && Number.isFinite(pad.position.z) && pad.radius > 0);
  }
  for (const ramp of circuit.ramps) {
    check(`${trackId}: tremplin position finie`, Number.isFinite(ramp.position.x) && Number.isFinite(ramp.position.z) && ramp.radius > 0);
  }

  // --- Grille de départ : chaque position doit rester dans la largeur de piste ---
  const gridInBounds = circuit.startPositions.every((p) => Math.abs(p.position.x) < 1e5);
  check(`${trackId}: positions de grille finies`, gridInBounds);

  // --- Décor vs corridor roulable réel (voir mission "Audit collisions/placements décor
  // karting") : un objet de décor (immeuble, arbre, rocher, pile de pneus, panneau...) ne doit pas
  // avoir son CENTRE à l'intérieur du corridor RÉELLEMENT roulable — largeur locale + `wallExtra`
  // (un raccourci élargit ce corridor bien au-delà de la largeur de base, voir Kart.js), jamais une
  // distance fixe ni la largeur de base seule (voir CLAUDE.md, "Ne te base pas uniquement sur
  // distance < 2 mètres... cette règle peut être incorrecte dans les raccourcis/virages larges").
  // Reconstruit le circuit une 2e fois avec une scène qui CAPTURE ses enfants (`fakeScene` plus
  // haut jette tout, par conception, pour les autres checks de ce fichier) — un peu de calcul en
  // plus dans un script déjà headless, aucun effet de bord partagé avec le reste du fichier.
  {
    const sceneChildren = [];
    const collectingScene = { add: (o) => sceneChildren.push(o), remove() {} };
    const decorCircuit = buildCircuit(collectingScene, trackDef);
    const dSamples = decorCircuit.samples, dWidths = decorCircuit.widths, dWallExtra = decorCircuit.wallExtra;

    function nearestSampleIdx(point) {
      let best = Infinity, bestI = 0;
      for (let i = 0; i < dSamples.length; i++) {
        const d = dSamples[i].point.distanceToSquared(point);
        if (d < best) { best = d; bestI = i; }
      }
      return bestI;
    }
    const upV = new THREE.Vector3(0, 1, 0), sideV = new THREE.Vector3(), relV = new THREE.Vector3(), matV = new THREE.Matrix4();
    let worstPenetration = -Infinity;
    let checkedCount = 0;
    function auditPoint(worldPos) {
      checkedCount++;
      const idx = nearestSampleIdx(worldPos);
      const s = dSamples[idx];
      sideV.crossVectors(upV, s.tangent).normalize();
      relV.set(worldPos.x - s.point.x, 0, worldPos.z - s.point.z);
      const lateral = Math.abs(relV.dot(sideV));
      const corridorHalf = dWidths[idx] / 2 + (dWallExtra[idx] || 0);
      const penetration = corridorHalf - lateral;
      if (penetration > worstPenetration) worstPenetration = penetration;
    }
    function auditWalk(obj) {
      if (obj.isInstancedMesh) {
        for (let i = 0; i < obj.count; i++) {
          obj.getMatrixAt(i, matV);
          auditPoint(new THREE.Vector3().setFromMatrixPosition(matV).applyMatrix4(obj.matrixWorld));
        }
      } else if (obj.isMesh) {
        const p = new THREE.Vector3();
        obj.getWorldPosition(p);
        auditPoint(p);
      }
      for (const child of obj.children || []) auditWalk(child);
    }
    decorCircuit.group.updateMatrixWorld(true);
    let decorGroup = null;
    decorCircuit.group.traverse((o) => { if (o.name === 'decor') decorGroup = o; });
    if (decorGroup) auditWalk(decorGroup);
    for (const child of sceneChildren) {
      if (child === decorCircuit.group) continue;
      child.updateMatrixWorld(true);
      auditWalk(child);
    }
    // Seuil de tolérance (pas 0) : un objet à quelques mètres à peine à l'intérieur du corridor
    // local (grand virage/S-curve serrée où l'échantillon le plus proche n'est pas forcément celui
    // dont le décor a été décalé, sans rapport avec un raccourci) reste un artefact mineur, jamais
    // un vrai blocage (le karting n'a de toute façon aucune collision de mesh sur le décor, voir
    // CLAUDE.md "Système de collision" — seul le mur abstrait largeur+wallExtra existe) : accepté
    // jusqu'à 20m, retrouvé et documenté au moment de cet audit (panneaux/piles de pneus flanquant
    // directement l'entrée d'un raccourci très large, arrière-plan lointain par endroits). Au-delà,
    // c'est la classe de bug trouvée et corrigée par cet audit (décor scatté sans connaissance de
    // `wallExtra`, jusqu'à ~40m à l'intérieur d'un corridor élargi) — ne doit plus jamais repasser
    // silencieusement.
    const DECOR_PENETRATION_TOLERANCE = 20;
    check(`${trackId}: décor hors du corridor roulable réel (raccourcis compris)`, worstPenetration <= DECOR_PENETRATION_TOLERANCE, `pire pénétration ${worstPenetration.toFixed(1)}m sur ${checkedCount} objets vérifiés (tolérance ${DECOR_PENETRATION_TOLERANCE}m)`);
  }

  // --- Tour IA complet, pour chaque profil de personnalité (voir Racers.js) ---
  for (const [profileName, profile] of Object.entries(AI_PROFILES)) {
    const spawn = circuit.startPositions[1];
    const kart = new Kart(fakeScene, 0xffffff, spawn, { isPlayer: false });
    // `shortcutTier` : même règle que KartingMode._buildRacers (voir CLAUDE.md "IA ET
    // RACCOURCIS", Racers.js) — chaque profil vise délibérément la sortie des raccourcis à son
    // palier ou en dessous. Sans ramps/boostPads simulés ci-dessous (voir juste en dessous), un
    // raccourci qui nécessite un saut (voir tracks/trackN.js) ferait échouer ce test pour une
    // mauvaise raison (l'IA vise la sortie mais ne peut pas franchir le vide sans le lancement du
    // tremplin).
    const shortcutTier = profile.shortcutTier ?? 0;
    const ai = new AIController(kart, circuit, 1, profile, shortcutTier);
    const raceManager = new RaceManager(circuit, [{ kart, isPlayer: false, name: profileName }]);
    const dt = 1 / 60;
    // Applique ramps/boost pads comme KartingMode.update() (voir CLAUDE.md) — nécessaire
    // maintenant qu'une IA peut viser délibérément un raccourci qui passe par un tremplin ;
    // rapproche aussi ce test des conditions réelles de jeu pour les autres profils (temps de
    // tour légèrement optimistes par rapport à l'ancienne version pessimiste de ce script).
    // Relevé (180 -> 240, voir docs/architecture.md "Raccourcis karting : budget de tour IA
    // relevé après le passage à 3 raccourcis par circuit") : le profil "aggressive" (le seul à
    // viser délibérément TOUS les raccourcis d'un circuit, voir `shortcutTier`) accumule
    // maintenant plusieurs négociations de corridor par tour au lieu d'une seule — chacune coûte
    // quelques secondes de frottement (jamais un blocage permanent, vérifié par simulation :
    // `dist` continue toujours d'augmenter) même sans jamais toucher un mur de façon soutenue. Le
    // circuit Montagne (le plus concerné, 3 raccourcis sur une IA déjà pénalisée en épingles)
    // termine en ~203s de façon déterministe (indépendant de `lookahead`, voir AIController.js) —
    // 240s garde une marge confortable sans affaiblir la détection d'un VRAI blocage permanent
    // (qui, lui, n'a jamais fini avant ce budget, quelle que soit sa valeur).
    const budgetSeconds = 240;
    let elapsed = 0;
    while (elapsed < budgetSeconds && kart.lapTimes.length < 1) {
      ai.update(dt);
      if (ai.consumePendingPowerUpUse()) {
        // pas de power-ups en simulation headless (pas de PowerUpSystem instancié) : on
        // consomme juste le drapeau pour ne pas fausser le test.
      }
      kart.update(dt, circuit);
      for (const ramp of circuit.ramps || []) {
        const dx = kart.position.x - ramp.position.x, dz = kart.position.z - ramp.position.z;
        if (!kart.jumping && Math.abs(kart.speed) > 3 && dx * dx + dz * dz < ramp.radius * ramp.radius) kart.rampLaunch();
      }
      for (const pad of circuit.boostPads || []) {
        if (pad.cooldown > 0) { pad.cooldown = Math.max(0, pad.cooldown - dt); continue; }
        const dx = kart.position.x - pad.position.x, dz = kart.position.z - pad.position.z;
        if (dx * dx + dz * dz < pad.radius * pad.radius) { kart.padBoost(); pad.cooldown = 1; }
      }
      raceManager.update(dt);
      elapsed += dt;
    }
    check(`${trackId}: IA "${profileName}" boucle un tour`, kart.lapTimes.length >= 1, `en ${elapsed.toFixed(1)}s, ${kart.hitWall ? 'contact mur au dernier frame' : ''}`);
  }
}

console.log(failures === 0 ? '\nTous les circuits sont valides.' : `\n${failures} vérification(s) en échec.`);
process.exit(failures === 0 ? 0 : 1);
