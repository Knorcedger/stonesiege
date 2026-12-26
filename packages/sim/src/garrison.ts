// Full garrison system (GDD Combat): explicit garrison/ungarrison commands with
// per-def capacities and AoE2 eligibility (rams: infantry only; defensive buildings:
// villagers + foot units; production buildings: units they train), walk-to-enter, and
// slow healing inside buildings (def.garrisonHealRate; nothing heals inside rams).
// Villager town-bell flee entry lives in flee.ts and shares garrisonUnit().

import { gameData } from '@bf/data';
import type { BuildingDef, UnitDef } from '@bf/data';
import { FP, TICKS_PER_SECOND } from './types';
import type { Command, Entity, EntityId, SimEvent } from './types';
import { adjacentToFootprint } from './internal';
import type { SimState } from './internal';
import { garrisonUnit, threatNear } from './flee';
import { pickUpWork, putDownWork } from './savedWork';
import { ejectGarrison } from './damage';
import { orderMove } from './path';
import { ACC_PER_UNIT, RES_SCALE } from './gather';
import { cancelQueuedBuilds } from './construction';

/** Give up entering after this many failed approaches. */
const GARRISON_RETRIES = 4;
/** Quiet time around a shelter before villagers who fled into it go back to work. */
export const SHELTER_SAFE_TICKS = 9 * TICKS_PER_SECOND;
/** How often a shelter looks around for threats. */
const SHELTER_SCAN_TICKS = TICKS_PER_SECOND / 2;

type GarrisonCmd = Extract<Command, { kind: 'garrison' }>;
type TownBellCmd = Extract<Command, { kind: 'townBell' }>;
type UngarrisonCmd = Extract<Command, { kind: 'ungarrison' }>;

function hostCapacity(host: Entity): number {
  if (host.kind === 'building') return gameData.buildings[host.defId]?.garrisonCapacity ?? 0;
  return gameData.units[host.defId]?.garrisonCapacity ?? 0;
}

function hostRoom(host: Entity): number {
  return hostCapacity(host) - (host.garrison?.length ?? 0);
}

/** AoE2 eligibility: who may enter what. */
export function canGarrisonIn(unitDef: UnitDef, host: Entity): boolean {
  if (host.kind === 'unit') {
    // rams take infantry only (GDD)
    return unitDef.classes.includes('infantry');
  }
  const def: BuildingDef | undefined = gameData.buildings[host.defId];
  if (!def?.garrisonCapacity) return false;
  if (def.attacks && def.attacks.length > 0) {
    // defensive buildings (TC/towers/castle): villagers + foot units, no cavalry/siege
    return !unitDef.classes.includes('cavalry') && !unitDef.classes.includes('siege');
  }
  // production buildings garrison the units they train (monastery: monks, etc.)
  return def.trains !== undefined && def.trains.includes(unitDef.id);
}

function validHost(state: SimState, player: number, host: Entity | undefined): host is Entity {
  if (!host || host.hp <= 0 || host.player !== player) return false;
  if (host.kind === 'building') return (host.buildProgress ?? 1000) >= 1000 && hostCapacity(host) > 0;
  return host.kind === 'unit' && hostCapacity(host) > 0 && host.garrisonedIn === undefined;
}

export function handleGarrison(state: SimState, cmd: GarrisonCmd): void {
  const host = state.entities.get(cmd.targetId);
  if (!validHost(state, cmd.player, host)) return;
  const seen = new Set<EntityId>();
  const movers: EntityId[] = [];
  for (const id of cmd.units) {
    if (seen.has(id) || id === host.id) continue;
    seen.add(id);
    const e = state.entities.get(id);
    if (!e || e.kind !== 'unit' || e.player !== cmd.player || e.hp <= 0) continue;
    if (e.garrisonedIn !== undefined) continue;
    const def = gameData.units[e.defId];
    if (!def || !canGarrisonIn(def, host)) continue;
    e.intent = undefined;
    e.targetId = undefined;
    state.gather.delete(id);
    state.fleeing.delete(id);
    state.combat.delete(id);
    state.buildRetries.delete(id);
    const monk = state.monks.get(id);
    if (monk) { monk.convertTargetId = undefined; monk.healTargetId = undefined; }
    state.garrisoning.set(id, { targetId: host.id, retries: 0 });
    movers.push(id);
  }
  if (movers.length > 0) {
    cancelQueuedBuilds(state, movers);
    orderMove(state, movers, host.x, host.y);
  }
}

/**
 * AoE-style Town Bell. The nearest villagers fill the selected TC, using the
 * flee path so their gather/build/repair intent is preserved. Ringing while any
 * bell-sheltered villagers are inside releases the garrison and resumes work.
 */
export function handleTownBell(state: SimState, cmd: TownBellCmd): void {
  const host = state.entities.get(cmd.buildingId);
  if (!host || host.kind !== 'building' || host.defId !== 'townCenter'
    || host.player !== cmd.player || host.hp <= 0 || (host.buildProgress ?? 1000) < 1000) return;

  const bellWalkers = [...state.fleeing.entries()].filter(([, f]) =>
    f.buildingId === host.id && f.townBell === true);
  if ((host.garrison ?? []).some((id) => state.entities.get(id)?.sheltering === true)
    || bellWalkers.length > 0) {
    // Turning the bell off also cancels villagers who have not reached the TC yet.
    // Restore their previous jobs through the same handlers used after ungarrisoning.
    for (const [id, f] of bellWalkers) {
      state.fleeing.delete(id);
      state.motion.delete(id);
      const e = state.entities.get(id);
      if (!e || e.hp <= 0 || e.garrisonedIn !== undefined) continue;
      e.targetId = undefined;
      e.activity = 'idle';
      pickUpWork(state, e, f);
    }
    handleUngarrison(state, { kind: 'ungarrison', player: cmd.player, buildingId: host.id });
    return;
  }

  const room = hostRoom(host);
  if (room <= 0) return;
  const villagers = [...state.entities.values()]
    .filter((e) => e.kind === 'unit' && e.player === cmd.player && e.hp > 0
      && e.garrisonedIn === undefined && !!gameData.units[e.defId]?.gather)
    .sort((a, b) => {
      const adx = a.x - host.x, ady = a.y - host.y;
      const bdx = b.x - host.x, bdy = b.y - host.y;
      return adx * adx + ady * ady - (bdx * bdx + bdy * bdy) || a.id - b.id;
    })
    .slice(0, room);

  for (const e of villagers) {
    // A raid-fleeing villager already moved its task into FleeInfo. Ringing the
    // bell while it is en route must retarget the shelter without erasing that job.
    const work = putDownWork(state, e);
    e.targetId = undefined;
    state.fleeing.delete(e.id);
    state.combat.delete(e.id);
    state.garrisoning.delete(e.id);
    const monk = state.monks.get(e.id);
    if (monk) { monk.convertTargetId = undefined; monk.healTargetId = undefined; }
    state.fleeing.set(e.id, {
      buildingId: host.id, retries: 0, townBell: true, ...work,
    });
    // Public presentation marker: the HUD can show the bell as active while the
    // internal FleeState remains the authoritative source for toggle behavior.
    e.targetId = host.id;
  }
  if (villagers.length > 0) {
    orderMove(state, villagers.map((e) => e.id), host.x, host.y);
    for (const e of villagers) e.activity = 'fleeing';
  }
}

/**
 * Ungarrison ALL occupants of a building or ram (AoE2 "ungarrison" button). Doubles as
 * the AoE2 return-to-work bell: villagers who garrisoned via the flee reflex get their
 * pre-flee task re-dispatched through the normal command handlers (gather resumes on
 * the same node; build/repair goes through handleRepair, which routes foundations to
 * build-resume). A vanished/depleted resource is replaced by similar work near it; with
 * none around, the villager idles.
 */
export function handleUngarrison(state: SimState, cmd: UngarrisonCmd): void {
  const host = state.entities.get(cmd.buildingId);
  if (!host || host.player !== cmd.player || host.hp <= 0) return;
  if (!host.garrison || host.garrison.length === 0) return;
  releaseOccupants(state, host, [...host.garrison]);
}

/** Let these occupants out and send the ones who were sheltering back to work. */
function releaseOccupants(state: SimState, host: Entity, ids: readonly EntityId[]): void {
  const size = host.kind === 'building' ? gameData.buildings[host.defId]?.size ?? 1 : 1;
  ejectGarrison(state, host, size, new Set(ids));
  for (const id of ids) {
    const savedIntent = state.shelterIntents.get(id);
    const workPlace = state.shelters.get(id)?.workPlace;
    state.shelterIntents.delete(id);
    state.shelters.delete(id);
    const e = state.entities.get(id);
    if (!e || e.hp <= 0 || e.garrisonedIn !== undefined) continue;
    pickUpWork(state, e, { savedIntent, workPlace });
  }
}

/** Villagers who fled inside come out once no threat has been near for a while. */
function tickShelter(state: SimState): void {
  if (state.shelters.size === 0 || state.tick % SHELTER_SCAN_TICKS !== 0) return;
  const hosts = new Map<EntityId, EntityId[]>();
  for (const [id, info] of state.shelters) {
    if (info.threatTick === undefined) continue; // Town Bell: the player lets them out
    const hostId = state.entities.get(id)?.garrisonedIn;
    if (hostId === undefined) continue;
    const ids = hosts.get(hostId);
    if (ids) ids.push(id);
    else hosts.set(hostId, [id]);
  }
  for (const [hostId, ids] of hosts) {
    const host = state.entities.get(hostId);
    if (!host) continue;
    if (threatNear(state, host)) {
      for (const id of ids) state.shelters.get(id)!.threatTick = state.tick;
      continue;
    }
    const safe = ids.filter((id) =>
      state.tick - state.shelters.get(id)!.threatTick! >= SHELTER_SAFE_TICKS);
    if (safe.length > 0) releaseOccupants(state, host, safe);
  }
}

/** Per-tick: walkers enter on arrival; garrisoned units heal inside buildings. */
export function tickGarrison(state: SimState, events: SimEvent[]): void {
  void events;
  // 1) explicit garrison walks
  for (const [id, gw] of state.garrisoning) {
    const e = state.entities.get(id);
    if (!e || e.hp <= 0 || e.garrisonedIn !== undefined) {
      state.garrisoning.delete(id);
      continue;
    }
    const host = state.entities.get(gw.targetId);
    if (!validHost(state, e.player, host) || hostRoom(host!) <= 0) {
      state.garrisoning.delete(id);
      state.motion.delete(id);
      e.activity = 'idle';
      continue;
    }
    const size = host.kind === 'building' ? gameData.buildings[host.defId]?.size ?? 1 : 1;
    if (adjacentToFootprint(e, host.tileX, host.tileY, size)) {
      garrisonUnit(state, e, host);
      state.garrisoning.delete(id);
      continue;
    }
    if (host.kind === 'unit') {
      // moving host (ram): re-aim when the walk target went stale
      const m = state.motion.get(id);
      if (!m || (m.targetX - host.x) ** 2 + (m.targetY - host.y) ** 2 > FP * FP) {
        orderMove(state, [id], host.x, host.y);
      }
    } else if (!state.motion.has(id)) {
      if (gw.retries >= GARRISON_RETRIES) {
        state.garrisoning.delete(id);
        e.activity = 'idle';
        continue;
      }
      gw.retries++;
      orderMove(state, [id], host.x, host.y);
    }
  }

  // 2) villagers who fled inside leave once it is safe
  tickShelter(state);

  // 3) garrison healing (buildings only; rams have no garrisonHealRate)
  for (const host of state.entities.values()) {
    if (host.kind !== 'building' || host.hp <= 0) continue;
    if (!host.garrison || host.garrison.length === 0) continue;
    const rate = gameData.buildings[host.defId]?.garrisonHealRate;
    if (!rate) continue;
    const inc = Math.round(rate * RES_SCALE);
    for (const gid of host.garrison) {
      const u = state.entities.get(gid);
      if (!u || u.hp <= 0) continue;
      if (u.hp >= u.maxHp) { state.healAcc.delete(gid); continue; }
      let acc = (state.healAcc.get(gid) ?? 0) + inc;
      while (acc >= ACC_PER_UNIT && u.hp < u.maxHp) {
        acc -= ACC_PER_UNIT;
        u.hp++;
      }
      state.healAcc.set(gid, acc);
    }
  }
}
