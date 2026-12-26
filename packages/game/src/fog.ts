// Fog-of-war overlay: a low-res, blurred canvas texture mapped onto the
// iso plane with a linear matrix transform — a tile-space pixel square lands
// exactly on the tile's screen diamond. Updated only when the visibility grid
// changes. ART_BIBLE §8.4: unexplored = solid black, explored = 45% black,
// visible = clear.

import { Matrix, Sprite, Texture } from 'pixi.js';
import type { GameMap } from '@bf/sim/types';
import { HALF_H, HALF_W } from './camera';

const EXPLORED_ALPHA = Math.round(255 * 0.45);

/**
 * Visibility level of a tile for the fog owner: 0 unexplored, 1 explored, 2
 * visible. Off-map reads as unexplored; a match with no fog grid reads as fully
 * visible. Shared by every layer that must not draw what the player cannot see.
 */
export function tileVisibility(
  visibility: Uint8Array | null,
  map: GameMap,
  tx: number,
  ty: number,
): number {
  if (!visibility) return 2;
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return 0;
  return visibility[ty * map.width + tx];
}

/** Fog texels per tile edge: enough for a rounded sight edge, cheap to refill. */
export const FOG_RES = 3;
/** Blur radius in texels; two box passes approximate a gaussian. */
const FOG_BLUR = 2;

/** One box-blur pass along a row (step 1) or column (step = width), edges clamped. */
function boxBlurLine(
  src: Float32Array, dst: Float32Array, start: number, step: number, length: number,
): void {
  const at = (i: number): number => src[start + Math.min(length - 1, Math.max(0, i)) * step];
  const span = FOG_BLUR * 2 + 1;
  let sum = 0;
  for (let i = -FOG_BLUR; i <= FOG_BLUR; i++) sum += at(i);
  for (let i = 0; i < length; i++) {
    dst[start + i * step] = sum / span;
    sum += at(i + FOG_BLUR + 1) - at(i - FOG_BLUR);
  }
}

/**
 * Tile darkness upsampled to FOG_RES and blurred, so the sight edge is a soft
 * curve instead of the staircase the tile grid projects to. Purely visual: what
 * may be drawn is still decided per tile by `tileVisibility`.
 */
export function smoothFog(alpha: Uint8Array, width: number, height: number): Float32Array {
  const w = width * FOG_RES;
  const h = height * FOG_RES;
  const a = new Float32Array(w * h);
  const b = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = Math.floor(y / FOG_RES) * width;
    for (let x = 0; x < w; x++) a[y * w + x] = alpha[row + Math.floor(x / FOG_RES)];
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) boxBlurLine(a, b, y * w, 1, w);
    for (let x = 0; x < w; x++) boxBlurLine(b, a, x, w, h);
  }
  return a;
}

/** Tiles the drawn fog reaches past the map, covering the terrain's antialiased rim. */
const FOG_MARGIN_TILES = 1;

/** Surround a grid with `pad` cells that repeat its nearest edge value. */
export function padEdges(src: Float32Array, w: number, h: number, pad: number): Float32Array {
  const outW = w + pad * 2;
  const outH = h + pad * 2;
  const out = new Float32Array(outW * outH);
  for (let y = 0; y < outH; y++) {
    const row = Math.min(h - 1, Math.max(0, y - pad)) * w;
    for (let x = 0; x < outW; x++) out[y * outW + x] = src[row + Math.min(w - 1, Math.max(0, x - pad))];
  }
  return out;
}

export class FogLayer {
  readonly sprite: Sprite;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private imageData: ImageData;
  private texture: Texture;
  /** Smoothed copy that is drawn over the battlefield; `canvas` stays per-tile. */
  private softCanvas: HTMLCanvasElement;
  private softCtx: CanvasRenderingContext2D;
  private softImage: ImageData;
  private alpha: Uint8Array;
  private lastVis: Uint8Array | null = null;

  constructor(map: GameMap) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = map.width;
    this.canvas.height = map.height;
    this.ctx = this.canvas.getContext('2d')!;
    this.imageData = this.ctx.createImageData(map.width, map.height);
    // start fully black (unexplored)
    for (let i = 0; i < this.imageData.data.length; i += 4) this.imageData.data[i + 3] = 255;
    this.ctx.putImageData(this.imageData, 0, 0);

    this.alpha = new Uint8Array(map.width * map.height).fill(255);
    this.softCanvas = document.createElement('canvas');
    this.softCanvas.width = (map.width + FOG_MARGIN_TILES * 2) * FOG_RES;
    this.softCanvas.height = (map.height + FOG_MARGIN_TILES * 2) * FOG_RES;
    this.softCtx = this.softCanvas.getContext('2d')!;
    this.softImage = this.softCtx.createImageData(this.softCanvas.width, this.softCanvas.height);
    this.drawSoft();

    this.texture = Texture.from(this.softCanvas);
    this.texture.source.scaleMode = 'linear'; // soft fog edges
    this.sprite = new Sprite(this.texture);
    // tile-space -> world px: (tx,ty) -> ((tx-ty)*32, (tx+ty)*16)
    this.sprite.setFromMatrix(new Matrix(
      HALF_W / FOG_RES, HALF_H / FOG_RES, -HALF_W / FOG_RES, HALF_H / FOG_RES,
      0, -FOG_MARGIN_TILES * 2 * HALF_H,
    ));
  }

  /** The tile-space fog canvas (reused by the minimap). */
  get fogCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  private drawSoft(): void {
    const { width, height } = this.canvas;
    const soft = padEdges(
      smoothFog(this.alpha, width, height),
      width * FOG_RES, height * FOG_RES, FOG_MARGIN_TILES * FOG_RES,
    );
    const data = this.softImage.data;
    for (let i = 0; i < soft.length; i++) data[i * 4 + 3] = Math.round(soft[i]);
    this.softCtx.putImageData(this.softImage, 0, 0);
  }

  /** Redraw if the visibility grid changed. Returns true when it did. */
  update(visibility: Uint8Array): boolean {
    if (this.lastVis && bytesEqual(this.lastVis, visibility)) return false;
    this.lastVis = Uint8Array.from(visibility);
    const data = this.imageData.data;
    for (let i = 0; i < visibility.length; i++) {
      const v = visibility[i];
      this.alpha[i] = v === 2 ? 0 : v === 1 ? EXPLORED_ALPHA : 255;
      data[i * 4 + 3] = this.alpha[i];
    }
    this.ctx.putImageData(this.imageData, 0, 0);
    this.drawSoft();
    this.texture.source.update();
    return true;
  }
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
