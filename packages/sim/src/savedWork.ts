// Interrupted jobs. A villager who runs for shelter (raid, wildlife, Town Bell) puts its
// job down here and picks it up again on release. When the exact target is gone by then,
// it takes similar work near the old spot instead of standing idle.

import type { GatherTask } from '@bf/data';
import type { Entity, ResourceType, UnitIntent } from './types';
import type { SimState } from './internal';
import {
  classifyGatherTarget, deliverLoad, findGatherTargetNear, handleGather, isFallowOwnFarm, startGathering,
  startGatherSearch,
} from './gather';
import { orderMove } from './path';
import { handleRepair } from './repair';

/** Where and what a gatherer was working, in case its target does not survive. */
export interface WorkPlace {
  task?: GatherTask;
  /** Set when it was still walking to a resource that is no longer there. */
  searchType?: ResourceType;
  tileX: number;
  tileY: number;
}

export interface SavedWork {
  savedIntent?: UnitIntent;
  workPlace?: WorkPlace;
}

/** Take a villager's current job away and return it for later. */
export function putDownWork(state: SimState, e: Entity): SavedWork {
  const running = state.fleeing.get(e.id); // already on the run: the job is in there
  const savedIntent = running?.savedIntent ?? e.intent;
  let workPlace = running?.workPlace;
  if (!workPlace && savedIntent?.kind === 'gather') {
    const info = state.gather.get(e.id);
    const target = state.entities.get(savedIntent.targetId);
    const task = info?.task ?? classifyGatherTarget(state, target, e.player)?.task;
    if (info?.searchType !== undefined) {
      workPlace = { searchType: info.searchType, tileX: info.lastX, tileY: info.lastY };
    } else if (task) {
      workPlace = {
        task,
        tileX: target?.tileX ?? info?.lastX ?? e.tileX,
        tileY: target?.tileY ?? info?.lastY ?? e.tileY,
      };
    }
  }
  e.intent = undefined;
  state.gather.delete(e.id);
  state.buildRetries.delete(e.id);
  return {
    ...(savedIntent ? { savedIntent } : {}),
    ...(workPlace ? { workPlace } : {}),
  };
}

/** Send a villager back to a job it put down; combat orders are deliberately not restored. */
export function pickUpWork(state: SimState, e: Entity, work: SavedWork): void {
  const saved = work.savedIntent;
  if (saved?.kind === 'build' || saved?.kind === 'repair') {
    handleRepair(state, {
      kind: 'repair', player: e.player, units: [e.id], targetId: saved.targetId,
    }, false);
    return;
  }
  if (saved?.kind !== 'gather') return;
  const target = state.entities.get(saved.targetId);
  if (classifyGatherTarget(state, target, e.player)) {
    handleGather(state, {
      kind: 'gather', player: e.player, units: [e.id], targetId: saved.targetId,
    }, false);
    return;
  }
  if (isFallowOwnFarm(state, target, e.player)) { // wait beside it for the reseed
    e.intent = { kind: 'gather', targetId: target.id };
    orderMove(state, [e.id], target.x, target.y);
    return;
  }
  const place = work.workPlace;
  if (!place) return;
  if (place.searchType !== undefined) {
    startGatherSearch(state, e, saved.targetId, place.searchType, place.tileX, place.tileY);
  } else if (place.task !== undefined) {
    const next = findGatherTargetNear(state, e, { task: place.task }, place.tileX, place.tileY);
    if (next) startGathering(state, e, next);
    else deliverLoad(state, e, saved.targetId, place.task, place.tileX, place.tileY);
  }
}
