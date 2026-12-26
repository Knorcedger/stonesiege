// Saved matches across app updates (#207).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import { createBot } from '@bf/ai';
import { createGame, SIM_RULES_REVISION } from '@bf/sim';
import type { Command, Game, GameConfig, PlayerId } from '@bf/sim/types';
import {
  campaignSlot, decodeSnapshot, encodeSnapshot, outdatedChapter, practiceOrigin, replaySnapshot,
  resetSaveIndexCache, rulesStamp, scenarioFingerprint, SNAPSHOT_VERSION, trySerialize,
  type CommandLog, type PracticeSnapshot,
} from './persist';
import { gameFromSerialized } from './simBridge';
import { appStorage, makeMemoryStorage, setStorageBackend } from './storage';

const fixture = (name: string): URL => new URL(`./fixtures/${name}`, import.meta.url);
const readFixture = <T>(name: string): T =>
  JSON.parse(gunzipSync(readFileSync(fixture(name))).toString('utf8')) as T;

/** Play on with a computer in every seat, logging orders the way the game does. */
function play(game: Game, ticks: number, log: CommandLog): void {
  const bots = game.state.players.slice(1)
    .map((_, i) => createBot(game, (i + 1) as PlayerId, { difficulty: 'medium', seed: 77 + i }));
  let next: Command[] = [];
  for (let i = 0; i < ticks && !game.state.finished; i++) {
    if (next.length > 0) log.push([game.state.tick, next]);
    const events = game.advance(next);
    next = bots.flatMap((bot) => bot.tick(events));
  }
}

describe('a practice match saved by 0.1.2', () => {
  // Recorded by the 0.1.2 code: eight minutes, a computer in both seats.
  const load = (): PracticeSnapshot =>
    decodeSnapshot(JSON.stringify(readFixture('practice-0.1.2.json.gz'))) as PracticeSnapshot;

  it('continues from its stored state with everything in place', () => {
    const save = load();
    const origin = practiceOrigin(save)!;
    expect(origin.log).toEqual([]);
    const game = gameFromSerialized(structuredClone(origin.base!.serialized))!;
    expect(game.state.tick).toBe(save.tick);
    // Written back out, every unit, building and stockpile is as 0.1.2 left it.
    const before = save.serialized as Record<string, unknown>;
    const after = trySerialize(game) as Record<string, unknown>;
    for (const key of ['entities', 'players', 'map', 'rngState']) {
      expect(before[key], key).toBeDefined();
      expect(after[key], key).toEqual(before[key]);
    }

    const log: CommandLog = [];
    play(game, 2400, log);
    expect(log.length).toBeGreaterThan(0);

    // Saved again and resumed again, it is still the same match.
    const again = decodeSnapshot(encodeSnapshot({
      ...save, rules: rulesStamp(), base: origin.base!, tick: game.state.tick, log,
      serialized: trySerialize(game),
    })) as PracticeSnapshot;
    const next = practiceOrigin(again)!;
    const resumed = gameFromSerialized(structuredClone(next.base!.serialized))!;
    replaySnapshot(resumed, { ...again, log: next.log });
    expect(resumed.hash()).toBe(game.hash());
  });

  it('would become another match if its orders were replayed', () => {
    const save = load();
    const replayed = createGame(save.config);
    replaySnapshot(replayed, save);
    expect(replayed.hash()).not.toBe(gameFromSerialized(save.serialized)!.hash());
  });

  it('is not replayed when its stored state is missing', () => {
    expect(practiceOrigin({ ...load(), serialized: undefined })).toBeNull();
  });
});

describe('a chapter saved before an update', () => {
  const slot = campaignSlot('wallace');
  const store = (fingerprint: string, extra: object = {}): void => {
    appStorage.set(`bf.match.slot.v1.${slot}`, JSON.stringify({
      version: SNAPSHOT_VERSION, mode: 'scenario', scenarioId: 'wallace-01-ledger', seed: 1,
      fingerprint, tick: 100, log: [], ...extra,
    }));
  };
  beforeEach(() => {
    setStorageBackend(makeMemoryStorage());
    resetSaveIndexCache();
  });

  it('names the chapter to start again', () => {
    store('deadbeef');
    expect(outdatedChapter(slot)).toBe('wallace-01-ledger');
  });

  it('leaves current, damaged and unknown saves alone', () => {
    expect(outdatedChapter(slot)).toBeNull();
    store(scenarioFingerprint('wallace-01-ledger')!);
    expect(outdatedChapter(slot)).toBeNull();
    store('deadbeef', { log: 'junk' });
    expect(outdatedChapter(slot)).toBeNull();
    store('deadbeef', { scenarioId: 'no-such-chapter' });
    expect(outdatedChapter(slot)).toBeNull();
  });
});

describe('the rules revision', () => {
  interface Sample { config: GameConfig; tick: number; log: CommandLog; hash: number }
  const name = `rules-${SIM_RULES_REVISION}.json.gz`;

  if (process.env.RECORD_RULES_SAMPLE) {
    it('records a sample match', () => {
      const { config } = readFixture<PracticeSnapshot>('practice-0.1.2.json.gz');
      const game = createGame(config);
      const log: CommandLog = [];
      play(game, 12000, log);
      const sample: Sample = { config, tick: game.state.tick, log, hash: game.hash() };
      writeFileSync(fixture(name), gzipSync(JSON.stringify(sample), { level: 9 }));
    }, 120_000);
  }

  it('is raised whenever the same orders play out differently', () => {
    const advice = 'The rules changed: raise SIM_RULES_REVISION in packages/sim/src/rules.ts if this '
      + 'revision has been released, then run this file with RECORD_RULES_SAMPLE=1.';
    expect(existsSync(fixture(name)), advice).toBe(true);
    const sample = readFixture<Sample>(name);
    const game = createGame(sample.config);
    replaySnapshot(game, {
      version: SNAPSHOT_VERSION, mode: 'practice', config: sample.config, tick: sample.tick,
      log: sample.log, setup: { civ: 'britons', color: 0, mapSize: 'small', opponents: ['medium'] },
    });
    expect(game.state.tick, advice).toBe(sample.tick);
    expect(game.hash(), advice).toBe(sample.hash);
  }, 60_000);
});
