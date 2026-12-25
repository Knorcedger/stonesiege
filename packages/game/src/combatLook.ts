// Presentation-only combat readability: whose building or soldier this is, how a
// blow moves the attacker, and when a building looks hurt. Pure geometry and
// timing plus the few vector marks that need them. The sim never sees any of it.

import { Graphics } from 'pixi.js';
import { TICKS_PER_SECOND } from '@bf/sim/types';
import { gameData } from '@bf/data';
import { HALF_H, HALF_W } from './camera';
import { tileHash } from './groundDetail';
import { projectileKindFor } from './projectiles';

export type OwnerRamp = readonly [light: string, mid: string, dark: string];

const OUTLINE = 0x1a1208;
/** Wall segments sit one per tile, so a mark on each would drown the masonry. */
const WALL_MARK_SPACING = 3;

const WALLS = new Set(['stoneWall']);

/** Which ownership mark a building wears, or null when it wears none. */
export function ownerMarkKind(
  defId: string, progress: number, tileX: number, tileY: number,
): 'edge' | 'banner' | 'shield' | null {
  if (WALLS.has(defId)) {
    return progress >= 1000 && (tileX + tileY) % WALL_MARK_SPACING === 0 ? 'shield' : null;
  }
  if (progress < 1000 || defId === 'farm') return 'edge';
  return 'banner';
}

/** Owner-coloured kerb along the two near edges of the plot. */
export function drawOwnerEdge(gfx: Graphics, size: number, ramp: OwnerRamp, strength = 1): void {
  const hw = size * HALF_W;
  const hh = size * HALF_H;
  gfx.moveTo(-hw, 0).lineTo(0, hh).lineTo(hw, 0)
    .stroke({ width: 4.5, color: OUTLINE, alpha: 0.45 * strength, join: 'round', cap: 'round' });
  gfx.moveTo(-hw, 0).lineTo(0, hh).lineTo(hw, 0)
    .stroke({ width: 2.5, color: ramp[1], alpha: 0.85 * strength, join: 'round', cap: 'round' });
}

/** Swallow-tailed standard on a pole whose foot is at (x, y). */
export function drawOwnerBanner(gfx: Graphics, x: number, y: number, height: number, ramp: OwnerRamp): void {
  const top = y - height;
  const w = 15;
  const h = 11;
  gfx.moveTo(x, y).lineTo(x, top - 2).stroke({ width: 3.5, color: OUTLINE, cap: 'round' });
  gfx.moveTo(x, y).lineTo(x, top - 2).stroke({ width: 1.5, color: 0xb99a6b, cap: 'round' });
  gfx.poly([x, top, x + w, top + 1.5, x + w - 4, top + h / 2 + 0.5, x + w, top + h, x, top + h])
    .fill(ramp[1]).stroke({ width: 1.25, color: OUTLINE });
  gfx.poly([x + 1, top + 1, x + w - 2, top + 2.2, x + w - 3, top + 4, x + 1, top + 3.4]).fill(ramp[0]);
}

/** Heater shield hung on a wall face. */
export function drawOwnerShield(gfx: Graphics, x: number, y: number, ramp: OwnerRamp): void {
  gfx.poly([x - 5, y - 6, x + 5, y - 6, x + 5, y + 1, x, y + 7, x - 5, y + 1])
    .fill(ramp[1]).stroke({ width: 1.25, color: OUTLINE });
  gfx.poly([x - 3.5, y - 4.5, x, y - 4.5, x, y + 4, x - 3.5, y + 0.5]).fill(ramp[0]);
}

/** Everything a building wears to show its owner. */
export function drawBuildingOwner(
  edge: Graphics, mark: Graphics,
  building: { defId: string; progress: number; tileX: number; tileY: number; spriteTopPx: number },
  ramp: OwnerRamp,
): void {
  edge.clear();
  mark.clear();
  const kind = ownerMarkKind(building.defId, building.progress, building.tileX, building.tileY);
  if (kind === null) return;
  const size = gameData.buildings[building.defId]?.size ?? 1;
  if (kind === 'shield') {
    drawOwnerShield(mark, 0, Math.round(building.spriteTopPx * 0.45), ramp);
    return;
  }
  // Fields lie side by side; full-strength kerbs would turn them into a grid.
  drawOwnerEdge(edge, size, ramp, building.defId === 'farm' ? 0.5 : 1);
  if (kind !== 'banner') return;
  // A tower or gatehouse is symmetrical, so its own summit is the flagstaff.
  // Wider halls have off-centre roofs: plant their standard at the plot corner,
  // where it can never float beside a ridge.
  if (size <= 1) drawOwnerBanner(mark, 0, building.spriteTopPx + 3, 15, ramp);
  else drawOwnerBanner(mark, -size * HALF_W + 6, 2, 34, ramp);
}

/** Ground disc under a soldier, readable when cloth is only a few pixels wide. */
export function drawUnitOwner(gfx: Graphics, mounted: boolean, ramp: OwnerRamp): void {
  gfx.clear();
  const [rx, ry] = mounted ? [15, 7.5] : [10.5, 5.5];
  gfx.ellipse(0, 0, rx, ry)
    .fill({ color: ramp[1], alpha: 0.42 })
    .stroke({ width: 1.25, color: ramp[0], alpha: 0.75 });
}

export type AttackStyle = 'strike' | 'charge' | 'ram' | 'loose' | 'recoil';

export function attackStyle(defId: string): AttackStyle {
  const def = gameData.units[defId];
  if (!def) return 'loose';
  const ranged = def.attacks.length > 0 && def.range > 0;
  if (ranged) return projectileKindFor(defId) === 'stone' ? 'recoil' : 'loose';
  if (def.classes.includes('siege')) return 'ram';
  return def.speed > 1.1 ? 'charge' : 'strike';
}

const MOTION: Readonly<Record<AttackStyle, { reach: number; seconds: number }>> = {
  strike: { reach: 6, seconds: 0.32 },
  charge: { reach: 8, seconds: 0.36 },
  ram: { reach: 9, seconds: 0.6 },
  loose: { reach: -2, seconds: 0.25 },
  recoil: { reach: -5, seconds: 0.55 },
};

/**
 * How far (world px, + toward the target) the artwork stands off its true spot
 * `ageSeconds` after the blow landed. The event IS the moment of contact, so the
 * body is thrown forward almost at once and then recovers.
 */
export function attackLunge(style: AttackStyle, ageSeconds: number): number {
  const { reach, seconds } = MOTION[style];
  if (ageSeconds < 0 || ageSeconds >= seconds) return 0;
  const t = ageSeconds / seconds;
  const envelope = t < 0.18 ? t / 0.18 : 1 - (t - 0.18) / 0.82;
  return reach * envelope * envelope;
}

export type DamageLevel = 'sound' | 'smoking' | 'burning';

/** Finished buildings smoke below two thirds of their health and burn below one third. */
export function damageLevel(hp: number, maxHp: number, progress: number, defId: string): DamageLevel {
  if (hp <= 0 || maxHp <= 0 || progress < 1000 || defId === 'farm') return 'sound';
  if (hp * 3 < maxHp) return 'burning';
  return hp * 3 < maxHp * 2 ? 'smoking' : 'sound';
}

/** Stable places on a building where it smokes and burns, relative to its anchor. */
export function fireSpots(id: number, size: number): Array<{ x: number; y: number }> {
  const count = Math.min(3, Math.max(1, size - 1));
  const spots: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < count; i++) {
    const h = tileHash(id, i, 211);
    const across = count === 1 ? 0 : (i / (count - 1) - 0.5) * size * HALF_W * 0.9;
    spots.push({
      x: Math.round(across + ((h & 15) - 7.5) * 0.6),
      y: -Math.round(8 + size * 6 + ((h >>> 4) & 15) * 0.5 * size),
    });
  }
  return spots;
}

/** Ticks between puffs from one burning or smoking spot. */
export const SMOKE_EVERY_TICKS = Math.round(TICKS_PER_SECOND * 0.4);
export const FLAME_EVERY_TICKS = 2;
