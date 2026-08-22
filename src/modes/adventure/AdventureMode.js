import * as THREE from 'three';
import { createSceneWithFog, disposeObject3D } from '../../game/SceneSetup.js';
import { updateLevelAnimations } from '../../game/Level.js';
import { Player } from '../../game/Player.js';
import { ThirdPersonCamera } from '../../game/ThirdPersonCamera.js';
import { spawnEnemies, removeDeadEnemy } from '../../game/Enemies.js';
import { circleOverlap } from '../../game/Collision.js';
import { GameState, States } from '../../game/GameState.js';
import { ParticleSystem } from '../../game/Particles.js';
import { AmbientMotes } from '../../game/AmbientMotes.js';
import { BOSS_NAME } from '../../game/AdventureBoss.js';
import { getLevel, nextLevelId } from './LevelManager.js';

const BOSS_HITBOX_RADIUS = 1.1; // rayon de contact pour l'attaque du joueur contre le boss, voir AdventureBoss.js
const BOSS_VICTORY_DELAY = 1400; // ms — laisse voir/entendre la mort du boss avant la transition (même patron que le FPS)

const FALL_DEATH_Y = -12;
const HAZARD_BUBBLE_INTERVAL = 1.1; // secondes entre deux bursts de particules d'un hazard, voir update()

// Couleur de particule PAR TYPE de danger (voir "Mode Aventure (campagne)", correction de
// lisibilité) — avant cette passe, TOUS les hazards émettaient des bulles vert toxique (couleur
// codée en dur), y compris un obstacle rotatif ou un jet de vapeur qui n'ont rien de toxique :
// un vrai bug de lisibilité (un ennemi/obstacle mécanique qui "glow" vert toxique laisse croire
// à tort qu'il empoisonne), pas juste un manque de polish. Chaque `kind` a désormais sa propre
// couleur cohérente avec ce qu'il représente ; un `kind` inconnu retombe sur le blanc plutôt que
// sur le vert toxique par défaut (jamais un mensonge visuel par défaut).
const HAZARD_COLORS = {
  toxic: 0x4dff6e,
  steam: 0xe8f0ff,
  rotating: 0xff5030,
  laser: 0xff2d6a,
  electric: 0x4de0ff,
};

// Mode "aventure" (platformer) : reprend l'implémentation d'origine, encapsulée derrière la
// même interface que KartingMode (start/update/dispose) pour que main.js orchestre les modes
// de façon symétrique. Généralisé pour la campagne multi-niveaux (voir CLAUDE.md, "Mode
// Aventure (campagne)") : ne connaît plus directement le niveau Jungle, reçoit un `levelId` et
// délègue à `LevelManager.getLevel(levelId).build(scene)` — même patron que `KartingMode`
// recevant `trackId` et déléguant à `TrackManager`/`Circuit.buildCircuit`.
export class AdventureMode {
  constructor({ camera, canvas, input, audio, hud, levelId = 'jungle', campaignContext = null }) {
    this.camera = camera;
    this.input = input;
    this.audio = audio;
    this.hud = hud;
    this.levelId = levelId;
    this.campaignContext = campaignContext;

    const levelDef = getLevel(levelId);
    const theme = levelDef.theme;
    // Brouillard/éclairage propres à chaque niveau (voir `LEVELS[levelId].theme` dans
    // LevelManager.js) — généralise ce qui était codé en dur pour la seule jungle avant cette
    // campagne. `ambientIntensity`/`sunIntensity` restent optionnels par thème : `undefined`
    // retombe sur les défauts de `createSceneWithFog` (0.65/0.9), pas besoin de les répéter
    // dans chaque entrée de `LEVELS`.
    const { scene } = createSceneWithFog(theme.fogColor, theme.fogNear, theme.fogFar, {
      ambientIntensity: theme.ambientIntensity,
      sunIntensity: theme.sunIntensity,
    });
    this.scene = scene;

    this.particles = new ParticleSystem(scene);
    this.gameState = new GameState();
    this.level = levelDef.build(scene);
    // Le joueur doit exister AVANT la caméra : ThirdPersonCamera a besoin de son yaw de
    // spawn (`initialYaw`) pour s'aligner correctement dès la construction (voir
    // ThirdPersonCamera.js et CLAUDE.md "Pièges connus"). Le personnage reste STRICTEMENT le
    // même d'un niveau à l'autre (voir CLAUDE.md "Mode Aventure (campagne)") — jamais de
    // variante par niveau.
    this.player = new Player(scene, this.level.startPosition);
    // Lucioles/poussière ambiantes (voir AmbientMotes.js) — système persistant séparé de
    // `this.particles` (bursts), mis à jour/disposé explicitement ci-dessous. `moteSpots` est
    // toujours un tableau (éventuellement vide) sur tous les niveaux, voir leur contrat de
    // retour commun.
    this.ambientMotes = new AmbientMotes(scene, this.level.moteSpots);

    this.tpCamera = new ThirdPersonCamera(camera, canvas, {
      distance: 5.6, // plus proche qu'avant : le personnage (visage, animations) doit rester lisible
      minDistance: 2.2,
      maxDistance: 8,
      pitch: 0.3,
      followLerp: 11,
      turnLerp: 1.2,
      targetOffset: new THREE.Vector3(0, 1.45, 0), // vise la tête, pas le centre du torse
      initialYaw: this.player.yaw,
    });

    this.enemies = spawnEnemies(scene, this.level.enemySpawns);
    // `level.startingLives` optionnel (voir GameState.js) : absent partout sauf Temple (son
    // boss demande un combat soutenu, voir TempleLevel.js) — les 3 autres niveaux gardent 3.
    this.gameState.reset(this.level.startPosition, this.level.totalGems, this.level.startingLives ?? 3);
    this._wasStriking = false;
    this._wasOnGround = true;
    this._lastBossPhase = 1; // suit AdventureBoss.phase (1-3) pour la musique dynamique du boss

    this.onGameOver = null;
    this.onVictory = null;

    this.hud.show();
    this.hud.update(this.gameState);
    // Une identité musicale par niveau (voir CLAUDE.md, "Identité musicale par niveau
    // (Aventure)") : `levelId` ('jungle'/'sewers'/'space'/'temple') EST directement la clé de
    // thème dans MusicEngine.js — un futur niveau n'a donc besoin que d'un thème du même nom,
    // rien à câbler ici. Le combat de boss (thème 'boss') prend le relais via une transition
    // propre à son activation, voir update() ci-dessous.
    this.audio.startMusic(this.levelId);
  }

  _killPlayer(reason) {
    if (this.player.isDead) return;
    // `die(reason)` (voir Player.js) mémorise la raison pour jouer un bref flinch avant la
    // chute uniquement en cas de mort par ennemi (jamais pour une chute dans le vide ni un
    // hazard) — la RÈGLE de gameplay elle-même (un seul contact = mort immédiate) ne change pas.
    this.player.die(reason);
    this.particles.burst(this.player.position.clone().add(new THREE.Vector3(0, 0.8, 0)), 0xff2d55, 16, { speed: 6 });
    this.audio.death();
    const gameOver = this.gameState.loseLife();
    this.hud.update(this.gameState);

    setTimeout(() => {
      if (gameOver) {
        this._endGame(false);
      } else {
        this.player.respawn(this.gameState.checkpointPosition);
        this.hud.showMessage(
          reason === 'fall' ? 'Vous êtes tombé dans le vide !' : reason === 'hazard' ? 'Zone dangereuse !' : 'Vaincu par un ennemi !'
        );
      }
    }, 500);
  }

  _endGame(victory) {
    this.gameState.state = victory ? States.VICTORY : States.GAME_OVER;
    this.hud.hide();
    const payload = {
      gems: this.gameState.gems,
      totalGems: this.gameState.totalGems,
      levelId: this.levelId,
      hasCrystal: this.gameState.hasCrystal,
    };
    if (victory) {
      // Fondu plutôt qu'une coupure nette (voir CLAUDE.md, "Transitions") : `stopMusic()` seul
      // couperait la musique du niveau/boss à l'instant pile où la fanfare/le jingle démarre.
      this.audio.fadeOutMusic(0.6);
      // Dernier niveau de la séquence (`nextLevelId` === null, aujourd'hui uniquement le Temple
      // après son boss, voir LevelManager.LEVEL_ORDER) : jingle dédié "campagne terminée" (voir
      // CLAUDE.md point 9), plus riche que la simple fanfare `victory()` jouée sur chaque niveau
      // intermédiaire — celle-ci reste inchangée pour ne pas perdre son rôle de feedback courant.
      if (!nextLevelId(this.levelId)) {
        this.audio.playVictoryJingle();
      } else {
        this.audio.victory();
      }
      if (this.onVictory) this.onVictory(payload);
    } else {
      this.audio.fadeOutMusic(0.5);
      this.audio.playGameOverJingle();
      if (this.onGameOver) this.onGameOver(payload);
    }
  }

  update(dt, elapsed) {
    if (this.gameState.state !== States.PLAYING) return;

    updateLevelAnimations(this.level, dt, elapsed, this.player.position);

    // Zones de gravité réduite (niveau Espace uniquement, voir CLAUDE.md "Mode Aventure
    // (campagne)") : contrat générique `level.gravityZones` (test XZ circulaire, même patron
    // que hazards/checkpoints) — `[]` sur les 3 autres niveaux, donc `gravityScale` reste
    // toujours 1 pour eux (aucun changement de comportement). Une seule zone active à la fois
    // suffit (pas de cumul) : la première dont le joueur est dans le rayon l'emporte.
    let gravityScale = 1;
    for (const gz of this.level.gravityZones || []) {
      const dx = this.player.position.x - gz.x;
      const dz = this.player.position.z - gz.z;
      if (dx * dx + dz * dz <= gz.radius * gz.radius) {
        gravityScale = gz.scale;
        break;
      }
    }

    this.player.update(dt, this.input, this.tpCamera.effectiveYaw, this.level.platforms, gravityScale);

    // Attaque -> son + petit éclat de particules au moment précis de la frappe (phase
    // STRIKE, pas dès l'anticipation) pour que le feedback coïncide avec l'impact.
    const isStriking = this.player.attackPhase === 'strike';
    if (isStriking && !this._wasStriking) {
      this.audio.attack();
      const fx = this.player.position.clone().add(new THREE.Vector3(Math.sin(this.player.yaw) * 1, 0.9, Math.cos(this.player.yaw) * 1));
      this.particles.burst(fx, 0xffd400, 8, { speed: 3 });
    }
    this._wasStriking = isStriking;

    // Feedback saut / atterrissage : petit nuage de poussière + son sur la transition
    // sol <-> air (comparaison avec l'état de la frame précédente).
    if (!this.player.isDead) {
      if (this._wasOnGround && !this.player.onGround && this.player.velocity.y > 0) {
        this.audio.jump();
        this.particles.burst(
          this.player.position.clone().add(new THREE.Vector3(0, 0.1, 0)),
          0xffffff,
          6,
          { speed: 1.5 }
        );
      } else if (!this._wasOnGround && this.player.onGround) {
        this.audio.land();
        this.particles.burst(
          this.player.position.clone().add(new THREE.Vector3(0, 0.1, 0)),
          0xd9c9a3,
          8,
          { speed: 1.8 }
        );
      }
    }
    this._wasOnGround = this.player.onGround;

    if (this.player.position.y < FALL_DEATH_Y) {
      this._killPlayer('fall');
    }

    // Hazards (voir CLAUDE.md "Mode Aventure (campagne)") : générique par construction — ne
    // connaît que `x/y/z`/`radius`/`yTolerance`/`kind`, et des hooks optionnels (`isActive
    // (elapsed)` pour un hazard périodique type vapeur, `getPosition(elapsed)` pour un hazard
    // mobile type obstacle rotatif, `windup(elapsed)` pour une télégraphie progressive avant la
    // fenêtre active, `visualOnly` pour un signal d'ambiance qui n'inflige JAMAIS de dégâts —
    // ex. la fosse toxique des Égouts, déjà mortelle par la chute générique, voir plus bas) —
    // jamais un détail visuel propre à un niveau. Couleur de particule PAR `kind` (voir
    // HAZARD_COLORS ci-dessus, corrige un vrai bug de lisibilité : avant cette passe, tous les
    // hazards émettaient des bulles vert toxique).
    for (const hz of this.level.hazards || []) {
      const active = hz.isActive ? hz.isActive(elapsed) : true;
      const pos = hz.getPosition ? hz.getPosition(elapsed) : hz;
      // Télégraphie progressive (voir "windup" ci-dessus) : 0 hors fenêtre, monte vers 1 juste
      // avant que le hazard ne devienne actif. Avant cette passe, `windup()` était défini par
      // certains niveaux (Égouts) mais jamais LU ici — la "montée en intensité avant la fenêtre
      // active" documentée dans CLAUDE.md n'était donc qu'un binaire actif/inactif en pratique.
      const windup = !active && hz.windup ? hz.windup(elapsed) : 0;
      const color = HAZARD_COLORS[hz.kind] ?? 0xffffff;

      hz._bubbleTimer = (hz._bubbleTimer ?? Math.random() * HAZARD_BUBBLE_INTERVAL) - dt;
      // Fréquence des bursts : lente/discrète au repos, accélère avec le windup, rapide/dense
      // pendant la fenêtre active — le signal doit se voir de loin ET s'intensifier avant le
      // danger réel, pas seulement au moment où il devient dangereux.
      const bubbleInterval = active ? HAZARD_BUBBLE_INTERVAL * 0.35 : HAZARD_BUBBLE_INTERVAL * (1 - windup * 0.6);
      if (hz._bubbleTimer <= 0) {
        hz._bubbleTimer = bubbleInterval;
        const count = active ? 7 : Math.round(3 + windup * 5);
        const speed = active ? 2.6 : 1 + windup * 1.8;
        this.particles.burst(new THREE.Vector3(pos.x, hz.y, pos.z), color, count, { speed });
      }

      // `visualOnly` : le hazard émet toujours son signal de particules (ambiance/rappel de
      // danger), mais ne tue jamais par overlap — utilisé pour la fosse toxique des Égouts,
      // déjà mortelle via la chute générique (FALL_DEATH_Y) ; l'enregistrer aussi comme hazard
      // (au lieu de laisser le bord du précipice totalement silencieux) rend le danger visible
      // de loin AVANT que le joueur ne s'en approche, pas seulement le panneau statique.
      if (
        !hz.visualOnly &&
        active &&
        !this.player.isDead &&
        circleOverlap(this.player.position.x, this.player.position.z, 0.4, pos.x, pos.z, hz.radius) &&
        Math.abs(this.player.position.y - hz.y) < (hz.yTolerance ?? 1.2)
      ) {
        this._killPlayer('hazard');
      }
    }

    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      if (enemy.type === 'chaser') enemy.update(dt, this.player);
      else enemy.update(dt);

      if (enemy.checkAttackHit(this.player)) {
        enemy.die();
        this.audio.hitEnemy();

        // Feedback d'impact : flash blanc + recul + particules, pour que le joueur
        // comprenne immédiatement "mon attaque a touché" avant la disparition.
        const knockDir = enemy.position.clone().sub(this.player.position).setY(0);
        if (knockDir.lengthSq() > 0.0001) knockDir.normalize();
        enemy.position.addScaledVector(knockDir, 0.7);
        enemy.mesh.position.copy(enemy.position);
        enemy.body.material.emissive = new THREE.Color(0xffffff);
        enemy.body.material.emissiveIntensity = 1;

        this.particles.burst(enemy.position.clone().add(new THREE.Vector3(0, 0.6, 0)), 0x8c52ff, 14, { speed: 5 });
        this.particles.burst(enemy.position.clone().add(new THREE.Vector3(0, 0.6, 0)), 0xffffff, 6, { speed: 6.5 });
        this._removeDeadEnemyDelayed(enemy);
        continue;
      }
      if (enemy.checkPlayerHit(this.player)) {
        this._killPlayer('enemy');
      }
    }

    for (const c of this.level.collectibles) {
      if (c.collected) continue;
      if (
        circleOverlap(this.player.position.x, this.player.position.z, 0.5, c.position.x, c.position.z, c.radius) &&
        Math.abs(this.player.position.y - c.position.y) < 1.5
      ) {
        c.collected = true;
        c.mesh.visible = false;
        this.gameState.collectGem(c.value);
        this.audio.collect();
        this.hud.update(this.gameState);
        this.particles.burst(c.position, c.value > 1 ? 0xffd400 : 0x4dffe0, 12, { speed: 4 });
      }
    }

    // Cristal de campagne (voir CLAUDE.md) : jamais compté dans les gemmes, suivi séparément
    // via `gameState.hasCrystal` — lu par main.js à la fin du niveau pour
    // `CampaignManager.recordLevelComplete()`. `level.crystal` vaut `null` sur les niveaux qui
    // n'en ont pas encore (stubs Espace/Temple, voir SpaceLevel.js/TempleLevel.js).
    const crystal = this.level.crystal;
    if (crystal && !crystal.collected) {
      if (
        circleOverlap(this.player.position.x, this.player.position.z, 0.5, crystal.position.x, crystal.position.z, crystal.radius) &&
        Math.abs(this.player.position.y - crystal.position.y) < 1.8
      ) {
        crystal.collected = true;
        crystal.mesh.visible = false;
        crystal.light.visible = false;
        this.gameState.hasCrystal = true;
        this.audio.collect();
        this.hud.update(this.gameState);
        this.particles.burst(crystal.position, crystal.mesh.material.color.getHex(), 22, { speed: 5.5 });
      }
    }

    for (const cp of this.level.checkpoints) {
      if (this.gameState.currentCheckpointId >= cp.id) continue;
      if (circleOverlap(this.player.position.x, this.player.position.z, 0.5, cp.position.x, cp.position.z, cp.radius)) {
        this.gameState.setCheckpoint(cp.id, cp.position);
        this.audio.checkpoint();
        this.hud.showMessage('Checkpoint atteint !');
        this.hud.update(this.gameState);
        this.particles.burst(cp.position, 0xffffff, 10, { speed: 3 });
      }
    }

    // Boss (Temple final uniquement, voir AdventureBoss.js) : `level.boss` reste `undefined`
    // sur les 3 autres niveaux, donc ce bloc entier ne fait rien pour eux. La victoire d'un
    // niveau à boss est déclenchée par sa MORT (voir plus bas), pas par `endZone` — un niveau
    // à boss n'a donc PAS de zone de fin franchissable tant qu'il est vivant (voir
    // TempleLevel.js, `endZone` volontairement absente/inatteignable avant sa mort).
    if (this.level.boss) {
      const boss = this.level.boss;

      if (!boss.active && this.level.bossTrigger) {
        const t = this.level.bossTrigger;
        if (circleOverlap(this.player.position.x, this.player.position.z, 0.5, t.x, t.z, t.radius)) {
          boss.activate();
          this.audio.bossRoar();
          this.hud.showMessage('LE GARDIEN S\'ÉVEILLE !');
          // Transition musicale propre NIVEAU -> BOSS (voir CLAUDE.md, "Transitions") : fondu
          // plutôt qu'un changement brutal de morceau en plein milieu de l'action.
          this.audio.transitionToMusic('boss', { fadeOut: 0.5, fadeIn: 0.6 });
        }
      }

      boss.update(dt, this.player.position, this.level.platforms);
      this.gameState.boss = boss.active && boss.alive ? { name: BOSS_NAME, health: boss.health, maxHealth: boss.maxHealth } : null;
      this.hud.update(this.gameState);

      // Musique de boss dynamique (voir CLAUDE.md point 6) : `boss.phase` (1-3, dérivée du % de
      // vie restant, voir AdventureBoss.js) ne peut que monter — on se contente donc de propager
      // le changement une fois détecté, jamais de le redemander à chaque frame (couche ajoutée
      // EN PLACE dans la boucle en cours, pas de redémarrage/transition ici).
      if (boss.active && boss.alive && boss.phase !== this._lastBossPhase) {
        this._lastBossPhase = boss.phase;
        this.audio.setIntensity(boss.phase);
      }

      // Dégâts joueur -> boss : réutilise EXACTEMENT `player.attackHitbox`/`attackHasHit`
      // (déjà utilisés contre les ennemis normaux, voir la boucle `this.enemies` plus haut) —
      // le boss encaisse (`takeDamage`) au lieu de mourir en un coup.
      if (boss.alive) {
        const hb = this.player.attackHitbox;
        if (hb && !this.player.attackHasHit.has(boss) && circleOverlap(hb.x, hb.z, hb.radius, boss.position.x, boss.position.z, BOSS_HITBOX_RADIUS)) {
          this.player.attackHasHit.add(boss);
          const wasStaggered = boss.state === 'staggered';
          boss.takeDamage(1);
          this.audio.bossHitAdventure();
          this.particles.burst(boss.position.clone().add(new THREE.Vector3(0, 2.3, 0.7)), 0x4dffe0, wasStaggered ? 20 : 12, { speed: 5 });

          // Détection de la mort ICI, au moment exact où le dégât est appliqué (pas par une
          // comparaison avant/après ailleurs dans update()) — même piège déjà documenté pour le
          // boss du FPS (voir CLAUDE.md, "Pièges connus") : `_updateWeapons` y tue le boss AVANT
          // que `_updateBoss` ne s'exécute à son tour, donc comparer `alive` dans `_updateBoss`
          // ne se déclenche jamais. Même famille de risque ici si la détection était déplacée.
          if (!boss.alive) {
            this.audio.bossDeathAdventure();
            this.gameState.boss = null;
            this.hud.showMessage('GARDIEN DE PIERRE VAINCU !');
            this.particles.burst(boss.position.clone().add(new THREE.Vector3(0, 2, 0)), 0x4dffe0, 40, { speed: 8 });
            this.particles.burst(boss.position.clone().add(new THREE.Vector3(0, 1, 0)), 0xffffff, 20, { speed: 6 });
            setTimeout(() => this._endGame(true), BOSS_VICTORY_DELAY);
          }
        }
      }

      // Le boss ne blesse le joueur QUE pendant une fenêtre d'attaque active (voir
      // AdventureBoss.checkPlayerHit) — jamais au simple contact, contrairement aux ennemis
      // normaux ci-dessus (combat pensé pour durer plusieurs échanges, pas une esquive parfaite
      // obligatoire au moindre effleurement).
      if (!this.player.isDead && boss.checkPlayerHit(this.player.position)) {
        this._killPlayer('enemy');
      }
    } else if (
      circleOverlap(
        this.player.position.x,
        this.player.position.z,
        0.5,
        this.level.endZone.position.x,
        this.level.endZone.position.z,
        this.level.endZone.radius
      )
    ) {
      this._endGame(true);
    }

    this.particles.update(dt);
    this.ambientMotes.update(dt);

    // Piège karting déjà documenté à ne pas reproduire (voir CLAUDE.md, "Mode Aventure
    // (campagne)") : la végétation/les nouveaux props (tuyaux, vannes...) ne sont JAMAIS
    // ajoutés à cette liste — seul `level.platforms` sert d'occluder caméra, sinon la caméra
    // "buggerait" derrière chaque tuyau/prop décoratif.
    const occluders = this.level.platforms.map((p) => p.mesh);
    this.tpCamera.update(dt, this.player.position, this.player.mesh.rotation.y, occluders, {
      freezeYaw: this.player.hasMoveInput,
    });
  }

  _removeDeadEnemyDelayed(enemy) {
    let t = 0;
    const shrink = () => {
      t += 1 / 60;
      enemy.mesh.scale.setScalar(Math.max(0, 1 - t * 6));
      if (t < 0.2) requestAnimationFrame(shrink);
      else removeDeadEnemy(this.scene, enemy);
    };
    shrink();
  }

  dispose() {
    this.hud.hide();
    this.audio.stopMusic();
    this.particles.dispose();
    this.ambientMotes.dispose();
    this.tpCamera.dispose();
    // Libère les géométries/matériaux/shadow maps de toute la scène (niveau, joueur,
    // ennemis, particules restantes...) avant de l'abandonner — voir SceneSetup.js.
    disposeObject3D(this.scene);
  }
}
