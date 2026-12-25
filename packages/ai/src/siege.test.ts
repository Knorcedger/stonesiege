// Bots must finish what they start (issue 185).
//
// Before this suite, bots of every tier could surround an idle player's last Town Center
// and stand there for the rest of the match: the building was never recorded because only
// its far corner tile was tested against the fog, and the villagers sheltering inside
// stayed "visible" in the bot's memory, so the whole army was ordered onto a target that
// nobody can attack.

import { describe, expect, it } from 'vitest';
import { createGame } from '@bf/sim';
import type { Entity, EntityId, GameState, PlayerId, SimEvent } from '@bf/sim/types';
import { createBot } from './index';
import type { BotDifficulty } from './index';
import { EnemyMemory } from './memory';

const W = 16;
const MINUTE = 1200;

function foe(patch: Partial<Entity>): Entity {
  return {
    id: 1 as EntityId, kind: 'unit', defId: 'villager', player: 1 as PlayerId,
    x: 0, y: 0, tileX: 0, tileY: 0, facing: 0, hp: 25, maxHp: 25, activity: 'idle', ...patch,
  } as Entity;
}

const world = (...entities: Entity[]): GameState => ({
  map: { width: W, height: W },
  entities: new Map(entities.map((e) => [e.id, e])),
} as unknown as GameState);

describe('what a bot remembers of an enemy town', () => {
  it('records a Town Center as soon as any side of it is in view', () => {
    const memory = new EnemyMemory();
    const vis = new Uint8Array(W * W);
    const tc = foe({ kind: 'building', defId: 'townCenter', tileX: 4, tileY: 4, hp: 2400 });
    memory.note(tc, vis, W, 1);
    expect(memory.buildings()).toHaveLength(0); // still fog-honest

    vis[6 * W + 6] = 2; // the near wall only; the anchor corner stays in the fog
    memory.note(tc, vis, W, 2);
    expect(memory.buildings()).toMatchObject([{ id: tc.id, visibleNow: true, hp: 2400 }]);
  });

  it('stops treating a villager that took shelter as standing in view', () => {
    const memory = new EnemyMemory();
    const vis = new Uint8Array(W * W).fill(2);
    const villager = foe({ tileX: 5, tileY: 5 });
    memory.beginPass();
    memory.note(villager, vis, W, 1);
    memory.sweep(world(villager), vis);
    expect(memory.get(villager.id)).toMatchObject({ visibleNow: true, vacated: false });

    memory.beginPass(); // garrisoned: alive, but the snapshot no longer notes it
    memory.sweep(world(villager), vis);
    expect(memory.get(villager.id)).toMatchObject({ visibleNow: false, vacated: true });
  });

  it('keeps the last known position of a unit that is merely lost in the fog', () => {
    const memory = new EnemyMemory();
    const vis = new Uint8Array(W * W).fill(2);
    const villager = foe({ tileX: 5, tileY: 5 });
    memory.note(villager, vis, W, 1);
    vis.fill(1);
    memory.beginPass();
    memory.sweep(world(villager), vis);
    expect(memory.get(villager.id)).toMatchObject({ visibleNow: false, vacated: false });
  });
});

/** One bot against a player who never gives an order. */
async function againstIdlePlayer(difficulty: BotDifficulty, seed: number, minutes: number): Promise<{
  wonAt: number; rams: number; state: GameState;
}> {
  const game = createGame({
    seed,
    map: { type: 'practice-random', width: 80, height: 80 },
    players: [
      { name: 'Idle', civ: 'scots', team: 0, isHuman: true, color: 0 },
      { name: 'Bot', civ: 'english', team: 0, isHuman: false, color: 1 },
    ],
    popCap: 100,
  });
  const bot = createBot(game, 2, { difficulty, seed });
  let events: SimEvent[] = [];
  let wonAt = -1;
  let rams = 0;
  for (let t = 0; t < minutes * MINUTE && wonAt < 0; t++) {
    if (t % 4000 === 3999) await new Promise((r) => { setImmediate(r); });
    events = game.advance(bot.tick(events));
    for (const ev of events) {
      if (ev.kind === 'unitTrained' && ev.player === 2 && ev.defId === 'batteringRam') rams++;
      if (ev.kind === 'victory' && ev.winners.includes(2 as PlayerId)) wonAt = t / MINUTE;
    }
  }
  return { wonAt, rams, state: game.state };
}

describe('bots finish a won match', () => {
  // Seed 11 is the reported stall: 64-78 soldiers idled beside the Town Center from
  // minute 15 until the end of the 40-minute recording, without ever building a ram.
  it('standard resumes the siege, brings rams and razes the town', { timeout: 180000 }, async () => {
    const r = await againstIdlePlayer('standard', 11, 35);
    expect(r.wonAt, 'the Town Center never fell').toBeGreaterThan(0);
    expect(r.rams).toBeGreaterThan(0);
  });

  // Seed 14: one workshop short of the Castle Age, with 1,000 food banked, for 40 minutes.
  it('standard saves the wood its next age needs', { timeout: 180000 }, async () => {
    const r = await againstIdlePlayer('standard', 14, 25);
    expect(r.wonAt > 0 || r.state.players[2].age === 'castle').toBe(true);
  });

  it('easy eventually beats a player who does nothing', { timeout: 180000 }, async () => {
    const r = await againstIdlePlayer('easy', 11, 60);
    expect(r.wonAt, 'the Town Center never fell').toBeGreaterThan(0);
  });
});
