import { describe, expect, it } from 'vitest';
import {
  applyEntityPalette, containsMask, dyePixel, hexToRgb, swapPalette, FALLBACK_MASK_PALETTE,
  FALLBACK_PLAYER_COLOR_NAMES, FALLBACK_PLAYER_RAMPS, UNIT_CLOTH_RAMP, type Rgb,
} from './recolor';

const MASK: Rgb[] = FALLBACK_MASK_PALETTE.map(hexToRgb);
const BLUE: Rgb[] = [hexToRgb('#5C8CD6'), hexToRgb('#2F5FB5'), hexToRgb('#1C3B76')];

function px(...pixels: Array<[number, number, number, number]>): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels.length * 4);
  pixels.forEach(([r, g, b, a], i) => out.set([r, g, b, a], i * 4));
  return out;
}

describe('hexToRgb', () => {
  it('parses with and without #', () => {
    expect(hexToRgb('#FF00FF')).toEqual([255, 0, 255]);
    expect(hexToRgb('990099')).toEqual([153, 0, 153]);
  });
});

describe('swapPalette (runtime-swap per ASSET_CONTRACT)', () => {
  it('swaps all three mask tones to the matching ramp tones', () => {
    const data = px([255, 0, 255, 255], [204, 0, 204, 255], [153, 0, 153, 255]);
    swapPalette(data, MASK, BLUE);
    expect([...data.slice(0, 3)]).toEqual(BLUE[0]);
    expect([...data.slice(4, 7)]).toEqual(BLUE[1]);
    expect([...data.slice(8, 11)]).toEqual(BLUE[2]);
  });

  it('is an exact match: non-mask and transparent pixels untouched', () => {
    const data = px(
      [255, 0, 254, 255], // near-magenta but NOT the mask
      [255, 0, 255, 0],   // mask color but fully transparent
      [107, 140, 63, 255], // grassBase
    );
    const before = [...data];
    swapPalette(data, MASK, BLUE);
    expect([...data]).toEqual(before);
  });
});

describe('translucent mask pixels', () => {
  /** What a canvas hands back for a colour stored premultiplied at 8 bits. */
  const stored = (value: number, alpha: number): number =>
    Math.min(255, Math.round((Math.round((value * alpha) / 255) * 255) / alpha));

  it('swaps every tone at every alpha a premultiplied canvas can hold it apart', () => {
    for (let alpha = 8; alpha <= 255; alpha++) {
      MASK.forEach((tone, k) => {
        const data = px([stored(tone[0], alpha), 0, stored(tone[2], alpha), alpha]);
        expect(containsMask(data, MASK), `tone ${k} at alpha ${alpha}`).toBe(true);
        swapPalette(data, MASK, BLUE);
        expect([...data], `tone ${k} at alpha ${alpha}`).toEqual([...BLUE[k], alpha]);
      });
    }
  });

  it('leaves translucent art colours alone', () => {
    const data = px([140, 60, 130, 200], [107, 140, 63, 40]);
    const before = [...data];
    swapPalette(data, MASK, BLUE);
    expect([...data]).toEqual(before);
  });
});

describe('containsMask', () => {
  it('detects mask pixels and ignores transparent ones', () => {
    expect(containsMask(px([204, 0, 204, 255]), MASK)).toBe(true);
    expect(containsMask(px([204, 0, 204, 0], [10, 20, 30, 255]), MASK)).toBe(false);
  });
});

describe('player color accessibility names', () => {
  it('provides one distinct readable name for every banner ramp', () => {
    expect(FALLBACK_PLAYER_COLOR_NAMES).toHaveLength(FALLBACK_PLAYER_RAMPS.length);
    expect(new Set(FALLBACK_PLAYER_COLOR_NAMES).size).toBe(FALLBACK_PLAYER_RAMPS.length);
    expect(FALLBACK_PLAYER_COLOR_NAMES).toEqual([
      'Blue', 'Red', 'Green', 'Yellow', 'Cyan', 'Purple', 'Gray', 'Orange',
    ]);
  });
});

describe('hero dye on pre-rendered art', () => {
  const WATER = hexToRgb('#4884A4');
  const accent = { id: 'heroWallace', from: [], to: [WATER] };

  it('colours grey mail at the same brightness', () => {
    const [r, g, b] = dyePixel(90, 90, 92, WATER);
    expect(b).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(r);
    expect(Math.abs(r * 0.3 + g * 0.59 + b * 0.11 - 90)).toBeLessThan(4);
  });

  it('leaves skin, leather and a bay horse as they are', () => {
    for (const natural of [[205, 145, 100], [96, 62, 30], [120, 76, 40]] as Rgb[]) {
      expect(dyePixel(...natural, WATER)).toEqual(natural);
    }
  });

  it('keeps most of the shine on bright steel', () => {
    const [r, , b] = dyePixel(215, 218, 220, WATER);
    expect(b - r).toBeLessThan(60);
  });

  it('never dyes ownership pixels', () => {
    const data = px([255, 0, 255, 255], [153, 0, 153, 255], [90, 90, 92, 255]);
    expect(applyEntityPalette(data, MASK, BLUE, accent, true)).toBe(true);
    expect([...data.slice(0, 3)]).toEqual(BLUE[0]);
    expect([...data.slice(4, 7)]).toEqual(BLUE[2]);
    expect([...data.slice(8, 11)]).toEqual(dyePixel(90, 90, 92, WATER));
  });
});

describe('applyEntityPalette (player color + hero accent)', () => {
  const CLOTH: Rgb[] = UNIT_CLOTH_RAMP.map(hexToRgb);
  const HERO: Rgb[] = ['#4884A4', '#2C6283', '#1D4763'].map(hexToRgb);
  const accent = { id: 'heroWallace', from: CLOTH, to: HERO };

  it('repaints a hero tunic without touching his player color band', () => {
    const data = px(
      [...CLOTH[0], 255] as [number, number, number, number],
      [...CLOTH[1], 255] as [number, number, number, number],
      [255, 0, 255, 255], // player mask
    );
    expect(applyEntityPalette(data, MASK, BLUE, accent)).toBe(true);
    expect([...data.slice(0, 3)]).toEqual(HERO[0]);
    expect([...data.slice(4, 7)]).toEqual(HERO[1]);
    expect([...data.slice(8, 11)]).toEqual(BLUE[0]);
  });

  it('leaves the rank and file in their own cloth', () => {
    const data = px([...CLOTH[0], 255] as [number, number, number, number], [255, 0, 255, 255]);
    expect(applyEntityPalette(data, MASK, BLUE)).toBe(true);
    expect([...data.slice(0, 3)]).toEqual(CLOTH[0]);
    expect([...data.slice(4, 7)]).toEqual(BLUE[0]);
  });

  it('reports no change for frames carrying neither ramp, so the plain texture is reused', () => {
    const data = px([107, 140, 63, 255]); // grassBase
    expect(applyEntityPalette(data, MASK, BLUE, accent)).toBe(false);
    expect([...data.slice(0, 3)]).toEqual([107, 140, 63]);
  });

  it('accents an unowned hero even with no player ramp to apply', () => {
    const data = px([...CLOTH[2], 255] as [number, number, number, number]);
    expect(applyEntityPalette(data, MASK, undefined, accent)).toBe(true);
    expect([...data.slice(0, 3)]).toEqual(HERO[2]);
  });

  it('never lets the accent eat pixels the player swap just wrote', () => {
    // A player ramp tone that collides with a cloth tone must survive as painted:
    // ownership is the higher-priority signal, and one pixel is rewritten once.
    const collide: Rgb[] = [CLOTH[0], BLUE[1], BLUE[2]];
    const data = px([255, 0, 255, 255]);
    expect(applyEntityPalette(data, MASK, collide, accent)).toBe(true);
    expect([...data.slice(0, 3)]).toEqual(CLOTH[0]);
  });
});
