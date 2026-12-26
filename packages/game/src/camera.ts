// Isometric camera: world<->screen transforms (ASSET_CONTRACT geometry), pan inertia,
// zoom that follows a pinch and eases between wheel levels, map-bounds clamping. Pure module — no DOM, no Pixi
// (game.ts applies the transform to the Pixi container).

export const TILE_W = 64;
export const TILE_H = 32;
export const HALF_W = 32;
export const HALF_H = 16;

/** Levels the wheel, keyboard and buttons ease between; a pinch may rest anywhere in range. */
export const ZOOM_STEPS = [1, 1.5, 2, 3] as const;
const MIN_ZOOM = ZOOM_STEPS[0];
const MAX_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1];

export interface Vec2 { x: number; y: number }

/** Tile-corner space -> world px (zoom-1 screen space). sx=(x-y)*32, sy=(x+y)*16. */
export function tileToWorld(tx: number, ty: number): Vec2 {
  return { x: (tx - ty) * HALF_W, y: (tx + ty) * HALF_H };
}

/** World px -> tile-corner space (fractional). Exact inverse of tileToWorld. */
export function worldToTile(wx: number, wy: number): Vec2 {
  return { x: wx / TILE_W + wy / TILE_H, y: wy / TILE_H - wx / TILE_W };
}

export interface CameraTransform { zoom: number; x: number; y: number }

const INERTIA_DAMPING = 0.0025; // exponential decay factor per ms
/** Share of the remaining zoom left after 1 ms: a level settles in about 200 ms. */
const ZOOM_EASE = 0.018;
const INERTIA_MIN_SPEED = 0.02; // px/ms below which inertia stops

export class Camera {
  /** World-space point at the viewport center. */
  x = 0;
  y = 0;
  zoom: number = 1;
  viewW = 800;
  viewH = 600;

  private velX = 0; // world px per ms (inertia)
  private velY = 0;
  /** Level being eased to, and the screen point held still meanwhile. */
  private easing: { zoom: number; ax: number; ay: number } | null = null;
  private minX = 0;
  private maxX = 0;
  private minY = 0;
  private maxY = 0;

  setViewport(w: number, h: number): void {
    this.viewW = w;
    this.viewH = h;
    this.clamp();
  }

  /** Clamp bounds from map size in tiles (iso diamond bounding box). */
  setMapBounds(widthTiles: number, heightTiles: number): void {
    this.minX = -heightTiles * HALF_W;
    this.maxX = widthTiles * HALF_W;
    this.minY = 0;
    this.maxY = (widthTiles + heightTiles) * HALF_H;
    this.clamp();
  }

  screenToWorld(sx: number, sy: number): Vec2 {
    return {
      x: (sx - this.viewW / 2) / this.zoom + this.x,
      y: (sy - this.viewH / 2) / this.zoom + this.y,
    };
  }

  worldToScreen(wx: number, wy: number): Vec2 {
    return {
      x: (wx - this.x) * this.zoom + this.viewW / 2,
      y: (wy - this.y) * this.zoom + this.viewH / 2,
    };
  }

  screenToTile(sx: number, sy: number): Vec2 {
    const w = this.screenToWorld(sx, sy);
    return worldToTile(w.x, w.y);
  }

  /** Pan by a screen-space delta (drag follows the finger 1:1). Kills inertia. */
  panBy(dxScreen: number, dyScreen: number): void {
    this.x -= dxScreen / this.zoom;
    this.y -= dyScreen / this.zoom;
    this.velX = 0;
    this.velY = 0;
    this.clamp();
  }

  /** Continuous pan in screen px/ms (keyboard arrows). */
  panVelocity(dxScreenPerMs: number, dyScreenPerMs: number, dtMs: number): void {
    this.panBy(-dxScreenPerMs * dtMs, -dyScreenPerMs * dtMs);
  }

  /** Give the camera a fling velocity (screen px/ms at release). */
  fling(vxScreenPerMs: number, vyScreenPerMs: number): void {
    this.velX = -vxScreenPerMs / this.zoom;
    this.velY = -vyScreenPerMs / this.zoom;
  }

  stopInertia(): void {
    this.velX = 0;
    this.velY = 0;
  }

  centerOnTile(tx: number, ty: number): void {
    const w = tileToWorld(tx, ty);
    this.x = w.x;
    this.y = w.y;
    this.stopInertia();
    // Keep easing, but around the new centre instead of dragging it off target.
    if (this.easing) this.easing = { zoom: this.easing.zoom, ax: this.viewW / 2, ay: this.viewH / 2 };
    this.clamp();
  }

  /** Ease one level in or out, holding the world point under the anchor still. */
  zoomStep(delta: number, anchorSx?: number, anchorSy?: number): boolean {
    const from = this.easing?.zoom ?? this.zoom;
    const next = delta > 0
      ? ZOOM_STEPS.find((z) => z > from + 1e-6)
      : [...ZOOM_STEPS].reverse().find((z) => z < from - 1e-6);
    // A wheel still emits events after reaching a limit. Make those events a
    // strict camera no-op so no anchor/clamp/transform work can cause a flash.
    if (next === undefined) return false;
    this.easing = { zoom: next, ax: anchorSx ?? this.viewW / 2, ay: anchorSy ?? this.viewH / 2 };
    return true;
  }

  /** Scale at once by a pinch's distance ratio; the point between the fingers stays put. */
  zoomBy(factor: number, anchorSx: number, anchorSy: number): void {
    this.easing = null;
    this.applyZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * factor)), anchorSx, anchorSy);
  }

  private applyZoom(next: number, ax: number, ay: number): void {
    if (next === this.zoom) return;
    const before = this.screenToWorld(ax, ay);
    this.zoom = next;
    const after = this.screenToWorld(ax, ay);
    this.x += before.x - after.x;
    this.y += before.y - after.y;
    this.clamp();
  }

  /** Advance zoom easing and inertia; call once per frame with elapsed ms. */
  update(dtMs: number): void {
    if (this.easing) {
      const { zoom, ax, ay } = this.easing;
      // Ease the ratio, not the difference, so in and out feel the same.
      const left = Math.log(zoom / this.zoom) * Math.exp(-ZOOM_EASE * dtMs);
      const settled = Math.abs(left) < 0.003;
      this.applyZoom(settled ? zoom : zoom * Math.exp(-left), ax, ay);
      if (settled) this.easing = null;
    }
    if (this.velX !== 0 || this.velY !== 0) {
      this.x += this.velX * dtMs;
      this.y += this.velY * dtMs;
      const decay = Math.exp(-INERTIA_DAMPING * dtMs);
      this.velX *= decay;
      this.velY *= decay;
      if (Math.hypot(this.velX, this.velY) < INERTIA_MIN_SPEED) this.stopInertia();
      this.clamp();
    }
  }

  /** Transform for the world container: position = view/2 - cam*zoom (snapped to whole screen px). */
  getTransform(): CameraTransform {
    return {
      zoom: this.zoom,
      x: Math.round(this.viewW / 2 - this.x * this.zoom),
      y: Math.round(this.viewH / 2 - this.y * this.zoom),
    };
  }

  /** Visible world-space rect {x0,y0,x1,y1} (for chunk culling). */
  getWorldView(): { x0: number; y0: number; x1: number; y1: number } {
    const hw = this.viewW / 2 / this.zoom;
    const hh = this.viewH / 2 / this.zoom;
    return { x0: this.x - hw, y0: this.y - hh, x1: this.x + hw, y1: this.y + hh };
  }

  private clamp(): void {
    if (this.maxX < this.minX) return; // bounds unset
    this.x = Math.min(this.maxX, Math.max(this.minX, this.x));
    this.y = Math.min(this.maxY, Math.max(this.minY, this.y));
  }
}
