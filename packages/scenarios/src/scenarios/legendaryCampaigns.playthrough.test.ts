// Playthroughs of every generated historical chapter with the real simulation, trigger
// runtime and authored enemy AI. `playChapter` only issues commands a person could give;
// it never edits state or completes objectives directly.

import { describe, expect, it } from 'vitest';
import { endingKind, playChapter } from '../scriptedPlayer';
import { legendaryScenarios } from './legendaryCampaigns';

const SEED = 20260820;
const early = legendaryScenarios.filter((scenario) => /-0[123]-/.test(scenario.id));

describe('a careful player finishes every generated chapter', () => {
  for (const scenario of legendaryScenarios) {
    it(`${scenario.id} is won inside the time on its card`, () => {
      const result = playChapter(scenario, 'steady', SEED);
      expect(result.outcome, JSON.stringify(result)).toBe('victory');
      expect(result.objectives.primary).toBe('complete');
      const [low, high] = scenario.chapter!.estimatedMinutes.match(/\d+/g)!.map(Number);
      expect(result.seconds).toBeGreaterThanOrEqual(low * 60);
      expect(result.seconds).toBeLessThanOrEqual(high * 60);
    }, 120000);
  }
});

describe('a careless opening is recoverable in the first three chapters', () => {
  for (const scenario of early) {
    it(`${scenario.id} survives select-all and attack for 90 seconds`, () => {
      const result = playChapter(scenario, 'charge', SEED, 90);
      expect(result.outcome, JSON.stringify(result)).not.toBe('defeat');
    }, 120000);
  }
});

describe('doing nothing never wins', () => {
  for (const scenario of legendaryScenarios) {
    const kind = endingKind(scenario);
    it(`${scenario.id} is not won with zero input`, () => {
      const result = playChapter(scenario, 'idle', SEED, 600);
      expect(result.outcome, JSON.stringify(result)).not.toBe('victory');
      // Held ground and last stands have a clock, so neglect has to end them.
      if (kind === 'defend' || kind === 'lastStand') expect(result.outcome).toBe('defeat');
    }, 120000);
  }
});
