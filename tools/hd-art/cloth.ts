// Player ownership worn as cloth: finds the garment in an authored render and
// repaints it in the exact three-tone runtime mask.
import type { Raster } from '../assetgen/src/raster.ts';

export type Garment = 'tunic' | 'slate' | 'hood' | 'habit' | 'coat' | 'crimson' | 'teal' | 'linen' | 'plaid';

interface GarmentRule {
  /** Garment band as a fraction of the figure's height, so boots and hats stay out. */
  from: number;
  to: number;
  /** Smallest patch kept, as a fraction of the figure's opaque pixels. */
  minPatch: number;
  matches: (r: number, g: number, b: number) => boolean;
}

const RULES: Record<Garment, GarmentRule> = {
  // Villager: pale undyed linen. Skin and leather are far more saturated.
  tunic: {
    from: 0.13, to: 0.66, minPatch: 0.02,
    matches: (r, g, b) => r > 60 && r >= b && r - b < r * 0.47 && r - g < r * 0.2,
  },
  // Crossbowmen: the pale shirt between mail coif and boots.
  linen: {
    from: 0.3, to: 0.72, minPatch: 0.01,
    matches: (r, g, b) => r > 96 && r >= b && r - b < r * 0.42 && r - b > r * 0.08 && r - g < r * 0.18,
  },
  // Highland raiders: the red and violet weave of the kilt.
  plaid: {
    from: 0.4, to: 0.82, minPatch: 0.01,
    matches: (r, g, b) => r > 24 && r > g * 1.12 && b > g * 0.94,
  },
  // Foot soldiers: blue-grey wool over neutral mail.
  slate: {
    from: 0.14, to: 0.74, minPatch: 0.004,
    matches: (r, g, b) => b > 24 && b - r >= Math.max(2, b * 0.06) && b >= g,
  },
  // Archers: olive hood, mantle and hose.
  hood: {
    from: 0, to: 0.8, minPatch: 0.006,
    matches: (r, g, b) => g > 20 && g >= r * 0.9 && g > b * 1.12,
  },
  // Monk: dark brown habit over a pale robe.
  habit: {
    from: 0.05, to: 0.86, minPatch: 0.03,
    matches: (r, g, b) => r > 8 && r < 128 && r >= g - 2 && r > b && r - g < r * 0.34,
  },
  // Scout: grey riding coat on a chestnut horse.
  coat: {
    from: 0.08, to: 0.62, minPatch: 0.015,
    matches: (r, g, b) => Math.max(r, g, b) > 20 && Math.max(r, g, b) < 150
      && Math.max(r, g, b) - Math.min(r, g, b) < Math.max(r, g, b) * 0.3,
  },
  // Cataphract: crimson cloak and barding.
  crimson: {
    from: 0.05, to: 0.95, minPatch: 0.002,
    matches: (r, g, b) => r > 58 && r > g * 1.95 && r > b * 1.5,
  },
  // Steppe and desert riders: teal coat and trousers beside their blue saddlecloth.
  teal: {
    from: 0.08, to: 0.8, minPatch: 0.003,
    matches: (r, g, b) => Math.max(g, b) > 28 && b - r > 3 && g - r > 0,
  },
};

const LIGHT = [255, 0, 255] as const;
const MID = [204, 0, 204] as const;
const DARK = [153, 0, 153] as const;

/** Authored blue heraldry: the original art's own placeholder for the player colour. */
export function isBlueDye(r: number, g: number, b: number): boolean {
  return b > 55 && b - r > 18 && b - g > 6;
}

const isMask = (r: number, g: number, b: number): boolean => g === 0 && r === b && r >= 153;

/**
 * Repaint one garment in the ownership mask, in place. Returns the pixels dyed.
 *
 * The garment's own shading picks the tone: its darkest folds become the dark mask
 * tone and its lit side the light one, so the cloth keeps its form in every colour.
 * A `lying` figure has no head-to-foot band, so its whole body is searched.
 */
export function dyeGarment(raster: Raster, garment: Garment, lying = false): number {
  const rule = RULES[garment];
  const { width, height } = raster;
  let top = height;
  let bottom = -1;
  let opaque = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (raster.get(x, y)[3] < 24) continue;
      opaque++;
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (bottom < 0) return 0;
  const figure = bottom - top + 1;
  const hit = new Uint8Array(width * height);
  const from = lying ? top : Math.round(top + figure * rule.from);
  const to = lying ? height : Math.min(height, top + figure * rule.to);
  for (let y = from; y < to; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = raster.get(x, y);
      if (a >= 24 && !isMask(r, g, b) && (isBlueDye(r, g, b) || rule.matches(r, g, b))) hit[y * width + x] = 1;
    }
  }
  const cloth = closePinholes(dropSpecks(hit, width, height, Math.max(3, opaque * rule.minPatch)), raster);
  const raw = new Float32Array(cloth.length);
  for (let i = 0; i < cloth.length; i++) {
    if (!cloth[i]) continue;
    const [r, g, b] = raster.get(i % width, Math.floor(i / width));
    raw[i] = r * 0.299 + g * 0.587 + b * 0.114;
  }
  // Three flat tones turn weave texture into noise, so folds are read from the
  // light around each pixel instead of from the pixel alone.
  const light = new Float32Array(cloth.length);
  const lumas: number[] = [];
  for (let i = 0; i < cloth.length; i++) {
    if (!cloth[i]) continue;
    let sum = raw[i] * 2;
    let weight = 2;
    const x = i % width;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const near = i + oy * width + ox;
        if (x + ox < 0 || x + ox >= width || near < 0 || near >= cloth.length || !cloth[near]) continue;
        sum += raw[near];
        weight++;
      }
    }
    light[i] = sum / weight;
    lumas.push(light[i]);
  }
  if (lumas.length === 0) return 0;
  lumas.sort((a, b) => a - b);
  const shade = lumas[Math.floor(lumas.length * 0.36)];
  const lit = lumas[Math.floor(lumas.length * 0.8)];
  for (let i = 0; i < cloth.length; i++) {
    if (!cloth[i]) continue;
    const x = i % width;
    const y = Math.floor(i / width);
    raster.set(x, y, light[i] <= shade ? DARK : light[i] >= lit ? LIGHT : MID, raster.get(x, y)[3]);
  }
  return lumas.length;
}

/** Keep only patches big enough to be cloth instead of stray colour noise. */
function dropSpecks(hit: Uint8Array, width: number, height: number, minimum: number): Uint8Array {
  const kept = new Uint8Array(hit.length);
  const seen = new Uint8Array(hit.length);
  for (let start = 0; start < hit.length; start++) {
    if (!hit[start] || seen[start]) continue;
    seen[start] = 1;
    const patch = [start];
    for (let cursor = 0; cursor < patch.length; cursor++) {
      const x = patch[cursor] % width;
      const y = Math.floor(patch[cursor] / width);
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const next = ny * width + nx;
        if (!hit[next] || seen[next]) continue;
        seen[next] = 1;
        patch.push(next);
      }
    }
    if (patch.length >= minimum) for (const pixel of patch) kept[pixel] = 1;
  }
  return kept;
}

/** Take leftover green-screen light off edges and reflections; olive cloth stays. */
export function removeGreenSpill(r: number, g: number, b: number): number {
  return g > 40 && g > r * 1.3 && g > b * 1.3 ? Math.max(r, b) : g;
}

/** Fill lone gaps inside a garment, which would otherwise sparkle through the dye. */
function closePinholes(cloth: Uint8Array, raster: Raster): Uint8Array {
  const { width, height } = raster;
  const closed = cloth.slice();
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (cloth[i]) continue;
      const [r, g, b, a] = raster.get(x, y);
      if (a < 24 || isMask(r, g, b)) continue;
      if (cloth[i - 1] + cloth[i + 1] + cloth[i - width] + cloth[i + width] >= 3) closed[i] = 1;
    }
  }
  return closed;
}
