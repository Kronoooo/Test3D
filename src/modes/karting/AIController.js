import * as THREE from 'three';
import { getTrackProgress } from './Circuit.js';

// IA simple à base de waypoints : vise un point un peu plus loin sur la piste
// (lookahead), braque vers lui, module l'accélération selon l'angle à négocier (lève le
// pied dans les virages serrés). Chaque IA a une vitesse de pointe légèrement différente
// pour permettre les dépassements. Pas de pathfinding : le circuit est un simple anneau
// de points, donc suivre "le point suivant" suffit.
// Profil par défaut si aucun n'est fourni (compatibilité) — équivaut à l'ancien comportement
// non différencié, voir CLAUDE.md section Karting / Racers.js pour les profils réels utilisés.
const DEFAULT_PROFILE = { topSpeedMult: 1, cornerThrottle: 0.3 };

// Fenêtre d'approche d'un raccourci (mètres AVANT l'entrée déclarée) pendant laquelle une IA qui
// en a la capacité (voir `usesShortcuts`) COMMENCE à viser la sortie du raccourci — voir update()
// et "IA ET RACCOURCIS" dans CLAUDE.md. Ce seuil ne sert plus qu'à décider QUAND s'ENGAGER (voir
// le verrouillage `_activeShortcut` plus bas) : une fois engagée, l'IA vise la sortie en distance
// euclidienne pure jusqu'à l'arrivée, donc sa valeur exacte est bien moins sensible qu'avant.
// Une valeur trop grande (30m, testée puis abandonnée) faisait viser la sortie AVANT d'atteindre
// la plage réellement déclarée du raccourci — or les barrières normales ne sont retirées qu'À
// L'INTÉRIEUR de cette plage (voir Circuit.js, `shortcutIndexSet`/`wallExtra`) : l'IA fonçait donc
// tout droit sur une barrière encore bien présente et restait bloquée à rebondir dessus (trouvé
// par simulation headless). 8m reste un petit lead-in (le braquage d'engagement reste progressif)
// sans mordre sur une zone où le mur est encore présent sur les 3 circuits actuels.
const SHORTCUT_APPROACH_WINDOW = 8;
// Rayon d'arrivée (mètres) : une fois physiquement tout près de la sortie visée, on arrête de
// viser CE point précis même si la fenêtre par distance-le-long-du-tracé est encore "ouverte" —
// sans ça (trouvé par simulation headless), le point visé devient quasi ponctuel une fois atteint
// et le kart continue de foncer vers lui, dépasse, et le braquage devient erratique juste après
// (`toTarget` quasi nul puis inversé) : un dépassement suivi d'un contact mur, pas juste une
// approximation cosmétique.
const SHORTCUT_ARRIVAL_RADIUS = 8;
// Filet de sécurité (secondes) : durée maximale pendant laquelle l'IA reste "engagée" sur un
// raccourci (voir `_activeShortcut` dans update()) avant d'abandonner et de revenir au tracé
// normal, même sans avoir atteint SHORTCUT_ARRIVAL_RADIUS. Sur le raccourci large du circuit
// Nocturne (corridor large, `extraWidth` important), une IA engagée peut légitimement mettre
// plusieurs secondes à traverser — la valeur couvre large (largement au-delà du temps de
// traversée le plus lent observé en simulation) tout en évitant un verrouillage permanent en cas
// de cas limite non anticipé.
const SHORTCUT_MAX_ENGAGED_TIME = 10;
// Cooldown (secondes) après l'ARRIVÉE sur un raccourci, pendant lequel l'IA n'essaie plus d'en
// engager AUCUN (voir update()) — trouvé nécessaire pour le profil "balanced" (`shortcutTier: 1`,
// Racers.js), pas seulement "aggressive" : au moment de l'arrivée, `progress.distance` est
// réancré EXPLICITEMENT sur `sc.toDistance` (voir plus bas), mais la position RÉELLE du kart à cet
// instant n'y correspond qu'approximativement (jusqu'à SHORTCUT_ARRIVAL_RADIUS d'écart) — la
// frame SUIVANTE, `getTrackProgress` recalcule `progress.distance` depuis la vraie position et
// peut retomber légèrement AVANT `sc.toDistance`, remettant `posInWindow` dans la fenêtre
// d'entrée du MÊME raccourci tout juste quitté : l'IA le réengageait alors immédiatement en
// visant à nouveau `sc.toPoint`, un point déjà atteint/dépassé — un aller-retour d'engagement qui
// la faisait tourner en rond et accrocher les murs du corridor au lieu de simplement continuer sur
// le tracé normal (trouvé par simulation headless : profil "balanced" sur le raccourci du circuit
// Montagne, jamais observé avec "aggressive" sur ce même raccourci — ligne de sortie légèrement
// différente selon le profil, voir `cornerThrottle`/`topSpeedMult`, Racers.js). Largement plus
// long que le temps de traversée de n'importe quel raccourci authoré, pour ne jamais bloquer un
// engagement sur un raccourci DIFFÉRENT peu après.
const SHORTCUT_POST_ARRIVAL_COOLDOWN = 4;
// Nombre d'échantillons après `sc.toIndex` visés PENDANT le cooldown ci-dessus (voir update()) —
// un point fixe du tracé, jamais recalculé depuis `progress`. ~15 échantillons ≈ 90-120m (voir
// HINT_WINDOW_RADIUS, Circuit.js — espacement moyen 6-8m/échantillon) : largement assez pour
// dépasser physiquement l'emprise de n'importe quelle presqu'île/corridor large authoré, sans viser
// si loin que le braquage nécessaire pour s'y aligner devienne lui-même excessif juste après une
// coupe.
const SHORTCUT_CLEAR_SAMPLES = 15;

export class AIController {
  // `shortcutTier` (voir CLAUDE.md "IA ET RACCOURCIS", Racers.js) : palier MAXIMAL de raccourci
  // que cette IA emprunte délibérément — 0 = aucun (reste sur le tracé principal), 1 = raccourcis
  // "simples" (`sc.tier === 1`, généralement au saut, corridor large), 2 = tout, y compris les
  // raccourcis techniques/risqués/boost (`sc.tier === 2`). Remplace l'ancien booléen
  // `usesShortcuts` (un raccourci qu'une IA peut utiliser n'est plus un tout-ou-rien identique
  // pour toutes les IA "avancées" — les adversaires les plus avancés doivent pouvoir utiliser les
  // MEILLEURS raccourcis, pas simplement "des" raccourcis).
  constructor(kart, circuit, skill = 1, profile = null, shortcutTier = 0) {
    this.kart = kart;
    this.circuit = circuit;
    this.skill = skill; // 0.85 - 1.15 : vitesse relative de ce concurrent
    this.profile = profile || DEFAULT_PROFILE; // voir Racers.js — module l'accélérateur en virage
    // Plage [9,12) — volontairement resserrée (était [9,13)) : un lookahead ≥12.5m coupe un
    // virage précis du circuit Montagne trop court, accroche le mur (jusqu'à ~6s de contact
    // streak par passage) et fait perdre assez de temps sur l'ensemble du tour pour ne plus
    // boucler dans les 180s de test — trouvé par balayage headless à lookahead fixe (voir
    // "IA ET RACCOURCIS"/CLAUDE.md, même méthode que pour SHORTCUT_APPROACH_WINDOW). 9-12 donne
    // un temps de tour identique (114.1s, mêmes conditions) à toute valeur testée dans cette
    // plage sur les 3 circuits : rien n'est perdu à exclure la queue 12.5-13 qui ne faisait que
    // risquer ce blocage sans bénéfice mesuré.
    this.lookahead = 9 + Math.random() * 3;
    this.shortcutTier = shortcutTier;
    this._drifting = false; // état avec hystérésis, voir update()
    this._activeShortcut = null; // raccourci en cours de traversée, voir update()
    this._activeShortcutTime = 0; // durée depuis l'engagement, voir SHORTCUT_MAX_ENGAGED_TIME
    this._shortcutCooldown = 0; // secondes, voir SHORTCUT_POST_ARRIVAL_COOLDOWN
    this._clearIndex = 0; // indice de sortie du dernier raccourci quitté, voir SHORTCUT_CLEAR_SAMPLES
    this._shortcutsUsedThisLap = new Set(); // voir "RÉ-ENGAGEMENT EN BOUCLE" plus bas
    this._lapSeen = kart.lap; // détecte le changement de tour pour vider l'ensemble ci-dessus
  }

  update(dt) {
    const circuit = this.circuit;
    // Indice de continuité (voir Circuit.js getTrackProgress, "PONTS/SURFACES INCLINÉES") : le
    // kart lui-même a déjà recalculé sa propre progression ce frame-là (voir Kart.update()) ou la
    // frame précédente sinon — même raison qu'en Kart.js, évite d'accrocher une section éloignée
    // du tracé proche en X/Z, en plus d'éviter un balayage complet des ~320 échantillons ici aussi.
    const progress = getTrackProgress(circuit, this.kart.position, this.kart.progressSample?.sampleIndex ?? -1);

    // Nouveau tour -> réautorise tous les raccourcis (voir "RÉ-ENGAGEMENT EN BOUCLE" plus bas) :
    // `_shortcutsUsedThisLap` ne doit interdire un raccourci que pour le RESTE du tour où il a été
    // pris, jamais pour le tour suivant.
    if (this.kart.lap !== this._lapSeen) {
      this._lapSeen = this.kart.lap;
      this._shortcutsUsedThisLap.clear();
    }

    // Cible normale : un point un peu plus loin sur la piste (lookahead). Remplacée par la
    // SORTIE d'un raccourci si cette IA en a la capacité et s'approche de son entrée (voir
    // SHORTCUT_APPROACH_WINDOW) — c'est ce qui fait quitter le tracé "normal" à l'IA (rien
    // d'autre dans cette méthode n'a besoin de changer : le braquage/l'accélérateur/le drift
    // suivent la même logique quelle que soit la cible visée).
    let targetPoint = null;
    if (this.shortcutTier > 0 && circuit.shortcuts) {
      if (this._activeShortcut) {
        // Déjà engagée : vise la sortie en distance EUCLIDIENNE pure, sans redépendre de
        // `progress`/`posInWindow` pour le reste de la traversée (voir plus bas pourquoi). C'est
        // ce qui a résolu le blocage du raccourci large du circuit Nocturne (corridor large,
        // `extraWidth` important) : ce raccourci met légitimement le kart à plusieurs dizaines de
        // mètres des échantillons du tracé "officiel" pendant la coupe (voir Circuit.js,
        // `getTrackProgress`, "un raccourci large peut légitimement mettre un kart à 40-60m du
        // tracé officiel") — et sur une portion de cette longueur, l'indice le plus proche du
        // dernier indice RÉELLEMENT suivi (fenêtre de ±12 échantillons, voir `windowedNearest`)
        // peut sortir de cette fenêtre, faisant dériver silencieusement `progress.distance` vers
        // une valeur incohérente. Recalculer `posInWindow`/`span` à CE moment-là pouvait alors
        // faire croire à l'IA qu'elle avait déjà quitté la plage du raccourci alors qu'elle est
        // encore en plein milieu du corridor large — elle retombait sur la cible "normale"
        // (lookahead), potentiellement très éloignée dans une direction incohérente, et errait
        // hors-piste sans jamais s'en rapprocher (trouvé par simulation headless : `offTrack`
        // soutenu, `lateralDistance` ~40m, sous le seuil `STRANDED_DISTANCE` donc sans filet de
        // secours, aucun contact mur). Une fois engagée, viser directement `sc.toPoint` ne dépend
        // plus que de la position réelle du kart — insensible à cette dérive.
        const sc = this._activeShortcut;
        const distToTarget = Math.hypot(sc.toPoint.x - this.kart.position.x, sc.toPoint.z - this.kart.position.z);
        this._activeShortcutTime += dt;
        if (distToTarget <= SHORTCUT_ARRIVAL_RADIUS || this._activeShortcutTime > SHORTCUT_MAX_ENGAGED_TIME) {
          // Arrivée (ou abandon de sécurité, voir SHORTCUT_MAX_ENGAGED_TIME) : réancre
          // EXPLICITEMENT la progression du kart sur l'indice de sortie déclaré, plutôt que de
          // laisser le prochain getTrackProgress() (fenêtré, ancré sur le dernier indice suivi
          // AVANT la coupe, potentiellement dérivé pendant la traversée) tenter de la retrouver
          // seul — voir Circuit.js "PONTS/SURFACES INCLINÉES"/"Raccourcis karting" pour le même
          // piège déjà documenté sur ce raccourci.
          this.kart.progressSample = { sampleIndex: sc.toIndex, distance: sc.toDistance, lateralOffset: 0, lateralDistance: 0 };
          this._activeShortcut = null;
          this._shortcutCooldown = SHORTCUT_POST_ARRIVAL_COOLDOWN;
          this._clearIndex = sc.toIndex;
          // RÉ-ENGAGEMENT EN BOUCLE (trouvé par simulation headless, circuit Montagne, SHORTCUT 0
          // pourtant déjà validé en isolation) : le réancrage ci-dessus vise `sc.toDistance`, mais
          // la position RÉELLE du kart à l'arrivée n'y correspond qu'approximativement (jusqu'à
          // SHORTCUT_ARRIVAL_RADIUS d'écart) — sur un raccourci qui ramène le kart tout près de sa
          // PROPRE presqu'île (le "cou" resserré qui rend la coupe possible, voir tracks/trackN.js),
          // `progress` (recalculée depuis la position réelle, encore ambiguë entre les deux brins de
          // la presqu'île) peut, une fois le cooldown écoulé, retomber À NOUVEAU dans la fenêtre
          // d'entrée du MÊME raccourci — l'IA le réengageait alors indéfiniment (arrivée -> cooldown
          // -> ré-engagement -> arrivée -> ...), sans jamais franchir la zone pour de bon, perdant
          // ~100s cumulés sur un tour au lieu d'un gain net (mesuré : SHORTCUT 0 SEUL, déjà validé
          // en isolation il y a plusieurs passes, s'est mis à réengager en boucle une fois le tracé
          // du circuit Montagne rallongé par l'ajout d'autres raccourcis ailleurs — un changement de
          // longueur totale suffit à déplacer suffisamment l'échantillonnage pour exposer un cas
          // limite qui ne se manifestait pas avant). Un raccourci n'a de toute façon aucune raison
          // d'être retenté DEUX FOIS dans le même tour (le tracé est une boucle fermée, une fois
          // pris on s'en est éloigné pour le reste du tour) : `_shortcutsUsedThisLap` l'interdit
          // simplement pour le reste du tour courant, réautorisé au tour suivant (voir plus haut).
          this._shortcutsUsedThisLap.add(sc);
        } else {
          targetPoint = sc.toPoint;
        }
      } else if (this._shortcutCooldown > 0) {
        // Phase de "dégagement" (voir SHORTCUT_POST_ARRIVAL_COOLDOWN) : vise un point FIXE, à
        // SHORTCUT_CLEAR_SAMPLES échantillons après la sortie déclarée du raccourci tout juste
        // quitté — jamais `progress`/le lookahead normal ici. Trouvé nécessaire (pas seulement le
        // cooldown lui-même) sur le raccourci du circuit Nocturne (corridor large ET presqu'île
        // dont la pointe la plus à l'est reste un mur normal, hors de la plage du raccourci — voir
        // tracks/track3.js) : juste après l'arrivée, `progress` (recalculée depuis la position
        // RÉELLE, encore proche physiquement de la presqu'île) peut rester incohérente pendant
        // plusieurs frames — retomber sur le lookahead normal (qui EN DÉPEND) pendant cette
        // fenêtre pouvait viser vers la pointe de la presqu'île au lieu de la suite du tracé,
        // provoquant un contact mur répété contre cette pointe (mur normal, hors raccourci) au
        // lieu de simplement s'en éloigner. Un point fixe dérivé de `sc.toIndex` (échantillons du
        // circuit, jamais recalculé depuis la position du kart) ne peut pas hériter de cette
        // confusion.
        this._shortcutCooldown -= dt;
        targetPoint = circuit.samples[(this._clearIndex + SHORTCUT_CLEAR_SAMPLES) % circuit.samples.length].point;
      } else {
        for (const sc of circuit.shortcuts) {
          if ((sc.tier ?? 1) > this.shortcutTier) continue; // hors de portée de cette IA, voir Racers.js
          if (this._shortcutsUsedThisLap.has(sc)) continue; // déjà pris CE tour, voir "RÉ-ENGAGEMENT EN BOUCLE"
          const windowStart = (sc.fromDistance - SHORTCUT_APPROACH_WINDOW + circuit.length) % circuit.length;
          const span = (sc.toDistance - windowStart + circuit.length) % circuit.length;
          const posInWindow = (progress.distance - windowStart + circuit.length) % circuit.length;
          if (posInWindow < span) {
            // Engagement : à ce stade le kart est encore sur/près du tracé normal, donc
            // `progress` reste fiable ici — c'est seulement PENDANT la traversée du corridor
            // large que la dérive ci-dessus peut survenir, d'où le verrouillage.
            this._activeShortcut = sc;
            this._activeShortcutTime = 0;
            targetPoint = sc.toPoint;
            break;
          }
        }
      }
    }
    if (!targetPoint) {
      const targetDistance = (progress.distance + this.lookahead) % circuit.length;
      const targetIndex = Math.floor((targetDistance / circuit.length) * circuit.samples.length) % circuit.samples.length;
      targetPoint = circuit.samples[targetIndex].point;
    }

    const toTarget = new THREE.Vector3().subVectors(targetPoint, this.kart.position);
    toTarget.y = 0;
    const targetYaw = Math.atan2(toTarget.x, toTarget.z);
    let steerDelta = targetYaw - this.kart.yaw;
    steerDelta = ((steerDelta + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (steerDelta < -Math.PI) steerDelta += Math.PI * 2;

    const steer = THREE.MathUtils.clamp(steerDelta * 1.8, -1, 1);

    // Ralentit dans les virages serrés (grand angle à corriger), accélère en ligne droite —
    // interpolé entre 1 (ligne droite) et `profile.cornerThrottle` (virage le plus serré), puis
    // plafonné par `profile.topSpeedMult` (voir Racers.js : un profil "régulier" plafonne
    // l'accélérateur en plus de lever plus le pied, un profil "agressif" ne plafonne jamais).
    const sharpness = Math.min(1, Math.abs(steerDelta) / (Math.PI / 3));
    const throttleFactor = THREE.MathUtils.lerp(1, this.profile.cornerThrottle, sharpness);
    const throttle = THREE.MathUtils.clamp(throttleFactor * this.skill, 0.25, this.profile.topSpeedMult);

    // Drift dans les virages serrés (voir CLAUDE.md, "Gameplay Karting" — l'IA ne cherche
    // jamais les raccourcis/sauts elle-même via une décision séparée — voir plus haut pour le
    // seul cas où elle vise délibérément une sortie de raccourci — mais reste compétitive sur des
    // circuits plus techniques grâce au même boost de sortie de drift que le joueur, voir
    // Kart.js) : au-delà du même seuil de braquage que Kart.js (`Math.abs(steerInput) > 0.2`),
    // Kart.js applique déjà tout le reste (paliers, glissement) identiquement pour un kart IA ou
    // joueur.
    //
    // HYSTÉRÉSIS d'entrée/sortie (voir CLAUDE.md "IA ET DRIFT") : facile à enclencher (même seuil
    // qu'avant, sharpness > 0.55) mais relâché seulement une fois le virage vraiment redressé
    // (sharpness < 0.25), pas dès que l'angle instantané redescend sous le seuil d'ENTRÉE — la
    // courbure d'un virage réel varie frame à frame, et sans cette hystérésis l'IA coupait son
    // drift bien avant d'atteindre les paliers 2/3 (voir DRIFT_TIER_TIMES, Kart.js), ratant
    // l'essentiel du boost qu'un joueur qui tient son drift jusqu'à la sortie du virage obtient —
    // c'est la piste identifiée comme cause principale de l'écart de performance avec un joueur
    // (voir le diagnostic de cette passe : à réglages de virage ÉGAUX, mesuré par simulation, ce
    // n'est pas la vitesse brute qui manque). Ne change rien à LA DIRECTION du drift ni à sa
    // physique (`Kart.js`, non modifié) — seulement la durée pendant laquelle l'IA choisit de le
    // maintenir enclenché.
    if (!this._drifting) {
      if (sharpness > 0.55 && Math.abs(steer) > 0.2) this._drifting = true;
    } else if (sharpness < 0.25) {
      this._drifting = false;
    }
    this.kart.setControls(throttle, steer, this._drifting);

    // Utilise un power-up automatiquement dès qu'elle en a un (comportement simple)
    if (this.kart.heldPowerUp) {
      this._pendingUse = true;
    }
  }

  consumePendingPowerUpUse() {
    if (this._pendingUse) {
      this._pendingUse = false;
      return true;
    }
    return false;
  }
}
