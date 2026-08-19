import * as THREE from 'three';

// Armes du mode FPS : 3 armes bien distinctes (pas 3 variantes de la même), modèle vue à
// la première personne low-poly attaché DIRECTEMENT à la caméra partagée (`camera.add`) —
// puisque FirstPersonCamera pilote `camera.rotation` chaque frame, un enfant de la caméra
// suit automatiquement sans code d'orientation supplémentaire. Tir en raycast (pistolet,
// shotgun) via THREE.Raycaster contre les occluders du niveau + les ennemis, ou en
// projectile réel (arme à énergie) mis à jour comme les missiles de PowerUps.js (karting).

export const WEAPON_DEFS = {
  pistol: {
    id: 'pistol', name: 'Pistolet', ammoType: 'bullets', maxAmmo: 150, startAmmo: 48,
    damage: 14, fireDelay: 0.16, spread: 0.012, pellets: 1, hitscan: true, range: 70, recoil: 0.05,
  },
  shotgun: {
    id: 'shotgun', name: 'Shotgun', ammoType: 'shells', maxAmmo: 40, startAmmo: 14,
    damage: 8, fireDelay: 0.85, spread: 0.11, pellets: 8, hitscan: true, range: 26, recoil: 0.16,
  },
  energy: {
    id: 'energy', name: 'Fuseur à énergie', ammoType: 'cells', maxAmmo: 80, startAmmo: 0,
    damage: 40, fireDelay: 0.6, spread: 0.006, pellets: 1, hitscan: false, projectileSpeed: 42, range: 90, recoil: 0.1,
  },
};
const SECONDARY_SPREAD_FACTOR = 0.25; // tir secondaire = tir visé, dispersion très réduite
// Agrandissement du modèle vue-caméra : les silhouettes low-poly d'origine (~0.3-0.5 unité)
// étaient lisibles mais discrètes une fois en bas-droite de l'écran — un FPS old-school
// (Doom/Quake) montre une arme large qui occupe une vraie portion du cadre. Voir aussi
// `restPosition` (plus proche de la caméra) dans WeaponSystem.
const VIEWMODEL_SCALE = 1.6;

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.6, metalness: 0.2, ...opts });
}

// --- Modèles low-poly (assemblages de primitives, voir CLAUDE.md "Règles concernant les
// assets") : chaque arme a une silhouette clairement différente pour ne pas être 3
// variantes du même modèle repeint. ---
function buildPistolModel() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.16, 0.32), mat(0x3a3a42));
  body.position.set(0, 0, 0);
  g.add(body);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.22, 0.11), mat(0x232328));
  grip.position.set(0, -0.16, 0.09);
  grip.rotation.x = 0.35;
  g.add(grip);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.16, 8), mat(0x18181c));
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.02, -0.22);
  g.add(barrel);
  const sight = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.03, 0.05), mat(0x111114));
  sight.position.set(0, 0.1, -0.1);
  g.add(sight);
  const muzzle = new THREE.Vector3(0, 0.02, -0.42);
  return { group: g, muzzle, recoilAxis: 'z' };
}

function buildShotgunModel() {
  const g = new THREE.Group();
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.15, 0.26), mat(0x4a3a2a));
  g.add(receiver);
  const barrels = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.5, 8), mat(0x1c1c20));
  barrels.rotation.x = Math.PI / 2;
  barrels.position.set(0, 0.02, -0.42);
  g.add(barrels);
  const pump = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.22), mat(0x6b4a30));
  pump.position.set(0, -0.06, -0.32);
  g.add(pump);
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.22), mat(0x5a3f27));
  stock.position.set(0, -0.04, 0.24);
  g.add(stock);
  const muzzle = new THREE.Vector3(0, 0.02, -0.68);
  return { group: g, muzzle, recoilAxis: 'z' };
}

function buildEnergyModel() {
  const g = new THREE.Group();
  const core = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.3), mat(0x2a3a4a, { emissive: 0x0a2a3a, emissiveIntensity: 0.4 }));
  g.add(core);
  const coil = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.025, 6, 10), mat(0x4dd2ff, { emissive: 0x1a6a8a, emissiveIntensity: 0.9 }));
  coil.rotation.y = Math.PI / 2;
  coil.position.set(0, 0.01, -0.22);
  g.add(coil);
  const emitter = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 6), mat(0x1c2a34));
  emitter.rotation.x = -Math.PI / 2;
  emitter.position.set(0, 0.01, -0.34);
  g.add(emitter);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.2, 0.1), mat(0x1c1c22));
  grip.position.set(0, -0.16, 0.1);
  grip.rotation.x = 0.35;
  g.add(grip);
  const glow = new THREE.PointLight(0x4dd2ff, 0.6, 1.2);
  glow.position.set(0, 0.01, -0.2);
  g.add(glow);
  const muzzle = new THREE.Vector3(0, 0.01, -0.42);
  return { group: g, muzzle, recoilAxis: 'z', glow };
}

const BUILDERS = { pistol: buildPistolModel, shotgun: buildShotgunModel, energy: buildEnergyModel };
const RAYCASTER = new THREE.Raycaster();

export class WeaponSystem {
  constructor(camera, scene, audio) {
    this.camera = camera;
    this.scene = scene;
    this.audio = audio;

    this.ammo = {};
    for (const def of Object.values(WEAPON_DEFS)) this.ammo[def.ammoType] = def.startAmmo;
    this.owned = new Set(['pistol', 'shotgun']); // l'arme à énergie se trouve dans le secret
    this.current = 'pistol';

    this.cooldown = 0;
    this.bobTime = 0;
    this.recoilAmount = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.projectiles = [];

    // Position "repos" du modèle en espace caméra (bas-droite de l'écran, look FPS classique)
    // — plus proche de la caméra qu'à l'origine (z: -0.42 au lieu de -0.55) pour occuper une
    // vraie portion du cadre, combiné à VIEWMODEL_SCALE (voir plus haut).
    this.restPosition = new THREE.Vector3(0.24, -0.3, -0.42);

    this.models = {};
    for (const id of Object.keys(WEAPON_DEFS)) {
      const built = BUILDERS[id]();
      built.group.position.copy(this.restPosition);
      built.group.scale.setScalar(VIEWMODEL_SCALE);
      built.group.visible = false;
      // Flash de tir : une lumière ponctuelle au museau, intensité pilotée par
      // `recoilAmount` dans update() (même décroissance que le recul/le kick de caméra,
      // donc synchronisée gratuitement avec chaque tir sans minuteur dédié).
      const flash = new THREE.PointLight(0xfff2c0, 0, 2.4);
      flash.position.copy(built.muzzle);
      built.group.add(flash);
      built.flash = flash;
      camera.add(built.group);
      this.models[id] = built;
    }
    this._refreshVisibility();
  }

  _refreshVisibility() {
    for (const id of Object.keys(this.models)) this.models[id].group.visible = id === this.current;
  }

  ownsWeapon(id) {
    return this.owned.has(id);
  }

  pickupWeapon(id) {
    const isNew = !this.owned.has(id);
    this.owned.add(id);
    return isNew;
  }

  addAmmo(ammoType, amount) {
    const def = Object.values(WEAPON_DEFS).find((d) => d.ammoType === ammoType);
    this.ammo[ammoType] = Math.min(def ? def.maxAmmo : 999, this.ammo[ammoType] + amount);
  }

  switchTo(id) {
    if (!this.owned.has(id) || id === this.current) return false;
    this.current = id;
    this._refreshVisibility();
    this.cooldown = Math.max(this.cooldown, 0.15); // petit délai à l'échange, évite un spam instantané
    return true;
  }

  get currentDef() {
    return WEAPON_DEFS[this.current];
  }

  get currentAmmo() {
    return this.ammo[this.currentDef.ammoType];
  }

  // Tente un tir. `secondary` = tir visé (dispersion réduite). Retourne un résumé
  // `{ fired, hits, projectile }` que FPSMode utilise pour appliquer dégâts/effets —
  // WeaponSystem ne connaît pas les ennemis/le niveau en détail, juste comment tirer.
  tryFire(headPosition, playerYaw, occluderMeshes, enemyHitboxes, secondary = false) {
    const def = this.currentDef;
    if (this.cooldown > 0 || this.ammo[def.ammoType] <= 0) return { fired: false };

    this.ammo[def.ammoType] -= 1;
    this.cooldown = def.fireDelay;
    this.recoilAmount = Math.min(1, this.recoilAmount + def.recoil * 2);
    const spread = def.spread * (secondary ? SECONDARY_SPREAD_FACTOR : 1);

    const model = this.models[this.current];
    const muzzleWorld = model.muzzle.clone();
    model.group.localToWorld(muzzleWorld);

    if (def.hitscan) {
      const hits = [];
      for (let i = 0; i < def.pellets; i++) {
        const dir = this._spreadDirection(spread);
        RAYCASTER.set(headPosition, dir);
        RAYCASTER.far = def.range;
        const targets = [...(enemyHitboxes || []), ...(occluderMeshes || [])];
        const intersections = RAYCASTER.intersectObjects(targets, false);
        if (intersections.length > 0) {
          const hit = intersections[0];
          const enemy = enemyHitboxes && enemyHitboxes.includes(hit.object) ? hit.object.userData.enemy : null;
          hits.push({ point: hit.point, enemy, distance: hit.distance });
        }
      }
      return { fired: true, hits, muzzleWorld };
    }

    // Projectile réel (arme à énergie) — mis à jour dans update(), collision testée par
    // FPSMode (même patron que les missiles du karting, voir PowerUps.js).
    const dir = this._spreadDirection(spread);
    const geo = new THREE.SphereGeometry(0.12, 8, 6);
    const projMat = new THREE.MeshBasicMaterial({ color: 0x4dd2ff });
    const mesh = new THREE.Mesh(geo, projMat);
    mesh.position.copy(muzzleWorld);
    this.scene.add(mesh);
    const light = new THREE.PointLight(0x4dd2ff, 1, 3);
    mesh.add(light);
    const projectile = { mesh, position: mesh.position, velocity: dir.multiplyScalar(def.projectileSpeed), life: def.range / def.projectileSpeed, damage: def.damage };
    this.projectiles.push(projectile);
    return { fired: true, hits: [], projectile, muzzleWorld };
  }

  _spreadDirection(spread) {
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    if (spread > 0) {
      dir.x += (Math.random() - 0.5) * spread;
      dir.y += (Math.random() - 0.5) * spread;
      dir.z += (Math.random() - 0.5) * spread;
      dir.normalize();
    }
    return dir;
  }

  // Retourne les projectiles ayant atteint un ennemi ce frame (FPSMode applique les
  // dégâts), et enlève ceux qui ont expiré / touché un mur.
  updateProjectiles(dt, occluderMeshes, enemyHitboxes) {
    const hits = [];
    for (const p of this.projectiles) {
      const prevPos = p.position.clone();
      p.position.addScaledVector(p.velocity, dt);
      p.life -= dt;
      let dead = p.life <= 0;

      if (!dead) {
        const travelled = p.position.clone().sub(prevPos);
        const dist = travelled.length();
        if (dist > 0.0001) {
          RAYCASTER.set(prevPos, travelled.normalize());
          RAYCASTER.far = dist;
          const targets = [...(enemyHitboxes || []), ...(occluderMeshes || [])];
          const inter = RAYCASTER.intersectObjects(targets, false);
          if (inter.length > 0) {
            const hit = inter[0];
            const enemy = enemyHitboxes && enemyHitboxes.includes(hit.object) ? hit.object.userData.enemy : null;
            if (enemy) hits.push({ enemy, point: hit.point, damage: p.damage });
            p.position.copy(hit.point);
            dead = true;
          }
        }
      }
      p.dead = dead;
    }
    for (const p of this.projectiles.filter((p) => p.dead)) this.scene.remove(p.mesh);
    this.projectiles = this.projectiles.filter((p) => !p.dead);
    return hits;
  }

  // Anime le modèle courant : idle bob + retour de recul + tremblement léger au mouvement.
  update(dt, moving, running) {
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);
    this.recoilAmount = Math.max(0, this.recoilAmount - dt * 5);

    this.bobTime += dt * (moving ? (running ? 12 : 8) : 2);
    const bobX = Math.sin(this.bobTime) * (moving ? 0.018 : 0.004);
    const bobY = Math.abs(Math.cos(this.bobTime)) * (moving ? 0.02 : 0.005);

    const model = this.models[this.current];
    if (!model) return;
    const recoilKick = this.recoilAmount * 0.12;
    model.group.position.set(
      this.restPosition.x + bobX,
      this.restPosition.y + bobY,
      this.restPosition.z + recoilKick
    );
    model.group.rotation.x = -this.recoilAmount * 0.25;
    if (model.flash) model.flash.intensity = this.recoilAmount * 6;
  }

  dispose() {
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    this.projectiles = [];
    for (const model of Object.values(this.models)) {
      this.camera.remove(model.group);
      model.group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
    }
  }
}
