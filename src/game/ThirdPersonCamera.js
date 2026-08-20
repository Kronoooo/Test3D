import * as THREE from 'three';

const RAYCASTER = new THREE.Raycaster();

// Caméra troisième personne générique, réutilisée par tous les modes de jeu (aventure,
// karting...) : chaque mode instancie la sienne avec ses propres réglages (distance,
// hauteur, vitesse de suivi) mais partage la même caméra Three.js physique. Suit une
// position + un yaw cible, orbite avec la souris, et évite de traverser le décor via un
// raycast simple.
export class ThirdPersonCamera {
  constructor(camera, domElement, options = {}) {
    this.camera = camera;
    this.domElement = domElement;
    // Si `initialYaw` (le yaw de spawn de la cible) est fourni, on s'aligne correctement
    // dès la construction plutôt que d'attendre le premier update() : sans ça, le tout
    // premier appel à Player.update() (qui a lieu AVANT le premier ThirdPersonCamera.update()
    // dans la boucle de jeu) lirait un yaw caméra encore par défaut et non aligné, ce qui
    // biaisait durablement le cap final de chaque direction une fois `freezeYaw` verrouillé
    // dessus (voir CLAUDE.md, "Pièges connus" — bug "Z/S" partie 2).
    this.yaw = options.initialYaw !== undefined ? options.initialYaw + Math.PI : Math.PI;
    this._initialized = options.initialYaw !== undefined;
    this.pitch = options.pitch ?? 0.35;
    this.distance = options.distance ?? 7;
    this.minDistance = options.minDistance ?? 2.5;
    this.maxDistance = options.maxDistance ?? 9;
    this.followLerp = options.followLerp ?? 10;
    this.turnLerp = options.turnLerp ?? 1.2;
    this.targetOffset = options.targetOffset ?? new THREE.Vector3(0, 1.3, 0);

    this._dragging = false;
    this._lastX = 0;
    this._lastY = 0;

    // Handlers liés en tant que propriétés (et non en inline) pour pouvoir les retirer
    // dans dispose() : une nouvelle instance est créée à chaque (re)lancement de mode,
    // sans dispose() les listeners `window` s'accumuleraient à chaque partie.
    this._onMouseDown = (e) => {
      if (e.button === 2 || e.button === 1) {
        this._dragging = true;
        this._lastX = e.clientX;
        this._lastY = e.clientY;
      }
    };
    this._onMouseUp = () => (this._dragging = false);
    this._onMouseMove = (e) => {
      if (!this._dragging) return;
      const dx = e.clientX - this._lastX;
      const dy = e.clientY - this._lastY;
      this._lastX = e.clientX;
      this._lastY = e.clientY;
      this.yaw -= dx * 0.005;
      this.pitch = clamp(this.pitch - dy * 0.005, -0.3, 1.1);
    };
    this._onContextMenu = (e) => e.preventDefault();
    this._onWheel = (e) => {
      this.distance = clamp(this.distance + e.deltaY * 0.01, this.minDistance, this.maxDistance);
    };

    domElement.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('mousemove', this._onMouseMove);
    domElement.addEventListener('contextmenu', this._onContextMenu);
    domElement.addEventListener('wheel', this._onWheel, { passive: true });
  }

  dispose() {
    this.domElement.removeEventListener('mousedown', this._onMouseDown);
    window.removeEventListener('mouseup', this._onMouseUp);
    window.removeEventListener('mousemove', this._onMouseMove);
    this.domElement.removeEventListener('contextmenu', this._onContextMenu);
    this.domElement.removeEventListener('wheel', this._onWheel);
  }

  // --- Orbite tactile (voir CLAUDE.md, "Support mobile / tactile") : CameraTouchArea
  // (src/ui/mobile/) appelle ces trois méthodes plutôt que de simuler des événements
  // souris — un doigt n'émet pas de vrais `mousemove` continus. `beginTouchOrbit`/
  // `endTouchOrbit` réutilisent le même drapeau `_dragging` que le clic droit souris (déjà
  // ce qui coupe l'auto-suivi de `update()` pendant une orbite manuelle) ; `applyTouchOrbit`
  // reprend EXACTEMENT la formule de `_onMouseMove` ci-dessus, pas une formule dupliquée à
  // valider séparément.
  beginTouchOrbit() {
    this._dragging = true;
  }

  endTouchOrbit() {
    this._dragging = false;
  }

  applyTouchOrbit(dx, dy) {
    this.yaw -= dx * 0.005;
    this.pitch = clamp(this.pitch - dy * 0.005, -0.3, 1.1);
  }

  update(dt, playerPosition, playerYaw, sceneObjects, { freezeYaw = false } = {}) {
    // Alignement immédiat (sans lerp) au tout premier appel : sans ça, le yaw "Math.PI"
    // codé en dur dans le constructeur peut coïncider par hasard avec `playerYaw + PI`
    // pour un yaw de spawn particulier (ex. Math.PI, utilisé par Player.js), ce qui crée
    // un point de départ dégénéré où caméra et joueur sont alignés au lieu d'être
    // opposés.
    if (!this._initialized) {
      this.yaw = playerYaw + Math.PI;
      this._initialized = true;
    }

    // `freezeYaw` (passé par l'appelant tant que le joueur a un input de déplacement actif)
    // casse une résonance structurelle : le yaw cible du joueur dépend du yaw de la
    // caméra (contrôles relatifs à la caméra), et le yaw de la caméra suit le yaw du
    // joueur (caméra qui reste derrière le perso) — c'est une boucle. Pour un
    // déplacement proche de 180° (reculer), cette boucle n'a PAS de point fixe stable :
    // elle converge vers une rotation perpétuelle du perso ET de la caméra (vérifié par
    // simulation : le personnage tourne indéfiniment à vitesse constante au lieu de
    // simplement reculer). En gelant le yaw de la caméra tant qu'une touche de
    // déplacement est maintenue, le yaw cible du joueur devient constant pour la durée
    // de l'appui (donc converge proprement), et la caméra ne recommence à suivre que
    // lorsque le joueur est immobile (où il n'y a plus rien à chasser en boucle). Voir
    // CLAUDE.md, "Pièges connus".

    // Suivi automatique doux de l'orientation du joueur si l'utilisateur ne pilote pas la
    // souris et n'a pas de déplacement actif en cours (voir `freezeYaw` ci-dessus).
    if (!this._dragging && !freezeYaw) {
      // légère tendance à revenir derrière le perso pour rester lisible
      this.yaw = lerpAngle(this.yaw, playerYaw + Math.PI, dt * this.turnLerp);
    }

    const target = playerPosition.clone().add(this.targetOffset);

    let dist = this.distance;
    const dir = new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch)
    );

    // Evite de traverser le décor : raycast du point cible vers la caméra désirée
    if (sceneObjects) {
      RAYCASTER.set(target, dir);
      RAYCASTER.far = dist;
      const hits = RAYCASTER.intersectObjects(sceneObjects, false);
      if (hits.length > 0) {
        dist = Math.max(this.minDistance, hits[0].distance - 0.3);
      }
    }

    const desired = target.clone().add(dir.clone().multiplyScalar(dist));
    this.camera.position.lerp(desired, Math.min(1, dt * this.followLerp));
    this.camera.lookAt(target);
  }

  get effectiveYaw() {
    return this.yaw;
  }
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}
