import * as THREE from 'three';

// Bibliothèque de textures procédurales "basse résolution façon PS1" pour le niveau Égouts —
// voir CLAUDE.md, "Mode Aventure (campagne)". Même technique EXACTE que `JungleTextures.js`
// (elle-même miroir de `RetroTextures.js`/FPS `blockyTexture()`) : petit `<canvas>` dessiné à
// la main, échantillonné en `NearestFilter`, zéro fichier image (voir ASSETS.md). Vit dans
// `src/game/` comme `JungleTextures.js`/`Level.js`/`SewersLevel.js` (pas dans un dossier
// `modes/`) — même raisonnement de dépendance "core -> mode" déjà documenté.

function makeCanvas(size) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  return { canvas, ctx: canvas.getContext('2d') };
}

function toTiledTexture(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function hex(color) {
  return `#${(color & 0xffffff).toString(16).padStart(6, '0')}`;
}

function shadeColor(color, amount) {
  const r = Math.min(255, Math.max(0, ((color >> 16) & 0xff) + amount));
  const g = Math.min(255, Math.max(0, ((color >> 8) & 0xff) + amount));
  const b = Math.min(255, Math.max(0, (color & 0xff) + amount));
  return `rgb(${r},${g},${b})`;
}

function noise(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// --- Métal rouillé (tuyaux, plateformes, caisses) : base teintée par `base`, traînées de
// rouille verticales + piqûres éparses. ---
export function rustyMetalTexture(base) {
  const size = 16;
  const { canvas, ctx } = makeCanvas(size);
  ctx.fillStyle = hex(base);
  ctx.fillRect(0, 0, size, size);
  const rust = 0x8a4a2a;
  for (let x = 0; x < size; x++) {
    const streak = noise(x + 810, 0);
    if (streak > 0.7) {
      const h = Math.floor(4 + streak * 10);
      for (let y = 0; y < h; y++) {
        ctx.fillStyle = shadeColor(rust, (noise(x, y + 810) - 0.5) * 30);
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = noise(x + 900, y + 900);
      if (n > 0.88) {
        ctx.fillStyle = shadeColor(base, -45);
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  return toTiledTexture(canvas);
}

// --- Boue/eau toxique (sol des zones dangereuses, voir SewersLevel.js hazards) : base sombre
// grisâtre + veines/taches vert fluo, pas teintée par l'appelant (couleur "toxique" fixe,
// signal de danger cohérent partout où elle apparaît). ---
export function toxicSludgeTexture() {
  const size = 16;
  const { canvas, ctx } = makeCanvas(size);
  ctx.fillStyle = '#241f1a';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = noise(x * 0.4 + 1000, y * 0.4 + 1000);
      if (n > 0.55) {
        const glow = Math.min(255, Math.round((n - 0.55) * 400));
        ctx.fillStyle = `rgb(${20 + glow * 0.2},${120 + glow},${20 + glow * 0.3})`;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  return toTiledTexture(canvas);
}

// --- Grille métallique (passerelles/bouches d'aération) : trame croisée sombre sur base
// teintée par `base`. ---
export function gratePatternTexture(base) {
  const size = 16;
  const { canvas, ctx } = makeCanvas(size);
  ctx.fillStyle = hex(base);
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = shadeColor(base, -60);
  for (let i = 0; i < size; i += 4) {
    ctx.fillRect(0, i, size, 1);
    ctx.fillRect(i, 0, 1, size);
  }
  return toTiledTexture(canvas);
}
