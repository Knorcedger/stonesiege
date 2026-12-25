// A small fixed budget of soft, short-lived particles (smoke, flame, dust).
// Sprites share one texture and are recycled, so a siege costs no allocation.

import { Container, Sprite } from 'pixi.js';
import { SHADOW_TEXTURE_SIZE, softDotTexture } from './groundDetail';

export type ParticleKind = 'smoke' | 'flame' | 'dust';

interface Look {
  color: number; endColor: number; ticks: number; size: number; grow: number; rise: number; alpha: number;
}

const LOOK: Readonly<Record<ParticleKind, Look>> = {
  smoke: { color: 0x2e2a26, endColor: 0x77726a, ticks: 56, size: 11, grow: 19, rise: 58, alpha: 0.7 },
  flame: { color: 0xffe07a, endColor: 0xe0400f, ticks: 14, size: 15, grow: -9, rise: 24, alpha: 1 },
  dust: { color: 0xb8a582, endColor: 0xa39272, ticks: 26, size: 9, grow: 18, rise: 9, alpha: 0.75 },
};

interface Particle {
  sprite: Sprite; kind: ParticleKind; start: number; x: number; y: number; dx: number; scale: number;
}

function mix(a: number, b: number, t: number): number {
  const channel = (shift: number): number => {
    const from = (a >> shift) & 255;
    return Math.round(from + (((b >> shift) & 255) - from) * t) << shift;
  };
  return channel(16) | channel(8) | channel(0);
}

export class Particles {
  readonly container = new Container();
  private live: Particle[] = [];
  private free: Sprite[] = [];
  private seed = 1;

  constructor(private readonly budget: number) {}

  get count(): number { return this.live.length; }

  /** Returns false when the budget is spent; old particles are never cut short. */
  spawn(kind: ParticleKind, x: number, y: number, tick: number, spread = 0, scale = 1): boolean {
    if (this.live.length >= this.budget) return false;
    let sprite = this.free.pop();
    if (!sprite) {
      sprite = new Sprite(softDotTexture());
      sprite.anchor.set(0.5);
      this.container.addChild(sprite);
    }
    sprite.visible = true;
    const drift = this.random() - 0.5;
    this.live.push({
      sprite, kind, start: tick, scale,
      x: x + (this.random() - 0.5) * spread,
      y: y + (this.random() - 0.5) * spread * 0.5,
      dx: kind === 'dust' ? drift * 30 : kind === 'smoke' ? 9 + drift * 8 : drift * 5,
    });
    return true;
  }

  update(tickFloat: number): void {
    let kept = 0;
    for (const p of this.live) {
      const look = LOOK[p.kind];
      const t = (tickFloat - p.start) / look.ticks;
      if (t >= 1) {
        p.sprite.visible = false;
        this.free.push(p.sprite);
        continue;
      }
      const u = Math.max(0, t);
      const eased = p.kind === 'dust' ? 1 - (1 - u) * (1 - u) : u;
      const diameter = (look.size + look.grow * eased) * 2 * p.scale;
      p.sprite.position.set(p.x + p.dx * eased, p.y - look.rise * eased * p.scale);
      // Flames lick upward; smoke and dust billow.
      const stretch = p.kind === 'flame' ? 1.45 : 1;
      p.sprite.scale.set(diameter / SHADOW_TEXTURE_SIZE / stretch, diameter / SHADOW_TEXTURE_SIZE * stretch);
      p.sprite.tint = mix(look.color, look.endColor, u);
      p.sprite.alpha = look.alpha * (u < 0.15 ? u / 0.15 : 1 - (u - 0.15) / 0.85);
      this.live[kept++] = p;
    }
    this.live.length = kept;
  }

  private random(): number {
    this.seed = (Math.imul(this.seed, 48271) >>> 0) % 0x7fffffff || 1;
    return this.seed / 0x7fffffff;
  }
}
