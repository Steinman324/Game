import { Config } from '../engine/config.js';

const S = Config.TEX_SIZE;

function hash(x, y) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

// Tileable value noise; `cells` = lattice cells across the texture.
function noise(x, y, cells) {
  const fx = x / S * cells, fy = y / S * cells;
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const tx = fx - x0, ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const v = (i, j) => hash((i + cells) % cells + cells * 97, (j + cells) % cells);
  const a = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * sx;
  const b = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * sx;
  return a + (b - a) * sy;
}

const grain = (x, y) =>
  (noise(x, y, 8) - 0.5) * 26 + (noise(x, y, 32) - 0.5) * 18 + (hash(x, y) - 0.5) * 8;

// fn(x, y) returns [r, g, b, a?]
function make(fn) {
  const img = new ImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const [r, g, b, a = 255] = fn(x, y);
      img.data.set([r, g, b, a], (y * S + x) * 4);
    }
  }
  return img;
}

const shade = (r, g, b, n) => [r + n, g + n, b + n];

// Bevelled panel: light top/left edge, dark bottom/right edge, dark seam.
function bevel(u, v, w, h) {
  if (u < 2 || v < 2) return -38;
  if (u < 5 || v < 5) return 22;
  if (u > w - 4 || v > h - 4) return -18;
  return 0;
}

function concrete(x, y) {
  const row = Math.floor(y / 32);
  const u = (x + (row % 2) * 32) % 64, v = y % 32;
  const id = hash(Math.floor((x + (row % 2) * 32) / 64) % 2, row);
  const stain = Math.max(0, noise(x, y * 0.25, 16) - 0.55) * 60 * (y / S);
  return shade(92, 101, 112, grain(x, y) + bevel(u, v, 64, 32) + id * 16 - 8 - stain);
}

function tealPanel(x, y) {
  const u = x % 64, v = y;
  if (v >= 58 && v < 68) return v >= 61 && v < 65 ? [70, 215, 200] : [14, 48, 50];
  const rivet = (u - 10) ** 2 + ((v % 64) - 10) ** 2 < 8 || (u - 54) ** 2 + ((v % 64) - 54) ** 2 < 8;
  return shade(34, 86, 90, grain(x, y) * 0.6 + bevel(u, v % 64, 64, 64) + (rivet ? 40 : 0));
}

function bioVein(x, y) {
  const n = noise(x, y, 4) * 0.65 + noise(x, y, 8) * 0.35;
  const vein = Math.max(0, 1 - Math.abs(n - 0.5) * 22);
  const g = grain(x, y) * 0.5;
  return [22 + g + vein * 50, 32 + g + vein * 205, 38 + g + vein * 190];
}

function symbolPanel(x, y) {
  const u = x % 32, v = y % 32;
  const kind = Math.floor(hash(Math.floor(x / 32) + 3, Math.floor(y / 32) + 11) * 4);
  const d = Math.hypot(u - 16, v - 16);
  const inBox = u > 7 && u < 25 && v > 7 && v < 25;
  const mark = inBox && [
    Math.abs(d - 7) < 1.3 || d < 2,
    Math.abs(u - 16) < 1.3 || Math.abs(v - 12) < 1.3,
    Math.abs(u - v) < 1.5 || (v > 21 && u > 10),
    Math.abs(Math.abs(u - 16) + Math.abs(v - 16) - 8) < 1.4,
  ][kind];
  if (mark) return [120, 225, 214];
  return shade(30, 36, 50, grain(x, y) * 0.5 + bevel(u, v, 32, 32) * 0.5);
}

function door(x, y) {
  if (x < 8 || x >= S - 8 || y < 6) return shade(52, 60, 68, grain(x, y));
  if (Math.abs(x - S / 2) < 2) return [8, 14, 18];
  if (y > 56 && y < 72) return ((x + y) % 16 < 8) ? [66, 190, 176] : [12, 40, 42];
  return shade(44, 72, 80, grain(x, y) * 0.5 + bevel(x % 64, y % 42, 64, 42) * 0.6);
}

function floor(x, y) {
  const u = x % 64, v = y % 64;
  const grate = u > 12 && u < 52 && v > 12 && v < 52 && hash(x >> 6, y >> 6) > 0.6 && v % 8 < 3;
  return shade(52, 60, 68, grain(x, y) + bevel(u, v, 64, 64) * 0.8 - (grate ? 34 : 0));
}

function ceiling(x, y) {
  return shade(38, 44, 54, grain(x, y) * 0.6 + bevel(x % 64, y % 64, 64, 64) * 0.6);
}

// ── sprites (coordinates are -1..1 around the centre) ──────────────────────────

const glow = (d, r) => Math.max(0, 1 - d / r);

function sprite(fn) {
  return make((x, y) => fn((x - S / 2) / (S / 2), (y - S / 2) / (S / 2), x, y));
}

const wanderer = sprite((u, v, x, y) => {
  const d = Math.hypot(u, v);
  const core = glow(d, 0.34) ** 0.5;
  const halo = glow(d, 0.95) ** 2;
  const swirl = noise(x, y, 12);
  return [60 + core * 190, 190 + core * 65, 190 + core * 60,
          255 * Math.min(1, core * 1.6 + halo * (0.6 + swirl))];
});

const observer = sprite((u, v) => {
  const head = Math.hypot(u / 0.17, (v + 0.55) / 0.2);
  const half = 0.1 + Math.max(0, v + 0.3) * 0.2;
  const body = v > -0.38 && v < 0.95 ? Math.abs(u) / half : 9;
  const shape = Math.min(head, body);
  const eye = Math.min(Math.hypot(u - 0.07, v + 0.57), Math.hypot(u + 0.07, v + 0.57));
  if (eye < 0.035) return [235, 255, 250, 255];
  if (shape < 0.82) return [6, 12, 18, 255];
  if (shape < 1) return [90, 210, 205, 255];
  return [60, 180, 180, 150 * glow(shape - 1, 0.9) ** 2];
});

const echo = sprite((u, v, x, y) => {
  const d = Math.min(Math.hypot(u / 0.2, (v + 0.45) / 0.22), Math.hypot(u / 0.34, (v - 0.22) / 0.52));
  const scan = y % 6 < 3 ? 1 : 0.45;
  return [150, 225, 225, 220 * glow(d, 1.25) ** 0.7 * scan * (0.6 + noise(x, y, 16) * 0.6)];
});

const resonator = sprite((u, v) => {
  const d = Math.hypot(u, v), ang = Math.atan2(v, u);
  const ring = Math.max(glow(Math.abs(d - 0.62), 0.09), glow(Math.abs(d - 0.34), 0.06));
  const spoke = d < 0.85 && d > 0.2 ? glow(Math.abs(Math.sin(ang * 3)), 0.12) * 0.7 : 0;
  const core = glow(d, 0.16) ** 0.5;
  const halo = glow(d, 1) ** 2 * 0.45;
  return [80 + core * 170, 220 + core * 35, 215 + core * 40, 255 * Math.min(1, ring + spoke + core + halo)];
});

function shutter(x, y) {
  const slat = y % 16;
  const eye = Math.abs(Math.hypot((x - S / 2) / 2, y - S / 2) - 9) < 1.6 || Math.hypot(x - S / 2, y - S / 2) < 4;
  if (eye) return [150, 240, 228];
  return shade(66, 70, 82, grain(x, y) + (slat < 2 ? -34 : slat < 5 ? 22 : 0));
}

const paper = sprite((u, v) => {
  if (Math.abs(u) > 0.3 || v < 0.25 || v > 0.95) return [120, 230, 215, 90 * glow(Math.hypot(u, v - 0.6), 0.75)];
  const line = Math.abs(u) < 0.22 && Math.floor((v + 1) * 16) % 3 === 0;
  return line ? [60, 90, 96, 255] : [205, 232, 228, 255];
});

const lift = sprite((u, v) => {
  const frame = Math.abs(u) > 0.42 && Math.abs(u) < 0.52;
  const arrow = Math.abs(v - 0.05 - (0.22 - Math.abs(u))) < 0.07 && Math.abs(u) < 0.26;
  if (frame || arrow) return [110, 240, 220, 255];
  return [80, 200, 190, Math.abs(u) < 0.42 ? 45 : 0];
});

export function loadTextures() {
  return {
    walls: [null, make(concrete), make(tealPanel), make(bioVein), make(symbolPanel), make(shutter)],
    document: paper, lift,
    door: make(door),
    floor: make(floor),
    ceiling: make(ceiling),
    wanderer, observer, echo, resonator,
  };
}
