import * as THREE from 'three';

// Bibliothèque de textures procédurales "basse résolution façon PS1" pour le mode Aventure
// (jungle) — voir CLAUDE.md, "Conventions de code". Même technique EXACTE que
// `src/modes/fps/FPSLevel.js` (blockyTexture...) et `src/modes/karting/RetroTextures.js` : un
// tout petit `<canvas>` dessiné à la main puis échantillonné en `NearestFilter` (aucun fichier
// image, voir ASSETS.md — toujours 100% généré par code). C'est la 3e exception documentée à la
// règle "aplats de couleur unie" du reste du projet — voir CLAUDE.md pour la justification :
// l'Aventure devait rester en aplats jusqu'ici, ce chantier l'aligne délibérément sur le niveau
// d'ambition visuelle déjà atteint par le Karting via ce même procédé.
//
// Vit dans `src/game/` (comme `Vegetation.js`/`Level.js`, pas dans un dossier `modes/`) : ces
// textures sont utilisées par le niveau ET la végétation de l'Aventure, tous deux déjà dans
// `src/game/` — importer depuis `src/modes/karting/RetroTextures.js` aurait inversé la
// dépendance "core -> mode" établie dans le reste du projet (voir CLAUDE.md, "Architecture
// multi-mode").
//
// Même convention que RetroTextures.js : base souvent claire/neutre, teintée via
// `material.color` par l'appelant plutôt que la couleur finale déjà cuite dedans — sauf ici où
// `base` est passé en paramètre (comme `rockTexture(base)`/`barkTexture(base)` de
// RetroTextures.js) car ces textures habillent des éléments dont la couleur varie déjà
// individuellement (troncs, pierres de ruine) plutôt qu'une seule surface partagée.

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

// Bruit déterministe bon marché (même formule que RetroTextures.js — pas un vrai PRNG, juste
// assez de variation pour casser un aplat uni, régénéré à l'identique à chaque appel).
function noise(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// --- Écorce (troncs de palmiers/arbres jungle), rainures verticales, teintée par `base` ---
export function barkTexture(base) {
  const size = 16;
  const { canvas, ctx } = makeCanvas(size);
  ctx.fillStyle = hex(base);
  ctx.fillRect(0, 0, size, size);
  for (let x = 0; x < size; x++) {
    const n = noise(x + 400, 0);
    if (n > 0.5) {
      ctx.fillStyle = shadeColor(base, n > 0.75 ? -32 : 18);
      ctx.fillRect(x, 0, 1, size);
    }
  }
  return toTiledTexture(canvas);
}

// --- Pierre moussue (plateformes de ruine, colonnes, totems de checkpoint) : grain de pierre
// + patches de mousse (bruit à plus grande échelle pour des taches, pas des pixels isolés). ---
export function mossyStoneTexture(base, mossColor = 0x4a7c3f) {
  const size = 16;
  const { canvas, ctx } = makeCanvas(size);
  ctx.fillStyle = hex(base);
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const grain = noise(x + 500, y + 500);
      if (grain > 0.65) {
        ctx.fillStyle = shadeColor(base, grain > 0.85 ? 35 : -28);
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const moss = noise(x * 0.35 + 600, y * 0.35 + 600);
      if (moss > 0.58) {
        ctx.fillStyle = shadeColor(mossColor, (moss - 0.58) * 90 - 15);
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  return toTiledTexture(canvas);
}

// --- Planches (pont de rondins/bois) : rainures horizontales (joints de planches) + grain,
// teintée par `base`. ---
export function plankTexture(base) {
  const size = 16;
  const { canvas, ctx } = makeCanvas(size);
  ctx.fillStyle = hex(base);
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 4) {
    ctx.fillStyle = shadeColor(base, -40);
    ctx.fillRect(0, y, size, 1);
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = noise(x + 700, y + 700);
      if (n > 0.75) {
        ctx.fillStyle = shadeColor(base, n > 0.9 ? 22 : -18);
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  return toTiledTexture(canvas);
}
