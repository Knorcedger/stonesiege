import { describe, expect, it } from 'vitest';
import { Camera, tileToWorld, worldToTile } from './camera';

describe('iso transforms (ASSET_CONTRACT geometry)', () => {
  it('tileToWorld matches sx=(x-y)*32, sy=(x+y)*16', () => {
    expect(tileToWorld(0, 0)).toEqual({ x: 0, y: 0 });
    expect(tileToWorld(1, 0)).toEqual({ x: 32, y: 16 });
    expect(tileToWorld(0, 1)).toEqual({ x: -32, y: 16 });
    expect(tileToWorld(3, 5)).toEqual({ x: -64, y: 128 });
  });

  it('worldToTile inverts tileToWorld exactly', () => {
    for (const [tx, ty] of [[0, 0], [5, 3], [119, 119], [7.5, 2.25]]) {
      const w = tileToWorld(tx, ty);
      const t = worldToTile(w.x, w.y);
      expect(t.x).toBeCloseTo(tx, 10);
      expect(t.y).toBeCloseTo(ty, 10);
    }
  });
});

describe('Camera', () => {
  function makeCam(): Camera {
    const cam = new Camera();
    cam.setViewport(800, 600);
    cam.setMapBounds(120, 120);
    cam.centerOnTile(60, 60);
    return cam;
  }

  it('screenToWorld/worldToScreen round-trip at every zoom', () => {
    const cam = makeCam();
    for (const zoom of [1, 2, 3]) {
      cam.zoom = zoom;
      const w = cam.screenToWorld(123, 456);
      const s = cam.worldToScreen(w.x, w.y);
      expect(s.x).toBeCloseTo(123, 8);
      expect(s.y).toBeCloseTo(456, 8);
    }
  });

  it('panBy follows the finger 1:1 in screen space', () => {
    const cam = makeCam();
    cam.zoom = 2;
    const before = cam.screenToWorld(400, 300);
    cam.panBy(50, -30);
    const after = cam.screenToWorld(450, 270);
    expect(after.x).toBeCloseTo(before.x, 8);
    expect(after.y).toBeCloseTo(before.y, 8);
  });

  const settle = (cam: Camera): void => { for (let i = 0; i < 60; i++) cam.update(16); };

  it('zoomStep eases to the next level and keeps the anchor point fixed throughout', () => {
    const cam = makeCam();
    expect(cam.zoomStep(-1)).toBe(false); // already at the low limit
    const anchor = cam.screenToWorld(600, 200);
    expect(cam.zoomStep(1, 600, 200)).toBe(true);
    let last = cam.zoom;
    for (let i = 0; i < 30; i++) {
      cam.update(16);
      expect(cam.zoom).toBeGreaterThanOrEqual(last);
      last = cam.zoom;
      const now = cam.screenToWorld(600, 200);
      expect(now.x).toBeCloseTo(anchor.x, 6);
      expect(now.y).toBeCloseTo(anchor.y, 6);
    }
    expect(cam.zoom).toBe(1.5);
  });

  it('steps queue from the level being eased to, and stop at the closest view', () => {
    const cam = makeCam();
    for (let i = 0; i < 3; i++) expect(cam.zoomStep(1)).toBe(true);
    expect(cam.zoomStep(1)).toBe(false);
    settle(cam);
    expect(cam.zoom).toBe(3);
  });

  it('eases at the same pace at any frame rate', () => {
    const slow = makeCam();
    const fast = makeCam();
    slow.zoomStep(1);
    fast.zoomStep(1);
    slow.update(48);
    for (let i = 0; i < 6; i++) fast.update(8);
    expect(slow.zoom).toBeCloseTo(fast.zoom, 8);
  });

  it('a pinch zooms by the finger ratio around the fingers, within the limits', () => {
    const cam = makeCam();
    const anchor = cam.screenToWorld(250, 420);
    cam.zoomBy(1.37, 250, 420);
    expect(cam.zoom).toBeCloseTo(1.37, 10);
    expect(cam.screenToWorld(250, 420).x).toBeCloseTo(anchor.x, 6);
    cam.zoomBy(100, 250, 420);
    expect(cam.zoom).toBe(3);
    cam.zoomBy(0.001, 250, 420);
    expect(cam.zoom).toBe(1);
  });

  it('a pinch takes over from a wheel step in progress', () => {
    const cam = makeCam();
    cam.zoomStep(1);
    cam.zoomBy(1.2, 400, 300);
    settle(cam);
    expect(cam.zoom).toBeCloseTo(1.2, 10);
  });

  it('centring mid-zoom still ends on the chosen tile', () => {
    const cam = makeCam();
    cam.zoomStep(1, 20, 20);
    cam.centerOnTile(40, 70);
    settle(cam);
    expect(cam.x).toBeCloseTo(tileToWorld(40, 70).x, 6);
    expect(cam.y).toBeCloseTo(tileToWorld(40, 70).y, 6);
  });

  it('repeated wheel-in steps at maximum zoom are strict no-ops', () => {
    const cam = makeCam();
    for (let i = 0; i < 3; i++) cam.zoomStep(1, 100, 100);
    settle(cam);
    const before = { zoom: cam.zoom, x: cam.x, y: cam.y, transform: cam.getTransform() };
    for (let i = 0; i < 100; i++) expect(cam.zoomStep(1, i * 7, i * 5)).toBe(false);
    cam.update(16);
    expect({ zoom: cam.zoom, x: cam.x, y: cam.y, transform: cam.getTransform() }).toEqual(before);
  });

  it('clamps to map bounds', () => {
    const cam = makeCam();
    cam.panBy(1e9, 1e9); // fling far up-left of the map
    expect(cam.x).toBeGreaterThanOrEqual(-120 * 32);
    expect(cam.y).toBeGreaterThanOrEqual(0);
    cam.panBy(-1e9, -1e9);
    expect(cam.x).toBeLessThanOrEqual(120 * 32);
    expect(cam.y).toBeLessThanOrEqual(240 * 16);
  });

  it('inertia decays to a stop', () => {
    const cam = makeCam();
    const x0 = cam.x;
    cam.fling(-2, 0); // finger flung left -> camera moves right
    for (let i = 0; i < 300; i++) cam.update(16);
    expect(cam.x).toBeGreaterThan(x0);
    const xAfter = cam.x;
    cam.update(16);
    expect(cam.x).toBe(xAfter); // fully stopped
  });

  it('getTransform returns integer-snapped offsets for crisp NN scaling', () => {
    const cam = makeCam();
    cam.x += 0.37;
    cam.y += 0.61;
    const t = cam.getTransform();
    expect(Number.isInteger(t.x)).toBe(true);
    expect(Number.isInteger(t.y)).toBe(true);
  });
});
