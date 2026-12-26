// Runtime-swap player-color recoloring (ASSET_CONTRACT "Player colors").
// Pure pixel math — DOM-free so it's unit-testable; assets.ts feeds it ImageData buffers.

export type Rgb = [number, number, number];

/** Parse "#RRGGBB" (or "RRGGBB") into [r,g,b]. */
export function hexToRgb(hex: string): Rgb {
  const h = hex.startsWith('#') ? hex.slice(1) : hex;
  const v = parseInt(h, 16);
  return [(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];
}

/**
 * Index of the ramp tone a pixel carries, or -1. Opaque pixels must match exactly. A
 * canvas stores premultiplied colour, so a translucent pixel reads back up to half a
 * step at its own alpha away from the tone it was drawn with; allow just that much.
 */
function rampIndex(r: number, g: number, b: number, a: number, ramp: readonly Rgb[], count: number): number {
  const slack = a === 255 ? 0 : Math.min(MAX_ALPHA_SLACK, Math.ceil(255 / (2 * a)) + 1);
  let best = -1;
  let bestError = Infinity;
  for (let k = 0; k < count; k++) {
    const m = ramp[k];
    const error = Math.max(Math.abs(r - m[0]), Math.abs(g - m[1]), Math.abs(b - m[2]));
    if (error <= slack && error < bestError) {
      best = k;
      bestError = error;
    }
  }
  return best;
}

/** Under half the 51 steps between mask tones, so a faint pixel never takes its neighbour's. */
const MAX_ALPHA_SLACK = 25;

/**
 * Substitution of the 3-tone magenta mask ramp with a player ramp,
 * in place, on RGBA pixel data. Ramps are ordered light/mid/dark to match
 * meta.bannerfall.maskPalette / playerRamps.
 */
export function swapPalette(pixels: Uint8ClampedArray, maskRamp: readonly Rgb[], playerRamp: readonly Rgb[]): void {
  const n = Math.min(maskRamp.length, playerRamp.length);
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] === 0) continue;
    const k = rampIndex(pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3], maskRamp, n);
    if (k < 0) continue;
    const p = playerRamp[k];
    pixels[i] = p[0];
    pixels[i + 1] = p[1];
    pixels[i + 2] = p[2];
  }
}

/** True if any pixel matches any mask ramp color (atlas needs per-color copies). */
export function containsMask(pixels: Uint8ClampedArray, maskRamp: readonly Rgb[]): boolean {
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] === 0) continue;
    if (rampIndex(pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3], maskRamp, maskRamp.length) >= 0) return true;
  }
  return false;
}

/**
 * Fallback player ramps (light/mid/dark hex) matching ART_BIBLE §2 — used ONLY
 * when atlases are absent (mock-frame dev mode) or ship no
 * meta.bannerfall.playerRamps. With real atlases the meta always wins, so the
 * renderer never depends on these hexes in production.
 */
export const FALLBACK_PLAYER_RAMPS: readonly (readonly [string, string, string])[] = [
  ['#5C8CD6', '#2F5FB5', '#1C3B76'], // 0 blue
  ['#E06050', '#B3261E', '#711512'], // 1 red
  ['#6CBF5C', '#3E8C34', '#24591E'], // 2 green
  ['#F2D45C', '#D4A82A', '#8E6E14'], // 3 yellow
  ['#7AD2D2', '#38A6AA', '#1D6C70'], // 4 cyan
  ['#B07CD6', '#7E44A8', '#4C2370'], // 5 purple
  ['#C9C9CF', '#92929B', '#5A5A64'], // 6 gray
  ['#F0A04E', '#D26A1E', '#8C4212'], // 7 orange
];

/** Human-readable names kept in the same order as the player-color ramps. */
export const FALLBACK_PLAYER_COLOR_NAMES = [
  'Blue', 'Red', 'Green', 'Yellow', 'Cyan', 'Purple', 'Gray', 'Orange',
] as const;

export const FALLBACK_MASK_PALETTE: readonly [string, string, string] = ['#FF00FF', '#CC00CC', '#990099'];

/**
 * Gaia "player color": some gaia sprites legitimately carry a mask band (sheep
 * ownership mark per AoE2 — recolors when captured). Unowned/gaia entities swap
 * it to this neutral wool-gray ramp so raw magenta never reaches the screen.
 */
export const GAIA_NEUTRAL_COLOR = -1;
export const GAIA_NEUTRAL_RAMP: readonly [string, string, string] = ['#D8D2C6', '#9C9482', '#655F52'];

/**
 * The two ramps a humanoid rig's outfit is painted from (ART_BIBLE §1): cloth for
 * tunics and kilts, metal for harness, helm and blade. Which one a rig actually uses
 * depends on its tier — a militia is all cloth and a champion, knight or paladin is
 * all metal — so a hero accent has to repaint both to be visible on every rig it may
 * alias. Horse coats (wood/dirt tones) and the player-colour band are left alone.
 */
export const UNIT_CLOTH_RAMP: readonly [string, string, string] = ['#B89E73', '#957C56', '#6E5940'];
export const UNIT_METAL_RAMP: readonly [string, string, string] = ['#A7B1BA', '#78828C', '#4A505A'];

/** A second palette substitution layered on top of the player-colour swap. */
export interface ColorAccent {
  /** Stable identity for texture caching (the hero def id). */
  id: string;
  /** Source tones to replace, light→dark. */
  from: readonly Rgb[];
  /** Replacement tones, in the same order. */
  to: readonly Rgb[];
}

/**
 * Dye one pre-rendered pixel towards `tone` at its own brightness. HD frames have
 * thousands of blended colours, so an outfit cannot be found by exact match: instead
 * skin, leather, wood and horse coats (warm and saturated) are left alone, bright steel
 * mostly keeps its shine, and the greys and muted cloth between them take the colour.
 */
export function dyePixel(r: number, g: number, b: number, tone: Rgb): Rgb {
  const max = Math.max(r, g, b);
  if (max === 0) return [r, g, b];
  const saturation = (max - Math.min(r, g, b)) / max;
  const natural = r >= g && g >= b ? Math.min(1, Math.max(0, (saturation - 0.22) / 0.16)) : 0;
  const light = luminance(r, g, b);
  const shine = Math.min(1, Math.max(0, (light / 255 - 0.55) / 0.15));
  const amount = 0.85 * (1 - natural) * (1 - 0.65 * shine);
  const lift = light / Math.max(1, luminance(tone[0], tone[1], tone[2]));
  const mix = (from: number, to: number): number =>
    Math.round(from + (Math.min(255, to * lift) - from) * amount);
  return [mix(r, tone[0]), mix(g, tone[1]), mix(b, tone[2])];
}

function luminance(r: number, g: number, b: number): number {
  return r * 0.3 + g * 0.59 + b * 0.11;
}

/**
 * Full per-entity palette pass: the owner's player ramp over the magenta mask, plus
 * the optional accent over its own source ramp. Both substitutions are applied in ONE
 * pass so each pixel is rewritten at most once — a second pass could re-swap a pixel
 * the player ramp just wrote, silently repainting ownership as accent cloth. Returns
 * true when anything changed, so callers can keep serving the plain atlas texture for
 * frames that carry neither ramp.
 *
 * `preRendered` art has no palette to match, so there the accent is dyed in by
 * `dyePixel` instead, on every pixel that is not an ownership pixel.
 */
export function applyEntityPalette(
  pixels: Uint8ClampedArray,
  maskRamp: readonly Rgb[],
  playerRamp: readonly Rgb[] | undefined,
  accent?: ColorAccent,
  preRendered = false,
): boolean {
  if (accent && preRendered) {
    dyeAroundMask(pixels, maskRamp, accent.to[0]);
    if (playerRamp) swapPalette(pixels, maskRamp, playerRamp);
    return true;
  }
  const from: Rgb[] = [];
  const to: Rgb[] = [];
  const add = (src: readonly Rgb[], dst: readonly Rgb[]): void => {
    for (let i = 0; i < Math.min(src.length, dst.length); i++) {
      from.push(src[i]);
      to.push(dst[i]);
    }
  };
  if (playerRamp) add(maskRamp, playerRamp);
  if (accent) add(accent.from, accent.to);
  if (from.length === 0 || !containsMask(pixels, from)) return false;
  swapPalette(pixels, from, to);
  return true;
}

function dyeAroundMask(pixels: Uint8ClampedArray, maskRamp: readonly Rgb[], tone: Rgb): void {
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] === 0) continue;
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    if (rampIndex(r, g, b, pixels[i + 3], maskRamp, maskRamp.length) >= 0) continue;
    const dyed = dyePixel(r, g, b, tone);
    pixels[i] = dyed[0];
    pixels[i + 1] = dyed[1];
    pixels[i + 2] = dyed[2];
  }
}
