// Système de collision "maison" basé sur des boîtes alignées aux axes (AABB).
// Suffisant pour un prototype de platformer: on résout la verticale (sol/plafond)
// puis l'horizontale (murs) séparément, chaque frame.

export class Box {
  constructor(x, y, z, w, h, d) {
    this.x = x; // centre X
    this.y = y; // bas de la boîte (Y du sol de la plateforme)
    this.z = z; // centre Z
    this.w = w; // largeur (X)
    this.h = h; // hauteur (Y)
    this.d = d; // profondeur (Z)
  }

  get minX() { return this.x - this.w / 2; }
  get maxX() { return this.x + this.w / 2; }
  get minY() { return this.y; }
  get maxY() { return this.y + this.h; }
  get minZ() { return this.z - this.d / 2; }
  get maxZ() { return this.z + this.d / 2; }

  containsXZ(x, z, margin = 0) {
    return (
      x >= this.minX - margin &&
      x <= this.maxX + margin &&
      z >= this.minZ - margin &&
      z <= this.maxZ + margin
    );
  }
}

// Retourne la hauteur de sol la plus haute sous (x,z) parmi les plateformes,
// en ne considérant que celles dont le sommet est <= maxY + tolérance (pour ne pas
// "atterrir" sur une plateforme au-dessus de la tête).
export function findGroundY(platforms, x, z, currentY, tolerance = 0.35) {
  let best = -Infinity;
  for (const p of platforms) {
    if (!p.solid) continue;
    if (!p.box.containsXZ(x, z)) continue;
    const top = p.box.maxY;
    if (top <= currentY + tolerance && top > best) {
      best = top;
    }
  }
  return best === -Infinity ? null : best;
}

// Vérifie si une position XZ est bloquée par un mur (plateforme dont le sommet
// est significativement au-dessus de la hauteur du joueur).
export function isWallBlocked(platforms, x, z, feetY, headroom = 1.5) {
  for (const p of platforms) {
    if (!p.solid || !p.wall) continue;
    if (!p.box.containsXZ(x, z, 0.35)) continue;
    const top = p.box.maxY;
    const bottom = p.box.minY;
    if (top > feetY + 0.1 && bottom < feetY + headroom) {
      return true;
    }
  }
  return false;
}

export function circleOverlap(ax, az, ar, bx, bz, br) {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz <= (ar + br) * (ar + br);
}
