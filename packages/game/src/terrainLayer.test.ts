import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Renderer } from 'pixi.js';
import type { GameMap } from '@bf/sim/types';
import { fakeAssets } from './renderTestutil';
import { BAKES_PER_FRAME, CHUNK_TILES, MAX_BAKED_BYTES, TerrainLayer } from './terrain';
import { HALF_H, HALF_W } from './camera';

const SIZE = 160;
const map = {
  width: SIZE, height: SIZE, seed: 1,
  terrainIds: ['grass'],
  terrain: new Uint8Array(SIZE * SIZE),
} as unknown as GameMap;

const CHUNK_BYTES = (CHUNK_TILES * 2 * HALF_W) * (CHUNK_TILES * 2 * HALF_H) * 4 * 4;

function viewAt(tile: number, halfW: number, halfH: number) {
  const y = tile * 2 * HALF_H;
  return { x0: -halfW, x1: halfW, y0: y - halfH, y1: y + halfH };
}

describe('TerrainLayer baking', () => {
  const render = vi.fn();
  let layer: TerrainLayer;
  const shown = () => (layer.container.children[0].children as { visible: boolean }[]).filter((c) => c.visible).length;
  const baked = () => layer.container.children[0].children.length;

  beforeEach(() => {
    render.mockClear();
    layer = new TerrainLayer({ render } as unknown as Renderer, fakeAssets, map);
  });

  it('bakes the whole first view at once', () => {
    layer.update(viewAt(80, 600, 400));
    expect(shown()).toBeGreaterThan(BAKES_PER_FRAME);
    const first = shown();
    layer.update(viewAt(80, 600, 400));
    expect(shown()).toBe(first);
  });

  it('spreads a jump over frames, then finishes it', () => {
    layer.update(viewAt(20, 600, 400));
    let before = render.mock.calls.length;
    for (let i = 0; i < 40; i++) {
      layer.update(viewAt(130, 600, 400));
      expect(render.mock.calls.length - before).toBeLessThanOrEqual(BAKES_PER_FRAME);
      before = render.mock.calls.length;
    }
    const settled = shown();
    layer.update(viewAt(130, 600, 400));
    expect(render.mock.calls.length).toBe(before);
    expect(shown()).toBe(settled);
    expect(settled).toBeGreaterThan(2);
  });

  it('stays within its memory budget while touring the map', () => {
    for (let tile = 10; tile < 150; tile++) {
      for (let i = 0; i < 3; i++) layer.update(viewAt(tile, 420, 200));
      expect(baked() * CHUNK_BYTES).toBeLessThanOrEqual(MAX_BAKED_BYTES);
    }
  });

  it('keeps every chunk in view even when the view alone is over budget', () => {
    layer.update(viewAt(80, 2600, 1500));
    expect(shown() * CHUNK_BYTES).toBeGreaterThan(MAX_BAKED_BYTES);
    const all = shown();
    layer.update(viewAt(80, 2600, 1500));
    expect(shown()).toBe(all);
  });

  it('rebakes a changed tile once', () => {
    const view = viewAt(80, 600, 400);
    for (let i = 0; i < 20; i++) layer.update(view);
    const before = render.mock.calls.length;
    layer.markTileDirty(80 + 5, 80 + 5);
    for (let i = 0; i < 5; i++) layer.update(view);
    expect(render.mock.calls.length - before).toBe(1);
  });
});
