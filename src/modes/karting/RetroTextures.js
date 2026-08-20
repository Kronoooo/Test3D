import * as THREE from 'three';

// Bibliothèque de textures procédurales "basse résolution façon PS1" pour le karting — voir
// CLAUDE.md, "Conventions de code" : même technique que `blockyTexture()`/`warningSignTexture()`
// du mode FPS (`src/modes/fps/FPSLevel.js`), la seule exception à la règle "aplats de couleur
// unie, jamais de texture" jusqu'ici. Cette exception est désormais partagée par le FPS ET le
// karting (toujours pas l'aventure ni le super-héros). Chaque générateur dessine un tout petit
// canvas à la main puis l'échantillonne en `NearestFilter` (aucun fichier image, voir ASSETS.md)
// — le mode d'emploi PS1 recherché (texture basse résolution, pixellisée, tuilée) vient
// directement de cette technique, pas d'un post-traitement.
//
// Convention commune : les textures DESTINÉES À ÊTRE TUILÉES (piste, terre, herbe, façade,
// tôle, roche, écorce) sont en `RepeatWrapping` mais SANS `repeat` préréglé — c'est l'appelant
// qui connaît l'échelle réelle de la surface et règle `texture.repeat`/les UV en conséquence
// (voir Circuit.js/CircuitStructures.js/CircuitDecor.js). La pastille numérotée des karts n'est
// pas tuilée (un seul exemplaire par kart).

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

// Bruit déterministe bon marché (pas un vrai PRNG — juste assez de variation visuelle pour
// casser un aplat uni, régénéré à l'identique à chaque appel).
function noise(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// --- Piste : grain d'asphalte + légères traces d'usure ---
// Base VOLONTAIREMENT claire/neutre (pas grise foncée) : cette texture est multipliée par
// `material.color` (= `theme.trackColor` de chaque circuit, voir Circuit.js) pour obtenir la
// teinte finale — une base déjà sombre assombrirait le résultat à l'excès (deux sombres qui se
// multiplient), surtout sur le circuit nocturne dont `trackColor` est déjà proche du noir.
export function asphaltTexture() {
  const size = 32;
  const { canvas, ctx } = makeCanvas(size);
  ctx.fillStyle = '#d4d4da';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = noise(x, y);
      if (n > 0.82) {
        ctx.fillStyle = n > 0.93 ? '#eeeef2' : '#a8a8b2';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  return toTiledTexture(canvas);
}

// --- Bande de transition piste -> herbe (terre/gravier) ---
export function dirtTexture() {
  const size = 16;
  const { canvas, ctx } = makeCanvas(size);
  ctx.fillStyle = '#6b4f34';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = noise(x + 90, y + 90);
      if (n > 0.6) {
        ctx.fillStyle = n > 0.85 ? '#8a6a45' : '#4f3820';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  return toTiledTexture(canvas);
}

// --- Sol tacheté (au lieu d'un aplat uni) — base claire/neutre, teintée via `material.color`
// (= `theme.ground`, voir Circuit.js), même raison que `asphaltTexture()` ci-dessus.
export function grassTexture() {
  const size = 16;
  const { canvas, ctx } = makeCanvas(size);
  ctx.fillStyle = '#e8e8e8';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = noise(x + 5, y + 5);
      if (n > 0.55) {
        ctx.fillStyle = n > 0.8 ? '#ffffff' : '#c2c2c2';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  return toTiledTexture(canvas);
}

// --- Façade d'immeuble : trame de panneaux/briques NEUTRE (proche du blanc), destinée à être
// teintée via `material.color` (voir CircuitStructures.buildBuilding) plutôt que redessinée par
// couleur de bâtiment — une seule texture partagée par tous les immeubles d'un circuit.
export function facadeTexture() {
  const size = 32;
  const { canvas, ctx } = makeCanvas(size);
  ctx.fillStyle = '#f2f2f2';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#c9c9c9';
  for (let y = 0; y < size; y += 8) ctx.fillRect(0, y, size, 1);
  for (let y = 0; y < size; y += 8) {
    const offset = (y / 8) % 2 === 0 ? 0 : 8;
    for (let x = offset; x < size; x += 16) ctx.fillRect(x, y, 1, 8);
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (noise(x + 40, y + 40) > 0.9) {
        ctx.fillStyle = 'rgba(0,0,0,0.15)';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  return toTiledTexture(canvas);
}

// --- Barrière : tôle ondulée (bandes claires/sombres horizontales), compatible avec la
// coloration par instance déjà en place (`instanceColor` multiplie la texture, voir Circuit.js).
export function metalPanelTexture() {
  const size = 16;
  const { canvas, ctx } = makeCanvas(size);
  for (let y = 0; y < size; y++) {
    const shade = 0.7 + 0.3 * Math.sin((y / size) * Math.PI * 6);
    const v = Math.round(shade * 255);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, size, 1);
  }
  const tex = toTiledTexture(canvas);
  tex.repeat.set(3, 1); // quelques ondulations le long d'un segment de barrière
  return tex;
}

// --- Roche mouchetée (rochers/falaises), teintée par `base` (couleur hex) ---
export function rockTexture(base) {
  const size = 16;
  const { canvas, ctx } = makeCanvas(size);
  ctx.fillStyle = hex(base);
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = noise(x + 200, y + 200);
      if (n > 0.65) {
        ctx.fillStyle = shadeColor(base, n > 0.85 ? 40 : -30);
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  return toTiledTexture(canvas);
}

// --- Écorce (troncs), rainures verticales, teintée par `base` ---
export function barkTexture(base) {
  const size = 16;
  const { canvas, ctx } = makeCanvas(size);
  ctx.fillStyle = hex(base);
  ctx.fillRect(0, 0, size, size);
  for (let x = 0; x < size; x++) {
    const n = noise(x + 300, 0);
    if (n > 0.5) {
      ctx.fillStyle = shadeColor(base, n > 0.75 ? -35 : 20);
      ctx.fillRect(x, 0, 1, size);
    }
  }
  return toTiledTexture(canvas);
}

// --- Pastille numérotée pour les karts (PLAYER=1, rivaux 2-8, voir Racers.js) : montée à
// l'arrière du kart (voir Kart.js), pas tuilée, un exemplaire par kart.
export function numberDecalTexture(number, bgColor = 0xffffff, fgColor = 0x1a1a1a) {
  const size = 32;
  const { canvas, ctx } = makeCanvas(size);
  ctx.fillStyle = hex(bgColor);
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = hex(fgColor);
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = hex(fgColor);
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(number), size / 2, size / 2 + 1);
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  return tex;
}
