// Villagers keep working (#182): a crowd, a blocked tree, a building site or a depleted
// rally target must not leave them standing around while similar work is nearby.

import { describe, expect, it } from 'vitest';
import { fp } from './types';
import type { Command, Entity, EntityId, GameMap } from './types';
import { createGame, createGameFromSnapshot } from './game';
import { entitiesOf, grassMap, player, practiceConfig, scenarioConfig } from './testutil';

const HUMAN = 1;
type TestGame = ReturnType<typeof createGame>;

function run(game: TestGame, ticks: number, commands: Command[] = []): void {
  game.advance(commands);
  for (let t = 1; t < ticks; t++) game.advance([]);
}
const at = (game: TestGame, ref: string): Entity => game.state.entities.get(game.state.refs.get(ref)!)!;
const targetOf = (e: Entity): EntityId | undefined =>
  (e.intent?.kind === 'gather' ? e.intent.targetId : undefined);

describe('a group sent to one tree at a forest edge', () => {
  for (const seed of [11, 12, 13, 14]) {
    it(`seed ${seed}: everyone still has work after 30 seconds`, () => {
      const game = createGame(practiceConfig(seed, [
        player({ team: 0, isHuman: true }), player({ civ: 'english', team: 0, color: 1 }),
      ], 80));
      const tc = entitiesOf(game.state.entities, HUMAN, 'townCenter')[0];
      const dist = (e: Entity): number => Math.hypot(e.tileX - tc.tileX, e.tileY - tc.tileY);
      const tree = entitiesOf(game.state.entities, 0, 'tree').sort((a, b) => dist(a) - dist(b))[0];
      const units = game.ops!.spawn(Array.from({ length: 10 }, (_, i) => ({
        defId: 'villager', player: HUMAN, tileX: tc.tileX + 5 + (i % 4), tileY: tc.tileY + (i >> 2),
      })));
      run(game, 600, [{ kind: 'gather', player: HUMAN, units, targetId: tree.id }]);
      const jobless = units.filter((id) => game.state.entities.get(id)?.intent === undefined);
      expect(jobless).toEqual([]);
    });
  }
});

describe('unreachable targets', () => {
  /** Water ring around (20,10), so whatever stands there can be seen but not reached. */
  function island(): GameMap {
    const map = grassMap(30, 30);
    for (let y = 7; y <= 13; y++) {
      for (let x = 17; x <= 23; x++) {
        const ring = Math.max(Math.abs(x - 20), Math.abs(y - 10));
        if (ring >= 2) map.terrain[y * map.width + x] = map.terrainIds.indexOf('water');
      }
    }
    return map;
  }

  it('moves on to a tree it can reach', () => {
    const game = createGame(scenarioConfig(3, island(), [
      { defId: 'villager', player: HUMAN, tileX: 10, tileY: 10, ref: 'v' },
      { defId: 'tree', player: 0, tileX: 20, tileY: 10, ref: 'far' },
      { defId: 'tree', player: 0, tileX: 19, tileY: 9, ref: 'alsoFar' },
      { defId: 'tree', player: 0, tileX: 12, tileY: 14, ref: 'near' },
    ], [player()]));
    run(game, 500, [{
      kind: 'gather', player: HUMAN, units: [at(game, 'v').id], targetId: at(game, 'far').id,
    }]);
    expect(targetOf(at(game, 'v'))).toBe(at(game, 'near').id);
    expect(at(game, 'v').activity).toBe('gathering');
  });

  it('gives the job up when nothing similar is reachable', () => {
    const game = createGame(scenarioConfig(3, island(), [
      { defId: 'villager', player: HUMAN, tileX: 10, tileY: 10, ref: 'v' },
      { defId: 'tree', player: 0, tileX: 20, tileY: 10, ref: 'far' },
    ], [player()]));
    run(game, 800, [{
      kind: 'gather', player: HUMAN, units: [at(game, 'v').id], targetId: at(game, 'far').id,
    }]);
    expect(at(game, 'v').intent).toBeUndefined();
    expect(at(game, 'v').activity).toBe('idle');
  });

  it('continues identically from a save made between attempts', () => {
    const game = createGame(scenarioConfig(3, island(), [
      { defId: 'villager', player: HUMAN, tileX: 10, tileY: 10, ref: 'v' },
      { defId: 'tree', player: 0, tileX: 20, tileY: 10, ref: 'far' },
      { defId: 'tree', player: 0, tileX: 12, tileY: 14, ref: 'near' },
    ], [player()]));
    game.advance([{
      kind: 'gather', player: HUMAN, units: [at(game, 'v').id], targetId: at(game, 'far').id,
    }]);
    for (let block = 0; block < 16; block++) {
      const copy = createGameFromSnapshot(JSON.parse(JSON.stringify(game.serialize!())));
      for (let t = 0; t < 25; t++) {
        game.advance([]);
        copy.advance([]);
      }
      expect(copy.hash()).toBe(game.hash());
      expect(JSON.stringify(copy.serialize!())).toBe(JSON.stringify(game.serialize!()));
    }
  });
});

describe('builders of a drop-off', () => {
  it.each([
    ['lumberCamp', 'tree'], ['mill', 'berryBush'], ['miningCamp', 'stoneMine'],
  ])('%s: start on the nearest %s', (camp, node) => {
    const game = createGame(scenarioConfig(5, grassMap(30, 30), [
      { defId: 'villager', player: HUMAN, tileX: 9, tileY: 10, ref: 'a' },
      { defId: 'villager', player: HUMAN, tileX: 9, tileY: 11, ref: 'b' },
      { defId: node, player: 0, tileX: 15, tileY: 10 },
      { defId: node, player: 0, tileX: 15, tileY: 12 },
    ], [player()]));
    const units = [at(game, 'a').id, at(game, 'b').id];
    run(game, 1200, [{ kind: 'build', player: HUMAN, units, defId: camp, tileX: 11, tileY: 10 }]);
    expect(entitiesOf(game.state.entities, HUMAN, camp)[0].buildProgress).toBe(1000);
    for (const id of units) {
      const worked = game.state.entities.get(targetOf(game.state.entities.get(id)!)!);
      expect(worked?.defId).toBe(node);
    }
  });

  it('a house still leaves its builder idle', () => {
    const game = createGame(scenarioConfig(5, grassMap(30, 30), [
      { defId: 'villager', player: HUMAN, tileX: 9, tileY: 10, ref: 'a' },
      { defId: 'tree', player: 0, tileX: 15, tileY: 10 },
    ], [player()]));
    run(game, 1200, [{
      kind: 'build', player: HUMAN, units: [at(game, 'a').id], defId: 'house', tileX: 11, tileY: 10,
    }]);
    expect(at(game, 'a').intent).toBeUndefined();
  });
});

describe('farms', () => {
  const farms = (extra: Array<{ defId: string; player: number; tileX: number; tileY: number; ref?: string }> = []) =>
    createGame(scenarioConfig(6, grassMap(40, 40), [
      { defId: 'townCenter', player: HUMAN, tileX: 10, tileY: 10, ref: 'tc' },
      { defId: 'farm', player: HUMAN, tileX: 16, tileY: 10, ref: 'f0' },
      { defId: 'farm', player: HUMAN, tileX: 20, tileY: 10, ref: 'f1' },
      { defId: 'farm', player: HUMAN, tileX: 24, tileY: 10, ref: 'f2' },
      ...extra,
    ], [player({ startingResources: { food: 500 } })]));

  it('a group ordered onto one farm spreads over the free ones', () => {
    const game = farms([0, 1, 2].map((i) => ({
      defId: 'villager', player: HUMAN, tileX: 17 + i, tileY: 15, ref: `v${i}`,
    })));
    const units = [0, 1, 2].map((i) => at(game, `v${i}`).id);
    run(game, 300, [{ kind: 'gather', player: HUMAN, units, targetId: at(game, 'f0').id }]);
    const worked = units.map((id) => targetOf(game.state.entities.get(id)!));
    expect(worked).toEqual([at(game, 'f0').id, at(game, 'f1').id, at(game, 'f2').id]);
  });

  it('a rally on a worked farm fills the next free one', () => {
    const game = farms([{ defId: 'villager', player: HUMAN, tileX: 17, tileY: 15, ref: 'v' }]);
    const tc = at(game, 'tc'), f0 = at(game, 'f0');
    run(game, 600, [
      { kind: 'gather', player: HUMAN, units: [at(game, 'v').id], targetId: f0.id },
      { kind: 'setRally', player: HUMAN, buildingId: tc.id, x: f0.x, y: f0.y, targetId: f0.id },
      { kind: 'train', player: HUMAN, buildingId: tc.id, defId: 'villager' },
    ]);
    const trained = entitiesOf(game.state.entities, HUMAN, 'villager').find((e) => e.id !== at(game, 'v').id)!;
    expect(targetOf(at(game, 'v'))).toBe(f0.id);
    expect(targetOf(trained)).toBe(at(game, 'f1').id);
  });
});

describe('placing a building over a gatherer', () => {
  it('they step aside and go back to the same tree', () => {
    const game = createGame(scenarioConfig(8, grassMap(40, 40), [
      { defId: 'villager', player: HUMAN, tileX: 6, tileY: 10, ref: 'builder' },
      { defId: 'villager', player: HUMAN, tileX: 12, tileY: 10, ref: 'worker' },
      { defId: 'tree', player: 0, tileX: 14, tileY: 10, ref: 'tree' },
    ], [player()]));
    const worker = at(game, 'worker');
    run(game, 60, [{ kind: 'gather', player: HUMAN, units: [worker.id], targetId: at(game, 'tree').id }]);
    expect(worker.activity).toBe('gathering');
    const { tileX, tileY } = worker;
    run(game, 200, [{
      kind: 'build', player: HUMAN, units: [at(game, 'builder').id], defId: 'house',
      tileX: tileX - 1, tileY: tileY - 1,
    }]);
    const house = entitiesOf(game.state.entities, HUMAN, 'house')[0];
    expect(house.foundationPendingClearance).toBeUndefined();
    expect(house.buildProgress).toBeGreaterThan(0);
    expect(targetOf(worker)).toBe(at(game, 'tree').id);
    expect(worker.activity).toBe('gathering');
  });
});

describe('rally points', () => {
  const base = (nodes: Array<[string, number, number, string]>) => createGame(scenarioConfig(12, grassMap(40, 40), [
    { defId: 'townCenter', player: HUMAN, tileX: 10, tileY: 10, ref: 'tc' },
    { defId: 'barracks', player: HUMAN, tileX: 10, tileY: 20, ref: 'barracks' },
    ...nodes.map(([defId, tileX, tileY, ref]) => ({ defId, player: 0, tileX, tileY, ref })),
  ], [player({ startingResources: { food: 500, wood: 500, gold: 500 } })]));

  it.each([['berryBush'], ['tree']])('a rally on a %s that ran out finds the next one', (node) => {
    const game = base([[node, 20, 12, 'old'], [node, 23, 12, 'next']]);
    const tc = at(game, 'tc'), old = at(game, 'old');
    game.advance([{ kind: 'setRally', player: HUMAN, buildingId: tc.id, x: old.x, y: old.y, targetId: old.id }]);
    const nextId = at(game, 'next').id;
    const picker = game.ops!.spawn([{ defId: 'villager', player: HUMAN, tileX: 20, tileY: 13 }])[0];
    old.amountLeft = 1;
    run(game, 200, [{ kind: 'gather', player: HUMAN, units: [picker], targetId: old.id }]);
    game.advance([{ kind: 'deleteEntity', player: HUMAN, entityId: picker }]);
    run(game, 900, [{ kind: 'train', player: HUMAN, buildingId: tc.id, defId: 'villager' }]);
    const trained = entitiesOf(game.state.entities, HUMAN, 'villager')[0];
    expect(targetOf(trained)).toBe(nextId);
  });

  it('soldiers walk to a rallied resource without taking a gathering job', () => {
    const game = base([['tree', 20, 21, 'tree']]);
    const barracks = at(game, 'barracks'), tree = at(game, 'tree');
    run(game, 900, [
      { kind: 'setRally', player: HUMAN, buildingId: barracks.id, x: tree.x, y: tree.y, targetId: tree.id },
      { kind: 'train', player: HUMAN, buildingId: barracks.id, defId: 'militia' },
    ]);
    const militia = entitiesOf(game.state.entities, HUMAN, 'militia')[0];
    expect(militia.intent).toBeUndefined();
    expect(Math.abs(militia.tileX - tree.tileX)).toBeLessThanOrEqual(2);
  });

  it('accepts a ground rally whose optional target is present but undefined', () => {
    const game = base([]);
    const tc = at(game, 'tc');
    game.advance([{
      kind: 'setRally', player: HUMAN, buildingId: tc.id, x: fp(20), y: fp(20), targetId: undefined,
    }]);
    expect(tc.rally).toMatchObject({ x: fp(20), y: fp(20) });
  });
});
