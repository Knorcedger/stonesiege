// The variation contract for the generated campaigns: every chapter has its own ground,
// its own army and its own mid-mission event, and all of it is reachable.

import { describe, expect, it } from 'vitest';
import { campaignGameData } from '../heroes';
import type { ScenarioDef, ScenarioEntity } from '../schema';
import { legendaryScenarios } from './legendaryCampaigns';
import { chapterPlans } from './legendaryPlans';

const sizeOf = (entity: ScenarioEntity) => campaignGameData.buildings[entity.def]?.size;
const spawned = (def: ScenarioDef) => def.triggers.flatMap((trigger) => (
  trigger.effects.flatMap((effect) => (effect.kind === 'spawn' ? effect.entities : []))
));

/** Tiles a unit can walk to from the protagonist's starting tile. */
function reachable(def: ScenarioDef): Set<string> {
  const blocked = new Set<string>();
  def.map.rows.forEach((row, y) => [...row].forEach((token, x) => {
    const { terrain, object } = def.map.legend[token];
    if (terrain === 'water' || terrain === 'cliff' || object !== undefined) blocked.add(`${x},${y}`);
  }));
  for (const entity of def.entities) {
    const size = sizeOf(entity) ?? 0;
    for (let dy = 0; dy < size; dy++) {
      for (let dx = 0; dx < size; dx++) blocked.add(`${entity.x + dx},${entity.y + dy}`);
    }
  }
  const hero = def.entities.find((entity) => entity.ref === 'protagonist')!;
  const seen = new Set([`${hero.x},${hero.y}`]);
  const queue: Array<[number, number]> = [[hero.x, hero.y]];
  for (let next = queue.pop(); next; next = queue.pop()) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const [x, y] = [next[0] + dx, next[1] + dy];
      const key = `${x},${y}`;
      if (x < 0 || y < 0 || x >= def.map.width || y >= def.map.height || blocked.has(key) || seen.has(key)) continue;
      seen.add(key);
      queue.push([x, y]);
    }
  }
  return seen;
}

describe('chapter variation', () => {
  it('has exactly one plan per generated chapter', () => {
    expect(Object.keys(chapterPlans).sort()).toEqual(legendaryScenarios.map((def) => def.id).sort());
  });

  it('gives no two chapters the same ground, starting force or events', () => {
    const count = legendaryScenarios.length;
    const force = (def: ScenarioDef) => JSON.stringify(
      def.entities.filter((entity) => entity.player === 1).map((entity) => entity.def).sort(),
    );
    expect(new Set(legendaryScenarios.map((def) => def.map.rows.join('\n'))).size).toBe(count);
    expect(new Set(legendaryScenarios.map(force)).size).toBe(count);
    const eventIds = Object.values(chapterPlans).flatMap((plan) => plan.events.map((event) => event.id));
    expect(new Set(eventIds).size).toBe(eventIds.length);
    for (const plan of Object.values(chapterPlans)) expect(plan.events.length).toBeGreaterThanOrEqual(2);
  });

  for (const def of legendaryScenarios) {
    it(`${def.id}: every unit, arrival and destination can be walked to`, () => {
      const open = reachable(def);
      const plan = chapterPlans[def.id];
      const stranded = [...def.entities, ...spawned(def)]
        .filter((entity) => sizeOf(entity) === undefined && !open.has(`${entity.x},${entity.y}`))
        .map((entity) => `${entity.def}@${entity.x},${entity.y}`);
      expect(stranded).toEqual([]);
      if (plan.goal) {
        const { x, y, w, h } = plan.goal;
        const dry = Array.from({ length: w * h }, (_, i) => `${x + (i % w)},${y + Math.floor(i / w)}`)
          .filter((tile) => open.has(tile));
        expect(dry.length).toBeGreaterThan((w * h) / 2);
      }
      for (const entity of def.entities) {
        const size = sizeOf(entity);
        if (size === undefined || entity.def === 'stoneWall') continue;
        const sides = Array.from({ length: size }, (_, i) => [
          `${entity.x + i},${entity.y - 1}`, `${entity.x + i},${entity.y + size}`,
          `${entity.x - 1},${entity.y + i}`, `${entity.x + size},${entity.y + i}`,
        ]).flat();
        expect(sides.some((tile) => open.has(tile)), `${entity.def}@${entity.x},${entity.y}`).toBe(true);
      }
    });

    it(`${def.id}: nobody starts on top of anybody else`, () => {
      const taken = new Set<string>();
      const clashes: string[] = [];
      for (const entity of def.entities) {
        const size = sizeOf(entity) ?? 1;
        for (let i = 0; i < size * size; i++) {
          const tile = `${entity.x + (i % size)},${entity.y + Math.floor(i / size)}`;
          if (taken.has(tile)) clashes.push(`${entity.def}@${tile}`);
          taken.add(tile);
        }
      }
      expect(clashes).toEqual([]);
    });
  }
});
