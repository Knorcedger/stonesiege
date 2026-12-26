// After a raid (#183): villagers who fled come back out on their own and work again,
// a lone raider alarms nobody but its victim, and a full shelter costs nobody their job.

import { describe, expect, it } from 'vitest';
import type { Command, Entity, EntityId } from './types';
import { createGame, createGameFromSnapshot } from './game';
import type { SimState } from './internal';
import { removeEntity } from './entities';
import { onUnitDamaged } from './flee';
import { grassMap, player, scenarioConfig } from './testutil';

const HUMAN = 1;
const ENEMY = 2;
const SAFE_TICKS = 9 * 20;
type TestGame = ReturnType<typeof createGame>;
type Spawn = Parameters<typeof scenarioConfig>[2][number];

function run(game: TestGame, ticks: number, commands: Command[] = []): void {
  game.advance(commands);
  for (let t = 1; t < ticks; t++) game.advance([]);
}
const id = (game: TestGame, ref: string): EntityId => game.state.refs.get(ref)!;
const at = (game: TestGame, ref: string): Entity => game.state.entities.get(id(game, ref))!;
const sim = (game: TestGame): SimState => game.state as SimState;

function village(extra: Spawn[] = []): TestGame {
  return createGame(scenarioConfig(61, grassMap(60, 60), [
    { defId: 'townCenter', player: HUMAN, tileX: 14, tileY: 8, ref: 'tc' },
    { defId: 'berryBush', player: 0, tileX: 10, tileY: 12, ref: 'bush' },
    { defId: 'villager', player: HUMAN, tileX: 9, tileY: 12, ref: 'worker' },
    { defId: 'villager', player: HUMAN, tileX: 12, tileY: 13, ref: 'other' },
    ...extra,
  ], [player({ team: 0 }), player({ civ: 'english', team: 0, color: 1 })]));
}
const gather = (game: TestGame, ref: string, target: string): Command =>
  ({ kind: 'gather', player: HUMAN, units: [id(game, ref)], targetId: id(game, target) });

/** The worker gathers, is struck, and reaches the Town Center. */
function shelterWorker(game: TestGame): void {
  run(game, 40, [gather(game, 'worker', 'bush')]);
  onUnitDamaged(sim(game), at(game, 'worker'), false);
  for (let t = 0; t < 400 && at(game, 'worker').garrisonedIn === undefined; t++) game.advance([]);
  expect(at(game, 'worker').garrisonedIn).toBe(id(game, 'tc'));
}

describe('leaving shelter', () => {
  it('goes back to the same bush some seconds after the danger is gone', () => {
    const game = village();
    shelterWorker(game);
    run(game, SAFE_TICKS - 20);
    expect(at(game, 'worker').garrisonedIn).toBeDefined(); // not at once
    run(game, 40);
    expect(at(game, 'worker').garrisonedIn).toBeUndefined();
    expect(at(game, 'worker').sheltering).toBeFalsy();
    expect(at(game, 'worker').intent).toEqual({ kind: 'gather', targetId: id(game, 'bush') });
    expect(sim(game).shelters.size).toBe(0);
    expect(sim(game).shelterIntents.size).toBe(0);
  });

  it('waits while an enemy soldier is near, and counts from when it leaves', () => {
    const game = village();
    shelterWorker(game);
    const [scout] = game.ops!.spawn([{ defId: 'scout', player: ENEMY, tileX: 24, tileY: 10 }]);
    // Keep it alive and near whatever the Town Center does.
    for (let t = 0; t < 600; t++) {
      const e = game.state.entities.get(scout)!;
      e.hp = 60;
      game.advance([]);
    }
    expect(at(game, 'worker').garrisonedIn).toBeDefined();
    removeEntity(sim(game), scout);
    run(game, SAFE_TICKS - 20);
    expect(at(game, 'worker').garrisonedIn).toBeDefined();
    run(game, 40);
    expect(at(game, 'worker').garrisonedIn).toBeUndefined();
  });

  it('takes similar work nearby when the old bush is gone', () => {
    const game = village([{ defId: 'berryBush', player: 0, tileX: 8, tileY: 14, ref: 'second' }]);
    shelterWorker(game);
    removeEntity(sim(game), id(game, 'bush'));
    run(game, SAFE_TICKS + 20);
    expect(at(game, 'worker').intent).toEqual({ kind: 'gather', targetId: id(game, 'second') });
  });

  it('delivers its load when nothing similar is left', () => {
    const game = village();
    shelterWorker(game);
    removeEntity(sim(game), id(game, 'bush'));
    at(game, 'worker').carrying = { type: 'food', amount: 7 };
    const food = game.state.players[HUMAN].stockpile.food;
    run(game, SAFE_TICKS + 200);
    expect(game.state.players[HUMAN].stockpile.food).toBe(food + 7);
    expect(at(game, 'worker').intent).toBeUndefined();
  });

  it('leaves villagers garrisoned by hand, and Town Bell callers, inside', () => {
    const game = village();
    run(game, 200, [{
      kind: 'garrison', player: HUMAN, units: [id(game, 'other')], targetId: id(game, 'tc'),
    }]);
    expect(at(game, 'other').garrisonedIn).toBeDefined();
    shelterWorker(game);
    run(game, SAFE_TICKS + 40);
    expect(at(game, 'worker').garrisonedIn).toBeUndefined();
    expect(at(game, 'other').garrisonedIn).toBe(id(game, 'tc'));

    const belled = village();
    run(belled, 800, [{ kind: 'townBell', player: HUMAN, buildingId: id(belled, 'tc') }]);
    expect(at(belled, 'worker').garrisonedIn).toBe(id(belled, 'tc'));
    expect(at(belled, 'other').garrisonedIn).toBe(id(belled, 'tc'));
  });

  it('survives a save, and an older save without the timer still loads', () => {
    const game = village();
    shelterWorker(game);
    const saved = JSON.parse(JSON.stringify(game.serialize()));
    const copy = createGameFromSnapshot(saved);
    run(copy, SAFE_TICKS + 20);
    expect(at(copy, 'worker').intent).toEqual({ kind: 'gather', targetId: id(game, 'bush') });

    delete saved.shelters;
    const old = createGameFromSnapshot(saved);
    run(old, SAFE_TICKS + 20, [
      { kind: 'ungarrison', player: HUMAN, buildingId: id(old, 'tc') },
    ]);
    expect(at(old, 'worker').intent).toEqual({ kind: 'gather', targetId: id(game, 'bush') });
  });
});

describe('who runs', () => {
  function raid(scouts: number): TestGame {
    const game = village(Array.from({ length: scouts }, (_, i) => ({
      defId: 'scout', player: ENEMY, tileX: 7 - i, tileY: 13, ref: `s${i}`,
    })));
    run(game, 1, [gather(game, 'worker', 'bush'), {
      kind: 'attack', player: ENEMY, units: Array.from({ length: scouts }, (_, i) => id(game, `s${i}`)),
      targetId: id(game, 'worker'),
    }]);
    const full = at(game, 'worker').hp;
    for (let t = 0; t < 200 && at(game, 'worker').hp === full; t++) game.advance([]);
    expect(at(game, 'worker').hp).toBeLessThan(full);
    return game;
  }

  it('one scout only scares the villager it hits', () => {
    const game = raid(1);
    expect(sim(game).fleeing.has(id(game, 'worker'))).toBe(true);
    expect(sim(game).fleeing.has(id(game, 'other'))).toBe(false);
  });

  it('two raiders alarm the village', () => {
    const game = raid(2);
    expect(sim(game).fleeing.has(id(game, 'other'))).toBe(true);
  });
});

it('a villager who finds the shelter full goes back to work', () => {
  const game = village();
  run(game, 40, [gather(game, 'worker', 'bush')]);
  onUnitDamaged(sim(game), at(game, 'worker'), false);
  game.advance([]);
  // Others fill the Town Center while the worker is still running.
  const tc = at(game, 'tc');
  const crowd = game.ops!.spawn(Array.from({ length: 30 }, (_, i) => ({
    defId: 'villager', player: HUMAN, tileX: 12 + (i % 6), tileY: 13 + Math.floor(i / 6),
  })));
  tc.garrison = crowd.slice(0, 20);
  run(game, 3);
  expect(sim(game).fleeing.has(id(game, 'worker'))).toBe(false);
  expect(at(game, 'worker').intent).toEqual({ kind: 'gather', targetId: id(game, 'bush') });
});
