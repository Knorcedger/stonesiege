import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { Raster } from '../assetgen/src/raster.ts';
import { dyeGarment, removeGreenSpill } from './cloth.ts';
import { sheetFigures } from './figures.ts';
import { padRaster, shrinkPadding } from './padding.ts';

function fill(png: PNG, x0: number, y0: number, x1: number, y1: number, red: number): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) png.data.set([red, 0, 0, 255], (y * png.width + x) * 4);
  }
}

describe('sheetFigures', () => {
  it('takes each figure whole even when it crosses its cell line', () => {
    const sheet = new PNG({ width: 40, height: 80 });
    fill(sheet, 10, 5, 20, 35, 10);
    // This one starts above the row line at y=40: cropping by cell would behead it.
    fill(sheet, 10, 37, 20, 75, 20);
    const [first, second] = sheetFigures(sheet, 1, 2);
    expect([first.width, first.height, first.data[0]]).toEqual([11, 31, 10]);
    expect([second.width, second.height, second.data[0]]).toEqual([11, 39, 20]);
  });

  it('finds one complete figure in every cell of a shipped sheet', () => {
    // A small copy of art/hd/frames/units/crossbowman-walk-grid-cutout-v1.png:
    // CI checks out art/ as Git LFS pointers, not images.
    const sheet = PNG.sync.read(readFileSync(
      new URL('./fixtures/crossbowman-walk-sheet.png', import.meta.url),
    ));
    const heights = sheetFigures(sheet, 6, 5).map((figure) => figure.height);
    expect(heights).toHaveLength(30);
    expect(Math.min(...heights)).toBeGreaterThan(sheet.height / 5 * 0.75);
  });

  it('refuses a sheet with an empty cell', () => {
    expect(() => sheetFigures(new PNG({ width: 20, height: 20 }), 1, 1)).toThrow(/no figure/);
  });
});

describe('dyeGarment', () => {
  it('dyes the tunic in mask tones and leaves skin and trousers alone', () => {
    const body = new Raster(20, 60);
    for (let y = 0; y < 60; y++) {
      for (let x = 0; x < 20; x++) {
        if (y < 10) body.set(x, y, [205, 145, 100]);
        else if (y < 36) body.set(x, y, [120 + x * 5, 114 + x * 5, 92 + x * 5]);
        else body.set(x, y, [96, 62, 30]);
      }
    }
    expect(dyeGarment(body, 'tunic')).toBe(20 * 26);
    expect(body.get(10, 5).slice(0, 3)).toEqual([205, 145, 100]);
    expect(body.get(10, 50).slice(0, 3)).toEqual([96, 62, 30]);
    const tones = new Set(Array.from({ length: 20 }, (_, x) => body.get(x, 20).slice(0, 3).join()));
    expect([...tones].sort()).toEqual(['153,0,153', '204,0,204', '255,0,255']);
  });

  it('reports a figure that has nothing to dye', () => {
    const body = new Raster(10, 10);
    for (let i = 0; i < 100; i++) body.set(i % 10, Math.floor(i / 10), [96, 62, 30]);
    expect(dyeGarment(body, 'tunic')).toBe(0);
  });

  it('neutralises green-screen light but keeps olive cloth', () => {
    expect(removeGreenSpill(60, 160, 50)).toBe(60);
    expect(removeGreenSpill(80, 86, 52)).toBe(86);
  });
});

describe('pose room', () => {
  it('returns an unmoved pose at its original size', () => {
    const body = new Raster(10, 12);
    body.set(0, 0, [1, 2, 3]);
    const { raster, kept } = shrinkPadding(padRaster(body, 6), 6);
    expect(kept).toEqual({ left: 0, top: 0, right: 0, bottom: 0 });
    expect([raster.width, raster.height]).toEqual([10, 12]);
    expect([...raster.data]).toEqual([...body.data]);
  });

  it('keeps only the room the pose reached', () => {
    const padded = padRaster(new Raster(10, 12), 6);
    padded.set(8, 2, [9, 9, 9]);
    const { raster, kept } = shrinkPadding(padded, 6);
    expect(kept).toEqual({ left: 0, top: 4, right: 0, bottom: 0 });
    expect(raster.get(2, 0).slice(0, 3)).toEqual([9, 9, 9]);
  });
});
