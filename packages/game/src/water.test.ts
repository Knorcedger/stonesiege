import { describe, expect, it } from 'vitest';
import type { GameMap } from '@bf/sim/types';
import { SHORE_REACH, SHORE_RES, shoreField } from './water';

function mapOf(rows: string[]): GameMap {
  const ids = ['grass', 'water', 'shallows', 'road'];
  const key = '.wsr';
  return {
    width: rows[0].length, height: rows.length, seed: 1, terrainIds: ids,
    terrain: Uint8Array.from(rows.join('').split('').map((c) => key.indexOf(c))),
  } as unknown as GameMap;
}

describe('shoreField', () => {
  const at = (map: GameMap, tx: number, ty: number) => {
    const f = shoreField(map)!;
    const x = Math.floor(tx * SHORE_RES);
    const y = Math.floor(ty * SHORE_RES);
    const o = (y * f.width + x) * 4;
    return {
      motion: f.data[o], wets: f.data[o + 2],
      dist: ((f.data[o + 1] / 255) * 2 - 1) * SHORE_REACH,
    };
  };

  it('is absent on a dry map, so no water pass is drawn', () => {
    expect(shoreField(mapOf(['....', '....']))).toBeNull();
  });

  it('grows away from the waterline on both sides, with opposite signs', () => {
    const map = mapOf(['...www', '...www', '...www']);
    expect(at(map, 3.1, 1.5).dist).toBeCloseTo(0.125, 1);
    expect(at(map, 4.1, 1.5).dist).toBeCloseTo(1.125, 1);
    expect(at(map, 2.9, 1.5).dist).toBeCloseTo(-0.125, 1);
    expect(at(map, 0.1, 1.5).dist).toBeCloseTo(-SHORE_REACH, 1);
  });

  it('treats shallows as water, not as a bank, and lets them move less', () => {
    const map = mapOf(['.swwww', '.swwww', '.swwww']);
    expect(at(map, 2.1, 1.5).dist).toBeCloseTo(1.125, 1);
    expect(at(map, 1.5, 1.5).motion).toBeLessThan(at(map, 4.5, 1.5).motion);
  });

  it('never dampens a road or bridge deck', () => {
    const map = mapOf(['wrw', 'w.w']);
    expect(at(map, 1.5, 0.5).wets).toBe(0);
    expect(at(map, 1.5, 1.5).wets).toBe(255);
  });
});
