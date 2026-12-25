// Every shipped chapter can be won and lost, and no early fall leaves one running forever.

import { describe, expect, it } from 'vitest';
import { createGame } from '@bf/sim';
import { campaignGameData } from '../heroes';
import { loadScenario } from '../loader';
import { campaigns, scenariosById } from '../campaign';
import type { ScenarioDef, TriggerDef } from '../schema';
import { playChapter } from '../scriptedPlayer';

const shipped = Object.values(campaigns).flatMap((campaign) => campaign.scenarioIds.map((id) => scenariosById[id]));
const ends = (scenario: ScenarioDef, kind: 'victory' | 'defeat') => (
  scenario.triggers.filter((trigger) => trigger.effects.some((effect) => effect.kind === kind))
);

/** Whether the trigger's prerequisites exist: something arms it, and every trigger, ref and objective it waits on. */
function reachable(scenario: ScenarioDef, trigger: TriggerDef, visiting = new Set<string>()): boolean {
  if (visiting.has(trigger.id)) return false;
  const path = new Set(visiting).add(trigger.id);
  const byId = (id: string) => scenario.triggers.find((candidate) => candidate.id === id);
  const can = (candidate: TriggerDef | undefined) => candidate !== undefined && reachable(scenario, candidate, path);
  const effectOf = (test: (effect: TriggerDef['effects'][number]) => boolean) => (
    scenario.triggers.some((candidate) => candidate.effects.some(test) && can(candidate))
  );
  const exists = (ref: string) => scenario.entities.some((entity) => entity.ref === ref)
    || effectOf((effect) => effect.kind === 'spawn' && effect.entities.some((entity) => entity.ref === ref));
  if (trigger.armed === false && !effectOf((effect) => effect.kind === 'armTrigger' && effect.triggerId === trigger.id)) {
    return false;
  }
  return trigger.conditions.every((condition) => {
    switch (condition.kind) {
      case 'triggerFired': return can(byId(condition.triggerId));
      case 'refDestroyed': return exists(condition.ref);
      case 'refsDestroyed': return condition.refs.every(exists);
      case 'objectiveComplete':
        return effectOf((effect) => effect.kind === 'objectiveAdd' && effect.id === condition.objectiveId)
          && effectOf((effect) => effect.kind === 'objectiveComplete' && effect.id === condition.objectiveId);
      default: return true;
    }
  });
}

describe('starting villagers', () => {
  for (const scenario of shipped) {
    it(`${scenario.id} has nobody idle in its fields`, () => {
      const { start, meta } = loadScenario(scenario, campaignGameData);
      const { state } = createGame({ seed: 1, map: start, players: meta.playerSetups, popCap: meta.popCap });
      const all = [...state.entities.values()];
      const farms = all.filter((entity) => entity.player === 1 && entity.defId === 'farm');
      const tending = all.filter((entity) => entity.player === 1 && entity.intent?.kind === 'gather');
      const worked = new Set(tending.flatMap((entity) => (entity.intent?.kind === 'gather' ? [entity.intent.targetId] : [])));
      for (const farm of farms) expect(worked.has(farm.id), `farm at ${farm.tileX},${farm.tileY}`).toBe(true);
    });
  }

  it('sends the woodcutters of Stirling to the trees they stand beside', () => {
    const { start, meta } = loadScenario(scenariosById['wallace-06-stirling'], campaignGameData);
    const { state } = createGame({ seed: 1, map: start, players: meta.playerSetups, popCap: meta.popCap });
    const villagers = [...state.entities.values()].filter((entity) => entity.player === 1 && entity.defId === 'villager');
    expect(villagers).toHaveLength(10);
    expect(villagers.every((entity) => entity.intent?.kind === 'gather')).toBe(true);
  });
});

describe('campaign endings', () => {
  it('covers all 48 shipped chapters', () => expect(shipped).toHaveLength(48));

  for (const scenario of shipped) {
    it(`${scenario.id} has a reachable victory and defeat`, () => {
      expect(ends(scenario, 'victory').some((trigger) => reachable(scenario, trigger))).toBe(true);
      expect(ends(scenario, 'defeat').some((trigger) => reachable(scenario, trigger))).toBe(true);
    });

    it(`${scenario.id} always ends once the named leader is gone for good`, () => {
      const leaders = scenario.entities.flatMap((entity) => (
        entity.ref === 'protagonist' || entity.ref === 'wallace' ? [entity.ref] : []
      ));
      expect(leaders).toHaveLength(1);
      const final = (ref: string): string => (
        scenario.triggers.some((trigger) => trigger.effects.some((effect) => (
          effect.kind === 'spawn' && effect.entities.some((entity) => entity.ref === `${leaders[0]}-2`)
        ))) ? `${ref}-2` : ref
      );
      const ending = [...ends(scenario, 'defeat'), ...ends(scenario, 'victory')].some((trigger) => (
        trigger.conditions.some((condition) => condition.kind === 'refDestroyed' && condition.ref === final(leaders[0]))
      ));
      expect(ending).toBe(true);
    });
  }

  for (const id of ['wallace-01-ledger', 'wallace-02-lanark', 'wallace-03-tay', 'wallace-04-ormesby']) {
    it(`${id} gives a lone charge a second chance, then ends`, () => {
      const result = playChapter(scenariosById[id], 'lone', 1305);
      expect(result.outcome, JSON.stringify(result)).not.toBe('unfinished');
      if (result.outcome === 'defeat') expect(result.fired.map(([trigger]) => trigger)).toContain('wallace-wounded');
    }, 120000);

    it(`${id} is not lost to a careless opening`, () => {
      const result = playChapter(scenariosById[id], 'charge', 1305, 90);
      expect(result.outcome, JSON.stringify(result)).not.toBe('defeat');
    }, 120000);
  }
});
