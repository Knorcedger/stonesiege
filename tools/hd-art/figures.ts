// Whole-figure extraction for authored animation sheets.
import { PNG } from 'pngjs';

/** Edge haze below this alpha never joins two neighbouring figures. */
const FIGURE_ALPHA = 8;
/** Specks smaller than this are generator dust, not part of anybody. */
const MIN_PART_PIXELS = 40;

interface Part {
  pixels: number[];
  left: number;
  top: number;
  right: number;
  bottom: number;
  cx: number;
  cy: number;
}

/**
 * Cut an animation sheet into one PNG per figure, in row-major cell order.
 *
 * The authored sheets are laid out on a grid but the figures are not confined to it:
 * heads and boots cross the cell lines. Cropping by cell therefore beheaded figures
 * and left a neighbour's scalp under their feet. Every figure is a separate silhouette,
 * so each one is taken whole and belongs to the cell its centre of mass falls in.
 */
export function sheetFigures(png: PNG, columns: number, rows: number): PNG[] {
  const { width, height, data } = png;
  const seen = new Uint8Array(width * height);
  const cells: Part[][] = Array.from({ length: columns * rows }, () => []);
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || data[start * 4 + 3] < FIGURE_ALPHA) continue;
    seen[start] = 1;
    const pixels = [start];
    const part: Part = { pixels, left: width, top: height, right: 0, bottom: 0, cx: 0, cy: 0 };
    for (let cursor = 0; cursor < pixels.length; cursor++) {
      const x = pixels[cursor] % width;
      const y = Math.floor(pixels[cursor] / width);
      part.cx += x;
      part.cy += y;
      part.left = Math.min(part.left, x);
      part.right = Math.max(part.right, x);
      part.top = Math.min(part.top, y);
      part.bottom = Math.max(part.bottom, y);
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
          const next = ny * width + nx;
          if (seen[next] || data[next * 4 + 3] < FIGURE_ALPHA) continue;
          seen[next] = 1;
          pixels.push(next);
        }
      }
    }
    if (pixels.length < MIN_PART_PIXELS) continue;
    part.cx /= pixels.length;
    part.cy /= pixels.length;
    const column = Math.min(columns - 1, Math.floor((part.cx * columns) / width));
    const row = Math.min(rows - 1, Math.floor((part.cy * rows) / height));
    cells[row * columns + column].push(part);
  }

  return cells.map((parts, index) => {
    if (parts.length === 0) throw new Error(`animation sheet cell ${index} contains no figure`);
    const left = Math.min(...parts.map((p) => p.left));
    const top = Math.min(...parts.map((p) => p.top));
    const right = Math.max(...parts.map((p) => p.right));
    const bottom = Math.max(...parts.map((p) => p.bottom));
    const figure = new PNG({ width: right - left + 1, height: bottom - top + 1 });
    for (const { pixels } of parts) {
      for (const pixel of pixels) {
        const x = (pixel % width) - left;
        const y = Math.floor(pixel / width) - top;
        data.copy(figure.data, (y * figure.width + x) * 4, pixel * 4, pixel * 4 + 4);
      }
    }
    return figure;
  });
}
