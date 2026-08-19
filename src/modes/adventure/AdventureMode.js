import * as THREE from 'three';
import { createSceneWithFog, disposeObject3D } from '../../game/SceneSetup.js';
import { buildLevel, updateLevelAnimations } from '../../game/Level.js';
import { Player } from '../../game/Player.js';
import { ThirdPersonCamera } from '../../game/ThirdPersonCamera.js';
import { spawnEnemies, removeDeadEnemy } from '../../game/Enemies.js';
import { circleOverlap } from '../../game/Collision.js';
import { GameState, States } from '../../game/GameState.js';
import { ParticleSystem } from '../../game/Particles.js';

const FALL_DEATH_Y = -12;

// Mode "aventure" (platformer) : reprend l'implémentation d'origine, encapsulée
// derrière la même interface que KartingMode (start/update/dispose) pour que main.js
// orchestre les deux modes de façon symétrique. Réutilise Level/Player/Enemies/
// Collision/GameState tels quels — voir CLAUDE.md.
export class AdventureMode {
  constructor({ camera, canvas, input, audio, hud }) {
    this.camera = camera;
    this.input = input;
    this.audio = audio;
    this.hud = hud;

    const { scene } = createSceneWithFog(0x6ec6ff, 18, 55);
    this.scene = scene;

    this.particles = new ParticleSystem(scene);
    this.gameState = new GameState();
    this.level = buildLevel(scene);
    // Le joueur doit exister AVANT la caméra : ThirdPersonCamera a besoin de son yaw de
    // spawn (`initialYaw`) pour s'aligner correctement dès la construction (voir
    // ThirdPersonCamera.js et CLAUDE.md "Pièges connus").
    this.player = new Player(scene, this.level.startPosition);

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
    this.gameState.reset(this.level.startPosition, this.level.totalGems);
    this._wasStriking = false;
    this._wasOnGround = true;

    this.onGameOver = null;
    this.onVictory = null;

    this.hud.show();
    this.hud.update(this.gameState);
    this.audio.startMusic();
  }

  _killPlayer(reason) {
    if (this.player.isDead) return;
    this.player.isDead = true;
    this.particles.burst(this.player.position.clone().add(new THREE.Vector3(0, 0.8, 0)), 0xff2d55, 16, { speed: 6 });
    this.audio.death();
    const gameOver = this.gameState.loseLife();
    this.hud.update(this.gameState);

    setTimeout(() => {
      if (gameOver) {
        this._endGame(false);
      } else {
        this.player.respawn(this.gameState.checkpointPosition);
        this.hud.showMessage(reason === 'fall' ? 'Vous êtes tombé dans le vide !' : 'Vaincu par un ennemi !');
      }
    }, 500);
  }

  _endGame(victory) {
    this.gameState.state = victory ? States.VICTORY : States.GAME_OVER;
    this.audio.stopMusic();
    this.hud.hide();
    if (victory) {
      this.audio.victory();
      if (this.onVictory) this.onVictory({ gems: this.gameState.gems, totalGems: this.gameState.totalGems });
    } else if (this.onGameOver) {
      this.onGameOver({ gems: this.gameState.gems, totalGems: this.gameState.totalGems });
    }
  }

  update(dt, elapsed) {
    if (this.gameState.state !== States.PLAYING) return;

    updateLevelAnimations(this.level, dt, elapsed, this.player.position);

    this.player.update(dt, this.input, this.tpCamera.effectiveYaw, this.level.platforms);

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

    if (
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
    this.tpCamera.dispose();
    // Libère les géométries/matériaux/shadow maps de toute la scène (niveau, joueur,
    // ennemis, particules restantes...) avant de l'abandonner — voir SceneSetup.js.
    disposeObject3D(this.scene);
  }
}
