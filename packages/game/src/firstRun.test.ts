import { describe, expect, it } from 'vitest';
import {
  defaultPracticeDifficulty, easierPractice, loadFirstRun, markTipSeen, nextFirstRunTip,
  recordPracticeWin, shouldOfferTutorial, tipSeen,
} from './firstRun';
import type { PracticeSetup } from './simBridge';
import { makeMemoryStorage } from './storage';

describe('practice difficulty for new players', () => {
  it('starts on Beginner and moves to Standard after the first win', () => {
    const store = makeMemoryStorage();
    expect(defaultPracticeDifficulty(store)).toBe('beginner');
    recordPracticeWin(store);
    expect(defaultPracticeDifficulty(store)).toBe('standard');
  });

  it('treats a damaged record as a new player instead of failing', () => {
    const store = makeMemoryStorage();
    for (const raw of ['{', 'null', '{"practiceWon":"yes","tipsSeen":[1,null]}']) {
      store.set('bf.firstrun.v1', raw);
      expect(loadFirstRun(store)).toEqual({ practiceWon: false, tipsSeen: [] });
    }
  });
});

describe('shouldOfferTutorial', () => {
  it('offers the teaching chapter only until something was played', () => {
    const fresh = { completedScenarios: 0, saves: 0, practiceWon: false };
    expect(shouldOfferTutorial(fresh)).toBe(true);
    expect(shouldOfferTutorial({ ...fresh, completedScenarios: 1 })).toBe(false);
    expect(shouldOfferTutorial({ ...fresh, saves: 1 })).toBe(false);
    expect(shouldOfferTutorial({ ...fresh, practiceWon: true })).toBe(false);
  });
});

describe('one-time tips', () => {
  it('shows each tip at its moment and never again', () => {
    expect(nextFirstRunTip({ idleVillagers: 0, soldiers: 2 }, new Set())).toBeNull();
    expect(nextFirstRunTip({ idleVillagers: 1, soldiers: 3 }, new Set())).toBe('idleVillager');
    expect(nextFirstRunTip({ idleVillagers: 1, soldiers: 3 }, new Set(['idleVillager']))).toBe('boxSelect');
    expect(nextFirstRunTip({ idleVillagers: 1, soldiers: 3 }, new Set(['idleVillager', 'boxSelect']))).toBeNull();
  });

  it('remembers tips without forgetting the practice win', () => {
    const store = makeMemoryStorage();
    recordPracticeWin(store);
    markTipSeen('boxSelect', store);
    markTipSeen('boxSelect', store);
    expect(tipSeen('boxSelect', store)).toBe(true);
    expect(tipSeen('idleVillager', store)).toBe(false);
    expect(loadFirstRun(store)).toEqual({ practiceWon: true, tipsSeen: ['boxSelect'] });
  });
});

describe('easierPractice', () => {
  const setup = (...opponents: PracticeSetup['opponents']): PracticeSetup =>
    ({ mapSize: 'small', opponents, civ: 'scots', color: 0 });

  it('lowers every opponent one step and keeps the rest of the match', () => {
    const easier = easierPractice(setup('standard', 'beginner'))!;
    expect(easier).toMatchObject({ mapSize: 'small', civ: 'scots', color: 0 });
    expect(easier.opponents[0]).not.toBe('standard');
    expect(easier.opponents[1]).toBe('beginner');
  });

  it('offers nothing when everybody is on the easiest step', () => {
    expect(easierPractice(setup('beginner', 'beginner'))).toBeNull();
  });
});
