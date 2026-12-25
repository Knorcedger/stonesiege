import { describe, expect, it } from 'vitest';
import type { GameMap, TerrainId } from '@bf/sim/types';
import {
  SHADOW_REACH, SHADOW_SQUASH, castShadowTransform, detailAt, groundTint, shoreDistance, surfaceVariant, wornGround,
} from './groundDetail';
import { FOG_RES, padEdges, smoothFog } from './fog';

function mapWith(size: number, at: (x: number, y: number) => TerrainId): GameMap {
  const terrainIds: TerrainId[] = [];
  const terrain = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const id = at(x, y);
      if (!terrainIds.includes(id)) terrainIds.push(id);
      terrain[y * size + x] = terrainIds.indexOf(id);
    }
  }
  return { width: size, height: size, terrain, terrainIds };
}

describe('surfaceVariant', () => {
  it('has no short repeat along either axis', () => {
    // The old choice matched itself on 100% of tiles at a period of four.
    for (const period of [2, 4, 8, 16]) {
      for (const [dx, dy] of [[period, 0], [0, period], [period, period]]) {
        let same = 0;
        for (let y = 0; y < 64; y++) {
          for (let x = 0; x < 64; x++) {
            if (surfaceVariant(x, y, 4) === surfaceVariant(x + dx, y + dy, 4)) same++;
          }
        }
        expect(same / 4096).toBeLessThan(0.32);
      }
    }
  });

  it('uses every variant about equally', () => {
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < 4096; i++) counts[surfaceVariant(i % 64, Math.floor(i / 64), 4)]++;
    for (const n of counts) expect(n).toBeGreaterThan(850);
  });
});

describe('ground tint', () => {
  it('deepens water with distance from the bank', () => {
    const map = mapWith(20, (x) => (x < 4 ? 'grass' : 'water'));
    const shore = shoreDistance(map);
    expect(shore[10 * 20 + 3]).toBe(0);
    expect(shore[10 * 20 + 4]).toBe(1);
    expect(shore[10 * 20 + 6]).toBe(3);
    expect(groundTint('water', 15, 10, 6)[3]).toBeGreaterThan(groundTint('water', 15, 10, 1)[3] + 60);
  });

  it('never repaints a farm field', () => {
    expect(groundTint('farmland', 3, 3, 0)[3]).toBe(0);
  });
});

describe('detailAt', () => {
  it('stays off roads, water and the tiles beside them', () => {
    const map = mapWith(40, (x) => (x === 10 ? 'road' : x > 30 ? 'water' : 'grass'));
    let grown = 0;
    for (let y = 0; y < 40; y++) {
      for (const x of [9, 10, 11, 30, 31, 35]) expect(detailAt(map, x, y)).toBeNull();
      for (let x = 13; x < 29; x++) if (detailAt(map, x, y)) grown++;
    }
    expect(grown).toBeGreaterThan(10);
    expect(grown).toBeLessThan(40 * 16 * 0.45);
  });
});

describe('castShadowTransform', () => {
  it('lays a point above the feet down to the right', () => {
    const { skewX, scaleY } = castShadowTransform(1);
    // Pixi: c = sin(skew.x) * scale.y, d = cos(skew.x) * scale.y; the point is (0, -h).
    expect(-10 * Math.sin(skewX) * scaleY).toBeCloseTo(10 * SHADOW_REACH);
    expect(-10 * Math.cos(skewX) * scaleY).toBeCloseTo(-10 * SHADOW_SQUASH);
  });
});

describe('smoothFog', () => {
  it('softens the edge while leaving deep fog and open ground untouched', () => {
    const alpha = new Uint8Array(12 * 12);
    for (let i = 0; i < alpha.length; i++) alpha[i] = i % 12 < 6 ? 255 : 0;
    const soft = smoothFog(alpha, 12, 12);
    const row = 6 * FOG_RES * 12 * FOG_RES;
    expect(soft[row]).toBeCloseTo(255);
    expect(soft[row + 12 * FOG_RES - 1]).toBeCloseTo(0);
    const edge = soft[row + 6 * FOG_RES];
    expect(edge).toBeGreaterThan(60);
    expect(edge).toBeLessThan(195);
  });
});

describe('wornGround', () => {
  const SIZE = 40;
  const ids = ['grass', 'dirt', 'water', 'road'] as TerrainId[];
  const field = (at: (x: number, y: number) => number): GameMap => ({
    width: SIZE, height: SIZE, terrainIds: ids,
    terrain: Uint8Array.from({ length: SIZE * SIZE }, (_, i) => at(i % SIZE, Math.floor(i / SIZE))),
  }) as GameMap;

  it('breaks up a ruled border without changing the sim map', () => {
    const map = field((x) => (x < 20 ? 0 : 1));
    const before = map.terrain.slice();
    const drawn = wornGround(map);
    expect(map.terrain).toEqual(before);
    const border = Array.from({ length: SIZE }, (_, y) => {
      const row = drawn.terrain.slice(y * SIZE, (y + 1) * SIZE);
      return row.indexOf(1);
    });
    expect(new Set(border).size).toBeGreaterThan(3);
    for (const x of border) expect(Math.abs(x - 20)).toBeLessThanOrEqual(5);
    expect(wornGround(map).terrain).toEqual(drawn.terrain);
  });

  it('keeps water, roads and the ground beside water exactly where they are', () => {
    const map = field((x, y) => (y === 5 ? 3 : x < 18 ? 0 : x < 20 ? 2 : 1));
    const drawn = wornGround(map);
    map.terrain.forEach((id, i) => {
      const x = i % SIZE;
      if (id >= 2 || (x >= 16 && x < 22)) expect(drawn.terrain[i], `tile ${i}`).toBe(id);
    });
  });
});

describe('padEdges', () => {
  it('continues the fog past the map edge so no terrain rim shows', () => {
    const grid = new Float32Array([1, 2, 3, 4]);
    expect(Array.from(padEdges(grid, 2, 2, 1))).toEqual([
      1, 1, 2, 2,
      1, 1, 2, 2,
      3, 3, 4, 4,
      3, 3, 4, 4,
    ]);
  });
});
