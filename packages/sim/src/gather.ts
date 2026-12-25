// Gathering (GDD Resources & Economy). Villager state machine:
//   walk to resource → gather at the def/civ rate (stats layer) → carry full → walk to
//   the nearest ELIGIBLE drop-off (TC for everything; Mill food, Lumber Camp wood,
//   Mining Camp gold/stone) → deposit (resourceDropped) → walk back.
// Auto-continue: on depletion (resourceDepleted; trees leave a non-blocking stump,
// mines/bushes/carcasses vanish) the villager retargets a same-task node near the old
// one, else deposits any partial load and idles. Retargeting spreads across nodes:
// nodes already claimed to slot capacity by other gatherers' intents are skipped.
// AoE2 etiquette: ONE gatherer per tree, several per mine/bush — an extra arriving at
// a full node bumps to the nearest free same-task node (AoE2 lumberjack behavior),
// queueing politely only when nothing nearby is free. A villager who cannot get to a
// target tries the next one nearby, and keeps the job while any is reachable. Hunting: live huntables are
// struck down first (villager attacks), then the carcass is eaten like a food node
// (rot lives in animals.ts). Farms feed exactly one farmer; an EXPIRED farm keeps its
// farmer — they bank any load, then wait at the fallow plot for an auto/manual reseed.
//
// All amounts/accumulators are scaled integers; every rate/capacity read goes through
// resolveUnitStats so civ bonuses and (later) techs apply.

import { gameData } from '@bf/data';
import type { GatherTask } from '@bf/data';
import { FP, GAIA, TICKS_PER_SECOND } from './types';
import type { Command, Entity, EntityId, PlayerId, RememberedResourceSpot, ResourceType, SimEvent } from './types';
import {
  adjacentToFootprint, distToFootprintFp, facingFromDelta, isTileWalkableForPlayer,
} from './internal';
import type { GatherInfo, SimState } from './internal';
import { removeEntity, stumpify } from './entities';
import { resolveUnitStats } from './stats';
import { orderMove, orderMoveToFootprint, reachableTiles } from './path';
import { cancelQueuedBuilds } from './construction';
import { applyHit, meleeDamage } from './damage';
import { onFarmExhausted } from './farms';

/** Fixed-point-style scale for per-second gather/decay rates (0.31/s -> 310). */
export const RES_SCALE = 1000;
/** Accumulator value worth one whole resource unit. */
export const ACC_PER_UNIT = RES_SCALE * TICKS_PER_SECOND;

/** Normal auto-continue radius; forests get a wider radius below. */
const RETARGET_RADIUS = 8;
/** Lumberjacks remember the wider local forest instead of stopping at its first edge. */
const WOOD_RETARGET_RADIUS = 16;
/** Extra farmers look this far for an own farm nobody works. */
const FARM_RETARGET_RADIUS = 12;
/** Approach attempts for static targets (nodes, farms, drop-offs) before trying another. */
const STATIC_RETRIES = 5;
/** Each further attempt waits this much longer, so a passing crowd has time to clear. */
const RETRY_GAP_STEP_TICKS = TICKS_PER_SECOND / 4;
/** Wait before starting over when every reachable candidate is merely crowded. */
const CROWDED_WAIT_TICKS = 2 * TICKS_PER_SECOND;
/** A queued villager forgets failed targets this often: felled trees open new ways in. */
const FAILED_FORGET_TICKS = 10 * TICKS_PER_SECOND;
/** Arriving this close (tiles) to a remembered resource is close enough to look around. */
const SEARCH_ARRIVAL_TILES = 2;
/** Live prey runs around — hunters persist much longer. */
const PREY_RETRIES = 60;
/** A gatherer queued at a full node re-scans for a free node every N ticks. */
const BUMP_STAGGER = 5;
/** AoE2: max one gatherer per tree. */
const TREE_SLOTS = 1;
/** Mines/bushes/carcasses: one gatherer per adjacent tile of the node. */
const NODE_SLOTS = 8;
/** Farmers stay crouched for a while, then briefly stand and relocate within the plot. */
const FARM_SHIFT_MIN_SECONDS = 3;
const FARM_SHIFT_SECONDS_SPAN = 8; // inclusive range: 3..10 seconds
/** Static-node workers must visibly reach the resource instead of stopping at a diagonal tile edge. */
export const STATIC_RESOURCE_WORK_REACH = 3 * FP / 8;

type GatherCmd = Extract<Command, { kind: 'gather' }>;

interface TargetView {
  kind: 'node' | 'farm' | 'prey' | 'carcass';
  task: GatherTask;
  resourceType: ResourceType;
  size: number; // footprint (1 except farms)
}

/** What (if anything) `target` currently offers a gatherer of `player`. */
export function classifyGatherTarget(
  state: SimState, target: Entity | undefined, player: PlayerId,
): TargetView | null {
  if (!target) return null;
  if (target.kind === 'resource') {
    const def = gameData.resources[target.defId];
    if (!def || (target.amountLeft ?? 0) <= 0) return null;
    return { kind: 'node', task: def.gatherTask, resourceType: def.resourceType, size: 1 };
  }
  if (target.kind === 'building') {
    const def = gameData.buildings[target.defId];
    if (!def || def.providesFood === undefined) return null;
    if (target.player !== player || target.hp <= 0) return null;
    if ((target.buildProgress ?? 1000) < 1000 || (target.amountLeft ?? 0) <= 0) return null;
    return { kind: 'farm', task: 'farm', resourceType: 'food', size: def.size };
  }
  // units: huntable animals — alive (must be killed first) or carcass (eat it)
  const def = gameData.units[target.defId];
  if (!def?.huntable) return null;
  if (target.hp > 0) {
    if (target.player !== GAIA && target.player !== player) return null; // no eating enemy herds
    return { kind: 'prey', task: 'hunt', resourceType: 'food', size: 1 };
  }
  if ((target.amountLeft ?? 0) <= 0) return null;
  return { kind: 'carcass', task: 'hunt', resourceType: 'food', size: 1 };
}

/** What a retargeting villager is after: the same task, or any source of a resource. */
type GatherWant = { task: GatherTask } | { resourceTypes: readonly ResourceType[] };

function freshInfo(task: GatherTask | null, target: Entity | null): GatherInfo {
  return {
    acc: 0, retries: 0, depositing: false, dropoffId: undefined, nextAttackTick: 0,
    task, lastX: target?.tileX ?? 0, lastY: target?.tileY ?? 0, finishAfterDeposit: false,
  };
}

/** Route static-node workers to the interaction ring, then toward the node itself. */
function orderGatherApproach(
  state: SimState, unitIds: readonly EntityId[], target: Entity, view: TargetView,
): void {
  if (view.kind === 'node') {
    orderMoveToFootprint(state, unitIds, target.tileX, target.tileY, view.size);
    return;
  }
  orderMove(state, [...unitIds], target.x, target.y);
}

/** A gatherer's bookkeeping, created on demand: some jobs arrive as a bare intent. */
export function gatherInfoOf(state: SimState, e: Entity, targetId: EntityId): GatherInfo {
  let info = state.gather.get(e.id);
  if (!info) {
    info = freshInfo(null, state.entities.get(targetId) ?? null);
    state.gather.set(e.id, info);
  }
  return info;
}

/** Put one worker on a live target (bookkeeping only; the caller orders the walk). */
function setGatherJob(state: SimState, e: Entity, target: Entity, view: TargetView): void {
  e.intent = { kind: 'gather', targetId: target.id };
  e.targetId = undefined;
  state.gather.set(e.id, freshInfo(view.task, target));
}

/** Task one worker onto a live target and send it walking. */
export function startGathering(state: SimState, e: Entity, target: Entity): void {
  const view = classifyGatherTarget(state, target, e.player);
  if (!view) return;
  setGatherJob(state, e, target, view);
  orderGatherApproach(state, [e.id], target, view);
}

/**
 * Send one worker to where a resource used to be. It looks around that tile for more of
 * the same type once it gets there, and stops there if it finds none.
 */
export function startGatherSearch(
  state: SimState, e: Entity, targetId: EntityId, type: ResourceType, tileX: number, tileY: number,
): void {
  e.intent = { kind: 'gather', targetId };
  e.targetId = undefined;
  state.gather.set(e.id, {
    ...freshInfo(null, null), lastX: tileX, lastY: tileY, searchType: type,
  });
  orderMove(state, [e.id], tileX * FP + FP / 2, tileY * FP + FP / 2);
}

/** The living worker holding a farm, if any (farms feed exactly one). */
export function farmClaimantOf(
  state: SimState, farm: Entity, player: PlayerId, except?: EntityId,
): EntityId | undefined {
  for (const e of state.entities.values()) {
    if (e.kind === 'unit' && e.id !== except && e.player === player && e.hp > 0
      && e.garrisonedIn === undefined
      && e.intent?.kind === 'gather' && e.intent.targetId === farm.id) return e.id;
  }
  return undefined;
}

/** The complete, on-map resource memory carried by an order, if it has one. */
export function rememberedSpot(
  state: SimState, cmd: RememberedResourceSpot,
): Required<RememberedResourceSpot> | null {
  const { resourceType, tileX, tileY } = cmd;
  if (resourceType === undefined || tileX === undefined || tileY === undefined) return null;
  if (tileX < 0 || tileY < 0 || tileX >= state.map.width || tileY >= state.map.height) return null;
  return { resourceType, tileX, tileY };
}

/** Order onto a resource that is no longer there: walk to where it was and look around. */
function gatherFromMemory(
  state: SimState, cmd: GatherCmd, spot: Required<RememberedResourceSpot>,
): void {
  const movers = [...new Set(cmd.units)].filter((id) => {
    const e = state.entities.get(id);
    return !!e && e.kind === 'unit' && e.player === cmd.player && e.hp > 0
      && e.garrisonedIn === undefined && !!gameData.units[e.defId]?.gather;
  });
  cancelQueuedBuilds(state, movers);
  for (const id of movers) {
    state.fleeing.delete(id);
    state.buildRetries.delete(id);
    state.combat.delete(id);
    state.garrisoning.delete(id);
    startGatherSearch(
      state, state.entities.get(id)!, cmd.targetId, spot.resourceType, spot.tileX, spot.tileY,
    );
  }
}

/** gather command: task every selected worker onto the target and send them walking. */
export function handleGather(state: SimState, cmd: GatherCmd, cancelBuildQueue = true): void {
  const target = state.entities.get(cmd.targetId);
  const view = classifyGatherTarget(state, target, cmd.player);
  if (!target || !view) {
    const spot = !target || target.kind === 'resource' ? rememberedSpot(state, cmd) : null;
    if (spot) gatherFromMemory(state, cmd, spot);
    return;
  }
  const movers: EntityId[] = [];
  const seen = new Set<EntityId>();
  // Farms are single-worker plots. Preserve an existing live claimant; if the
  // plot is free, the first valid worker in this command claims it.
  let farmClaimant = view.kind === 'farm' ? farmClaimantOf(state, target, cmd.player) : undefined;
  const spread: EntityId[] = []; // workers sent to a neighbouring farm instead
  for (const id of cmd.units) {
    if (seen.has(id)) continue;
    seen.add(id);
    const e = state.entities.get(id);
    if (!e || e.kind !== 'unit' || e.player !== cmd.player || e.hp <= 0) continue;
    if (e.garrisonedIn !== undefined) continue;
    if (!gameData.units[e.defId]?.gather) continue; // workers only
    let mine: Entity = target;
    if (view.kind === 'farm') {
      if (farmClaimant !== undefined && farmClaimant !== e.id) {
        // Someone else works this plot: take the nearest own farm nobody works.
        const free: Entity | null = findGatherTargetNear(state, e, { task: 'farm' }, target.tileX, target.tileY);
        if (!free) continue;
        mine = free;
      } else {
        farmClaimant = e.id;
      }
    }
    setGatherJob(state, e, mine, view);
    state.fleeing.delete(id);
    state.buildRetries.delete(id);
    state.combat.delete(id); // an explicit gather order overrides a fight
    state.garrisoning.delete(id);
    if (mine === target) movers.push(id);
    else {
      spread.push(id);
      orderGatherApproach(state, [id], mine, view);
    }
  }
  if (cancelBuildQueue) cancelQueuedBuilds(state, [...movers, ...spread]);
  if (movers.length > 0) orderGatherApproach(state, movers, target, view);
}

/** Deplete a node: trees leave a stump and unblock their tile, everything else vanishes. */
export function depleteResource(state: SimState, e: Entity, events: SimEvent[]): void {
  events.push({ kind: 'resourceDepleted', id: e.id, resourceType: e.resourceType ?? 'food' });
  if (e.kind === 'resource' && e.resourceType === 'wood') {
    stumpify(state, e);
    return;
  }
  removeEntity(state, e.id);
}

/** Nearest own completed, not-yet-failed drop-off accepting `type`. */
function nearestDropoff(
  state: SimState, e: Entity, type: ResourceType, excluded: readonly EntityId[] = [],
): Entity | null {
  let best: Entity | null = null;
  let bestD = Infinity;
  for (const b of state.entities.values()) {
    if (b.kind !== 'building' || b.player !== e.player || b.hp <= 0) continue;
    if (excluded.includes(b.id)) continue;
    if ((b.buildProgress ?? 1000) < 1000) continue;
    const def = gameData.buildings[b.defId];
    if (!def?.dropOffFor?.includes(type)) continue;
    const dx = b.x - e.x, dy = b.y - e.y;
    const dd = dx * dx + dy * dy;
    if (dd < bestD) { bestD = dd; best = b; }
  }
  return best;
}

/** Concurrent-gatherer cap for a target (1 per tree/farm, several per mine/bush). */
function slotCapOf(view: TargetView): number {
  return view.kind === 'farm' ? 1 : view.task === 'wood' ? TREE_SLOTS : NODE_SLOTS;
}

/**
 * Gather-intent count per target for `player`'s other workers (excluding `excludeId`).
 * Counts INTENT (workers en route included), so successive retargets in the same tick
 * see each other's picks and spread instead of piling onto one node.
 */
function countGatherIntents(state: SimState, player: PlayerId, excludeId: EntityId): Map<EntityId, number> {
  const counts = new Map<EntityId, number>();
  for (const u of state.entities.values()) {
    if (u.id === excludeId || u.kind !== 'unit' || u.hp <= 0 || u.player !== player) continue;
    if (u.intent?.kind !== 'gather') continue;
    counts.set(u.intent.targetId, (counts.get(u.intent.targetId) ?? 0) + 1);
  }
  return counts;
}

function retargetRadius(task: GatherTask): number {
  return task === 'wood' ? WOOD_RETARGET_RADIUS
    : task === 'farm' ? FARM_RETARGET_RADIUS : RETARGET_RADIUS;
}

/**
 * Can `player` stand next to this node? Trees deep inside a forest have no open tile
 * around them. With `reachable`, that open tile must also be one the villager can get to.
 */
function hasOpenSide(
  state: SimState, t: Entity, view: TargetView, player: PlayerId, reachable?: Uint8Array,
): boolean {
  if (view.kind !== 'node' && !reachable) return true; // farms and animals never block
  const lo = view.kind === 'node' ? 1 : 0;
  for (let y = t.tileY - lo; y < t.tileY + view.size + lo; y++) {
    for (let x = t.tileX - lo; x < t.tileX + view.size + lo; x++) {
      if (!isTileWalkableForPlayer(state, x, y, player)) continue;
      if (!reachable || reachable[y * state.map.width + x]) return true;
    }
  }
  return false;
}

/**
 * The one "find similar work near this tile" rule, shared by auto-continue, full or
 * unreachable targets, finished drop-off builders, rally points and shelter release.
 * Nodes already claimed to slot capacity by other gatherers' intents rank behind free
 * ones, so a displaced group fans out instead of recreating the pile-up. Farms are only
 * offered when nobody works them.
 */
export function findGatherTargetNear(
  state: SimState, villager: Entity, want: GatherWant, cx: number, cy: number,
  excluded: readonly EntityId[] = [], reachable?: Uint8Array,
): Entity | null {
  const intents = countGatherIntents(state, villager.player, villager.id);
  let bestFree: Entity | null = null;
  let bestFreeD = Infinity;
  let bestOccupied: Entity | null = null;
  let bestOccupiedD = Infinity;
  for (const t of state.entities.values()) {
    const view = classifyGatherTarget(state, t, villager.player);
    if (!view) continue;
    if ('task' in want ? view.task !== want.task
      : !want.resourceTypes.includes(view.resourceType)) continue;
    const dx = t.tileX - cx, dy = t.tileY - cy;
    if (Math.max(Math.abs(dx), Math.abs(dy)) > retargetRadius(view.task)) continue;
    const dd = dx * dx + dy * dy;
    const occupied = view.kind !== 'prey' && (intents.get(t.id) ?? 0) >= slotCapOf(view);
    if (occupied && view.kind === 'farm') continue;
    if (dd >= (occupied ? bestOccupiedD : bestFreeD)) continue;
    if (excluded.includes(t.id)) continue;
    if (!hasOpenSide(state, t, view, villager.player, reachable)) continue;
    if (occupied) { bestOccupiedD = dd; bestOccupied = t; }
    else { bestFreeD = dd; bestFree = t; }
  }
  // Prefer an unclaimed tree, but if every nearby tree already has a lumberjack,
  // queue on the nearest one instead of dropping the woodcutting job entirely.
  return bestFree ?? bestOccupied;
}

/** Own, completed, currently-fallow farm (amountLeft 0) — its farmer waits beside it. */
export function isFallowOwnFarm(state: SimState, target: Entity | undefined, playerId: PlayerId): target is Entity {
  if (!target || target.kind !== 'building' || target.player !== playerId || target.hp <= 0) return false;
  if (gameData.buildings[target.defId]?.providesFood === undefined) return false;
  if ((target.buildProgress ?? 1000) < 1000) return false;
  return (target.amountLeft ?? 0) <= 0;
}

/** Drop the task entirely: clear intent + bookkeeping, stand down (any load is kept). */
function release(state: SimState, e: Entity): void {
  e.intent = undefined;
  state.gather.delete(e.id);
  state.motion.delete(e.id);
  e.activity = 'idle';
}

function startDeposit(state: SimState, e: Entity, info: GatherInfo): void {
  if (!e.carrying || e.carrying.amount <= 0) return;
  // A fresh carried load gets a fresh set of routing candidates. Failed choices
  // are remembered only while finding a bank for this load.
  info.failedDropoffIds = undefined;
  const drop = nearestDropoff(state, e, e.carrying.type);
  if (!drop) { release(state, e); return; } // nowhere to bank it: hold the load, idle
  info.depositing = true;
  info.dropoffId = drop.id;
  info.retries = 0;
  info.farmRepositioning = undefined;
  info.nextFarmMoveTick = undefined;
  const size = gameData.buildings[drop.defId]?.size ?? 1;
  orderMoveToFootprint(state, [e.id], drop.tileX, drop.tileY, size);
  e.activity = 'carrying';
}

function onTargetLost(state: SimState, e: Entity, info: GatherInfo): void {
  const next = info.task
    ? findGatherTargetNear(
      state, e, { task: info.task }, info.lastX, info.lastY, info.failedTargetIds,
    )
    : null;
  if (next) { retarget(state, e, info, next); return; }
  finishJob(state, e, info);
}

/** Move an ongoing job to another live target. */
function retarget(state: SimState, e: Entity, info: GatherInfo, next: Entity): void {
  e.intent = { kind: 'gather', targetId: next.id };
  info.retries = 0;
  info.nextRetryTick = undefined;
  info.depositing = false;
  orderGatherApproach(state, [e.id], next, classifyGatherTarget(state, next, e.player)!);
}

/** Nothing left to work on: bank any load, then stand down. */
function finishJob(state: SimState, e: Entity, info: GatherInfo): void {
  if (e.carrying && e.carrying.amount > 0) {
    info.finishAfterDeposit = true;
    startDeposit(state, e, info);
    return;
  }
  release(state, e);
}

/** Bring home whatever the villager still carries from a job that is over. */
export function deliverLoad(
  state: SimState, e: Entity, targetId: EntityId, task: GatherTask, tileX: number, tileY: number,
): void {
  if (!e.carrying || e.carrying.amount <= 0) return;
  const info: GatherInfo = { ...freshInfo(task, null), lastX: tileX, lastY: tileY };
  e.intent = { kind: 'gather', targetId };
  state.gather.set(e.id, info);
  finishJob(state, e, info);
}

/**
 * The current target could not be approached. Try the next one nearby that this villager
 * can really walk to. If all of those failed too they are only crowded, so keep the job
 * and start over shortly; give the job up only when nothing is reachable.
 */
function onTargetUnreachable(state: SimState, e: Entity, info: GatherInfo, target: Entity): void {
  const failed = info.failedTargetIds ?? [];
  if (!failed.includes(target.id)) failed.push(target.id);
  info.failedTargetIds = failed;
  const want: GatherWant = { task: info.task! };
  const reachable = reachableTiles(state, e.player, e.tileX, e.tileY);
  const search = (excluded: readonly EntityId[]): Entity | null =>
    findGatherTargetNear(state, e, want, info.lastX, info.lastY, excluded, reachable);
  const next = search(failed);
  if (next) { retarget(state, e, info, next); return; }
  const crowded = search([]);
  if (crowded) {
    info.failedTargetIds = undefined;
    info.retries = 0;
    info.nextRetryTick = state.tick + CROWDED_WAIT_TICKS;
    e.intent = { kind: 'gather', targetId: crowded.id };
    e.activity = 'idle';
    return;
  }
  finishJob(state, e, info);
}

/** Every drop-off failed: true when one is reachable after all, so it was only crowded. */
function anyDropoffReachable(state: SimState, e: Entity, type: ResourceType): boolean {
  const reachable = reachableTiles(state, e.player, e.tileX, e.tileY);
  const { width, height } = state.map;
  for (const b of state.entities.values()) {
    if (b.kind !== 'building' || b.player !== e.player || b.hp <= 0) continue;
    if ((b.buildProgress ?? 1000) < 1000) continue;
    const def = gameData.buildings[b.defId];
    if (!def?.dropOffFor?.includes(type)) continue;
    for (let y = Math.max(0, b.tileY - 1); y <= Math.min(height - 1, b.tileY + def.size); y++) {
      for (let x = Math.max(0, b.tileX - 1); x <= Math.min(width - 1, b.tileX + def.size); x++) {
        if (reachable[y * width + x]) return true;
      }
    }
  }
  return false;
}

/** Walking to a resource that is no longer there; look around for more on arrival. */
function stepSearch(state: SimState, e: Entity, info: GatherInfo, type: ResourceType): void {
  const away = Math.max(Math.abs(e.tileX - info.lastX), Math.abs(e.tileY - info.lastY));
  if (away > SEARCH_ARRIVAL_TILES) {
    if (state.motion.has(e.id)) return;
    if (info.retries < STATIC_RETRIES) {
      if (state.tick < (info.nextRetryTick ?? 0)) return;
      info.retries++;
      info.nextRetryTick = state.tick + info.retries * RETRY_GAP_STEP_TICKS;
      orderMove(state, [e.id], info.lastX * FP + FP / 2, info.lastY * FP + FP / 2);
      return;
    }
  }
  info.searchType = undefined;
  const next = findGatherTargetNear(
    state, e, { resourceTypes: [type] }, info.lastX, info.lastY, [],
    reachableTiles(state, e.player, e.tileX, e.tileY),
  );
  if (next) { retarget(state, e, info, next); return; }
  // Nothing here: finish the walk as a plain move and stop on the spot.
  e.intent = undefined;
  state.gather.delete(e.id);
  if (!state.motion.has(e.id)) e.activity = 'idle';
}

function stepDeposit(state: SimState, e: Entity, info: GatherInfo, events: SimEvent[]): void {
  if (!e.carrying || e.carrying.amount <= 0) {
    info.depositing = false;
    info.dropoffId = undefined;
    return;
  }
  let drop = info.dropoffId !== undefined ? state.entities.get(info.dropoffId) : undefined;
  const def = drop ? gameData.buildings[drop.defId] : undefined;
  const valid = drop && def && drop.kind === 'building' && drop.player === e.player &&
    drop.hp > 0 && (drop.buildProgress ?? 1000) >= 1000 && def.dropOffFor?.includes(e.carrying.type);
  if (!valid) {
    const next = nearestDropoff(state, e, e.carrying.type, info.failedDropoffIds);
    if (!next) { release(state, e); return; }
    info.dropoffId = next.id;
    info.retries = 0;
    const nextSize = gameData.buildings[next.defId]?.size ?? 1;
    orderMoveToFootprint(state, [e.id], next.tileX, next.tileY, nextSize);
    e.activity = 'carrying';
    return;
  }
  drop = drop!;
  const size = gameData.buildings[drop.defId]?.size ?? 1;
  if (adjacentToFootprint(e, drop.tileX, drop.tileY, size)) {
    state.motion.delete(e.id);
    const player = state.players[e.player];
    player.stockpile[e.carrying.type] += e.carrying.amount;
    events.push({ kind: 'resourceDropped', player: e.player, type: e.carrying.type, amount: e.carrying.amount });
    e.carrying = undefined;
    info.depositing = false;
    info.dropoffId = undefined;
    info.failedDropoffIds = undefined;
    info.retries = 0;
    if (info.finishAfterDeposit) { release(state, e); return; }
    // head back to the node (revalidated — retarget path runs if it died meanwhile)
    const intent = e.intent;
    const target = intent?.kind === 'gather' ? state.entities.get(intent.targetId) : undefined;
    const targetView = target ? classifyGatherTarget(state, target, e.player) : null;
    if (target && targetView) {
      orderGatherApproach(state, [e.id], target, targetView);
    } else if (isFallowOwnFarm(state, target, e.player)) {
      orderMove(state, [e.id], target.x, target.y); // walk back and wait for the reseed
    } else {
      onTargetLost(state, e, info);
    }
    return;
  }
  if (!state.motion.has(e.id)) {
    if (state.tick < (info.nextRetryTick ?? 0)) return;
    if (info.retries >= STATIC_RETRIES) {
      const failed = info.failedDropoffIds ?? [];
      if (!failed.includes(drop.id)) failed.push(drop.id);
      info.failedDropoffIds = failed;
      const next = nearestDropoff(state, e, e.carrying.type, failed);
      if (!next) {
        if (!anyDropoffReachable(state, e, e.carrying.type)) { release(state, e); return; }
        info.failedDropoffIds = undefined;
        info.retries = 0;
        info.nextRetryTick = state.tick + CROWDED_WAIT_TICKS;
        return;
      }
      info.dropoffId = next.id;
      info.retries = 0;
      const nextSize = gameData.buildings[next.defId]?.size ?? 1;
      orderMoveToFootprint(state, [e.id], next.tileX, next.tileY, nextSize);
      e.activity = 'carrying';
      return;
    }
    info.retries++;
    info.nextRetryTick = state.tick + info.retries * RETRY_GAP_STEP_TICKS;
    orderMoveToFootprint(state, [e.id], drop.tileX, drop.tileY, size);
  }
  if (e.activity === 'moving') e.activity = 'carrying'; // renderer: carry walk
}

function strike(state: SimState, e: Entity, info: GatherInfo, prey: Entity, events: SimEvent[]): void {
  state.motion.delete(e.id);
  e.facing = facingFromDelta(prey.x - e.x, prey.y - e.y);
  e.activity = 'attacking';
  if (state.tick < info.nextAttackTick) return;
  const def = gameData.units[e.defId]!;
  info.nextAttackTick = state.tick + Math.max(1, Math.round(def.rof * TICKS_PER_SECOND));
  applyHit(state, e, prey, meleeDamage(def, gameData.units[prey.defId]), events);
}

function approach(state: SimState, e: Entity, info: GatherInfo, target: Entity, view: TargetView): void {
  if (state.motion.has(e.id)) {
    if (view.kind === 'prey') {
      // prey drifts: re-aim when the current walk target went stale
      const m = state.motion.get(e.id)!;
      const dx = m.targetX - target.x, dy = m.targetY - target.y;
      if (dx * dx + dy * dy > 2 * FP * (2 * FP)) orderMove(state, [e.id], target.x, target.y);
    }
    return;
  }
  if (state.tick < (info.nextRetryTick ?? 0)) return;
  const cap = view.kind === 'prey' ? PREY_RETRIES : STATIC_RETRIES;
  if (info.retries >= cap || !hasOpenSide(state, target, view, e.player)) {
    onTargetUnreachable(state, e, info, target);
    return;
  }
  info.retries++;
  // prey keeps moving, so a hunter re-aims at once
  if (view.kind !== 'prey') info.nextRetryTick = state.tick + info.retries * RETRY_GAP_STEP_TICKS;
  orderGatherApproach(state, [e.id], target, view);
}

/** Completed farms are walkable; harvesting must still happen on their own plot. */
function insideFootprint(e: Entity, target: Entity, size: number): boolean {
  return e.tileX >= target.tileX && e.tileX < target.tileX + size
    && e.tileY >= target.tileY && e.tileY < target.tileY + size;
}

/** Next deterministic point inside a completed farm's traversable footprint. */
function nextFarmWorkPoint(
  farm: Entity,
  size: number,
  info: GatherInfo,
  villagerId: EntityId,
): { x: number; y: number } {
  const far = Math.max(0.5, size - 0.5);
  const mid = size / 2;
  const spots = [
    [0.5, 0.5], [far, 0.5], [far, far], [0.5, far], [mid, mid],
  ] as const;
  const index = info.farmSpotIndex ?? (villagerId % spots.length);
  const [dx, dy] = spots[index % spots.length];
  info.farmSpotIndex = (index + 1) % spots.length;
  return { x: (farm.tileX + dx) * FP, y: (farm.tileY + dy) * FP };
}

/**
 * Deterministic visual timing without consuming the gameplay RNG stream. Each
 * villager/spot pair gets a repeatable 3–10 second work spell, so a field of
 * farmers looks irregular while replays and lockstep hashes remain identical.
 */
function nextFarmShiftDelay(villagerId: EntityId, spotIndex = 0): number {
  let mixed = Math.imul(villagerId ^ 0x9e3779b9, 0x85ebca6b);
  mixed = Math.imul(mixed ^ spotIndex, 0xc2b2ae35);
  mixed ^= mixed >>> 16;
  const seconds = FARM_SHIFT_MIN_SECONDS + ((mixed >>> 0) % FARM_SHIFT_SECONDS_SPAN);
  return seconds * TICKS_PER_SECOND;
}

function stepWorker(
  state: SimState, e: Entity, info: GatherInfo, slots: Map<EntityId, number>,
  farmClaims: Map<EntityId, EntityId>, events: SimEvent[],
): void {
  if (info.yielding) {
    // Walking off a building site (construction.ts) outranks work. Going straight back
    // could re-enter the still-open site and keep it from ever starting.
    const site = state.entities.get(info.yielding.siteId);
    if (site?.foundationPendingClearance && state.tick < info.yielding.until) return;
    info.yielding = undefined;
    info.retries = 0;
    info.nextRetryTick = undefined;
  }
  if (info.depositing) { stepDeposit(state, e, info, events); return; }
  if (info.searchType !== undefined) { stepSearch(state, e, info, info.searchType); return; }

  const intent = e.intent as Extract<NonNullable<Entity['intent']>, { kind: 'gather' }>;
  const target = state.entities.get(intent.targetId);
  const view = classifyGatherTarget(state, target, e.player);
  if (!target || !view) {
    // AoE2 farm lifecycle: an EXPIRED farm keeps its farmer. Bank any load, then wait
    // beside the fallow plot so an auto/manual reseed resumes them without new orders.
    if (isFallowOwnFarm(state, target, e.player)) {
      info.task = 'farm';
      info.lastX = target.tileX;
      info.lastY = target.tileY;
      if (e.carrying && e.carrying.amount > 0) { startDeposit(state, e, info); return; }
      const size = gameData.buildings[target.defId]?.size ?? 1;
      if (!adjacentToFootprint(e, target.tileX, target.tileY, size)) {
        if (!state.motion.has(e.id)) {
          if (state.tick < (info.nextRetryTick ?? 0)) return;
          if (info.retries >= STATIC_RETRIES) { onTargetUnreachable(state, e, info, target); return; }
          info.retries++;
          info.nextRetryTick = state.tick + info.retries * RETRY_GAP_STEP_TICKS;
          orderMove(state, [e.id], target.x, target.y);
        }
        return;
      }
      info.retries = 0;
      state.motion.delete(e.id);
      e.activity = 'idle';
      return;
    }
    onTargetLost(state, e, info);
    return;
  }

  info.task = view.task;
  info.lastX = target.tileX;
  info.lastY = target.tileY;
  if (view.kind !== 'farm') {
    info.farmRepositioning = undefined;
    info.nextFarmMoveTick = undefined;
  }

  if (view.kind === 'farm') {
    // Stable ownership across deposit trips: a queued legacy worker never
    // starts harvesting merely because the real farmer is walking to the TC.
    const claimant = farmClaims.get(target.id);
    if (claimant !== e.id) {
      if ((state.tick + e.id) % BUMP_STAGGER === 0) {
        const free = findGatherTargetNear(
          state, e, { task: 'farm' }, target.tileX, target.tileY, info.failedTargetIds,
        );
        if (free) { retarget(state, e, info, free); return; }
      }
      state.motion.delete(e.id);
      e.activity = 'idle';
      return;
    }
  }

  const stats = resolveUnitStats(state, e.player, e.defId);
  const capacity = stats.carry[view.task] ?? Number.MAX_SAFE_INTEGER;
  if (e.carrying && e.carrying.type === view.resourceType && e.carrying.amount >= capacity) {
    startDeposit(state, e, info);
    return;
  }

  const atWorkFace = view.kind === 'farm'
    ? insideFootprint(e, target, view.size)
    : view.kind === 'node'
      ? distToFootprintFp(e.x, e.y, target.tileX, target.tileY, view.size)
        <= STATIC_RESOURCE_WORK_REACH
      : adjacentToFootprint(e, target.tileX, target.tileY, view.size);
  if (!atWorkFace) {
    approach(state, e, info, target, view);
    return;
  }
  info.retries = 0;

  if (view.kind === 'prey') { strike(state, e, info, target, events); return; }

  // slot etiquette: 1 per tree/farm, several per mine/bush/carcass
  const slotCap = slotCapOf(view);
  const used = slots.get(target.id) ?? 0;
  if (used >= slotCap) {
    // AoE2 lumberjack etiquette: bump to a nearby free same-task node instead of
    // idling (staggered scan — the intent-count sweep is O(entities))
    if ((state.tick + e.id) % FAILED_FORGET_TICKS === 0) info.failedTargetIds = undefined;
    if ((state.tick + e.id) % BUMP_STAGGER === 0) {
      const next = findGatherTargetNear(
        state, e, { task: view.task }, target.tileX, target.tileY, info.failedTargetIds,
      );
      if (next && next.id !== target.id) { retarget(state, e, info, next); return; }
    }
    // nothing free nearby: queue politely beside the node until the slot frees
    state.motion.delete(e.id);
    e.activity = 'idle';
    return;
  }
  slots.set(target.id, used + 1);
  info.failedTargetIds = undefined;
  info.nextRetryTick = undefined;

  if (view.kind === 'farm') {
    if (info.farmRepositioning && !state.motion.has(e.id)) {
      info.farmRepositioning = undefined;
      info.nextFarmMoveTick = state.tick + nextFarmShiftDelay(e.id, info.farmSpotIndex);
    }
    if (!info.farmRepositioning) {
      info.nextFarmMoveTick ??= state.tick + nextFarmShiftDelay(e.id, info.farmSpotIndex);
      if (state.tick >= info.nextFarmMoveTick) {
        const spot = nextFarmWorkPoint(target, view.size, info, e.id);
        info.farmRepositioning = true;
        orderMove(state, [e.id], spot.x, spot.y);
      }
    }
  }

  // A farmer keeps producing during the brief visual reposition, preserving the
  // reference gather rate. Other workers remain stationary at their work face.
  if (!info.farmRepositioning) {
    state.motion.delete(e.id);
    e.activity = 'gathering';
    e.facing = facingFromDelta(target.x - e.x, target.y - e.y);
  }
  const rate = Math.round((stats.gather[view.task] ?? 0) * RES_SCALE);
  if (rate <= 0) { release(state, e); return; }
  if (e.carrying && e.carrying.type !== view.resourceType) e.carrying = undefined; // switched tasks: old load is lost

  // Economy speed accelerates productive work, not locomotion. Villagers still
  // walk to the node/drop-off through the normal movement system, but each
  // stationary work tick accrues the same deterministic 1x/2x/4x multiplier as
  // construction, training, and research.
  info.acc += rate * state.productionSpeed;
  while (info.acc >= ACC_PER_UNIT && (target.amountLeft ?? 0) > 0
    && (!e.carrying || e.carrying.amount < capacity)) {
    info.acc -= ACC_PER_UNIT;
    target.amountLeft = (target.amountLeft ?? 0) - 1;
    if (!e.carrying) e.carrying = { type: view.resourceType, amount: 0 };
    e.carrying.amount++;
  }
  if (info.acc > ACC_PER_UNIT) info.acc = ACC_PER_UNIT; // no banking while capped/empty

  if ((target.amountLeft ?? 0) <= 0) {
    if (view.kind === 'farm') onFarmExhausted(state, target, events);
    else depleteResource(state, target, events);
  }
  if (e.carrying && e.carrying.amount >= capacity) startDeposit(state, e, info);
}

/** Per-tick gathering pass (after movement, so same-tick arrivals start working). */
export function tickGathering(state: SimState, events: SimEvent[]): void {
  // lazy cleanup for units that lost their gather intent (stop/move/build/flee/death)
  for (const [id] of state.gather) {
    const e = state.entities.get(id);
    if (!e || e.hp <= 0 || e.intent?.kind !== 'gather') state.gather.delete(id);
  }
  // per-tick slot claims, first come (insertion order) first served — deterministic
  const slots = new Map<EntityId, number>();
  const farmClaims = new Map<EntityId, EntityId>();
  for (const e of state.entities.values()) {
    if (e.kind !== 'unit' || e.hp <= 0 || e.garrisonedIn !== undefined
      || e.intent?.kind !== 'gather') continue;
    const target = state.entities.get(e.intent.targetId);
    if (target?.kind === 'building' && gameData.buildings[target.defId]?.providesFood !== undefined
      && !farmClaims.has(target.id)) farmClaims.set(target.id, e.id);
  }
  for (const e of state.entities.values()) {
    if (e.kind !== 'unit' || e.hp <= 0 || e.garrisonedIn !== undefined) continue;
    if (e.intent?.kind !== 'gather') continue;
    stepWorker(state, e, gatherInfoOf(state, e, e.intent.targetId), slots, farmClaims, events);
  }
}
