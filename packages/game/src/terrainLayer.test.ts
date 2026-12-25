import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Renderer } from 'pixi.js';
import type { GameMap } from '@bf/sim/types';
import type { GameAssets } from './assets';
import { fakeAssets, frameOf } from './renderTestutil';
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

describe('ground fringes', () => {
  // A road running out of dirt into grass: the ground under it changes on the way.
  const W = 12;
  const roadMap = {
    width: W, height: W, seed: 1,
    terrainIds: ['grass', 'dirt', 'road'],
    terrain: Uint8Array.from({ length: W * W }, (_, i) => {
      const x = i % W;
      const y = Math.floor(i / W);
      if (y === 6) return 2;
      return x < 6 ? 1 : 0;
    }),
  } as unknown as GameMap;

  /** Frame names in paint order, grouped by the tile centre they are drawn at. */
  function paintedTiles(): string[][] {
    const names = new Map<unknown, string>();
    const byName = new Map<string, ReturnType<typeof frameOf>>();
    const resolve = (name: string) => {
      let frame = byName.get(name);
      if (!frame) {
        frame = frameOf(2, 2);
        byName.set(name, frame);
        names.set(frame.texture, name);
      }
      return frame;
    };
    const assets = { ...fakeAssets, tryResolve: resolve, resolveFrame: resolve } as unknown as GameAssets;
    const tiles = new Map<string, string[]>();
    const render = (options: { container: { children: { texture?: unknown; x: number; y: number }[] } }) => {
      for (const child of options.container.children) {
        const name = names.get(child.texture);
        if (!name) continue;
        const key = `${child.x},${child.y}`;
        tiles.set(key, [...(tiles.get(key) ?? []), name]);
      }
    };
    new TerrainLayer({ render } as unknown as Renderer, assets, roadMap)
      .update({ x0: -400, x1: 400, y0: 0, y1: 400 });
    return [...tiles.values()];
  }
  const isFringe = (name: string) => /^terr\/\w+_\w+\//.test(name);

  it('lie under a road and over any other tile', () => {
    const fringed = paintedTiles().filter((names) => names.some(isFringe));
    const roads = fringed.filter((names) => names.some((n) => n.startsWith('terr/road')));
    const plain = fringed.filter((names) => !names.some((n) => n.startsWith('terr/road')));
    expect(roads.length).toBeGreaterThan(0);
    expect(plain.length).toBeGreaterThan(0);
    for (const names of roads) {
      const lastFringe = names.map(isFringe).lastIndexOf(true);
      expect(lastFringe).toBeLessThan(names.findIndex((n) => n.startsWith('terr/road')));
    }
    for (const names of plain) expect(isFringe(names[0])).toBe(false);
  });
});
