// Event-driven combat/eco feedback layer (renderer-only, non-deterministic-safe:
// nothing here feeds back into the sim):
// - projectile sprites (arrow / bolt / stone) with per-event arc from
//   projectileFired.flightTicks; misses land and fade, stones puff on impact
// - impact flashes on attackImpact
// - death playthrough: corpses replay die -> decay -> fade after the entity
//   leaves the state (works whether the sim keeps a 'dying' entity for a few
//   ticks or removes it the same tick it emits entityDied)
// - building rubble on destruction (bld/<defId>/rubble), farms excepted per
//   ASSET_CONTRACT
// - conversion beam + sparkles while a monk's activity is 'converting'
// - a short descending ground arrow confirming move-order destinations
// - a two-pulse outline on the target of an aimed order (build/repair, gather,
//   attack, garrison, convert, heal), so an order lands visibly on the thing it
//   was aimed at instead of only in the corner toast
//
// Three containers: `ground` sorts under the entity layer (corpses/rubble),
// `air` above it (projectiles, flashes, beams), and `overlay` above fog for
// player-issued destination markers (orders into unexplored terrain must still
// give immediate feedback without revealing the terrain below).

import { Container, Graphics, GraphicsContext, Sprite } from 'pixi.js';
import {
  FP, GAIA, TICKS_PER_SECOND,
  type Entity, type EntityId, type GameState, type PlayerId, type SimEvent,
} from '@bf/sim/types';
import { gameData } from '@bf/data';
import type { GameAssets } from './assets';
import {
  ANIM_FPS, animFrameIndex, heroAccentFor, heroDrawScale, heroTintFor, unitRig,
} from './frames';
import { GAIA_NEUTRAL_COLOR } from './recolor';
import { HALF_H, HALF_W, tileToWorld } from './camera';
import { tileVisibility } from './fog';
import { FLAME_EVERY_TICKS, SMOKE_EVERY_TICKS, damageLevel, fireSpots } from './combatLook';
import { Particles } from './particles';
import { projectileKindFor, type ProjectileKind } from './projectiles';

interface Projectile {
  gfx: Graphics;
  /** Ground shadow: without it a lobbed stone has no readable height. */
  shadow: Graphics;
  /** Flight line on the ground plane, fixed-point map coordinates. */
  fx0: number; fy0: number; fx1: number; fy1: number;
  x0: number; y0: number; x1: number; y1: number;
  startTick: number;
  flightTicks: number;
  peak: number;
  kind: ProjectileKind;
  hit: boolean;
  landedTick: number | null;
}

interface Flash {
  gfx: Graphics;
  startTick: number;
  ticks: number;
  color: number;
}

interface MoveMarker {
  gfx: Graphics;
  startTick: number;
  baseY: number;
}

/** Order confirmation drawn on the commanded target itself. */
interface TargetPing {
  gfx: Graphics;
  startTick: number;
  targetId: EntityId;
  /** Last known screen point — kept so a target that dies mid-ping stays put. */
  wx: number;
  wy: number;
}

interface Corpse {
  sprite: Sprite;
  tileX: number;
  tileY: number;
  defId: string;
  colorIdx: number | undefined;
  facing: number;
  isBuilding: boolean;
  /** Tick the corpse entered its current phase. */
  phaseStart: number;
  phase: 'die' | 'decay' | 'rubble' | 'fade';
  dieFrames: number;
  decayFrames: number;
  lastFrameKey: string;
}

interface DeferredDeath {
  defId: string;
  player: PlayerId;
  colorIdx: number | undefined;
  facing: number;
  x: number;
  y: number;
  isBuilding: boolean;
}

interface WorldView { x0: number; y0: number; x1: number; y1: number }

/** Enough for a burning castle and the fight around it, never enough to cost a frame. */
const PARTICLE_BUDGET = 180;
/** Effects this far (world px) outside the view are not worth a particle. */
const PARTICLE_MARGIN = 80;

const DIE_TICKS = (frames: number): number =>
  Math.max(1, Math.round((frames / ANIM_FPS.die) * TICKS_PER_SECOND));
const DECAY_TICKS = (frames: number): number =>
  Math.max(1, Math.round((frames / ANIM_FPS.decay) * TICKS_PER_SECOND));
const FADE_TICKS = 2 * TICKS_PER_SECOND;
const RUBBLE_TICKS = 12 * TICKS_PER_SECOND;
const ARROW_LINGER_TICKS = 30;
const MOVE_MARKER_TICKS = 14;
const TARGET_PING_TICKS = 24;
const TARGET_PING_PULSES = 2;
/** Amber for work orders, red for attack — the two answers a player needs at a glance. */
const PING_WORK_COLOR = 0xe6c04a;
const PING_ATTACK_COLOR = 0xd6503c;

export class FxLayer {
  readonly ground = new Container();
  readonly air = new Container();
  readonly overlay = new Container();

  private projectiles: Projectile[] = [];
  private flashes: Flash[] = [];
  private moveMarkers: MoveMarker[] = [];
  private targetPings: TargetPing[] = [];
  private corpses: Corpse[] = [];
  private deferred = new Map<EntityId, DeferredDeath>();
  private beamGfx = new Graphics();
  private particles = new Particles(PARTICLE_BUDGET);
  private lastDamageTick = -1;
  private view: WorldView | undefined;

  constructor(private assets: GameAssets, private humanPlayer: PlayerId) {
    this.ground.sortableChildren = true;
    // Conversion beams and particles share the layer above the troops.
    this.beamGfx.addChild(this.particles.container);
    this.air.addChild(this.beamGfx);
  }

  /** Effects obey the fog: only what happens on a tile in sight right now is drawn. */
  private inSight(state: GameState, x: number, y: number): boolean {
    const vis = state.players[this.humanPlayer]?.visibility ?? null;
    return tileVisibility(vis, state.map, Math.floor(x / FP), Math.floor(y / FP)) === 2;
  }

  private onScreen(wx: number, wy: number): boolean {
    const v = this.view;
    return !v || (wx >= v.x0 - PARTICLE_MARGIN && wx <= v.x1 + PARTICLE_MARGIN
      && wy >= v.y0 - PARTICLE_MARGIN && wy <= v.y1 + PARTICLE_MARGIN * 2);
  }

  private burst(wx: number, wy: number, tick: number, count: number, spread: number, scale = 1): void {
    if (!this.onScreen(wx, wy)) return;
    for (let i = 0; i < count; i++) this.particles.spawn('dust', wx, wy, tick, spread, scale);
  }

  destroy(): void {
    this.ground.destroy({ children: true });
    this.air.destroy({ children: true });
    this.overlay.destroy({ children: true });
  }

  onSimEvents(state: GameState, events: SimEvent[], tick: number): void {
    for (const ev of events) {
      switch (ev.kind) {
        case 'projectileFired':
          this.spawnProjectile(state, ev, tick);
          break;
        case 'attackImpact': {
          const target = state.entities.get(ev.targetId);
          if (target && this.inSight(state, target.x, target.y)) {
            const p = tileToWorld(target.x / FP, target.y / FP);
            const attacker = state.entities.get(ev.attackerId);
            if (ev.melee && attacker && target.kind === 'building') {
              // Strike the wall where the attacker stands, not the middle of the hall.
              const a = tileToWorld(attacker.x / FP, attacker.y / FP);
              const length = Math.hypot(p.x - a.x, p.y - a.y) || 1;
              const hx = a.x + ((p.x - a.x) / length) * 14;
              const hy = a.y + ((p.y - a.y) / length) * 14 - 8;
              const heavy = gameData.units[attacker.defId]?.classes.includes('siege') ?? false;
              this.spawnFlash(hx, hy, tick, 0xf4eedd, heavy ? 9 : 5);
              this.burst(hx, hy, tick, heavy ? 6 : 2, heavy ? 14 : 6, heavy ? 1.1 : 0.6);
            } else if (ev.melee && attacker) {
              const a = tileToWorld(attacker.x / FP, attacker.y / FP);
              this.spawnSlash(a.x, a.y - 11, p.x, p.y - 11, tick);
            } else {
              this.spawnFlash(p.x, p.y - (target.kind === 'unit' ? 10 : 6), tick, 0xffd76a, 5);
            }
          }
          break;
        }
        case 'entityDied':
          this.onEntityDied(state, ev, tick);
          break;
        case 'conversionComplete': {
          const target = state.entities.get(ev.targetId);
          if (target && this.inSight(state, target.x, target.y)) {
            const p = tileToWorld(target.x / FP, target.y / FP);
            this.spawnFlash(p.x, p.y - 12, tick, 0xe6c04a, 10);
          }
          break;
        }
        default:
          break;
      }
    }
  }

  /** Immediate renderer feedback for a player-issued move destination. */
  showMoveMarker(x: number, y: number, tick: number): void {
    const p = tileToWorld(x / FP, y / FP);
    const gfx = new Graphics();
    // Two downward chevrons read as a destination arrow at every zoom level;
    // the small isometric diamond pins the exact ground point.
    gfx
      .poly([-7, -22, 0, -15, 7, -22, 7, -17, 0, -10, -7, -17])
      .fill({ color: 0x8fd45e, alpha: 0.95 })
      .stroke({ width: 1, color: 0x1a1208, alpha: 0.9 })
      .poly([-5, -12, 0, -7, 5, -12, 5, -8, 0, -3, -5, -8])
      .fill({ color: 0xe6c04a, alpha: 0.95 })
      .stroke({ width: 1, color: 0x1a1208, alpha: 0.9 })
      .poly([0, -2, 7, 1, 0, 4, -7, 1])
      .stroke({ width: 1.5, color: 0x8fd45e, alpha: 0.9 });
    gfx.position.set(p.x, p.y);
    this.overlay.addChild(gfx);
    this.moveMarkers.push({ gfx, startTick: tick, baseY: p.y });
  }

  /**
   * Confirm a target-aimed order by pulsing the target's own outline twice —
   * the player is looking at the target, not at the corner toast. Lives in
   * `overlay` beside the move markers so an order onto a fogged target still
   * reads without revealing what is under the fog.
   */
  showTargetPing(target: Entity, tick: number, tone: 'work' | 'attack'): void {
    const color = tone === 'attack' ? PING_ATTACK_COLOR : PING_WORK_COLOR;
    const gfx = new Graphics();
    if (target.kind === 'building') {
      // Footprint diamond, matching the selection/worksite rings in the world layer.
      const size = gameData.buildings[target.defId]?.size ?? 1;
      const hw = size * HALF_W;
      const hh = size * HALF_H;
      gfx.moveTo(0, -hh).lineTo(hw, 0).lineTo(0, hh).lineTo(-hw, 0).closePath();
    } else {
      const rx = target.kind === 'resource' ? 16 : 12;
      gfx.ellipse(0, 0, rx, rx / 2);
    }
    gfx.stroke({ width: 2, color, alpha: 0.95 });
    const p = tileToWorld(target.x / FP, target.y / FP);
    gfx.position.set(p.x, p.y);
    this.overlay.addChild(gfx);
    this.targetPings.push({ gfx, startTick: tick, targetId: target.id, wx: p.x, wy: p.y });
  }

  /** Per-frame. tickFloat = state.tick + alpha. */
  update(state: GameState, tickFloat: number, view?: WorldView): void {
    this.view = view;
    this.flushDeferred(state, tickFloat);
    this.updateProjectiles(state, tickFloat);
    this.updateFlashes(tickFloat);
    this.updateMoveMarkers(tickFloat);
    this.updateTargetPings(state, tickFloat);
    this.updateCorpses(state, tickFloat);
    this.emitDamage(state, Math.floor(tickFloat));
    this.particles.update(tickFloat);
    this.drawConversionBeams(state, tickFloat);
  }

  // ---------------------------------------------------------------- damaged buildings

  /** Smoke and fire on hurt buildings; runs once per sim tick, so pausing holds it. */
  private emitDamage(state: GameState, tick: number): void {
    if (tick === this.lastDamageTick) return;
    this.lastDamageTick = tick;
    for (const e of state.entities.values()) {
      if (e.kind !== 'building') continue;
      const level = damageLevel(e.hp, e.maxHp, e.buildProgress ?? 1000, e.defId);
      if (level === 'sound') continue;
      const phase = tick + e.id * 5;
      const smokes = phase % SMOKE_EVERY_TICKS === 0;
      const flames = level === 'burning' && phase % FLAME_EVERY_TICKS === 0;
      if (!smokes && !flames) continue;
      const p = tileToWorld(e.x / FP, e.y / FP);
      if (!this.onScreen(p.x, p.y) || !this.inSight(state, e.x, e.y)) continue;
      for (const spot of fireSpots(e.id, gameData.buildings[e.defId]?.size ?? 1)) {
        if (smokes) this.particles.spawn('smoke', p.x + spot.x, p.y + spot.y - 6, tick, 6);
        if (flames) this.particles.spawn('flame', p.x + spot.x, p.y + spot.y, tick, 15);
      }
    }
  }

  // ---------------------------------------------------------------- projectiles

  private spawnProjectile(
    state: GameState,
    ev: Extract<SimEvent, { kind: 'projectileFired' }>,
    tick: number,
  ): void {
    const a = tileToWorld(ev.x0 / FP, ev.y0 / FP);
    const b = tileToWorld(ev.x1 / FP, ev.y1 / FP);
    const kind = projectileKindFor(state.entities.get(ev.fromId)?.defId ?? '');
    const gfx = new Graphics(projectileContext(kind));
    const shadow = new Graphics(projectileContext('shadow'));
    shadow.scale.set(kind === 'stone' ? 1.5 : 1);
    shadow.zIndex = 1e6; // over corpses; `ground` itself lies under every live entity
    // Hidden until the first frame has checked the fog.
    gfx.visible = shadow.visible = false;
    this.ground.addChild(shadow);
    if (kind === 'stone' && this.inSight(state, ev.x0, ev.y0)) this.burst(a.x, a.y - 2, tick, 4, 16, 0.8);
    // launch/impact heights: shots leave a body/roof and strike a body, not feet
    const y0 = a.y - 14;
    const y1 = b.y - 8;
    const dist = Math.hypot(b.x - a.x, y1 - y0);
    const peak = ev.arc === 'high' ? Math.max(18, dist * 0.28) : dist * 0.07;
    this.air.addChild(gfx);
    this.projectiles.push({
      gfx, shadow, fx0: ev.x0, fy0: ev.y0, fx1: ev.x1, fy1: ev.y1, x0: a.x, y0, x1: b.x, y1,
      startTick: tick, flightTicks: Math.max(1, ev.flightTicks),
      peak, kind, hit: ev.hit, landedTick: null,
    });
  }

  private updateProjectiles(state: GameState, tickFloat: number): void {
    let kept = 0;
    for (const p of this.projectiles) {
      if (this.advanceProjectile(state, p, tickFloat)) this.projectiles[kept++] = p;
      else {
        p.gfx.destroy();
        p.shadow.destroy();
      }
    }
    this.projectiles.length = kept;
  }

  /** False once the shot has nothing left to draw. */
  private advanceProjectile(state: GameState, p: Projectile, tickFloat: number): boolean {
    const t = (tickFloat - p.startTick) / p.flightTicks;
    if (t >= 1) {
      if (p.landedTick === null) {
        p.landedTick = tickFloat;
        const seen = this.inSight(state, p.fx1, p.fy1);
        if (p.kind === 'stone') {
          // stones burst on landing (hit or ground scatter)
          if (seen) {
            this.spawnFlash(p.x1, p.y1, tickFloat, 0xb0a890, 11);
            this.burst(p.x1, p.y1 + 6, tickFloat, 9, 22, 1.2);
          }
          return false;
        }
        if (p.hit) return false; // arrows/bolts that hit vanish into the target
        // misses stick in the ground briefly
        p.gfx.position.set(p.x1, p.y1);
        p.shadow.visible = false;
      }
      const linger = (tickFloat - p.landedTick) / ARROW_LINGER_TICKS;
      p.gfx.visible = this.inSight(state, p.fx1, p.fy1);
      p.gfx.alpha = 1 - linger;
      return linger < 1;
    }
    const tt = Math.max(0, t);
    const mapX = p.fx0 + (p.fx1 - p.fx0) * tt;
    const mapY = p.fy0 + (p.fy1 - p.fy0) * tt;
    p.gfx.visible = p.shadow.visible = this.inSight(state, mapX, mapY);
    p.gfx.position.set(
      p.x0 + (p.x1 - p.x0) * tt,
      p.y0 + (p.y1 - p.y0) * tt - Math.sin(Math.PI * tt) * p.peak,
    );
    const ground = tileToWorld(mapX / FP, mapY / FP);
    p.shadow.position.set(ground.x, ground.y);
    // orient along the flight tangent (includes the arc slope)
    const dx = p.x1 - p.x0;
    const dy = (p.y1 - p.y0) - Math.PI * Math.cos(Math.PI * tt) * p.peak;
    p.gfx.rotation = Math.atan2(dy, dx);
    return true;
  }

  // ---------------------------------------------------------------- flashes

  private spawnFlash(wx: number, wy: number, tick: number, color: number, size: number): void {
    const gfx = new Graphics();
    for (let k = 0; k < 5; k++) {
      const ang = (k / 5) * Math.PI * 2 + 0.35;
      gfx.moveTo(Math.cos(ang) * 1.5, Math.sin(ang) * 1.5)
        .lineTo(Math.cos(ang) * size, Math.sin(ang) * size);
    }
    gfx.stroke({ width: 1.5, color });
    gfx.circle(0, 0, Math.max(1.5, size * 0.3)).fill({ color, alpha: 0.9 });
    gfx.position.set(wx, wy);
    this.air.addChild(gfx);
    this.flashes.push({ gfx, startTick: tick, ticks: 7, color });
  }

  /** Bright arc swept across the victim, on the side the blow came from. */
  private spawnSlash(ax: number, ay: number, bx: number, by: number, tick: number): void {
    const gfx = new Graphics();
    gfx.moveTo(1, -10).quadraticCurveTo(12, 0, 1, 10).quadraticCurveTo(7, 0, 1, -10)
      .fill({ color: 0xfff6dc, alpha: 0.95 });
    gfx.position.set(bx + (ax - bx) * 0.4, by + (ay - by) * 0.4);
    gfx.rotation = Math.atan2(by - ay, bx - ax);
    this.air.addChild(gfx);
    this.flashes.push({ gfx, startTick: tick, ticks: 6, color: 0xfff6dc });
  }

  private updateFlashes(tickFloat: number): void {
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      const t = (tickFloat - f.startTick) / f.ticks;
      if (t >= 1) {
        f.gfx.destroy();
        this.flashes.splice(i, 1);
        continue;
      }
      f.gfx.alpha = 1 - t;
      f.gfx.scale.set(0.6 + t * 0.9);
    }
  }

  private updateMoveMarkers(tickFloat: number): void {
    for (let i = this.moveMarkers.length - 1; i >= 0; i--) {
      const marker = this.moveMarkers[i];
      const t = Math.max(0, (tickFloat - marker.startTick) / MOVE_MARKER_TICKS);
      if (t >= 1) {
        marker.gfx.destroy();
        this.moveMarkers.splice(i, 1);
        continue;
      }
      marker.gfx.y = marker.baseY - (1 - t) * 8;
      marker.gfx.alpha = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85;
      const pulse = 0.9 + Math.sin(t * Math.PI) * 0.18;
      marker.gfx.scale.set(pulse);
    }
  }

  private updateTargetPings(state: GameState, tickFloat: number): void {
    const vis = state.players[this.humanPlayer]?.visibility ?? null;
    for (let i = this.targetPings.length - 1; i >= 0; i--) {
      const ping = this.targetPings[i];
      const t = Math.max(0, (tickFloat - ping.startTick) / TARGET_PING_TICKS);
      if (t >= 1) {
        ping.gfx.destroy();
        this.targetPings.splice(i, 1);
        continue;
      }
      // Track a target that walks off (attack/convert/heal) only while the
      // player can still see it. `overlay` draws above the fog, so a ping that
      // followed a fleeing scout would trace its hidden path — and its death
      // spot — in the clear. A target that dies or slips into fog keeps its
      // last seen point, so the pulse finishes where the player aimed it.
      const target = state.entities.get(ping.targetId);
      if (target && this.targetVisible(state, vis, target)) {
        const p = tileToWorld(target.x / FP, target.y / FP);
        ping.wx = p.x;
        ping.wy = p.y;
      }
      ping.gfx.position.set(ping.wx, ping.wy);
      // Each pulse expands out of the outline and fades; the second is dimmer
      // so the effect reads as a confirmation, not as a persistent state.
      const pulse = (t * TARGET_PING_PULSES) % 1;
      ping.gfx.alpha = (1 - pulse) * (1 - t * 0.4);
      ping.gfx.scale.set(1 + pulse * 0.3);
    }
  }

  /** Same rule the world layer uses to decide whether a sprite is drawn at all. */
  private targetVisible(state: GameState, vis: Uint8Array | null, target: Entity): boolean {
    if (target.player === this.humanPlayer || target.kind === 'resource') return true;
    return tileVisibility(vis, state.map, target.tileX, target.tileY) === 2;
  }

  // ---------------------------------------------------------------- corpses

  private onEntityDied(
    state: GameState,
    ev: Extract<SimEvent, { kind: 'entityDied' }>,
    tick: number,
  ): void {
    const live = state.entities.get(ev.id);
    const defId = ev.defId;
    const isBuilding = !!gameData.buildings[defId];
    if (!isBuilding && !gameData.units[defId]) return; // resources leave no corpse
    if (defId === 'farm') return; // ASSET_CONTRACT: farms have no rubble
    const colorIdx = ev.player === GAIA
      ? GAIA_NEUTRAL_COLOR
      : state.players[ev.player]?.setup.color;
    if (live) {
      // Sim keeps a dying entity: the live view plays 'die'; when it vanishes
      // from the state we take over at the decay/rubble phase.
      this.deferred.set(ev.id, {
        defId, player: ev.player, colorIdx,
        facing: live.facing, x: live.x, y: live.y, isBuilding,
      });
    } else {
      this.spawnCorpse(state, defId, colorIdx, 0, ev.x, ev.y, isBuilding, /*playDie*/ !isBuilding, tick);
    }
  }

  private flushDeferred(state: GameState, tickFloat: number): void {
    for (const [id, d] of this.deferred) {
      if (state.entities.has(id)) continue;
      this.deferred.delete(id);
      // the live entity already played its die anim — start at decay/rubble
      this.spawnCorpse(state, d.defId, d.colorIdx, d.facing, d.x, d.y, d.isBuilding, /*playDie*/ false, tickFloat);
    }
  }

  private spawnCorpse(
    state: GameState,
    defId: string,
    colorIdx: number | undefined,
    facing: number,
    x: number,
    y: number,
    isBuilding: boolean,
    playDie: boolean,
    tick: number,
  ): void {
    const { x: wx, y: wy } = tileToWorld(x / FP, y / FP);
    const tileX = Math.floor(x / FP);
    const tileY = Math.floor(y / FP);
    if (isBuilding && this.inSight(state, x, y)) {
      const size = gameData.buildings[defId]?.size ?? 1;
      this.burst(wx, wy - size * 6, tick, 6 + size * 5, size * HALF_W * 1.5, 1 + size * 0.25);
    }
    const sprite = new Sprite();
    sprite.position.set(Math.round(wx), Math.round(wy));
    sprite.zIndex = wy - 3000; // above farms (-4000), below live entities
    this.ground.addChild(sprite);

    if (isBuilding) {
      const frame = this.assets.tryResolve(`bld/${defId}/rubble`, colorIdx);
      if (!frame) {
        sprite.destroy();
        return;
      }
      sprite.texture = frame.texture;
      sprite.anchor.set(frame.anchorX, frame.anchorY);
      sprite.scale.set(frame.renderScale);
      this.corpses.push({
        sprite, tileX, tileY, defId, colorIdx, facing, isBuilding: true,
        phaseStart: tick, phase: 'rubble', dieFrames: 0, decayFrames: 0, lastFrameKey: 'rubble',
      });
      return;
    }

    const { spriteId, prefix } = unitRig(defId);
    const dieFrames = this.assets.frameCount(`${prefix}/${spriteId}/die/0`);
    const decayFrames = this.assets.frameCount(`${prefix}/${spriteId}/decay/0`);
    if (dieFrames === 0 && decayFrames === 0) {
      sprite.destroy();
      return; // nothing to show (missing atlas + no mock)
    }
    const phase: Corpse['phase'] = playDie && dieFrames > 0 ? 'die' : decayFrames > 0 ? 'decay' : 'fade';
    this.corpses.push({
      sprite, tileX, tileY, defId, colorIdx, facing, isBuilding: false,
      phaseStart: tick, phase, dieFrames, decayFrames, lastFrameKey: '',
    });
  }

  private updateCorpses(state: GameState, tickFloat: number): void {
    const vis = state.players[this.humanPlayer]?.visibility ?? null;
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      const c = this.corpses[i];
      c.sprite.visible = tileVisibility(vis, state.map, c.tileX, c.tileY) === 2;
      const age = tickFloat - c.phaseStart;

      if (c.phase === 'rubble') {
        if (age >= RUBBLE_TICKS) {
          c.phase = 'fade';
          c.phaseStart = tickFloat;
        }
        continue;
      }
      if (c.phase === 'fade') {
        const t = age / FADE_TICKS;
        if (t >= 1) {
          c.sprite.destroy();
          this.corpses.splice(i, 1);
        } else {
          c.sprite.alpha = 1 - t;
        }
        continue;
      }

      const { spriteId, prefix } = unitRig(c.defId);
      if (c.phase === 'die') {
        const total = DIE_TICKS(c.dieFrames);
        if (age >= total) {
          c.phase = c.decayFrames > 0 ? 'decay' : 'fade';
          c.phaseStart = tickFloat;
          continue;
        }
        const idx = animFrameIndex('die', age / TICKS_PER_SECOND, c.dieFrames);
        this.setCorpseFrame(c, `${prefix}/${spriteId}/die/${c.facing}/${idx}`);
        continue;
      }
      // decay
      const total = DECAY_TICKS(c.decayFrames);
      if (age >= total) {
        c.phase = 'fade';
        c.phaseStart = tickFloat;
        continue;
      }
      const idx = animFrameIndex('decay', age / TICKS_PER_SECOND, c.decayFrames);
      this.setCorpseFrame(c, `${prefix}/${spriteId}/decay/${c.facing}/${idx}`);
    }
  }

  private setCorpseFrame(c: Corpse, name: string): void {
    if (c.lastFrameKey === name) return;
    c.lastFrameKey = name;
    // Heroes keep their accent colors and larger draw scale as they fall: the corpse
    // must not pop back into rank-and-file art mid death animation.
    const heroScale = c.isBuilding ? 1 : heroDrawScale(c.defId);
    if (!c.isBuilding) c.sprite.tint = heroTintFor(c.defId) ?? 0xffffff;
    const frame = this.assets.tryResolve(name, c.colorIdx, heroAccentFor(c.defId));
    if (!frame) return;
    c.sprite.texture = frame.texture;
    c.sprite.anchor.set(frame.anchorX, frame.anchorY);
    c.sprite.scale.set(
      (frame.mirrored ? -frame.renderScale : frame.renderScale) * heroScale,
      frame.renderScale * heroScale,
    );
  }

  // ---------------------------------------------------------------- conversion beam

  private drawConversionBeams(state: GameState, tickFloat: number): void {
    const g = this.beamGfx;
    g.clear();
    for (const e of state.entities.values()) {
      if (e.activity !== 'converting' || e.targetId === undefined) continue;
      if (!gameData.units[e.defId]?.converts) continue;
      const target: Entity | undefined = state.entities.get(e.targetId);
      if (!target || !(this.inSight(state, e.x, e.y) || this.inSight(state, target.x, target.y))) continue;
      const a = tileToWorld(e.x / FP, e.y / FP);
      const b = tileToWorld(target.x / FP, target.y / FP);
      const ax = a.x, ay = a.y - 16;
      const bx = b.x, by = b.y - 12;
      // wavering golden beam
      const segs = 8;
      const phase = tickFloat * 0.45;
      g.moveTo(ax, ay);
      for (let s = 1; s <= segs; s++) {
        const t = s / segs;
        const wob = Math.sin(phase + t * Math.PI * 3) * 3 * Math.sin(Math.PI * t);
        const nx = -(by - ay);
        const ny = bx - ax;
        const len = Math.hypot(nx, ny) || 1;
        g.lineTo(ax + (bx - ax) * t + (nx / len) * wob, ay + (by - ay) * t + (ny / len) * wob);
      }
      g.stroke({ width: 1.5, color: 0xe6c04a, alpha: 0.85 });
      // sparkles drifting up around the target
      for (let s = 0; s < 3; s++) {
        const sp = (phase * 0.7 + s / 3) % 1;
        const sx = bx + Math.sin((s * 2.1 + phase) * 1.7) * 7;
        const sy = by - sp * 18;
        g.circle(sx, sy, 1.2).fill({ color: 0xf4eedd, alpha: 1 - sp });
      }
    }
  }
}

const projectileContexts = new Map<ProjectileKind | 'shadow', GraphicsContext>();

/** One shared vector shape per projectile kind (no atlas frames exist for them). */
function projectileContext(kind: ProjectileKind | 'shadow'): GraphicsContext {
  let shape = projectileContexts.get(kind);
  if (shape) return shape;
  shape = new GraphicsContext();
  switch (kind) {
    case 'arrow':
      shape.moveTo(-24, 0).lineTo(-8, 0).stroke({ width: 1.5, color: 0xf4eedd, alpha: 0.32 });
      shape.moveTo(-8, 0).lineTo(6, 0).stroke({ width: 3, color: 0x1a1208, alpha: 0.55 });
      shape.moveTo(-8, 0).lineTo(6, 0).stroke({ width: 1.6, color: 0xb98c55 });
      shape.poly([5, -2, 10, 0, 5, 2]).fill(0xe6e2d8);
      shape.moveTo(-9, -2).lineTo(-5.5, 0).lineTo(-9, 2).stroke({ width: 1.4, color: 0xf4eedd });
      break;
    case 'bolt':
      shape.moveTo(-20, 0).lineTo(-5, 0).stroke({ width: 2, color: 0xf4eedd, alpha: 0.34 });
      shape.moveTo(-5, 0).lineTo(4, 0).stroke({ width: 3.6, color: 0x1a1208, alpha: 0.6 });
      shape.moveTo(-5, 0).lineTo(4, 0).stroke({ width: 2, color: 0x7d838c });
      shape.poly([3, -2.4, 8, 0, 3, 2.4]).fill(0xe6e8ec);
      break;
    case 'stone':
      shape.circle(-9, 0, 2).fill({ color: 0xb8a582, alpha: 0.25 });
      shape.circle(-5, 0, 3).fill({ color: 0xb8a582, alpha: 0.35 });
      shape.circle(0, 0, 5).fill(0x76715f).stroke({ width: 1.25, color: 0x2c2a22 });
      shape.circle(-1.4, -1.5, 1.8).fill(0xa29c86);
      break;
    case 'shadow':
      shape.ellipse(0, 0, 5, 2.5).fill({ color: 0x000000, alpha: 0.3 });
      break;
  }
  projectileContexts.set(kind, shape);
  return shape;
}
