// What a new player has already been through: whether a practice match was ever
// won, and which one-time tips were shown. Kept apart from campaign progress
// and settings so that clearing either does not bring the beginner hints back.

import { BOT_DIFFICULTIES, type BotDifficulty } from '@bf/ai';
import type { PracticeSetup } from './simBridge';
import { appStorage, type KeyValueStorage } from './storage';

const STORAGE_KEY = 'bf.firstrun.v1';

export type FirstRunTip = 'idleVillager' | 'boxSelect';

export interface FirstRunState {
  practiceWon: boolean;
  tipsSeen: string[];
}

export function loadFirstRun(store: KeyValueStorage = appStorage): FirstRunState {
  try {
    const raw = JSON.parse(store.get(STORAGE_KEY) ?? '{}') as Partial<FirstRunState> | null;
    return {
      practiceWon: raw?.practiceWon === true,
      tipsSeen: Array.isArray(raw?.tipsSeen)
        ? raw.tipsSeen.filter((tip): tip is string => typeof tip === 'string') : [],
    };
  } catch {
    return { practiceWon: false, tipsSeen: [] };
  }
}

function save(state: FirstRunState, store: KeyValueStorage): void {
  store.set(STORAGE_KEY, JSON.stringify(state));
}

export function recordPracticeWin(store: KeyValueStorage = appStorage): void {
  save({ ...loadFirstRun(store), practiceWon: true }, store);
}

export function tipSeen(tip: FirstRunTip, store: KeyValueStorage = appStorage): boolean {
  return loadFirstRun(store).tipsSeen.includes(tip);
}

export function markTipSeen(tip: FirstRunTip, store: KeyValueStorage = appStorage): void {
  const state = loadFirstRun(store);
  if (state.tipsSeen.includes(tip)) return;
  save({ ...state, tipsSeen: [...state.tipsSeen, tip] }, store);
}

/** Practice opens on Beginner until the player has beaten an opponent once. */
export function defaultPracticeDifficulty(store: KeyValueStorage = appStorage): BotDifficulty {
  return loadFirstRun(store).practiceWon ? 'standard' : 'beginner';
}

/** The title screen offers the teaching chapter first until something has been played. */
export function shouldOfferTutorial(seen: {
  completedScenarios: number; saves: number; practiceWon: boolean;
}): boolean {
  return seen.completedScenarios === 0 && seen.saves === 0 && !seen.practiceWon;
}

/**
 * The tip that fits the moment, or null. Each shows once per device: the idle
 * badge the first time somebody stands around, box select with the first squad.
 */
export function nextFirstRunTip(
  counts: { idleVillagers: number; soldiers: number },
  seen: ReadonlySet<string>,
): FirstRunTip | null {
  if (counts.idleVillagers > 0 && !seen.has('idleVillager')) return 'idleVillager';
  if (counts.soldiers >= 3 && !seen.has('boxSelect')) return 'boxSelect';
  return null;
}

/**
 * The same practice match with every opponent one step weaker, for a rematch
 * after a defeat; null when they are all on the easiest step already.
 */
export function easierPractice(setup: PracticeSetup): PracticeSetup | null {
  const opponents = setup.opponents.map((level) =>
    BOT_DIFFICULTIES[Math.max(0, BOT_DIFFICULTIES.indexOf(level) - 1)]);
  return opponents.some((level, i) => level !== setup.opponents[i]) ? { ...setup, opponents } : null;
}
