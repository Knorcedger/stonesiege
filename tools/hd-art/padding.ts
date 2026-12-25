// Canvas room for poses that swing or fall past the standing figure's frame.
import { Raster } from '../assetgen/src/raster.ts';

export interface Padding {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Copy a raster onto a canvas with `pad` extra transparent pixels on every side. */
export function padRaster(source: Raster, pad: number): Raster {
  const padded = new Raster(source.width + pad * 2, source.height + pad * 2);
  for (let y = 0; y < source.height; y++) {
    const from = y * source.width * 4;
    padded.data.set(
      source.data.subarray(from, from + source.width * 4),
      ((y + pad) * padded.width + pad) * 4,
    );
  }
  return padded;
}

/**
 * Undo `padRaster`, keeping only the extra room the pose actually reached. A pose that
 * stays inside the original canvas comes back at its original size, so frames grow
 * where a blade or a fallen body needs it and nowhere else.
 */
export function shrinkPadding(padded: Raster, pad: number): { raster: Raster; kept: Padding } {
  let left = pad;
  let top = pad;
  let right = padded.width - pad - 1;
  let bottom = padded.height - pad - 1;
  for (let y = 0; y < padded.height; y++) {
    for (let x = 0; x < padded.width; x++) {
      if (padded.data[(y * padded.width + x) * 4 + 3] <= 8) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  const raster = new Raster(right - left + 1, bottom - top + 1);
  for (let y = 0; y < raster.height; y++) {
    const from = ((y + top) * padded.width + left) * 4;
    raster.data.set(padded.data.subarray(from, from + raster.width * 4), y * raster.width * 4);
  }
  return {
    raster,
    kept: {
      left: pad - left,
      top: pad - top,
      right: right - (padded.width - pad - 1),
      bottom: bottom - (padded.height - pad - 1),
    },
  };
}
