// Construction: the build command pays the full cost up front, drops a blocking
// foundation (buildProgress 0), clears units from its footprint at walking speed,
// and sends the ordered villagers to raise it only after the site is empty.
// Builders standing adjacent to the footprint accrue progress AoE2-style
// (time with N builders = 3T / (N + 2), see docs/AOE2_REFERENCE.md); completion
// recomputes pop caps and emits buildingComplete. Deleting a foundation refunds
// the unbuilt fraction of what was paid.

import { gameData } from '@bf/data';
import type { BuildingDef } from '@bf/data';
import { AGES, FP, GAIA, TICKS_PER_SECOND } from './types';
import type { AgeId, Command, Entity, EntityId, PlayerId, SimEvent, Stockpile } from './types';
import type { SimState } from './internal';
import { facingFromDelta, isTileWalkable } from './internal';
import {
  activateFoundationFootprint, recomputePopCap,
  releaseCompletedFarmFootprint, spawnEntity,
} from './entities';
import { orderMove, orderMoveToFootprint } from './path';
import { findGatherTargetNear, gatherInfoOf, startGathering } from './gather';

/** buildRate is a float factor in the data (villager = 1); scale to integers for determinism. */
const RATE_SCALE = 10;
/** Longest a displaced gatherer waits beside a building site before going back to work. */
const YIELD_MAX_TICKS = 5 * TICKS_PER_SECOND;
type BuildCmd = Extract<Command, { kind: 'build' }>;

/** Any explicit non-queued order cancels a villager's pending Shift-build chain. */
export function cancelQueuedBuilds(state: SimState, builderIds: readonly EntityId[]): void {
  if (builderIds.length === 0) return;
  const cancelled = new Set(builderIds);
  for (const site of state.foundations.values()) {
    if (!site.queuedBuilders) continue;
    site.queuedBuilders = site.queuedBuilders.filter((id) => !cancelled.has(id));
    if (site.queuedBuilders.length === 0) site.queuedBuilders = undefined;
  }
}

/**
 * GDD: "extra TCs unlock in Castle Age". The Town Center DEF is age 'dark' (one exists at
 * game start), but CONSTRUCTING a new one is gated to castle age. Sim-side override so the
 * gate holds for every command source (HUD, AI, replays).
 */
const BUILD_AGE_OVERRIDES: Partial<Record<string, AgeId>> = { townCenter: 'castle' };

/** Index into AGES of the age required to construct the building (>= the def's availability age). */
export function buildAgeIndex(def: BuildingDef): number {
  const override = BUILD_AGE_OVERRIDES[def.id];
  return Math.max(AGES.indexOf(def.age), override ? AGES.indexOf(override) : 0);
}

/**
 * Non-age construction gates from the def: prerequisite buildings (completed, own —
 * e.g. Farm needs a Mill, Stable needs a Barracks) and prerequisite techs
 * (tower upgrades). Shared by handleBuild and Game.canPlace.
 */
export function hasBuildPrereqs(state: SimState, playerId: PlayerId, def: BuildingDef): boolean {
  const player = state.players[playerId];
  if (!player) return false;
  if (state.enabledBuildings[playerId]?.has(def.id)) return true; // enableBuilding override
  if (def.requiresTech && !player.researchedTechs.includes(def.requiresTech)) return false;
  if (def.requiresBuildings) {
    for (const req of def.requiresBuildings) {
      let ok = false;
      for (const e of state.entities.values()) {
        if (e.kind === 'building' && e.player === playerId && e.defId === req &&
          e.hp > 0 && (e.buildProgress ?? 1000) >= 1000) { ok = true; break; }
      }
      if (!ok) return false;
    }
  }
  return true;
}

/**
 * AoE2-style placement rule: a rival's (non-Gaia, non-own) living unit standing on the
 * footprint blocks placement. One player's command must never move another player's units
 * or cancel their orders, so we reject instead of nudging them.
 */
export function rivalUnitOnFootprint(
  state: SimState, player: PlayerId, tileX: number, tileY: number, size: number,
): boolean {
  // circle bounding box == footprint bounds; queryCircle is coarse (cell-level), filter by tile
  const half = (size * FP) / 2;
  const ids: EntityId[] = [];
  state.unitsGrid.queryCircle(tileX * FP + half, tileY * FP + half, half, ids);
  for (const id of ids) {
    const e = state.entities.get(id);
    if (!e || e.kind !== 'unit' || e.hp <= 0 || e.garrisonedIn !== undefined) continue;
    if (e.player === player || e.player === GAIA) continue;
    if (e.tileX < tileX || e.tileX >= tileX + size || e.tileY < tileY || e.tileY >= tileY + size) continue;
    return true;
  }
  return false;
}

/**
 * Building footprints always reserve placement space. This explicit check matters
 * for clearance-pending foundations and completed farms, which intentionally do not
 * block unit movement and therefore are absent from the walkability blocker grid.
 */
export function buildingFootprintOverlaps(
  state: SimState, tileX: number, tileY: number, size: number,
): boolean {
  for (const e of state.entities.values()) {
    if (e.kind !== 'building' || e.hp <= 0) continue;
    const otherSize = gameData.buildings[e.defId]?.size ?? 1;
    if (tileX < e.tileX + otherSize && tileX + size > e.tileX
      && tileY < e.tileY + otherSize && tileY + size > e.tileY) return true;
  }
  return false;
}

function pay(s: Stockpile, cost: { food?: number; wood?: number; gold?: number; stone?: number }): boolean {
  const food = cost.food ?? 0, wood = cost.wood ?? 0, gold = cost.gold ?? 0, stone = cost.stone ?? 0;
  if (s.food < food || s.wood < wood || s.gold < gold || s.stone < stone) return false;
  s.food -= food; s.wood -= wood; s.gold -= gold; s.stone -= stone;
  return true;
}

function unitsOnFootprint(state: SimState, tileX: number, tileY: number, size: number): Entity[] {
  const half = (size * FP) / 2;
  const ids: EntityId[] = [];
  const out: Entity[] = [];
  // The spatial index only offers circle queries, so cover the square's corners
  // with its circumradius and then apply the exact tile bounds below. Using only
  // `half` misses corner occupants in 4x4+ footprints.
  state.unitsGrid.queryCircle(
    tileX * FP + half,
    tileY * FP + half,
    Math.ceil(half * Math.SQRT2),
    ids,
  );
  for (const id of ids) {
    const e = state.entities.get(id);
    if (!e || e.kind !== 'unit' || e.hp <= 0 || e.garrisonedIn !== undefined) continue;
    if (e.tileX < tileX || e.tileX >= tileX + size || e.tileY < tileY || e.tileY >= tileY + size) continue;
    out.push(e);
  }
  return out;
}

/** Deterministic free destinations around a footprint, nearest ring first. */
function footprintRingTiles(
  state: SimState, tileX: number, tileY: number, size: number, maxRing = 4,
): Array<{ x: number; y: number }> {
  const spots: Array<{ x: number; y: number }> = [];
  for (let ring = 1; ring <= maxRing; ring++) {
    const x0 = tileX - ring, y0 = tileY - ring;
    const x1 = tileX + size - 1 + ring, y1 = tileY + size - 1 + ring;
    // Same camera-facing order as normal building ejection, but keep every free
    // tile so a crowd does not get compressed onto one point.
    for (let x = x0; x <= x1; x++) if (isTileWalkable(state, x, y1)) spots.push({ x, y: y1 });
    for (let y = y1 - 1; y >= y0; y--) if (isTileWalkable(state, x1, y)) spots.push({ x: x1, y });
    for (let x = x1 - 1; x >= x0; x--) if (isTileWalkable(state, x, y0)) spots.push({ x, y: y0 });
    for (let y = y0 + 1; y <= y1 - 1; y++) if (isTileWalkable(state, x0, y)) spots.push({ x: x0, y });
    if (spots.length > 0) break;
  }
  return spots;
}

/** Walk occupants to distinct footprint-ring tiles; no position is rewritten. */
function walkUnitsOffFootprint(
  state: SimState,
  units: Entity[],
  site: Entity,
  size: number,
): void {
  const { tileX, tileY } = site;
  const available = footprintRingTiles(state, tileX, tileY, size);
  if (available.length === 0 || units.length === 0) return;
  const assignments = new Map<string, { spot: { x: number; y: number }; ids: EntityId[] }>();
  for (const e of units) {
    // Leaving a newly reserved building site takes priority over combat/reflex paths.
    state.combat.delete(e.id);
    state.garrisoning.delete(e.id);
    e.intent ??= state.fleeing.get(e.id)?.savedIntent;
    state.fleeing.delete(e.id);
    e.targetId = undefined;
    // Preserve every construction assignment, including a builder who happened
    // to be standing here while raising a DIFFERENT foundation. The clearance
    // walk is temporary; once outside, tickConstruction sends that villager back
    // to the remembered site. Gatherers keep their job as well; the gathering pass
    // leaves them alone until the site is clear. Other jobs are cancelled so they
    // cannot overwrite the mandatory exit later in this tick.
    if (e.intent?.kind === 'gather') {
      gatherInfoOf(state, e, e.intent.targetId).yielding = {
        siteId: site.id, until: state.tick + YIELD_MAX_TICKS,
      };
    } else if (e.intent?.kind !== 'build') {
      e.intent = undefined;
      state.gather.delete(e.id);
      state.buildRetries.delete(e.id);
    }

    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < available.length; i++) {
      const dx = available[i].x * FP + FP / 2 - e.x;
      const dy = available[i].y * FP + FP / 2 - e.y;
      const dd = dx * dx + dy * dy;
      if (dd < bestD) { bestD = dd; best = i; }
    }
    const [spot] = available.splice(best, 1);
    const key = `${spot.x},${spot.y}`;
    const assignment = assignments.get(key);
    if (assignment) assignment.ids.push(e.id);
    else assignments.set(key, { spot, ids: [e.id] });
    if (available.length === 0) available.push(...footprintRingTiles(state, tileX, tileY, size));
  }
  // One group search per occupied exit tile, rather than one full-map search per
  // unit when a large army happens to overlap a Castle/TC placement.
  for (const { spot, ids } of assignments.values()) {
    orderMove(state, ids, spot.x * FP + FP / 2, spot.y * FP + FP / 2);
  }
}

export function handleBuild(state: SimState, cmd: BuildCmd, events: SimEvent[]): void {
  const def = gameData.buildings[cmd.defId];
  const player = state.players[cmd.player];
  if (!def || !player) return;
  const enabled = state.enabledBuildings[cmd.player]?.has(cmd.defId) === true;
  if (!enabled && buildAgeIndex(def) > AGES.indexOf(player.age)) return;
  if (!hasBuildPrereqs(state, cmd.player, def)) return;
  const civ = gameData.civs[player.setup.civ];
  if (!enabled && civ && civ.disabled.includes(cmd.defId)) return;

  // builders: owned, alive, un-garrisoned units that can actually build (villagers)
  const builders: Entity[] = [];
  const seen = new Set<EntityId>();
  for (const id of cmd.units) {
    if (seen.has(id)) continue;
    seen.add(id);
    const e = state.entities.get(id);
    if (!e || e.kind !== 'unit' || e.player !== cmd.player || e.hp <= 0) continue;
    if (e.garrisonedIn !== undefined) continue;
    if (!(gameData.units[e.defId]?.buildRate)) continue;
    builders.push(e);
  }
  if (builders.length === 0) return;

  // full footprint must be placeable and free of rival units (mirrors Game.canPlace)
  for (let dy = 0; dy < def.size; dy++) {
    for (let dx = 0; dx < def.size; dx++) {
      if (!isTileWalkable(state, cmd.tileX + dx, cmd.tileY + dy)) return;
    }
  }
  if (rivalUnitOnFootprint(state, cmd.player, cmd.tileX, cmd.tileY, def.size)) return;
  if (buildingFootprintOverlaps(state, cmd.tileX, cmd.tileY, def.size)) return;

  if (!pay(player.stockpile, def.cost)) return;

  const occupants = unitsOnFootprint(state, cmd.tileX, cmd.tileY, def.size)
    .filter((e) => e.player === cmd.player || e.player === GAIA);
  const foundation = spawnEntity(state, {
    defId: cmd.defId, player: cmd.player, tileX: cmd.tileX, tileY: cmd.tileY, buildProgress: 0,
    deferBlocking: occupants.length > 0,
    requestId: cmd.requestId,
  });
  if (!foundation) {
    player.stockpile.food += def.cost.food ?? 0;
    player.stockpile.wood += def.cost.wood ?? 0;
    player.stockpile.gold += def.cost.gold ?? 0;
    player.stockpile.stone += def.cost.stone ?? 0;
    return;
  }

  const ticks = Math.max(1, Math.round(def.buildTime * TICKS_PER_SECOND));
  // Shift-builds only queue builders who are already raising another live
  // foundation. Everyone else starts this first placement immediately.
  const queuedBuilders = cmd.queue
    ? builders.filter((b) => {
      const buildingNow = b.intent?.kind === 'build' && state.foundations.has(b.intent.targetId);
      const alreadyQueued = [...state.foundations.values()]
        .some((site) => site.queuedBuilders?.includes(b.id));
      return buildingNow || alreadyQueued;
    })
    : [];
  const queuedIds = new Set(queuedBuilders.map((b) => b.id));
  const activeBuilders = builders.filter((b) => !queuedIds.has(b.id));
  if (!cmd.queue) cancelQueuedBuilds(state, builders.map((b) => b.id));
  state.foundations.set(foundation.id, {
    acc: 0,
    accNeeded: 3 * ticks * RATE_SCALE,
    paid: {
      food: def.cost.food ?? 0, wood: def.cost.wood ?? 0,
      gold: def.cost.gold ?? 0, stone: def.cost.stone ?? 0,
    },
    ...(queuedBuilders.length > 0 ? { queuedBuilders: queuedBuilders.map((b) => b.id) } : {}),
  });
  events.push({ kind: 'buildingPlaced', id: foundation.id, defId: foundation.defId, player: foundation.player });

  for (const b of activeBuilders) {
    b.intent = { kind: 'build', targetId: foundation.id };
    b.targetId = undefined;
    state.buildRetries.delete(b.id);
    state.combat.delete(b.id);
    state.garrisoning.delete(b.id);
    state.gather.delete(b.id);
    state.fleeing.delete(b.id);
  }
  if (foundation.foundationPendingClearance) {
    // Everyone physically exits first; builders outside the footprint wait on the
    // same ring rather than entering the still-soft foundation and starting early.
    const waiters = new Map(activeBuilders.map((b) => [b.id, b]));
    for (const e of occupants) waiters.set(e.id, e);
    walkUnitsOffFootprint(
      state, [...waiters.values()], foundation, def.size,
    );
  } else {
    orderMoveToFootprint(
      state, activeBuilders.map((b) => b.id), foundation.tileX, foundation.tileY, def.size,
    );
  }
}

/** Per-tick: builders raise adjacent foundations; finished sites come online. */
export function tickConstruction(state: SimState, events: SimEvent[]): void {
  // 0) A placed foundation stays non-solid and at 0% until every unit has walked
  // beyond its footprint. Only then block the tiles and invite its builders in.
  for (const id of state.foundations.keys()) {
    const site = state.entities.get(id);
    if (!site?.foundationPendingClearance) continue;
    const size = gameData.buildings[site.defId]?.size ?? 1;
    const occupants = unitsOnFootprint(state, site.tileX, site.tileY, size);
    if (occupants.length > 0) {
      // A foundation may wait for a rival who enters later, but one player's
      // construction command must never redirect another player's unit.
      const stopped = occupants.filter((e) =>
        (e.player === site.player || e.player === GAIA) && !state.motion.has(e.id));
      walkUnitsOffFootprint(state, stopped, site, size);
      continue;
    }
    activateFoundationFootprint(state, site);
    const builders: EntityId[] = [];
    for (const e of state.entities.values()) {
      if (e.kind === 'unit' && e.intent?.kind === 'build' && e.intent.targetId === site.id) builders.push(e.id);
    }
    orderMoveToFootprint(state, builders, site.tileX, site.tileY, size);
  }

  // 1) resolve builder intents -> scaled build-rate sum per foundation
  const ratesOf = new Map<EntityId, number>();
  for (const e of state.entities.values()) {
    if (e.kind !== 'unit' || e.intent?.kind !== 'build') continue;
    const site = state.entities.get(e.intent.targetId);
    if (!site || site.kind !== 'building' || site.hp <= 0 || (site.buildProgress ?? 1000) >= 1000) {
      // site gone or already complete: release the builder
      e.intent = undefined;
      state.buildRetries.delete(e.id);
      if (e.activity === 'building') e.activity = 'idle';
      startNextQueuedFoundation(state, e);
      continue;
    }
    if (site.foundationPendingClearance) continue;
    const size = gameData.buildings[site.defId]?.size ?? 1;
    const adjacent =
      e.tileX >= site.tileX - 1 && e.tileX <= site.tileX + size &&
      e.tileY >= site.tileY - 1 && e.tileY <= site.tileY + size;
    if (adjacent) {
      state.motion.delete(e.id);
      state.buildRetries.delete(e.id);
      e.activity = 'building';
      e.facing = facingFromDelta(site.x - e.x, site.y - e.y);
      const rate = Math.max(1, Math.round((gameData.units[e.defId]?.buildRate ?? 1) * RATE_SCALE));
      ratesOf.set(site.id, (ratesOf.get(site.id) ?? 0) + rate);
    } else if (!state.motion.has(e.id)) {
      // A friendly unit can gently displace a stationary builder. Re-approach
      // without discarding the current site or skipping its Shift-build queue:
      // only an explicit player order is allowed to replace that memory.
      const retryAt = state.buildRetries.get(e.id) ?? 0;
      if (state.tick < retryAt) continue;
      // Permanently unreachable sites retain their order without starting a
      // fresh full-map path search every simulation tick.
      state.buildRetries.set(e.id, state.tick + TICKS_PER_SECOND);
      orderMoveToFootprint(state, [e.id], site.tileX, site.tileY, size);
    }
  }

  // 2) accrue progress; complete sites
  for (const [id, info] of state.foundations) {
    const site = state.entities.get(id);
    if (!site || (site.buildProgress ?? 1000) >= 1000) {
      state.foundations.delete(id); // destroyed elsewhere (delete/defeat) — lazy cleanup
      continue;
    }
    const n = ratesOf.get(id) ?? 0;
    if (n === 0) continue;
    // Production speed scales only active build work. Builder approach still uses
    // normal movement timing, so this setting can never make units walk faster.
    info.acc += (n + 2 * RATE_SCALE) * state.productionSpeed; // AoE2: rate with N builders ~ (N + 2) / 3T
    const previousProgress = site.buildProgress ?? 0;
    const nextProgress = info.acc >= info.accNeeded
      ? 1000
      : Math.min(999, Math.floor((info.acc * 1000) / info.accNeeded));
    // Add the HP represented by newly finished construction. Damage already
    // taken remains damage instead of being silently erased by the next tick.
    const previousBuiltHp = Math.max(1, Math.floor((site.maxHp * previousProgress) / 1000));
    const nextBuiltHp = Math.max(1, Math.floor((site.maxHp * nextProgress) / 1000));
    if (nextProgress >= 1000) {
      // Must run while buildProgress is still below 1000: that is how the
      // footprint helper distinguishes a blocking foundation from finished soil.
      releaseCompletedFarmFootprint(state, site);
    }
    site.hp = Math.min(site.maxHp, site.hp + Math.max(0, nextBuiltHp - previousBuiltHp));
    site.buildProgress = nextProgress;
    if (nextProgress >= 1000) {
      state.foundations.delete(id);
      recomputePopCap(state, site.player);
      events.push({ kind: 'buildingComplete', id: site.id, defId: site.defId, player: site.player });
      // AoE2: the villager who builds a farm starts farming it immediately
      let farmable = gameData.buildings[site.defId]?.providesFood !== undefined
        && (site.amountLeft ?? 0) > 0;
      for (const e of state.entities.values()) {
        if (e.kind === 'unit' && e.intent?.kind === 'build' && e.intent.targetId === id) {
          e.intent = undefined;
          state.buildRetries.delete(e.id);
          if (e.activity === 'building') e.activity = 'idle';
          if (startNextQueuedFoundation(state, e)) continue;
          if (farmable && gameData.units[e.defId]?.gather !== undefined) {
            farmable = false; // farms feed exactly one farmer — first builder takes it
            e.intent = { kind: 'gather', targetId: site.id }; // gather pass books it lazily
            continue;
          }
          // AoE2 behavior: a finished builder auto-joins a nearby own foundation, else idles
          if (autoJoinNearbyFoundation(state, e)) continue;
          // Nothing left to build here: work the resource this drop-off was placed for.
          const accepts = gameData.buildings[site.defId]?.dropOffFor;
          if (!accepts || gameData.units[e.defId]?.gather === undefined) continue;
          const node = findGatherTargetNear(
            state, e, { resourceTypes: accepts }, site.tileX, site.tileY,
          );
          if (node) startGathering(state, e, node);
        }
      }
    }
  }
}

/** Take the oldest still-live Shift-queued foundation assigned to this builder. */
function startNextQueuedFoundation(state: SimState, builder: Entity): boolean {
  for (const [id, info] of state.foundations) {
    const index = info.queuedBuilders?.indexOf(builder.id) ?? -1;
    if (index < 0) continue;
    info.queuedBuilders!.splice(index, 1);
    if (info.queuedBuilders!.length === 0) info.queuedBuilders = undefined;
    const site = state.entities.get(id);
    if (!site || site.hp <= 0 || (site.buildProgress ?? 1000) >= 1000) continue;
    builder.intent = { kind: 'build', targetId: id };
    builder.targetId = undefined;
    state.buildRetries.delete(builder.id);
    if (!site.foundationPendingClearance) {
      const size = gameData.buildings[site.defId]?.size ?? 1;
      orderMoveToFootprint(state, [builder.id], site.tileX, site.tileY, size);
    }
    return true;
  }
  return false;
}

/** Auto-join: how far (tiles) a finished builder looks for the next own foundation. */
const AUTO_JOIN_RADIUS = 4;

/** Send a just-released builder to the nearest own foundation in a short radius, if any. */
function autoJoinNearbyFoundation(state: SimState, builder: Entity): boolean {
  let best: Entity | null = null;
  let bestD = Infinity;
  for (const id of state.foundations.keys()) {
    const site = state.entities.get(id);
    if (!site || site.player !== builder.player || site.hp <= 0) continue;
    if ((site.buildProgress ?? 1000) >= 1000) continue;
    const size = gameData.buildings[site.defId]?.size ?? 1;
    // chebyshev distance from the builder to the nearest footprint tile
    const dx = Math.max(site.tileX - builder.tileX, builder.tileX - (site.tileX + size - 1), 0);
    const dy = Math.max(site.tileY - builder.tileY, builder.tileY - (site.tileY + size - 1), 0);
    if (Math.max(dx, dy) > AUTO_JOIN_RADIUS) continue;
    const dd = dx * dx + dy * dy;
    if (dd < bestD) { bestD = dd; best = site; }
  }
  if (!best) return false;
  builder.intent = { kind: 'build', targetId: best.id };
  const size = gameData.buildings[best.defId]?.size ?? 1;
  orderMoveToFootprint(state, [builder.id], best.tileX, best.tileY, size);
  return true;
}

/** Refund the unbuilt fraction of a deleted foundation (no-op for completed buildings). */
export function refundFoundation(state: SimState, e: Entity): void {
  const info = state.foundations.get(e.id);
  if (!info) return;
  state.foundations.delete(e.id);
  const player = state.players[e.player];
  if (!player) return;
  const left = 1000 - Math.min(1000, Math.max(0, e.buildProgress ?? 1000));
  player.stockpile.food += Math.floor((info.paid.food * left) / 1000);
  player.stockpile.wood += Math.floor((info.paid.wood * left) / 1000);
  player.stockpile.gold += Math.floor((info.paid.gold * left) / 1000);
  player.stockpile.stone += Math.floor((info.paid.stone * left) / 1000);
}
