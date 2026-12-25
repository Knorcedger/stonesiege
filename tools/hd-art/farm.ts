// Turns the one authored ripe field into the other states a farm can be in.
// Only the crop is repainted: the fence, the slab edge and the row relief stay
// the authored ones, so every state lines up pixel for pixel.

import type { Raster } from '../assetgen/src/raster.ts';

export type FieldState = 'ripe' | 'sown' | 'spent';

/** Where the 2:1 ground diamond of the field sits inside its frame. */
export interface FieldGround {
  cx: number;
  cy: number;
  halfWidth: number;
  halfHeight: number;
}

/** The fence stands above the two far edges; the crop behind it reaches just past them. */
const FENCE_MARGIN = -0.03;

const SOIL = [104, 70, 43] as const;
const STUBBLE = [158, 132, 92] as const;

/** Ripe corn reads as strong yellow over blue, or as a near-white glint on an ear. */
function isCrop(r: number, g: number, b: number): boolean {
  return (r > 84 && r - b > 40 && g - b > 18) || g > 160;
}

/** Repaint the crop for `state`. Returns how many pixels changed. */
export function repaintField(raster: Raster, ground: FieldGround, state: FieldState): number {
  if (state === 'ripe') return 0;
  let changed = 0;
  for (let y = 0; y < raster.height; y++) {
    for (let x = 0; x < raster.width; x++) {
      const alpha = raster.alphaAt(x, y);
      if (alpha === 0) continue;
      const across = (x + 0.5 - ground.cx) / ground.halfWidth;
      const down = (y + 0.5 - ground.cy) / ground.halfHeight;
      // Distance from each of the two far, fenced edges, in plot lengths.
      if ((1 + down + across) / 2 < FENCE_MARGIN || (1 + down - across) / 2 < FENCE_MARGIN) continue;
      const [r, g, b] = raster.get(x, y);
      if (!isCrop(r, g, b)) continue;
      const light = (r * 0.299 + g * 0.587 + b * 0.114) / 150;
      // Cut stalks catch the light on top of the ridges; turned earth stays earth.
      const straw = state === 'spent' ? Math.max(0, Math.min(0.75, (light - 0.75) * 1.5)) : 0;
      const shade = 0.5 + light * 0.5;
      const mix = (i: 0 | 1 | 2): number =>
        Math.max(0, Math.min(255, Math.round((SOIL[i] * (1 - straw) + STUBBLE[i] * straw) * shade)));
      raster.set(x, y, [mix(0), mix(1), mix(2)], alpha);
      changed++;
    }
  }
  return changed;
}
