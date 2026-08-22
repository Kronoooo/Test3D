import * as THREE from 'three';
import { getTrackProgress } from './Circuit.js';
import { numberDecalTexture } from './RetroTextures.js';

// Physique de kart arcade : accélération/freinage simples, virage dépendant de la vitesse,
// dérapage (drift) à 3 paliers de charge avec glissement latéral et boost à la sortie, saut
// (bouton ou tremplin de circuit) en décalage vertical purement additif, et ralentissement
// hors-piste. Volontairement pas une simulation réaliste — voir CLAUDE.md, "Gameplay Karting —
// drift/boost/saut" pour la direction voulue (CTR/arcade PS1, pas un vol/une glisse libres).

export const MAX_SPEED = 24; // exporté pour KartingMode (speedRatio caméra/audio/HUD)
const REVERSE_MAX_SPEED = 9;
const ACCEL = 16;
const BRAKE_DECEL = 30;
const NATURAL_FRICTION = 7;
const OFFTRACK_FRICTION = 22;
const OFFTRACK_MAX_SPEED = 11;
const BASE_TURN_RATE = 2.6; // rad/s à pleine vitesse
const DRIFT_SLIDE_GRIP = 4.5; // plus petit = glisse plus
const NORMAL_GRIP = 14;

// Rotation de drift — TROISIÈME REFONTE (voir "REFONTE DRIFT #3", CLAUDE.md, esprit Crash Team
// Racing, "DRIFT ≠ ROTATION AUTOMATIQUE"). Deux itérations précédentes, chacune corrigée par
// simulation headless (jamais à l'œil) :
//   1. Base NON BORNÉE (suit l'input comme un virage normal) + survirage borné en overlay (36°) :
//      empêchait le tête-à-queue INSTANTANÉ mais pas le tête-à-queue PROGRESSIF (~216° atteints
//      au palier 3 à force de maintenir) — le retour utilisateur confirmait "toujours trop
//      sensible".
//   2. UN SEUL terme borné par un plafond absolu (~155°), approché par lerp : garantit
//      *structurellement* l'absence de 180°, mais un taux assez lent pour "coller" à la courbe
//      indicative (5°/15°/30° à 0.5/1.5/3s) rendait l'IA incapable de boucler certains virages
//      serrés dans le budget de simulation (circuit Urbain ou Nocturne selon le taux choisi) — un
//      taux plus rapide réglait un circuit mais en cassait un autre : le même mécanisme ne peut
//      pas être À LA FOIS assez lent pour "sentir" progressif ET assez rapide pour boucler
//      n'importe quel virage serré en temps utile.
// D'où la décomposition en DEUX termes désormais, mais avec un filet de sécurité que
// l'itération 1 n'avait pas :
//   - une BASE continue (suit l'input comme un virage normal, JAMAIS bloquante — c'est elle qui
//     a fait ses preuves sur les 3 circuits dans l'itération 1) mais ralentie d'un facteur
//     `DRIFT_BASE_RATE_FRACTION` : le cap tourne franchement plus lentement qu'un virage normal
//     pendant un drift ("glisser avant de tourner", voir 2.1), sans jamais être bloquée ;
//   - un OVERLAY de survirage borné (`OVERLAY_MAX_ANGLE`) qui monte vite (quelques dixièmes de
//     seconde) pour le "coup de rein" visuel/sensation immédiate du drift ;
//   - et la ROTATION CUMULÉE DES DEUX (`driftTotalRotation`) est plafonnée à un maximum ABSOLU
//     (`MAX_DRIFT_ROTATION_HARD`, ~160°) — seule la croissance est plafonnée, jamais la
//     décroissance (relâcher le braquage reste toujours possible) : quelle que soit la durée de
//     maintien, CE drift ne peut structurellement jamais atteindre 180°, tout en laissant la base
//     avancer librement (donc fiable pour boucler n'importe quel virage) tant que le plafond n'est
//     pas atteint.
const DRIFT_BASE_RATE_FRACTION = 0.05; // fraction de BASE_TURN_RATE pendant un drift (voir 2.1, "glisse avant de tourner")
const OVERLAY_MAX_ANGLE = THREE.MathUtils.degToRad(11); // survirage borné, coup de rein rapide
const OVERLAY_LERP = 2.1; // vitesse d'approche de l'overlay (voir update(), *speedFactor)
const MAX_DRIFT_ROTATION_HARD = THREE.MathUtils.degToRad(160); // plafond ABSOLU, base + overlay confondus

// Drift à 3 paliers de charge (voir CLAUDE.md, "Gameplay Karting — drift/boost/saut") : plus le
// drift est maintenu longtemps, plus le boost obtenu au relâchement est fort. Palier 0 = drift
// relâché trop tôt, aucun boost (comme avant cette passe). `DRIFT_TIER_TIMES[i]` = secondes de
// drift continu nécessaires pour ATTEINDRE le palier i+1 (indices 0..2 -> paliers 1..3).
const DRIFT_TIER_TIMES = [0.7, 1.4, 2.2];
const DRIFT_TIER_BOOST_SPEED = [27, 31, 35];
const DRIFT_TIER_BOOST_DURATION = [0.7, 1.0, 1.5];
// Couleur de la lueur de réacteur par palier (index 0 inutilisé — le drift ne montre jamais de
// couleur avant le palier 1) : bleu -> orange -> violet, code couleur classique du genre.
// Exportée : KartingMode réutilise les mêmes couleurs pour les particules de boost (voir
// CLAUDE.md, "FEEDBACK DU DRIFT") plutôt que de dupliquer la palette.
export const KART_TIER_GLOW_COLOR = [0x4dd2ff, 0x4dd2ff, 0xffb84d, 0xff3df0];
// Boost "objet" (power-up ramassé, voir PowerUps.js) : volontairement le plus fort des 3 types
// de boost (jump/drift/pad/objet) — récompense le risque d'avoir gardé l'objet au lieu de
// l'utiliser plus tôt, reste distinct du meilleur palier de drift.
const BOOST_SPEED = 34;
const BOOST_DURATION = 1.4;
// Boost pad de circuit (voir Circuit.js, trackDef.boostPads) : plus modeste et plus court que le
// palier de drift le plus élevé — un pad reste un bonus de passage, pas une récompense de skill.
const PAD_BOOST_SPEED = 29;
const PAD_BOOST_DURATION = 0.75;

// --- Saut (voir CLAUDE.md, même section) : décalage vertical PUREMENT ADDITIF par-dessus le
// suivi de sol existant (targetY/SUSPENSION_LERP, inchangé plus bas) — la position "sol"
// (this.position.y, utilisée pour la physique XZ/le hors-piste/les collisions) ne change jamais
// pendant un saut ; seul `airHeight` (ajouté au rendu du mesh + lu par la caméra, voir
// KartingMode.js) s'élève puis retombe. C'est ce qui permet d'ajouter le saut SANS toucher au
// reste de la physique (demande explicite, voir CLAUDE.md "Analyse avant modification").
const JUMP_IMPULSE = 8.6; // m/s vertical, saut manuel (bouton) — apex ~1.5m, ~0.7s en l'air
const RAMP_IMPULSE = 12.8; // tremplin de circuit (voir Circuit.js trackDef.ramps) — apex ~3.4m
const GRAVITY = 24;

// Sécurité anti-perte (voir CLAUDE.md, "Checkpoints/respawn") : l'altitude du kart n'est JAMAIS
// intégrée librement (elle "suit" toujours le sample de piste le plus proche, voir
// SUSPENSION_LERP) — il n'y a donc pas de vraie chute possible dans ce moteur, mais le saut
// désactive le mur (voir update()) pour permettre les raccourcis en l'air, ce qui permet en
// théorie à un joueur de s'échapper largement du tracé (sauts répétés vers une falaise du
// circuit Montagne, par exemple). Le vrai risque est donc "égaré loin de toute piste", pas
// "tombé" : un kart dont la distance à l'échantillon le plus proche (`lateralDistance`, déjà
// calculée par getTrackProgress) dépasse STRANDED_DISTANCE de façon SOUTENUE (pas un aller-
// retour bref dans un raccourci prévu — leur largeur reste bien en-deçà) est remis à sa
// dernière position réellement sur la piste (`lastSafePosition`, mémorisée en continu tant que
// le kart est dans le corridor roulable normal — jamais dans un mur/obstacle par construction).
const STRANDED_DISTANCE = 50; // mètres de tout point du tracé -> "égaré" (> plus grand raccourci prévu)
const STRANDED_TIME = 1.5; // secondes soutenues au-delà de STRANDED_DISTANCE avant respawn

// Doit correspondre à la position des barrières dans Circuit.js (centre à
// TRACK_WIDTH/2 + 0.6, largeur 0.4) : on arrête le kart sur leur face intérieure.
const WALL_MARGIN = 0.4;
const SUSPENSION_LERP = 14; // vitesse de recalage vertical sur le profil de la piste
const UP = new THREE.Vector3(0, 1, 0);

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.8, metalness: 0.1, ...opts });
}

// Silhouette liée au profil de personnalité IA (voir Racers.js/AI_PROFILES — pas un système
// visuel séparé) : appliquée en post-traitement (échelle de quelques sous-meshes + du groupe
// entier) plutôt qu'en dupliquant toute la géométrie par variante. `aggressive` = plus bas/plus
// large, becquet plus gros ; `steady` = plus haut/robuste, arceau plus massif ; `balanced` = les
// proportions d'origine (facteurs à 1). Voir CLAUDE.md, section Karting.
const VARIANT_PARAMS = {
  aggressive: { width: 1.07, height: 0.94, spoiler: 1.3, rollBar: 0.85 },
  steady: { width: 0.98, height: 1.08, spoiler: 0.8, rollBar: 1.3 },
  balanced: { width: 1, height: 1, spoiler: 1, rollBar: 1 },
};

// Kart low-poly, plus détaillé que le prototype d'origine (voir CLAUDE.md, section Karting) :
// châssis + cabine + pare-brise + arceau + rétroviseurs + échappements + becquet sur pieds +
// phares + feu de stop + pastille numérotée + 4 roues à jantes, assemblé par primitives
// (`flatShading`, plus la pastille numérotée en texture procédurale — voir RetroTextures.js et
// CLAUDE.md, "Conventions de code"). `accentColor` permet une livrée à 2 tons (bande sur le
// becquet), `variant` la silhouette liée au profil (voir ci-dessus), `number` la pastille
// (joueur=1, rivaux 2-8 dans l'ordre du roster) — voir Racers.js.
export function buildKartMesh(bodyColor, accentColor = 0x1c1c22, { variant = 'balanced', number = null } = {}) {
  const v = VARIANT_PARAMS[variant] || VARIANT_PARAMS.balanced;
  const group = new THREE.Group();
  const darkMat = mat(0x22222a);
  const accentMat = mat(accentColor, { emissive: accentColor, emissiveIntensity: 0.15 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.4, 2.6), mat(bodyColor));
  body.position.y = 0.45;
  body.castShadow = true;
  group.add(body);

  // Bas de caisse plus large (élargisseurs d'ailes) : rend la silhouette plus "voiture de
  // course" qu'un simple pavé, sans ajouter de géométrie coûteuse.
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.16, 2.2), darkMat);
  skirt.position.y = 0.22;
  group.add(skirt);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1, 0.5, 1.1), darkMat);
  cabin.position.set(0, 0.85, -0.2);
  cabin.castShadow = true;
  group.add(cabin);

  // Pare-brise incliné (plan simple, pas de texture) — silhouette "cockpit ouvert" façon
  // kart/prototype plutôt qu'une berline fermée.
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.35, 0.06), mat(0x9fd8ff, { transparent: true, opacity: 0.55, emissive: 0x2a4a5a, emissiveIntensity: 0.2 }));
  windshield.position.set(0, 0.98, 0.32);
  windshield.rotation.x = -0.5;
  group.add(windshield);

  // Arceau de sécurité derrière le pilote (taille selon `variant`, voir VARIANT_PARAMS)
  const rollBar = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 5, 8, Math.PI), darkMat);
  rollBar.position.set(0, 1.15, -0.65);
  rollBar.rotation.x = Math.PI / 2;
  rollBar.rotation.z = Math.PI;
  rollBar.scale.setScalar(v.rollBar);
  group.add(rollBar);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.7, 0.9, 4), mat(bodyColor));
  nose.rotation.x = Math.PI / 2;
  nose.rotation.y = Math.PI / 4;
  nose.position.set(0, 0.45, 1.5);
  nose.scale.set(1, 0.6, 1);
  nose.castShadow = true;
  group.add(nose);

  // Phares avant (toujours légèrement émissifs — simplification volontaire, pas de bascule
  // jour/nuit, voir CLAUDE.md "ne pas perdre de temps sur des détails invisibles")
  const headlightMat = mat(0xfff6d8, { emissive: 0xfff6d8, emissiveIntensity: 0.6 });
  const headlightGeo = new THREE.SphereGeometry(0.09, 6, 5);
  for (const x of [-0.32, 0.32]) {
    const headlight = new THREE.Mesh(headlightGeo, headlightMat);
    headlight.position.set(x, 0.5, 1.7);
    group.add(headlight);
  }

  // Becquet sur pieds (plutôt qu'un simple pavé collé au châssis) + bande d'accent livrée —
  // taille selon `variant` (un becquet plus gros ne change QUE l'échelle du becquet, pas des
  // pieds qui le supportent, pour éviter qu'il ne s'en détache visuellement).
  const spoilerL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.35, 0.08), darkMat);
  const spoilerR = spoilerL.clone();
  spoilerL.position.set(-0.65, 0.75, -1.3);
  spoilerR.position.set(0.65, 0.75, -1.3);
  group.add(spoilerL, spoilerR);
  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.12, 0.4), darkMat);
  spoiler.position.set(0, 0.95, -1.3);
  spoiler.scale.set(1, v.spoiler, v.spoiler);
  spoiler.castShadow = true;
  group.add(spoiler);
  const spoilerStripe = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.05, 0.42), accentMat);
  spoilerStripe.position.set(0, 1.01, -1.3);
  spoilerStripe.scale.set(1, v.spoiler, v.spoiler);
  group.add(spoilerStripe);

  // Rétroviseurs
  for (const side of [-1, 1]) {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.05), darkMat);
    mirror.position.set(side * 0.58, 0.98, 0.55);
    group.add(mirror);
  }

  // Échappements doubles à l'arrière
  const exhaustGeo = new THREE.CylinderGeometry(0.07, 0.09, 0.4, 6);
  for (const x of [-0.35, 0.35]) {
    const exhaust = new THREE.Mesh(exhaustGeo, mat(0x8a8a92, { metalness: 0.6, roughness: 0.4 }));
    exhaust.rotation.x = Math.PI / 2;
    exhaust.position.set(x, 0.35, -1.35);
    group.add(exhaust);
  }

  // Feu de stop arrière (s'allume au freinage, piloté par Kart.update())
  const brakeLightMat = mat(0xff2b2b, { emissive: 0xff2b2b, emissiveIntensity: 0.15 });
  const brakeLight = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.14, 0.08), brakeLightMat);
  brakeLight.position.set(0, 0.6, -1.32);
  group.add(brakeLight);

  const wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.32, 8);
  const rimGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.34, 6);
  const wheelMat = mat(0x1c1c1c, { roughness: 1 });
  const rimMat = mat(0xcfcfd6, { metalness: 0.4, roughness: 0.5 });
  const wheels = [];
  for (const [x, z] of [
    [-0.85, 0.9],
    [0.85, 0.9],
    [-0.85, -0.9],
    [0.85, -0.9],
  ]) {
    const wheelGroup = new THREE.Group();
    const wheel = new THREE.Mesh(wheelGeo, wheelMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.castShadow = true;
    wheelGroup.add(wheel);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.rotation.z = Math.PI / 2;
    wheelGroup.add(rim);
    wheelGroup.position.set(x, 0.35, z);
    group.add(wheelGroup);
    wheels.push(wheelGroup);
  }

  // Petite lueur du réacteur pour le feedback de boost
  const boostGlow = new THREE.PointLight(0x4dd2ff, 0, 4);
  boostGlow.position.set(0, 0.5, -1.4);
  group.add(boostGlow);

  // Pastille numérotée sur les deux flancs (comme un vrai numéro de course, lisible qu'on
  // double le kart par la gauche ou par la droite) — voir RetroTextures.numberDecalTexture.
  // Une seule texture/un seul matériau, partagés par les deux décalques de CE kart (pas encore
  // partagés entre karts : chaque kart a un numéro différent).
  if (number != null) {
    const decalMat = new THREE.MeshBasicMaterial({ map: numberDecalTexture(number, 0xffffff, 0x1a1a1a) });
    const decalGeo = new THREE.PlaneGeometry(0.34, 0.34);
    for (const side of [-1, 1]) {
      const decal = new THREE.Mesh(decalGeo, decalMat);
      decal.position.set(side * 0.76, 0.5, 0);
      decal.rotation.y = (side * Math.PI) / 2;
      group.add(decal);
    }
  }

  // Silhouette : becquet/arceau déjà mis à l'échelle individuellement ci-dessus (pour ne pas
  // déformer leurs pieds/leur position) ; la largeur/hauteur d'ensemble du kart (`v.width`/
  // `v.height`) s'applique en tout dernier sur le groupe entier — plus simple et sûr que de
  // ré-ajuster chaque sous-mesh un par un pour un effet "plus bas et large"/"plus haut et
  // robuste" tout aussi lisible.
  group.scale.set(v.width, v.height, 1);

  return { group, wheels, body, boostGlow, brakeLight };
}

export class Kart {
  constructor(scene, color, spawn, { isPlayer = false, accentColor, variant, number } = {}) {
    const { group, wheels, boostGlow, brakeLight } = buildKartMesh(color, accentColor, { variant, number });
    this.mesh = group;
    this.wheels = wheels;
    this.boostGlow = boostGlow;
    this.brakeLight = brakeLight;
    scene.add(this.mesh);

    this.isPlayer = isPlayer;
    this.position = spawn.position.clone();
    this.yaw = spawn.yaw;
    this.speed = 0;
    this.lateralVelocity = 0;
    this.steerInput = 0;
    this.throttleInput = 0;
    this.drifting = false;
    this.driftDir = 0;
    this.driftTime = 0;
    this.driftTier = 0; // 0-3, palier de charge courant (voir DRIFT_TIER_TIMES) — lu par KartingMode pour le feedback
    this.driftAngle = 0; // 0..OVERLAY_MAX_ANGLE, survirage courant (voir update())
    this.driftTotalRotation = 0; // 0..MAX_DRIFT_ROTATION_HARD, rotation cumulée (base+overlay) induite par CE drift (voir update())
    this.boostTimer = 0;
    this.boostTargetSpeed = 0;
    this.offTrack = false;

    // Saut (voir DRIFT/JUMP_IMPULSE ci-dessus) : `airHeight`/`verticalVelocity` sont
    // ENTIÈREMENT séparés de `position.y` (qui reste le suivi de sol) — voir update().
    this.jumping = false;
    this.airHeight = 0;
    this.verticalVelocity = 0;
    this.justJumped = false; // vrai UNE frame au décollage (bouton ou tremplin) — feedback SFX/particules
    this.justLanded = false; // vrai UNE frame à l'atterrissage

    // Sécurité anti-perte (voir STRANDED_DISTANCE/STRANDED_TIME ci-dessus).
    this.lastSafePosition = this.position.clone();
    this.lastSafeYaw = this.yaw;
    this.justRespawned = false; // vrai UNE frame après un respawn anti-perte (feedback)

    // Progression course
    this.lap = 1;
    this.nextCheckpoint = 0;
    this.progressDistance = 0;
    this.finished = false;
    this.finishTime = null;
    this.lapStartTime = 0;
    this.lapTimes = [];
    this.bestLap = null;

    // Power-ups
    this.heldPowerUp = null;
    this.shielded = 0;
    this.slowTimer = 0;

    this.hitWall = false; // consommé une fois par KartingMode pour déclencher le SFX

    this.mesh.position.copy(this.position);
  }

  get isSlowed() {
    return this.slowTimer > 0;
  }

  applySlow(duration = 1.3) {
    if (this.shielded > 0) {
      this.shielded = 0; // le bouclier absorbe l'effet
      return false;
    }
    this.slowTimer = Math.max(this.slowTimer, duration);
    return true;
  }

  applyBoost(targetSpeed = BOOST_SPEED, duration = BOOST_DURATION) {
    this.boostTimer = duration;
    this.boostTargetSpeed = targetSpeed;
  }

  // Impulsion verticale (voir JUMP_IMPULSE/RAMP_IMPULSE) : `Math.max` plutôt qu'une
  // affectation directe — un tremplin déclenché juste après un saut manuel ne doit jamais
  // RÉDUIRE l'élan déjà acquis, seulement le garantir au moins égal à sa propre puissance
  // (voir CLAUDE.md, "sauter avec le drift" — un joueur qui saute juste avant un tremplin ne
  // doit jamais être pénalisé pour l'avoir fait). Aucun effet si déjà à l'apogée d'un saut plus
  // puissant (`Math.max` encore) — pas de double-déclenchement d'un tremplin traversé deux fois
  // de suite par erreur pendant qu'on est encore en l'air.
  jump(impulse) {
    this.verticalVelocity = Math.max(this.verticalVelocity, impulse);
    if (!this.jumping) this.justJumped = true;
    this.jumping = true;
  }

  // Tremplin de circuit (voir Circuit.js `trackDef.ramps`) : lancement automatique, plus
  // puissant qu'un saut manuel — un simple appel à jump() avec la constante dédiée, pour que
  // KartingMode n'ait jamais besoin d'importer/dupliquer les constantes de saut.
  rampLaunch() {
    this.jump(RAMP_IMPULSE);
  }

  // Boost pad de circuit (voir Circuit.js `trackDef.boostPads`) — même raison d'être que
  // rampLaunch() ci-dessus : KartingMode appelle juste padBoost(), les valeurs restent ici.
  padBoost() {
    this.applyBoost(PAD_BOOST_SPEED, PAD_BOOST_DURATION);
  }

  // steerInput/throttleInput in [-1, 1], driftHeld/jumpPressed: bool
  setControls(throttleInput, steerInput, driftHeld, jumpPressed = false) {
    this.throttleInput = throttleInput;
    this.steerInput = steerInput;
    this._driftHeld = driftHeld;
    // Front montant géré ICI (pas par KartingMode/consume()) : un kart IA appelle aussi
    // setControls() chaque frame avec un booléen brut (voir AIController.js) — dupliquer la
    // détection de front montant à chaque appelant serait fragile, mieux vaut une seule source
    // de vérité par kart (comme `drifting`/`driftTime` déjà gérés ici).
    if (jumpPressed && !this._wasJumpPressed && !this.jumping) this.jump(JUMP_IMPULSE);
    this._wasJumpPressed = jumpPressed;
  }

  update(dt, circuit) {
    this.justJumped = false;
    this.justLanded = false;
    this.justRespawned = false;
    this.justBoostedFromDrift = 0; // 0 = pas de boost ce frame, sinon le palier obtenu (1-3)

    if (this.finished) {
      // ralentit tout seul après la ligne d'arrivée
      this.speed *= Math.max(0, 1 - dt * 2);
    }

    // --- Accélération / freinage ---
    const slowFactor = this.slowTimer > 0 ? 0.45 : 1;
    if (!this.finished) {
      this.braking = this.throttleInput < -0.05 && this.speed > 0.5; // pilote le feu de stop
      if (this.throttleInput > 0.05) {
        this.speed += ACCEL * this.throttleInput * slowFactor * dt;
      } else if (this.throttleInput < -0.05) {
        if (this.speed > 0.5) {
          this.speed -= BRAKE_DECEL * dt; // freinage
        } else {
          this.speed -= ACCEL * 0.6 * -this.throttleInput * dt; // marche arrière
        }
      } else {
        // frottement naturel
        const decel = NATURAL_FRICTION * dt;
        if (this.speed > 0) this.speed = Math.max(0, this.speed - decel);
        else this.speed = Math.min(0, this.speed + decel);
      }
    }

    if (this.slowTimer > 0) this.slowTimer = Math.max(0, this.slowTimer - dt);
    if (this.shielded > 0) this.shielded = Math.max(0, this.shielded - dt);

    // --- Boost / mini-turbo (couleur/intensité de la lueur : voir bloc dédié après le drift
    // ci-dessous, qui a besoin de driftTier fraîchement recalculé) ---
    if (this.boostTimer > 0) {
      this.boostTimer -= dt;
      this.speed = Math.max(this.speed, this.boostTargetSpeed * (0.6 + slowFactor * 0.4));
    }

    // Le plafond de vitesse ne prend en compte boostTargetSpeed que pendant le boost
    // actif : sinon la dernière valeur de boost resterait un plafond permanent une fois
    // le boost terminé (boostTargetSpeed n'est jamais remis à zéro entre deux usages).
    const maxSpeed = (this.offTrack ? OFFTRACK_MAX_SPEED : MAX_SPEED) * slowFactor;
    const speedCeiling = this.boostTimer > 0 ? Math.max(maxSpeed, this.boostTargetSpeed) : maxSpeed;
    this.speed = THREE.MathUtils.clamp(this.speed, -REVERSE_MAX_SPEED, speedCeiling);

    // --- Hors piste : freinage supplémentaire ---
    if (this.offTrack && this.speed > OFFTRACK_MAX_SPEED) {
      this.speed -= OFFTRACK_FRICTION * dt;
    }

    // --- Direction / drift à 3 paliers (voir DRIFT_TIER_TIMES/DRIFT_TIER_BOOST_* en tête de
    // fichier, et CLAUDE.md "DRIFT + BOOST") ---
    // Le plancher (0.45 au lieu de 0.15 initialement) est important : après un choc
    // contre une barrière la vitesse chute, et si le braquage devient trop faible à
    // basse vitesse le kart ne peut plus s'écarter du mur -> il reste "collé" contre la
    // barrière (perte de vitesse en boucle). Voir docs/architecture.md.
    const speedFactor = THREE.MathUtils.clamp(Math.abs(this.speed) / 8, 0.45, 1);
    const reverseSign = this.speed < 0 ? -1 : 1;

    // Drift désactivé en l'air (un vrai drift a besoin d'adhérence au sol) — voir jump() : le
    // joueur peut sauter PENDANT un drift (driftTime continue de s'accumuler normalement dès
    // l'atterrissage, aucun état spécial à gérer, voir en-tête "Saut") mais pas EN démarrer un.
    this.drifting = this._driftHeld && !this.jumping && Math.abs(this.steerInput) > 0.2 && Math.abs(this.speed) > 4;
    if (this.drifting) {
      if (this.driftTime === 0) {
        this.driftDir = Math.sign(this.steerInput);
        this.driftAngle = 0;
        this.driftTotalRotation = 0;
      }
      this.driftTime += dt;
      // Palier de charge courant, recalculé chaque frame depuis driftTime (jamais mémorisé
      // séparément : ne peut pas désynchroniser) — lu par KartingMode pour le feedback visuel.
      // Indépendant de la rotation ci-dessous : on charge en maintenant un drift stable, pas en
      // tournant davantage.
      this.driftTier = DRIFT_TIER_TIMES.filter((t) => this.driftTime >= t).length;
      // Composante SIGNÉE de l'input par rapport au sens du drift (pas |steerInput| seul) : >0
      // le joueur pousse PLUS loin dans le drift, <0 il CONTRE-BRAQUE pour se corriger (voir 2.7,
      // "le joueur doit pouvoir corriger son drift"). Essentiel pour la base ci-dessous — avec
      // |steerInput| seul (testé, voir le diagnostic de cette passe), la base avançait TOUJOURS
      // dans le sens initial du drift même quand l'IA voulait activement corriger après un léger
      // survirage, ce qui amplifiait l'écart au lieu de le corriger et faisait caler l'IA en
      // boucle sur le circuit Urbain à taux de base plus élevé — pas un problème de taux, un
      // problème de signe.
      const alignedSteer = THREE.MathUtils.clamp(this.steerInput * this.driftDir, -1, 1);

      // Base : suit l'input SIGNÉ comme un virage normal (JAMAIS bloquante — voir le commentaire
      // de tête de fichier, "REFONTE DRIFT #3") mais ralentie d'un facteur
      // DRIFT_BASE_RATE_FRACTION : le cap tourne franchement plus lentement qu'en virage normal
      // pendant un drift ("glisser avant de tourner", voir 2.1) — et peut REDESCENDRE (alignedSteer
      // négatif) si le joueur contre-braque, pas seulement stagner.
      const baseMagDelta = alignedSteer * BASE_TURN_RATE * DRIFT_BASE_RATE_FRACTION * speedFactor * dt;

      // Overlay : survirage borné qui REJOINT une cible proportionnelle au braquage ALIGNÉ (jamais
      // négatif : un contre-braquage ramène sa cible à 0, pas en dessous — le survirage ne "pousse"
      // que dans le sens du drift) via un lerp (jamais un saut) — le "coup de rein" rapide et
      // contrôlable du drift, distinct de la base qui elle progresse lentement mais sûrement.
      const targetOverlay = OVERLAY_MAX_ANGLE * THREE.MathUtils.clamp(alignedSteer, 0, 1);
      const prevOverlay = this.driftAngle;
      this.driftAngle = THREE.MathUtils.lerp(this.driftAngle, targetOverlay, Math.min(1, dt * OVERLAY_LERP * speedFactor));
      const overlayMagDelta = this.driftAngle - prevOverlay; // peut être négatif (le joueur relâche/contre-braque -> l'overlay redescend)

      // Rotation cumulée de CE drift (base + overlay), plafonnée à un maximum ABSOLU : seule la
      // CROISSANCE est bornée (relâcher le braquage reste toujours possible, jamais bloqué par le
      // plafond) — c'est ce plafond, pas le ralentissement de la base seul, qui garantit
      // structurellement l'absence de 180° quelle que soit la durée de maintien.
      const rawMagDelta = baseMagDelta + overlayMagDelta;
      const room = MAX_DRIFT_ROTATION_HARD - this.driftTotalRotation;
      const appliedMagDelta = rawMagDelta > 0 ? Math.min(rawMagDelta, Math.max(0, room)) : rawMagDelta;
      this.driftTotalRotation = THREE.MathUtils.clamp(this.driftTotalRotation + appliedMagDelta, 0, MAX_DRIFT_ROTATION_HARD);
      this.yaw += this.driftDir * appliedMagDelta * reverseSign;

      // le châssis glisse latéralement dans le sens opposé au virage (survirage arcade) — cette
      // glisse n'est PAS bornée par MAX_DRIFT_ROTATION_HARD (c'est un décalage de position, pas
      // une rotation de cap) : c'est elle qui donne la "légère glisse latérale" ressentie dès
      // l'entrée en drift, indépendamment du cap qui, lui, ne tourne que lentement au début.
      this.lateralVelocity = THREE.MathUtils.lerp(this.lateralVelocity, -this.driftDir * this.speed * 0.5, dt * (DRIFT_SLIDE_GRIP / 10));
    } else {
      // Boost au relâchement, intensité = palier atteint (0 = drift relâché trop tôt, aucun
      // boost, comme le mini-turbo d'origine). Se déclenche UNE seule fois par relâchement :
      // `driftTier` est remis à 0 juste après, donc `> 0` n'est vrai qu'à la toute première
      // frame hors-drift (même patron que l'ancien déclenchement unique sur driftTime).
      if (this.driftTier > 0) {
        const idx = this.driftTier - 1;
        this.applyBoost(DRIFT_TIER_BOOST_SPEED[idx], DRIFT_TIER_BOOST_DURATION[idx]);
        this.justBoostedFromDrift = this.driftTier;
      }
      this.driftTime = 0;
      this.driftTier = 0;
      this.driftAngle = 0;
      this.driftTotalRotation = 0;
      const turnRate = BASE_TURN_RATE * speedFactor;
      this.yaw += this.steerInput * turnRate * dt * reverseSign;
      this.lateralVelocity = THREE.MathUtils.lerp(this.lateralVelocity, 0, dt * (NORMAL_GRIP / 10));
    }

    // --- Lueur du réacteur : reflète le palier de charge en cours (voir CLAUDE.md, "FEEDBACK
    // DU DRIFT" — plus le palier est élevé, plus la lueur est intense et change de couleur,
    // bleu -> orange -> violet), puis le boost effectif au relâchement (garde la couleur du
    // palier qui vient d'être obtenu, pour que le "flash" au relâchement se lise comme la suite
    // directe de la charge). Un seul bloc (pas dispersé dans le bloc boost plus haut) : jamais
    // de désynchronisation couleur/intensité.
    if (this.drifting && this.driftTier > 0) {
      this.boostGlow.color.setHex(KART_TIER_GLOW_COLOR[this.driftTier]);
      this.boostGlow.intensity = 0.9 + this.driftTier * 0.6;
    } else if (this.boostTimer > 0) {
      this.boostGlow.intensity = 2.6;
    } else {
      this.boostGlow.color.setHex(0x4dd2ff);
      this.boostGlow.intensity = Math.max(0, this.boostGlow.intensity - dt * 8);
    }

    // --- Intégration position (horizontale) ---
    const forward = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const side = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.position.addScaledVector(forward, this.speed * dt);
    this.position.addScaledVector(side, this.lateralVelocity * dt);

    // --- Saut : intégration verticale PURE, indépendante de tout ce qui précède (voir
    // JUMP_IMPULSE/RAMP_IMPULSE/GRAVITY en tête de fichier) — `airHeight` ne descend jamais sous
    // 0 (0 = "posé sur le profil de piste", voir mesh plus bas et update() de KartingMode).
    if (this.jumping) {
      this.verticalVelocity -= GRAVITY * dt;
      this.airHeight += this.verticalVelocity * dt;
      if (this.airHeight <= 0) {
        this.airHeight = 0;
        this.verticalVelocity = 0;
        this.jumping = false;
        this.justLanded = true;
      }
    }

    // --- Suivi du sol du circuit (altitude), hors-piste et collision de bordure ---
    this.hitWall = false;
    if (circuit) {
      // `hintIndex` = indice suivi par CE kart à la frame précédente (voir Circuit.js
      // getTrackProgress, "PONTS/SURFACES INCLINÉES") : ancre la recherche pour qu'elle ne
      // puisse jamais accrocher une section éloignée du tracé proche en X/Z (pont, épingle) —
      // `?? -1` au tout premier appel (aucun historique -> recherche complète, comportement
      // d'origine).
      let progress = getTrackProgress(circuit, this.position, this.progressSample?.sampleIndex ?? -1);
      // Largeur LOCALE à l'échantillon le plus proche (voir Circuit.js `computeWidthProfile` —
      // `circuit.widths`, pas `circuit.width` qui n'est plus qu'une largeur de base scalaire
      // depuis le passage à une largeur variable, "ROUTES PLUS LARGES") : le hors-piste/le mur
      // doivent refléter la largeur RÉELLE de la piste à l'endroit où se trouve le kart, pas une
      // moyenne/valeur de base qui serait fausse dans une zone élargie ou resserrée.
      const localWidth = circuit.widths ? circuit.widths[progress.sampleIndex] : circuit.width;
      // `extra` (voir Circuit.js `trackDef.shortcuts` -> `circuit.wallExtra`, 0 partout ailleurs)
      // calculé AVANT `offTrack` désormais (pas seulement pour le mur plus bas) : un raccourci
      // élargit le corridor ROULABLE, pas seulement l'endroit où le mur s'arrête — sans ça, tout
      // kart qui coupe par un raccourci (joueur compris) se retrouvait "hors piste" dès qu'il
      // dépassait la largeur de la route pavée, plafonné à OFFTRACK_MAX_SPEED (11 m/s, ~46% de
      // MAX_SPEED) sur toute la traversée du corridor élargi — vidant le raccourci de tout
      // intérêt (voir CLAUDE.md "AJOUTER DAVANTAGE DE RACCOURCIS" : "un bon joueur doit pouvoir
      // gagner du temps grâce au raccourci"). Trouvé en donnant à l'IA la capacité de viser
      // délibérément une sortie de raccourci (voir AIController.js) : sa vitesse s'effondrait à
      // 11 m/s pendant toute la traversée, mesuré par simulation headless — le même mécanisme
      // pénalisait déjà silencieusement un joueur humain empruntant le même raccourci.
      const extra = circuit.wallExtra ? circuit.wallExtra[progress.sampleIndex] || 0 : 0;
      this.offTrack = Math.abs(progress.lateralOffset) > localWidth / 2 + extra;

      // Collision "dure" contre la barrière : au-delà de la largeur de piste + la marge avant
      // barrière + l'éventuelle extension de raccourci ci-dessus, on replace le kart pile sur la
      // limite — SAUF en l'air : un saut/tremplin par-dessus un raccourci ou une irrégularité
      // (voir CLAUDE.md, "Raccourcis") ne doit jamais être stoppé par un mur invisible tant que
      // le kart n'a pas atterri. `wallExtra` reste 0 partout hors raccourci -> comportement
      // strictement identique à avant sur le reste du circuit.
      const wallLimit = localWidth / 2 + WALL_MARGIN + extra;
      if (!this.jumping && Math.abs(progress.lateralOffset) > wallLimit) {
        const s0 = circuit.samples[progress.sampleIndex];
        const side2 = new THREE.Vector3().crossVectors(UP, s0.tangent).normalize();
        const clampedOffset = Math.sign(progress.lateralOffset) * wallLimit;
        const corrected = s0.point.clone().addScaledVector(side2, clampedOffset);
        this.position.x = corrected.x;
        this.position.z = corrected.z;
        this.speed *= 0.8;
        this.lateralVelocity = 0;
        this.hitWall = true;
        // Même raison : la correction ne déplace le kart que de quelques dizaines de cm le long
        // du même côté, `progress.sampleIndex` (celui qu'on vient de trouver) reste un indice de
        // continuité valable — pas de retour à la recherche complète ici non plus.
        progress = getTrackProgress(circuit, this.position, progress.sampleIndex);
      }

      this.progressSample = progress;
      const s = circuit.samples[progress.sampleIndex];

      // Hauteur : recalée rapidement ("suspension" courte) sur le point de piste le plus
      // proche, pas de latence perceptible même dans les descentes/montées serrées. Reste actif
      // même en l'air (le sol de référence continue de suivre le profil sous le kart) : à
      // l'atterrissage (airHeight -> 0), le kart se retrouve donc exactement à la bonne hauteur
      // de piste, y compris si le relief a changé pendant le saut.
      const targetY = s.point.y + 0.02;
      this.position.y = THREE.MathUtils.lerp(this.position.y, targetY, Math.min(1, dt * SUSPENSION_LERP));

      // Inclinaison du châssis selon la pente locale (tangente de la piste), pour que le
      // kart ait l'air posé sur le relief plutôt qu'à plat en permanence.
      this._targetPitch = -Math.atan2(s.tangent.y, Math.hypot(s.tangent.x, s.tangent.z));

      // --- Sécurité anti-perte (voir CLAUDE.md, "Checkpoints/respawn") ---
      // Le saut désactive le mur ci-dessus (raccourcis en l'air) : un joueur qui s'en sert pour
      // s'échapper largement de tout tracé, de façon SOUTENUE (pas un aller-retour bref dans un
      // raccourci prévu — leur largeur reste bien sous STRANDED_DISTANCE), est ramené à sa
      // dernière position réellement sur la piste. Jamais dans un mur/obstacle : par
      // construction, `lastSafePosition` n'est mémorisée que quand le kart est dans le
      // corridor roulable normal (dans `wallLimit`, pas en l'air).
      if (!this.jumping && Math.abs(progress.lateralOffset) <= wallLimit) {
        this.lastSafePosition.set(this.position.x, targetY, this.position.z);
        this.lastSafeYaw = this.yaw;
        this._strandedTimer = 0;
      } else if (progress.lateralDistance > STRANDED_DISTANCE) {
        this._strandedTimer = (this._strandedTimer || 0) + dt;
        if (this._strandedTimer > STRANDED_TIME) {
          this.position.copy(this.lastSafePosition);
          this.yaw = this.lastSafeYaw;
          this.speed = 0;
          this.lateralVelocity = 0;
          this.jumping = false;
          this.airHeight = 0;
          this.verticalVelocity = 0;
          this._strandedTimer = 0;
          this.justRespawned = true;
          // Invalide l'indice de continuité (voir Circuit.js getTrackProgress, "hintIndex") :
          // c'est une VRAIE téléportation, `progressSample` (calculé plus haut CE frame, avant
          // le respawn, donc pour l'ancienne position égarée) n'a plus aucun rapport avec la
          // nouvelle position — le prochain appel doit repartir d'une recherche complète, pas
          // d'une fenêtre ancrée sur un indice devenu sans rapport.
          this.progressSample = null;
        }
      } else {
        this._strandedTimer = 0;
      }
    } else {
      this._targetPitch = 0;
    }

    // `position.y` reste le sol de référence (physique) — le rendu ajoute `airHeight` par-
    // dessus (voir en-tête "Saut"). Même valeur lue par KartingMode pour la caméra, afin que
    // caméra et mesh restent cohérents pendant un saut (voir _updateCamera()).
    this.mesh.position.set(this.position.x, this.position.y + this.airHeight, this.position.z);
    this.mesh.rotation.y = this.yaw + (this.drifting ? this.driftDir * 0.25 : 0);
    this._pitch = THREE.MathUtils.lerp(this._pitch || 0, this._targetPitch, Math.min(1, dt * 10));
    // Légère inclinaison du nez pendant un saut (monte à l'ascension, piqué à la retombée) —
    // sensation de "suspension" demandée (voir CLAUDE.md) sans changer la physique XZ.
    const airPitch = this.jumping ? THREE.MathUtils.clamp(this.verticalVelocity / 14, -0.3, 0.3) : 0;
    this.mesh.rotation.x = this._pitch - airPitch;
    this.mesh.rotation.z = this.drifting ? -this.driftDir * 0.12 : 0;

    // Roues : léger effet visuel (rotation) + braquage avant
    const wheelSpin = this.speed * dt * 2;
    for (const w of this.wheels) w.rotation.x += wheelSpin;
    const steerAngle = this.steerInput * 0.4;
    this.wheels[0].rotation.y = steerAngle;
    this.wheels[1].rotation.y = steerAngle;

    // Feu de stop : allumé au freinage, sensation "gratuite" comme le flash de tir du FPS
    // (voir CLAUDE.md) — pas de minuteur séparé, juste lié à l'état de freinage du frame.
    if (this.brakeLight) this.brakeLight.material.emissiveIntensity = this.braking ? 1.2 : 0.15;
  }
}
