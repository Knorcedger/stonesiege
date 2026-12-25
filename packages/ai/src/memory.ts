// Fog-honest enemy intelligence. The bot may only act on what it has SEEN: an enemy
// entity enters memory when a tile it stands on is currently visible (visibility === 2)
// to the bot's team, and its recorded position only updates while visible. The one
// concession to practicality: a remembered id that leaves the sim entirely (death,
// deletion) is dropped — via entityDied events when the host passes them, and via a
// same-pass existence sweep otherwise — so waves never chase ghosts forever.
// Everything here is a pure function of sim state + events: fully deterministic.

import { gameData } from '@bf/data';
import type { Entity, EntityId, GameState, PlayerId, SimEvent, Tick } from '@bf/sim/types';

export interface Sighting {
  id: EntityId;
  defId: string;
  player: PlayerId;
  kind: 'unit' | 'building';
  tileX: number;
  tileY: number;
  x: number; // Fixed
  y: number; // Fixed
  /** Tick of the last decision pass that saw it. */
  tick: Tick;
  /** Hit points when last seen (a siege reads its own progress off the health bar). */
  hp: number;
  /** True while it was actually seen this pass (safe to attack by id). */
  visibleNow: boolean;
  /**
   * A unit whose last-known tile is in view and which is not there: it walked off into
   * the fog or sheltered inside a building. Still counts as army intel while fresh, but
   * the position is worthless as an objective.
   */
  vacated: boolean;
}

/**
 * A building is seen as soon as ANY tile of its footprint is: tileX/tileY is only the
 * far corner, and an archer trading arrows with a Town Center's near wall never saw it.
 */
function inView(e: Entity, visibility: Uint8Array, mapWidth: number): boolean {
  const size = e.kind === 'building' ? gameData.buildings[e.defId]?.size ?? 1 : 1;
  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) {
      if (visibility[(e.tileY + dy) * mapWidth + e.tileX + dx] === 2) return true;
    }
  }
  return false;
}

export class EnemyMemory {
  private readonly seen = new Map<EntityId, Sighting>();

  /**
   * Start of a snapshot pass: nothing counts as seen until note() sees it again. Letting
   * entities clear their own flag left a villager that slipped into its Town Center
   * "visible" for good (sheltered units are never noted), and whole armies stood idle
   * under orders to attack somebody nobody could reach.
   */
  beginPass(): void {
    for (const s of this.seen.values()) s.visibleNow = false;
  }

  /** Called during the snapshot's single entity pass for every rival entity. */
  note(e: Entity, visibility: Uint8Array, mapWidth: number, tick: Tick): void {
    if (inView(e, visibility, mapWidth)) {
      this.seen.set(e.id, {
        id: e.id, defId: e.defId, player: e.player,
        kind: e.kind === 'building' ? 'building' : 'unit',
        tileX: e.tileX, tileY: e.tileY, x: e.x, y: e.y,
        tick, hp: e.hp, visibleNow: true, vacated: false,
      });
    } // otherwise stale: the last-known position stands
  }

  /** entityDied events resolve deaths the honest way (the whole match hears horns). */
  onEvents(events: SimEvent[]): void {
    for (const ev of events) {
      if (ev.kind === 'entityDied') this.seen.delete(ev.id);
    }
  }

  /** Drop remembered ids that no longer exist (hosts that don't forward events). */
  sweep(st: GameState, visibility: Uint8Array): void {
    for (const [id, s] of this.seen) {
      if (s.kind === 'unit' && !s.visibleNow
        && visibility[s.tileY * st.map.width + s.tileX] === 2) s.vacated = true;
      const live = st.entities.get(id);
      if (!live || live.hp <= 0) { this.seen.delete(id); continue; }
      // a building we can SEE standing somewhere else changed hands/def — re-observe
      if (live.player !== s.player) this.seen.delete(id);
    }
  }

  /** Unit sightings no older than maxAgeTicks (Infinity = all). Insertion order. */
  units(now: Tick, maxAgeTicks: number): Sighting[] {
    const out: Sighting[] = [];
    for (const s of this.seen.values()) {
      if (s.kind === 'unit' && now - s.tick <= maxAgeTicks) out.push(s);
    }
    return out;
  }

  buildings(): Sighting[] {
    const out: Sighting[] = [];
    for (const s of this.seen.values()) if (s.kind === 'building') out.push(s);
    return out;
  }

  get(id: EntityId): Sighting | undefined {
    return this.seen.get(id);
  }

  get size(): number {
    return this.seen.size;
  }
}
