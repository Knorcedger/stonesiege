import { describe, expect, it } from 'vitest';
import { FP, type GameState, type SimEvent } from '@bf/sim/types';
import type { Camera } from '../camera';
import type { AudioEngine } from './engine';
import { GameAudio } from './events';

function heard(visible: boolean, event: unknown): string[] {
  const played: string[] = [];
  const engine = { play: (name: string) => played.push(name) } as unknown as AudioEngine;
  const visibility = new Uint8Array(16 * 16).fill(visible ? 2 : 1);
  const at = { x: 4 * FP, y: 4 * FP };
  const state = {
    map: { width: 16, height: 16 },
    players: [undefined, { visibility }, { visibility }],
    entities: new Map([
      [7, { id: 7, kind: 'unit', defId: 'militia', player: 2, ...at }],
      [8, { id: 8, kind: 'building', defId: 'house', player: 2, ...at }],
    ]),
  } as unknown as GameState;
  const camera = { x: 0, y: 128 } as Camera;
  new GameAudio(engine, camera, 1).onSimEvents([event as SimEvent], state);
  return played;
}

describe('sound under the fog of war', () => {
  const blow = { kind: 'attackImpact', attackerId: 7, targetId: 8, damage: 3, melee: true };
  const shot = { kind: 'projectileFired', fromId: 7, targetId: 8, x0: 4 * FP, y0: 4 * FP, x1: 5 * FP, y1: 4 * FP };
  const fall = { kind: 'entityDied', id: 8, defId: 'house', player: 2, x: 4 * FP, y: 4 * FP };

  it.each([['a blow', blow], ['a shot', shot], ['a collapse', fall]])(
    'hears %s in sight and nothing of it in the fog', (_name, event) => {
      expect(heard(true, event)).toHaveLength(1);
      expect(heard(false, event)).toEqual([]);
    });

  it('always hears its own buildings fall', () => {
    expect(heard(false, { ...fall, player: 1 })).toHaveLength(1);
  });
});
