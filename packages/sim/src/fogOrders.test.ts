// Orders onto resources the player only remembers through the fog (#160): the thing may be
// gone by now, so workers walk to where it was and look for more of the same.

import { describe, expect, it } from 'vitest';
import type { Command, Entity, EntityId } from './types';
import { fp } from './types';
import { createGame, createGameFromSnapshot } from './game';
import type { SimState } from './internal';
import { removeEntity } from './entities';
import { depleteResource } from './gather';
import { grassMap, player, scenarioConfig } from './testutil';

const HUMAN = 1;
type TestGame = ReturnType<typeof createGame>;
type Spawn = Parameters<typeof scenarioConfig>[2][number];

function run(game: TestGame, ticks: number, commands: Command[] = []): void {
  game.advance(commands);
  for (let t = 1; t < ticks; t++) game.advance([]);
}
const id = (game: TestGame, ref: string): EntityId => game.state.refs.get(ref)!;
const at = (game: TestGame, ref: string): Entity => game.state.entities.get(id(game, ref))!;
const sim = (game: TestGame): SimState => game.state as SimState;

const OLD = { tileX: 30, tileY: 10 };
function field(old: string, extra: Spawn[] = []): TestGame {
  return createGame(scenarioConfig(5, grassMap(50, 30), [
    { defId: 'townCenter', player: HUMAN, tileX: 4, tileY: 4, ref: 'tc' },
    { defId: 'villager', player: HUMAN, tileX: 12, tileY: 10, ref: 'v' },
    { defId: old, player: 0, ...OLD, ref: 'old' },
    ...extra,
  ], [player()]));
}
const order = (game: TestGame, more: object): Command =>
  ({ kind: 'gather', player: HUMAN, units: [id(game, 'v')], targetId: id(game, 'old'), ...more });
const near = (e: Entity): number => Math.max(Math.abs(e.tileX - OLD.tileX), Math.abs(e.tileY - OLD.tileY));

describe('gather order onto a remembered resource', () => {
  const berries = { resourceType: 'food', ...OLD } as const;

  it('takes the next one of the same kind once it gets there', () => {
    const game = field('berryBush', [
      { defId: 'berryBush', player: 0, tileX: 32, tileY: 12, ref: 'next' },
      { defId: 'tree', player: 0, tileX: 30, tileY: 11 },
    ]);
    removeEntity(sim(game), id(game, 'old'));
    run(game, 40, [order(game, berries)]);
    // On the way it still heads for the old spot: nobody has seen yet that it is empty.
    expect(at(game, 'v').intent).toEqual({ kind: 'gather', targetId: id(game, 'old') });
    run(game, 600);
    expect(at(game, 'v').intent).toEqual({ kind: 'gather', targetId: id(game, 'next') });
  });

  it('stops there when nothing similar is around', () => {
    const game = field('berryBush', [{ defId: 'tree', player: 0, tileX: 32, tileY: 12 }]);
    removeEntity(sim(game), id(game, 'old'));
    run(game, 700, [order(game, berries)]);
    expect(at(game, 'v').intent).toBeUndefined();
    expect(at(game, 'v').activity).toBe('idle');
    expect(near(at(game, 'v'))).toBeLessThanOrEqual(2);
  });

  it('handles a tree that is only a stump by now', () => {
    const game = field('tree', [{ defId: 'tree', player: 0, tileX: 31, tileY: 13, ref: 'next' }]);
    depleteResource(sim(game), at(game, 'old'), []);
    run(game, 700, [order(game, { resourceType: 'wood', ...OLD })]);
    expect(at(game, 'v').intent).toEqual({ kind: 'gather', targetId: id(game, 'next') });
  });

  it('keeps going after a save made on the way', () => {
    const game = field('berryBush', [
      { defId: 'berryBush', player: 0, tileX: 32, tileY: 12, ref: 'next' },
    ]);
    removeEntity(sim(game), id(game, 'old'));
    run(game, 40, [order(game, berries)]);
    const copy = createGameFromSnapshot(JSON.parse(JSON.stringify(game.serialize())));
    run(copy, 600);
    expect(at(copy, 'v').intent).toEqual({ kind: 'gather', targetId: id(game, 'next') });
  });

  it('ignores the order when the memory is missing, incomplete or malformed', () => {
    for (const bad of [
      {}, { resourceType: 'food' }, { ...OLD }, { resourceType: 'mana', ...OLD },
      { resourceType: 'food', tileX: -1, tileY: 10 }, { resourceType: 'food', tileX: 1.5, tileY: 10 },
      { resourceType: 'food', tileX: 30, tileY: 999 },
    ]) {
      const game = field('berryBush');
      removeEntity(sim(game), id(game, 'old'));
      run(game, 20, [order(game, bad)]);
      expect(at(game, 'v').intent, JSON.stringify(bad)).toBeUndefined();
      expect(at(game, 'v').tileX).toBe(12);
    }
  });
});

it('a rally onto a remembered resource sends new villagers to look there', () => {
  const game = field('berryBush', [
    { defId: 'berryBush', player: 0, tileX: 32, tileY: 12, ref: 'next' },
  ]);
  const oldId = id(game, 'old');
  removeEntity(sim(game), oldId);
  run(game, 1, [
    {
      kind: 'setRally', player: HUMAN, buildingId: id(game, 'tc'), targetId: oldId,
      x: fp(30.5), y: fp(10.5), resourceType: 'food', ...OLD,
    },
    { kind: 'train', player: HUMAN, buildingId: id(game, 'tc'), defId: 'villager' },
  ]);
  expect(at(game, 'tc').rally).toMatchObject({ targetId: oldId, resourceType: 'food', ...OLD });
  run(game, 1400);
  const recruit = [...game.state.entities.values()]
    .find((e) => e.defId === 'villager' && e.id !== id(game, 'v'))!;
  expect(recruit.intent).toEqual({ kind: 'gather', targetId: id(game, 'next') });
});
