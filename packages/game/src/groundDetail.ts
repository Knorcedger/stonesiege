// Presentation-only ground dressing: the broad colour variation, water depth and
// sparse natural detail that stop a battlefield reading as one repeated tile,
// plus the soft contact shadows that seat units and buildings on it.
//
// Everything here is a pure function of the map (no Math.random, no clock), so a
// given map always looks the same. The sim, minimap and pathing never see it.

import { Graphics, Matrix, Sprite, Texture } from 'pixi.js';
import type { GameMap } from '@bf/sim/types';
import { HALF_H, HALF_W } from './camera';

/** Well-mixed per-tile hash: every bit of x, y and salt reaches the low bits. */
export function tileHash(x: number, y: number, salt: number): number {
  let h = (Math.imul(x + 1, 73856093) ^ Math.imul(y + 1, 19349663) ^ Math.imul(salt + 1, 83492791)) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0x27d4eb2d) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}

/**
 * Surface variant for a tile. The raw coordinate product must not be reduced
 * directly: with four variants only its low two bits survive, and those repeat
 * every four tiles, which printed the same flower on a visible lattice.
 */
export function surfaceVariant(x: number, y: number, variants: number): number {
  return variants > 0 ? tileHash(x, y, 101) % variants : 0;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Smooth value noise in 0..1 with features roughly `cell` tiles across. */
export function groundNoise(x: number, y: number, cell: number, salt: number): number {
  const gx = Math.floor(x / cell);
  const gy = Math.floor(y / cell);
  const fx = smooth(x / cell - gx);
  const fy = smooth(y / cell - gy);
  const at = (ix: number, iy: number): number => (tileHash(ix, iy, salt) & 0xffff) / 0xffff;
  const top = at(gx, gy) + (at(gx + 1, gy) - at(gx, gy)) * fx;
  const low = at(gx, gy + 1) + (at(gx + 1, gy + 1) - at(gx, gy + 1)) * fx;
  return top + (low - top) * fy;
}

/** Ordinary grounds whose shared borders may wander: all walk and build alike. */
const SOFT_GROUND = new Set(['grass', 'dirt', 'sand', 'snow', 'farmland']);
/** Borders this close to water or a cliff stay put, so banks and beaches keep their shape. */
const FIRM_REACH = 2;

/**
 * The map as it is DRAWN: borders between ordinary grounds wander by a few tiles where
 * the author or generator ruled them straight. Each tile borrows the ground found a small,
 * smoothly varying step away. Water, cliffs and roads keep their exact
 * tiles, and the sim map is never touched.
 */
export function wornGround(map: GameMap): GameMap {
  const { width, height, terrainIds } = map;
  const kinds = terrainIds.map((id) => (SOFT_GROUND.has(id) ? 1 : id === 'road' ? 0 : -1));
  if (kinds.filter((kind) => kind === 1).length < 2) return map;
  const terrain = map.terrain.slice();
  const nearFirm = (x: number, y: number): boolean => {
    for (let ny = Math.max(0, y - FIRM_REACH); ny <= Math.min(height - 1, y + FIRM_REACH); ny++) {
      for (let nx = Math.max(0, x - FIRM_REACH); nx <= Math.min(width - 1, x + FIRM_REACH); nx++) {
        if (kinds[map.terrain[ny * width + nx]] === -1) return true;
      }
    }
    return false;
  };
  const step = (x: number, y: number, salt: number): number => Math.round(
    (groundNoise(x, y, 6, salt) - 0.5) * 7 + (groundNoise(x, y, 2, salt + 1) - 0.5) * 2.5,
  );
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const here = map.terrain[y * width + x];
      if (kinds[here] !== 1) continue;
      const sx = Math.min(width - 1, Math.max(0, x + step(x, y, 211)));
      const sy = Math.min(height - 1, Math.max(0, y + step(x, y, 223)));
      const there = map.terrain[sy * width + sx];
      if (there === here || kinds[there] !== 1 || nearFirm(x, y)) continue;
      terrain[y * width + x] = there;
    }
  }
  return { ...map, terrain };
}

const WATER = new Set(['water', 'shallows']);
/** Water is at its deepest colour this many tiles from the nearest bank. */
const DEEP_AT = 6;

/** Chebyshev-ish distance (in tiles, capped) from every water tile to land. */
export function shoreDistance(map: GameMap): Uint8Array {
  const { width, height } = map;
  const dist = new Uint8Array(width * height).fill(DEEP_AT);
  for (let i = 0; i < dist.length; i++) {
    if (map.terrainIds[map.terrain[i]] !== 'water') dist[i] = 0;
  }
  const relax = (i: number, x: number, y: number, dx: number, dy: number): void => {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) return;
    const next = dist[ny * width + nx] + 1;
    if (next < dist[i]) dist[i] = next;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      relax(i, x, y, -1, 0); relax(i, x, y, 0, -1); relax(i, x, y, -1, -1); relax(i, x, y, 1, -1);
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      relax(i, x, y, 1, 0); relax(i, x, y, 0, 1); relax(i, x, y, 1, 1); relax(i, x, y, -1, 1);
    }
  }
  return dist;
}

/** How strongly each terrain takes the meadow tint (0 = left as painted). */
const TINT_STRENGTH: Readonly<Record<string, number>> = {
  grass: 1, dirt: 0.6, sand: 0.5, snow: 0.35, road: 0.35, cliff: 0.4,
};

/**
 * Overlay colour for one point of the ground, as [r, g, b, alpha 0..255].
 * Two octaves decide between shaded and sun-bleached ground; water darkens with
 * its distance from the bank.
 */
export function groundTint(
  terrain: string, x: number, y: number, shore: number,
): readonly [number, number, number, number] {
  if (terrain === 'water') {
    const deep = Math.min(1, Math.max(0, shore - 1) / (DEEP_AT - 1));
    const swell = groundNoise(x, y, 5, 41);
    return [6, 26, 48, Math.round(18 + deep * 105 + swell * 22)];
  }
  const strength = TINT_STRENGTH[terrain] ?? 0;
  if (strength === 0) return [0, 0, 0, 0];
  const n = groundNoise(x, y, 13, 7) * 0.65 + groundNoise(x, y, 4.5, 19) * 0.35;
  const t = (n - 0.5) * 2;
  // Dead zone in the middle keeps the painted colour as the ground's base tone.
  const amount = Math.min(1, Math.max(0, Math.abs(t) - 0.06) * 1.9);
  if (terrain === 'snow') return [70, 98, 138, Math.round(amount * 70 * strength)];
  return t < 0
    ? [20, 48, 16, Math.round(amount * 104 * strength)]
    : [206, 178, 78, Math.round(amount * 72 * strength)];
}

/** Tint samples per tile edge. Linear filtering does the rest. */
const TINT_RES = 2;

/** One map-wide tint sprite, laid on the iso plane exactly like the fog. */
export function createGroundTint(map: GameMap): Sprite | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = map.width * TINT_RES;
  canvas.height = map.height * TINT_RES;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const image = ctx.createImageData(canvas.width, canvas.height);
  const shore = shoreDistance(map);
  for (let py = 0; py < canvas.height; py++) {
    for (let px = 0; px < canvas.width; px++) {
      const x = (px + 0.5) / TINT_RES;
      const y = (py + 0.5) / TINT_RES;
      const tile = Math.floor(y) * map.width + Math.floor(x);
      const [r, g, b, a] = groundTint(map.terrainIds[map.terrain[tile]] ?? '', x, y, shore[tile]);
      const o = (py * canvas.width + px) * 4;
      image.data[o] = r; image.data[o + 1] = g; image.data[o + 2] = b; image.data[o + 3] = a;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = Texture.from(canvas);
  texture.source.scaleMode = 'linear';
  const sprite = new Sprite(texture);
  sprite.setFromMatrix(new Matrix(
    HALF_W / TINT_RES, HALF_H / TINT_RES, -HALF_W / TINT_RES, HALF_H / TINT_RES, 0, 0,
  ));
  return sprite;
}

export type GroundDetail = 'tuft' | 'flowers' | 'pebbles';

/**
 * The detail growing on a tile, if any. Detail clusters where the meadow noise is
 * high instead of being sprinkled evenly, and stays off any tile that touches a
 * road, water, cliff or field, so it never suggests an obstacle or hides an edge.
 */
export function detailAt(map: GameMap, x: number, y: number): GroundDetail | null {
  const id = (tx: number, ty: number): string => (
    tx < 0 || ty < 0 || tx >= map.width || ty >= map.height
      ? '' : map.terrainIds[map.terrain[ty * map.width + tx]] ?? ''
  );
  const here = id(x, y);
  if (here !== 'grass' && here !== 'dirt' && here !== 'sand') return null;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const near = id(x + dx, y + dy);
      if (near === 'road' || near === 'cliff' || near === 'farmland' || WATER.has(near)) return null;
    }
  }
  const roll = tileHash(x, y, 211) % 1000;
  if (here !== 'grass') return roll < 90 ? 'pebbles' : null;
  const lush = groundNoise(x, y, 7, 61);
  if (roll < lush * lush * 420) return 'tuft';
  if (roll > 1000 - (lush > 0.6 ? 45 : 12)) return 'flowers';
  return roll >= 500 && roll < 512 ? 'pebbles' : null;
}

const TUFT_GREENS = [0x3f6a24, 0x4f7d2c, 0x6c9a3a, 0x86ad4a];
const PETALS = [0xf1ead2, 0xe9cf62, 0xc9a5d8];

/** Paint one tile's detail around its centre (`cx`,`cy`), inside its own diamond. */
export function paintDetail(
  g: Graphics, kind: GroundDetail, x: number, y: number, cx: number, cy: number,
): void {
  const pick = (salt: number, span: number): number => tileHash(x, y, salt) % span;
  const ox = cx + pick(1, 21) - 10;
  const oy = cy + pick(2, 9) - 4;
  if (kind === 'tuft') {
    const blades = 5 + pick(3, 4);
    g.ellipse(ox, oy + 0.5, 5, 1.8).fill({ color: 0x1d3312, alpha: 0.28 });
    for (let i = 0; i < blades; i++) {
      const lean = (tileHash(x, y, 20 + i) % 9) - 4;
      const tall = 3 + (tileHash(x, y, 40 + i) % 4);
      const bx = ox - 3.5 + (7 * i) / (blades - 1);
      g.moveTo(bx, oy).quadraticCurveTo(bx + lean * 0.2, oy - tall * 0.7, bx + lean * 0.6, oy - tall)
        .stroke({ width: 0.9, color: TUFT_GREENS[tileHash(x, y, 60 + i) % TUFT_GREENS.length], alpha: 0.9 });
    }
    return;
  }
  if (kind === 'flowers') {
    const petal = PETALS[pick(4, PETALS.length)];
    for (let i = 0; i < 4 + pick(5, 3); i++) {
      const fx = ox + (tileHash(x, y, 80 + i) % 15) - 7;
      const fy = oy + (tileHash(x, y, 100 + i) % 7) - 3;
      g.circle(fx, fy + 0.8, 0.9).fill({ color: 0x2f4f1c, alpha: 0.6 });
      g.circle(fx, fy, 0.8).fill({ color: petal, alpha: 0.95 });
    }
    return;
  }
  for (let i = 0; i < 2 + pick(6, 3); i++) {
    const sx = ox + (tileHash(x, y, 120 + i) % 15) - 7;
    const sy = oy + (tileHash(x, y, 140 + i) % 7) - 3;
    const r = 1 + (tileHash(x, y, 160 + i) % 10) / 9;
    g.ellipse(sx + 0.7, sy + 0.6, r * 1.2, r * 0.75).fill({ color: 0x15180f, alpha: 0.35 });
    g.ellipse(sx, sy, r * 1.1, r * 0.75).fill(0x8b8677);
    g.ellipse(sx - 0.3, sy - 0.3, r * 0.55, r * 0.35).fill(0xb0aa98);
  }
}

// ------------------------------------------------------------------- shadows

/** Horizontal reach and vertical squash of a cast shadow; light comes from the left. */
export const SHADOW_REACH = 0.62;
export const SHADOW_SQUASH = 0.34;
export const CAST_SHADOW_ALPHA = 0.3;
export const CONTACT_SHADOW_ALPHA = 0.42;

/**
 * Skew and y-scale that lay an upright sprite down to the right of its feet.
 * A point `h` above the anchor lands `h * SHADOW_REACH` right and
 * `h * SHADOW_SQUASH` up.
 */
export function castShadowTransform(scaleY: number): { skewX: number; scaleY: number } {
  return {
    skewX: Math.atan2(-SHADOW_REACH, SHADOW_SQUASH),
    scaleY: Math.hypot(SHADOW_REACH, SHADOW_SQUASH) * scaleY,
  };
}

export const SHADOW_TEXTURE_SIZE = 64;
let roundShadow: Texture | null = null;
let plotShadow: Texture | null = null;
let softDot: Texture | null = null;

function shadowTexture(coverage: (u: number, v: number) => number, grey = 0): Texture {
  if (typeof document === 'undefined') return Texture.EMPTY;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SHADOW_TEXTURE_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Texture.EMPTY;
  const image = ctx.createImageData(SHADOW_TEXTURE_SIZE, SHADOW_TEXTURE_SIZE);
  const half = SHADOW_TEXTURE_SIZE / 2;
  for (let y = 0; y < SHADOW_TEXTURE_SIZE; y++) {
    for (let x = 0; x < SHADOW_TEXTURE_SIZE; x++) {
      const a = coverage((x + 0.5 - half) / half, (y + 0.5 - half) / half);
      const at = (y * SHADOW_TEXTURE_SIZE + x) * 4;
      image.data[at] = image.data[at + 1] = image.data[at + 2] = grey;
      image.data[at + 3] = Math.round(255 * smooth(Math.min(1, Math.max(0, a))));
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = Texture.from(canvas);
  texture.source.scaleMode = 'linear';
  return texture;
}

/** Shared soft disc for units, animals and resources. */
export function roundShadowTexture(): Texture {
  return (roundShadow ??= shadowTexture((u, v) => 1 - Math.hypot(u, v)));
}

/** The same disc in white, so particles can be tinted any colour. */
export function softDotTexture(): Texture {
  return (softDot ??= shadowTexture((u, v) => 1 - Math.hypot(u, v), 255));
}

/** Shared soft diamond for building plots: solid inside, feathered at the rim. */
export function plotShadowTexture(): Texture {
  return (plotShadow ??= shadowTexture((u, v) => (1 - Math.abs(u) - Math.abs(v)) * 3.2));
}
