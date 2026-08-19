import * as THREE from 'three';
import { createSceneWithFog, disposeObject3D } from '../../game/SceneSetup.js';
import { ParticleSystem } from '../../game/Particles.js';
import { buildFPSLevel, updateFPSLevel } from './FPSLevel.js';
import { FPSPlayer } from './FPSPlayer.js';
import { WeaponSystem } from './Weapons.js';
import { spawnFPSEnemies, removeFPSEnemy } from './Enemies.js';
import { FPSBoss, removeFPSBoss, BOSS_NAME } from './Boss.js';

const KEY_LABELS = { red: 'ROUGE', blue: 'BLEUE' };
const POWERUP_SOUND = { health: 'healthPickup', armor: 'armorPickup', ammo: 'ammoPickup' };
const AMMO_BY_WEAPON = { pistol: 'bullets', shotgun: 'shells', energy: 'cells' };

// Mode "FPS" : encapsule tout ce qui lui est propre (niveau, joueur, armes, ennemis)
// derrière la même interface que les 3 autres modes (update/scene/dispose) — voir
// CLAUDE.md, "Architecture multi-mode". Réutilise SceneSetup/Particles/Collision comme
// les autres modes ; contrairement à eux, pas de ThirdPersonCamera (vue à la première
// personne directe, voir FirstPersonCamera dans FPSPlayer.js).
export class FPSMode {
  constructor({ camera, canvas, input, audio, hud }) {
    this.camera = camera;
    this.canvas = canvas;
    this.input = input;
    this.audio = audio;
    this.hud = hud;

    // Fog courte + ambiance sombre : lisibilité "couloir/salle" façon FPS 90s et, en
    // prime, moins de géométrie visible au loin (voir CLAUDE.md, perf FPS).
    const { scene } = createSceneWithFog(0x0a0810, 8, 46, { ambientIntensity: 0.32, sunIntensity: 0.55 });
    this.scene = scene;

    this.level = buildFPSLevel(scene);
    this.player = new FPSPlayer(scene, camera, canvas, this.level.startPosition, this.level.startYaw);
    this.weapons = new WeaponSystem(camera, scene, audio);
    this.enemies = spawnFPSEnemies(scene, this.level.enemySpawns);
    this.boss = new FPSBoss(scene, this.level.bossSpawn);
    this.particles = new ParticleSystem(scene);

    this.phase = 'playing'; // playing -> dead -> victory
    this.onGameOver = null;
    this.onVictory = null;

    this._doorMessageCooldown = 0;
    this._secretAnnounced = false;
    this._hazardTickTimer = 0;
    this._wasHurt = false;
    this._bossDeathTimer = 0;

    // Chronomètre interne du niveau (secondes de gameplay RÉELLES) — voir CLAUDE.md, section
    // Chronomètre. N'avance QUE tant que `phase === 'playing'` (voir update()) : jamais
    // pendant les menus avant le lancement (le mode n'existe pas encore), jamais pendant la
    // pause (main.js n'appelle simplement pas update() tant que App.PAUSE est actif, voir
    // "Pause" dans CLAUDE.md — rien à faire ici pour ça), jamais après la fin (le garde
    // `phase !== 'playing'` en tout début d'update() coupe court). `_finalTime` fige la
    // valeur exacte au moment où le boss meurt (pas à la transition d'écran, ~1.3s plus
    // tard) — voir _damageEnemy.
    this.elapsedTime = 0;
    this._finalTime = null;

    // Statistiques pour le score de fin de partie (voir _computeScore) — volontairement
    // minimales (pas de système de scoring séparé, juste quelques compteurs incrémentés au
    // fil du jeu déjà en cours), voir CLAUDE.md section Leaderboard/Score.
    this.stats = { kills: 0, secretFound: false, bossKilled: false, damageTaken: 0 };

    this.hud.show();
    this.audio.startMusic('fps');
  }

  update(dt) {
    if (this.phase !== 'playing') return;
    this.elapsedTime += dt;

    const healthBefore = this.player.health;
    this.player.update(dt, this.input, this.level.solids);
    updateFPSLevel(this.level, dt, this.player.position);

    this._updateHazards(dt);
    this._updatePickups();
    this._updateDoors(dt);
    this._updateSecret();
    this._updateWeapons(dt);
    this._updateEnemies(dt);
    this._updateBoss(dt);

    const damageThisFrame = healthBefore - this.player.health;
    if (damageThisFrame > 0) {
      this.stats.damageTaken += damageThisFrame;
      if (!this._wasHurt) this.audio.playerHurt();
    }
    this._wasHurt = damageThisFrame > 0;

    this.particles.update(dt);

    if (this.player.isDead && this.phase === 'playing') {
      this.phase = 'dead';
      // Le pointer lock (souris capturée, curseur invisible) n'est PAS relâché
      // automatiquement par le navigateur ici (contrairement à Échap/pause, qui déclenche
      // ce relâchement au niveau du navigateur lui-même) : la mort ne passe par aucune
      // touche, seulement par la vie du joueur qui tombe à 0. Sans cet appel explicite, le
      // curseur reste invisible et figé sur l'écran ÉLIMINÉ qui suit : impossible de voir ou
      // de cliquer le moindre bouton (RÉESSAYER/LEADERBOARD/MENU), y compris pour rouvrir le
      // leaderboard — voir CLAUDE.md, "Vue et tir (FPS)".
      this.player.fpCamera.exitLock();
      this.audio.playerDeathFps();
      this.audio.stopMusic();
      if (this.onGameOver) this.onGameOver({ reason: this.player.deathReason, score: this._computeScore(false) });
      return;
    }

    // Victoire déclenchée par la mort du boss (pas par la position du joueur) : le boss
    // est réellement nécessaire pour terminer le niveau, voir CLAUDE.md section FPS/Boss.
    // Petit délai après sa mort (plutôt qu'une transition instantanée) pour laisser le
    // temps de voir/entendre l'explosion avant de basculer sur l'écran de fin.
    if (!this.boss.alive && this.phase === 'playing') {
      this._bossDeathTimer += dt;
      if (this._bossDeathTimer > 1.3) {
        this.phase = 'victory';
        // Même correctif que côté défaite juste au-dessus : relâcher explicitement le
        // pointer lock, sinon l'écran ZONE SÉCURISÉE hérite du même curseur invisible/figé.
        this.player.fpCamera.exitLock();
        this.audio.stopMusic();
        this.audio.victory();
        if (this.onVictory) this.onVictory({ score: this._computeScore(true), time: this._finalTime });
      }
    }
  }

  // NOTE : la détection de la mort du boss ne se fait PAS ici via une comparaison
  // avant/après de `boss.alive` (ça a été la première version de cette méthode, et elle ne
  // se déclenchait JAMAIS en pratique : `_updateWeapons`, appelée plus tôt dans le même
  // frame par `update()`, tue déjà le boss de façon synchrone via `_damageEnemy` — quand
  // `_updateBoss` s'exécute à son tour, `boss.alive` est donc déjà `false` AVANT même le
  // premier appel à `boss.update()` de ce frame, jamais pendant. Le feedback de mort
  // (stats, son, particules, message) est géré directement dans `_damageEnemy`, à l'endroit
  // où la transition est réellement observée — voir plus bas.
  _updateBoss(dt) {
    const boss = this.boss;
    if (!boss.active && boss.alive && this.player.position.z < this.level.bossTriggerZ) {
      boss.activate();
      this.audio.bossRoar();
      this.hud.showMessage(`${BOSS_NAME} !`);
    }

    const result = boss.update(dt, this.player.position, this.player.isDead, this.level.solids, this.level.occluders);
    if (result.meleeHit) this.player.takeDamage(result.meleeHit.damage);
    for (const hit of result.projectileHits) this.player.takeDamage(hit.damage);
  }

  // Score de fin de partie — voir CLAUDE.md section Leaderboard : formule volontairement
  // simple (pas de multiplicateurs/combo), adaptée plutôt que remplacée pour intégrer le
  // temps (voir "Score et leaderboard arcade" / speedrun). `TIME_PAR_SECONDS` est le temps
  // de référence (ni bonus ni malus) ; `TIME_SCORE_PER_SECOND` pèse volontairement assez
  // lourd (un aller-retour de 60s au niveau final, ~10 ennemis, vaut à peu près 1 kill) pour
  // qu'un run rapide batte clairement un run lent à performance de combat égale, sans pour
  // autant réduire kills/secret/boss à du bruit — voir le calcul dans le commentaire de
  // CLAUDE.md pour un exemple chiffré. Ne s'applique qu'à la victoire : la mort ne "termine"
  // pas un run au sens speedrun, pas de bonus/malus de temps dessus.
  _computeScore(won) {
    const TIME_PAR_SECONDS = 240; // 4 minutes
    const TIME_SCORE_PER_SECOND = 12;
    const time = this._finalTime ?? this.elapsedTime;
    const timeBonus = won ? Math.round((TIME_PAR_SECONDS - time) * TIME_SCORE_PER_SECOND) : 0;
    const raw =
      this.stats.kills * 100 +
      (this.stats.secretFound ? 300 : 0) +
      (this.stats.bossKilled ? 2000 : 0) +
      (won ? 1000 : 0) +
      timeBonus -
      Math.round(this.stats.damageTaken * 2);
    return Math.max(0, raw);
  }

  _updateHazards(dt) {
    let inHazard = false;
    for (const hz of this.level.hazards) {
      // Bulles régulières visibles à distance, indépendamment de la présence du joueur
      // dedans — le danger doit se voir AVANT d'y marcher (voir CLAUDE.md, section FPS,
      // et la signalétique posée dans FPSLevel.js pour ce même piège).
      hz._bubbleTimer = (hz._bubbleTimer ?? 0) - dt;
      if (hz._bubbleTimer <= 0) {
        hz._bubbleTimer = 0.35 + Math.random() * 0.25;
        const bx = hz.box.x + (Math.random() - 0.5) * hz.box.w * 0.8;
        const bz = hz.box.z + (Math.random() - 0.5) * hz.box.d * 0.8;
        this.particles.burst(new THREE.Vector3(bx, hz.box.y + 0.05, bz), 0x9aff2a, 3, { speed: 1.4 });
      }
      if (
        hz.box.containsXZ(this.player.position.x, this.player.position.z) &&
        Math.abs(this.player.position.y - hz.box.y) < 1.5
      ) {
        inHazard = true;
        this.player.takeDamage(hz.dps * dt, { kick: false });
      }
    }
    if (inHazard) {
      this._hazardTickTimer -= dt;
      if (this._hazardTickTimer <= 0) {
        this._hazardTickTimer = 0.3;
        this.audio.hazardTick();
      }
    } else {
      this._hazardTickTimer = 0;
    }
  }

  _updatePickups() {
    for (const key of this.level.keyPickups) {
      if (key.collected) continue;
      if (this.player.position.distanceTo(key.position) < key.radius + 0.7) {
        key.collected = true;
        key.mesh.visible = false;
        this.player.giveKey(key.color);
        this.audio.keyPickupFps();
        this.hud.showMessage(`CLÉ ${KEY_LABELS[key.color] || key.color.toUpperCase()} OBTENUE`);
        this.particles.burst(key.position.clone(), key.color === 'red' ? 0xff4040 : 0x4090ff, 14, { speed: 4 });
      }
    }

    for (const p of this.level.powerups) {
      if (p.collected) continue;
      if (this.player.position.distanceTo(p.position) < p.radius + 0.7) {
        if (!this._applyPowerup(p)) continue; // ex: santé/armure déjà au max -> laissé sur place
        p.collected = true;
        p.mesh.visible = false;
        const soundName = POWERUP_SOUND[p.type];
        if (soundName) this.audio[soundName]();
        this.particles.burst(p.position.clone(), 0xffffff, 10, { speed: 3 });
      }
    }
  }

  // Retourne false si le ramassage n'a aucun effet (santé/armure déjà pleines) — le
  // power-up reste alors disponible plutôt que d'être gâché.
  _applyPowerup(p) {
    if (p.type === 'health') {
      if (this.player.health >= this.player.maxHealth) return false;
      this.player.heal(35);
      return true;
    }
    if (p.type === 'armor') {
      if (this.player.armor >= this.player.maxArmor) return false;
      this.player.addArmor(50);
      return true;
    }
    if (p.type === 'ammo') {
      for (const ammoType of Object.keys(this.weapons.ammo)) this.weapons.addAmmo(ammoType, ammoType === 'cells' ? 15 : 20);
      return true;
    }
    if (p.type === 'weaponEnergy') {
      const isNew = this.weapons.pickupWeapon('energy');
      this.weapons.addAmmo('cells', 30);
      this.audio.weaponPickup();
      this.hud.showMessage('FUSEUR À ÉNERGIE OBTENU');
      return isNew || true;
    }
    return true;
  }

  _updateDoors(dt) {
    if (this._doorMessageCooldown > 0) this._doorMessageCooldown -= dt;
    for (const door of this.level.doors) {
      if (door.open) continue;
      const dx = this.player.position.x - door.entry.box.x;
      const dz = this.player.position.z - door.entry.box.z;
      if (dx * dx + dz * dz > 9) continue; // à portée (3m) seulement
      if (this.player.hasKey(door.locked)) {
        door.open = true;
        this.audio.doorSound(true);
      } else if (this._doorMessageCooldown <= 0) {
        this._doorMessageCooldown = 1.4;
        this.hud.showMessage(`NÉCESSITE LA CLÉ ${KEY_LABELS[door.locked] || door.locked.toUpperCase()}`);
      }
    }
  }

  _updateSecret() {
    if (this.level.secretTrigger.revealed && !this._secretAnnounced) {
      this._secretAnnounced = true;
      this.stats.secretFound = true;
      this.audio.secretFound();
      this.hud.showMessage('ZONE SECRÈTE DÉCOUVERTE !');
    }
  }

  _updateWeapons(dt) {
    for (const slot of ['weaponSlot1', 'weaponSlot2', 'weaponSlot3']) {
      if (this.input.consume(slot)) {
        const id = { weaponSlot1: 'pistol', weaponSlot2: 'shotgun', weaponSlot3: 'energy' }[slot];
        if (this.weapons.ownsWeapon(id) && this.weapons.switchTo(id)) this.audio.weaponSwitch();
        else if (!this.weapons.ownsWeapon(id)) this.hud.showMessage('ARME NON TROUVÉE');
      }
    }

    const wantsFire = this.input.isDown('attack');
    const wantsSecondary = this.input.isDown('secondaryFire');
    if (wantsFire || wantsSecondary) {
      const result = this.weapons.tryFire(
        this.player.headPosition,
        this.player.fpCamera.yaw,
        this.level.occluders,
        this._targetableHitboxes(),
        wantsSecondary && !wantsFire
      );
      if (result.fired) {
        this._playFireSound();
        this.player.fpCamera.addKick(this.weapons.currentDef.recoil);
        this._resolveHit(result);
      } else if (this.weapons.currentAmmo <= 0 && this.weapons.cooldown <= 0) {
        this.audio.emptyClick();
      }
    }

    const projectileHits = this.weapons.updateProjectiles(dt, this.level.occluders, this._targetableHitboxes());
    for (const hit of projectileHits) {
      this._damageEnemy(hit.enemy, hit.damage, hit.point);
    }

    this.weapons.update(dt, this.player.hasMoveInput && this.player.onGround, this.input.isDown('run'));
  }

  // Hitboxes ciblables par les armes ce frame : ennemis normaux vivants + le boss s'il est
  // vivant (indépendamment de son état `active`/dormant — un joueur qui le repère avant le
  // déclenchement de l'arène peut déjà lui tirer dessus, cohérent avec le comportement des
  // autres ennemis "idle").
  _targetableHitboxes() {
    const hitboxes = this.enemies.filter((e) => e.alive).map((e) => e.hitbox);
    if (this.boss.alive) hitboxes.push(this.boss.hitbox);
    return hitboxes;
  }

  _playFireSound() {
    if (this.weapons.current === 'pistol') this.audio.pistolShot();
    else if (this.weapons.current === 'shotgun') this.audio.shotgunBlast();
    else this.audio.energyShot();
  }

  _resolveHit(result) {
    let hitEnemy = false;
    for (const hit of result.hits) {
      if (hit.enemy) {
        hitEnemy = true;
        this._damageEnemy(hit.enemy, this.weapons.currentDef.damage, hit.point);
      } else {
        this.particles.burst(hit.point, 0xffe090, 5, { speed: 2 });
      }
    }
    if (result.hits.length > 0) this.hud.flashCrosshair(hitEnemy ? 'hit' : 'empty');
  }

  _damageEnemy(enemy, damage, point) {
    if (!enemy.alive) return;
    const isBoss = enemy === this.boss;
    enemy.takeDamage(damage);
    this.audio[isBoss ? 'bossHitFps' : 'enemyHitFps']();
    this.particles.burst(point, isBoss ? 0xff6020 : 0xff3040, isBoss ? 12 : 10, { speed: isBoss ? 5 : 4.5 });
    this.hud.flashCrosshair('hit');
    if (!enemy.alive) {
      if (isBoss) {
        // Feedback de mort du boss géré ICI, pas dans _updateBoss : c'est le seul endroit
        // où la transition vivant -> mort est réellement observée dans le même appel que
        // celui qui la cause (voir le commentaire au-dessus de _updateBoss). La victoire
        // elle-même reste déclenchée depuis update() via `!this.boss.alive`, pas ici.
        this.stats.bossKilled = true;
        // Chronomètre figé PILE ici (coup fatal), pas ~1.3s plus tard à la transition
        // d'écran (voir le délai de feedback dans update()) — un run rapide doit être
        // récompensé pour le moment où il tue le boss, pas pour la vitesse de l'écran de
        // victoire qui suit.
        this._finalTime = this.elapsedTime;
        this.audio.bossDeathFps();
        this.particles.burst(enemy.position.clone().add(new THREE.Vector3(0, 2.2, 0)), 0xff4020, 28, { speed: 7 });
        this.particles.burst(enemy.position.clone().add(new THREE.Vector3(0, 1.2, 0)), 0xffe090, 14, { speed: 5 });
        this.hud.showMessage(`${BOSS_NAME} VAINCU !`);
      } else {
        this.stats.kills += 1;
        this.audio.enemyDeathFps();
        this.particles.burst(enemy.position.clone().add(new THREE.Vector3(0, 0.8, 0)), 0x8c2030, 16, { speed: 5 });
      }
    }
  }

  _updateEnemies(dt) {
    const toRemove = [];
    for (const enemy of this.enemies) {
      const result = enemy.update(dt, this.player.position, this.player.isDead, this.level.solids, this.level.occluders);
      if (result.attackLanded) {
        this.player.takeDamage(result.damage);
      }
      if (result.firedRanged) this.audio.enemyRangedFire();
      // Impact du bolt "ranged" (voir Enemies.js, _updateProjectiles) : dégâts + burst de
      // particules à l'endroit réel du contact, même couleur que le bolt — le joueur voit
      // clairement CE qui vient de le toucher (voir CLAUDE.md, demande "le joueur comprend
      // la source des dégâts"). Le kick caméra + le son de dégâts génériques
      // (`FPSPlayer.takeDamage`/`update()`) s'appliquent déjà automatiquement, comme pour
      // toute autre source de dégâts (mêlée, lourd, danger au sol, boss).
      for (const hit of result.projectileHits) {
        this.player.takeDamage(hit.damage);
        this.particles.burst(hit.point, 0xff5040, 8, { speed: 3 });
      }
      if (result.removeNow) toRemove.push(enemy);
    }
    if (toRemove.length > 0) {
      for (const enemy of toRemove) removeFPSEnemy(this.scene, enemy);
      this.enemies = this.enemies.filter((e) => !toRemove.includes(e));
    }
  }

  getHudState() {
    return {
      health: this.player.health,
      armor: this.player.armor,
      ammo: this.weapons.currentAmmo,
      weapon: this.weapons.current,
      keys: [...this.player.keys],
      time: this.elapsedTime,
      boss: this.boss.active && this.boss.alive
        ? { name: BOSS_NAME, health: this.boss.health, maxHealth: this.boss.maxHealth }
        : null,
    };
  }

  dispose() {
    this.audio.stopMusic();
    this.hud.hide();
    this.player.dispose();
    this.weapons.dispose();
    this.particles.dispose();
    for (const enemy of this.enemies) removeFPSEnemy(this.scene, enemy);
    this.enemies = [];
    removeFPSBoss(this.scene, this.boss);
    // Libère les géométries/matériaux/shadow maps de toute la scène (niveau, décor,
    // pickups restants...) avant de l'abandonner — voir SceneSetup.js.
    disposeObject3D(this.scene);
  }
}
