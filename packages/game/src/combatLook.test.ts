import { describe, expect, it } from 'vitest';
import { gameData } from '@bf/data';
import {
  attackLunge, attackStyle, damageLevel, fireSpots, ownerMarkKind,
} from './combatLook';

describe('building ownership marks', () => {
  it('puts a mark on every finished building except between wall shields', () => {
    for (const id of Object.keys(gameData.buildings)) {
      if (id === 'stoneWall') continue;
      expect(ownerMarkKind(id, 1000, 4, 9), id).not.toBeNull();
    }
    const run = Array.from({ length: 9 }, (_, x) => ownerMarkKind('stoneWall', 1000, x, 5));
    expect(run.filter((k) => k === 'shield')).toHaveLength(3);
  });

  it('shows only the kerb on foundations and fields', () => {
    expect(ownerMarkKind('barracks', 400, 0, 0)).toBe('edge');
    expect(ownerMarkKind('farm', 1000, 0, 0)).toBe('edge');
  });
});

describe('attack motion', () => {
  it('throws the body forward on the blow and always brings it home', () => {
    expect(attackLunge('strike', -0.1)).toBe(0);
    expect(attackLunge('strike', 0.06)).toBeGreaterThan(4);
    expect(attackLunge('strike', 0.32)).toBe(0);
    expect(attackLunge('recoil', 0.1)).toBeLessThan(0);
  });

  it('settles well before the fastest attacker strikes again', () => {
    for (const def of Object.values(gameData.units)) {
      if (def.attacks.length === 0) continue;
      expect(attackLunge(attackStyle(def.id), def.rof), def.id).toBe(0);
    }
  });

  it('gives siege, cavalry and archers their own weight', () => {
    expect(attackStyle('militia')).toBe('strike');
    expect(attackStyle('archer')).toBe('loose');
    expect(attackStyle('knight')).toBe('charge');
  });
});

describe('building damage', () => {
  it('smokes below two thirds, burns below one third, and never on rubble or sites', () => {
    expect(damageLevel(700, 1000, 1000, 'house')).toBe('sound');
    expect(damageLevel(600, 1000, 1000, 'house')).toBe('smoking');
    expect(damageLevel(300, 1000, 1000, 'house')).toBe('burning');
    expect(damageLevel(0, 1000, 1000, 'house')).toBe('sound');
    expect(damageLevel(100, 1000, 400, 'house')).toBe('sound');
  });

  it('burns in the same places every frame, scaled to the building', () => {
    expect(fireSpots(7, 4)).toEqual(fireSpots(7, 4));
    expect(fireSpots(7, 1)).toHaveLength(1);
    expect(fireSpots(7, 4)).toHaveLength(3);
  });
});
