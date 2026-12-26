// Battlefield terrain for the generated historical campaigns. A chapter describes its
// ground as a short list of features (rivers, woods, ridges, roads) and this module paints
// them, in order, onto a 72x72 grid. Everything is deterministic data construction.

import type { ScenarioMap } from '../schema';
import { curveTiles } from './authoring';

export type Climate = 'temperate' | 'northern' | 'steppe' | 'mediterranean' | 'desert';
export type Point = [number, number];

export const MAP_SIZE = 72;

export type TerrainFeature =
  | { kind: 'river'; points: Point[]; radius: number }
  | { kind: 'crossing'; points: Point[]; token: 's' | 'r' }
  | { kind: 'patch'; token: 'w' | 's' | 'd' | 'n' | 'a' | '.'; center: Point; radii: Point }
  | { kind: 'marsh'; center: Point; radii: Point }
  | { kind: 'wood'; center: Point; radii: Point }
  | { kind: 'ridge'; points: Point[] }
  | { kind: 'road'; points: Point[] }
  | { kind: 'coast'; side: 'north' | 'south' | 'east' | 'west'; depth: number }
  | { kind: 'resource'; token: 'G' | 'S' | 'B'; at: Point; count: number };

/** Deep water following a curve; `radius` 1 is three tiles across. */
export const river = (points: Point[], radius = 1): TerrainFeature => ({ kind: 'river', points, radius });
/** A wadeable crossing, three tiles wide. Only water tiles change. */
export const ford = (...points: Point[]): TerrainFeature => ({ kind: 'crossing', points, token: 's' });
/** A bridge deck, three tiles wide. Only water tiles change. */
export const bridge = (...points: Point[]): TerrainFeature => ({ kind: 'crossing', points, token: 'r' });
export const lake = (x: number, y: number, rx: number, ry: number): TerrainFeature => (
  { kind: 'patch', token: 'w', center: [x, y], radii: [rx, ry] }
);
/** Bare or snow-covered ground. */
export const ground = (
  token: 'd' | 'n' | 'a' | '.', x: number, y: number, rx: number, ry: number,
): TerrainFeature => ({ kind: 'patch', token, center: [x, y], radii: [rx, ry] });
/** Pools and channels an army can wade through, broken up by dry ground. */
export const marsh = (x: number, y: number, rx: number, ry: number): TerrainFeature => (
  { kind: 'marsh', center: [x, y], radii: [rx, ry] }
);
export const wood = (x: number, y: number, rx: number, ry: number): TerrainFeature => (
  { kind: 'wood', center: [x, y], radii: [rx, ry] }
);
/** Impassable crags. A road laid afterwards cuts a pass through them. */
export const ridge = (...points: Point[]): TerrainFeature => ({ kind: 'ridge', points });
export const road = (...points: Point[]): TerrainFeature => ({ kind: 'road', points });
export const coast = (side: 'north' | 'south' | 'east' | 'west', depth: number): TerrainFeature => (
  { kind: 'coast', side, depth }
);
export const resource = (token: 'G' | 'S' | 'B', x: number, y: number, count = 3): TerrainFeature => (
  { kind: 'resource', token, at: [x, y], count }
);

const BASE_GROUND: Record<Climate, string> = {
  temperate: '.', northern: 'n', steppe: '.', mediterranean: '.', desert: 'a',
};

/** Ground a road, wood or resource may be painted over. */
const DRY = new Set(['.', 'n', 'a', 'd', 'r']);

/** Paint `features` in order, then clear `standing` tiles so nothing is placed inside a tree. */
export function paintBattlefield(
  climate: Climate, features: TerrainFeature[], standing: Point[],
): ScenarioMap {
  const base = BASE_GROUND[climate];
  const grid = Array.from({ length: MAP_SIZE }, () => Array<string>(MAP_SIZE).fill(base));
  const inside = (x: number, y: number) => x > 0 && y > 0 && x < MAP_SIZE - 1 && y < MAP_SIZE - 1;
  const around = (tiles: Point[], radius: number, paint: (x: number, y: number) => void) => {
    for (const [cx, cy] of tiles) {
      for (let y = cy - radius; y <= cy + radius; y++) {
        for (let x = cx - radius; x <= cx + radius; x++) if (inside(x, y)) paint(x, y);
      }
    }
  };
  const ellipse = ([cx, cy]: Point, [rx, ry]: Point, paint: (x: number, y: number) => void) => {
    for (let y = cy - ry; y <= cy + ry; y++) {
      for (let x = cx - rx; x <= cx + rx; x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx * ry * ry + dy * dy * rx * rx <= rx * rx * ry * ry && inside(x, y)) paint(x, y);
      }
    }
  };

  for (const feature of features) {
    switch (feature.kind) {
      case 'river':
        around(curveTiles(feature.points), feature.radius, (x, y) => { grid[y][x] = 'w'; });
        break;
      case 'crossing':
        around(curveTiles(feature.points), 1, (x, y) => {
          if (grid[y][x] === 'w' || grid[y][x] === 's') grid[y][x] = feature.token;
        });
        break;
      case 'patch':
        ellipse(feature.center, feature.radii, (x, y) => { grid[y][x] = feature.token; });
        break;
      case 'marsh':
        ellipse(feature.center, feature.radii, (x, y) => {
          if (DRY.has(grid[y][x]) && (x * 3 + y * 5 + ((x * y) >> 2)) % 7 < 3) grid[y][x] = 's';
        });
        break;
      case 'wood':
        ellipse(feature.center, feature.radii, (x, y) => {
          if (DRY.has(grid[y][x]) && (x * 7 + y * 13 + ((x * y) >> 1)) % 5 < 3) grid[y][x] = 'T';
        });
        break;
      case 'ridge':
        around(curveTiles(feature.points), 1, (x, y) => { grid[y][x] = 'c'; });
        break;
      case 'road': {
        const tiles = curveTiles(feature.points);
        around(tiles, 1, (x, y) => {
          if (grid[y][x] === 'T' || grid[y][x] === 'c') grid[y][x] = base;
        });
        for (const [x, y] of tiles) if (inside(x, y) && DRY.has(grid[y][x])) grid[y][x] = 'r';
        break;
      }
      case 'coast':
        for (let along = 1; along < MAP_SIZE - 1; along++) {
          // A shoreline that wanders by up to two tiles instead of a ruled edge.
          const depth = feature.depth + [0, 1, 1, 2, 2, 1, 0, 0][(along >> 2) % 8];
          for (let step = 1; step <= depth; step++) {
            const far = MAP_SIZE - 1 - step;
            const [x, y] = feature.side === 'west' ? [step, along]
              : feature.side === 'east' ? [far, along]
                : feature.side === 'north' ? [along, step] : [along, far];
            grid[y][x] = 'w';
          }
        }
        break;
      case 'resource':
        for (let i = 0; i < feature.count; i++) grid[feature.at[1]][feature.at[0] + i] = feature.token;
        break;
    }
  }

  around(standing, 1, (x, y) => {
    if (grid[y][x] === 'T' || grid[y][x] === 'c') grid[y][x] = base;
  });
  // Impassable rim: nothing paths along the edge of the world.
  for (let i = 0; i < MAP_SIZE; i++) {
    grid[0][i] = 'c'; grid[MAP_SIZE - 1][i] = 'c'; grid[i][0] = 'c'; grid[i][MAP_SIZE - 1] = 'c';
  }

  const soil = climate === 'desert' ? 'sand' : climate === 'northern' ? 'snow' : 'grass';
  return {
    width: MAP_SIZE,
    height: MAP_SIZE,
    legend: {
      '.': { terrain: 'grass' },
      n: { terrain: 'snow' },
      a: { terrain: 'sand' },
      d: { terrain: 'dirt' },
      r: { terrain: 'road' },
      w: { terrain: 'water' },
      s: { terrain: 'shallows' },
      c: { terrain: 'cliff' },
      T: { terrain: soil, object: 'tree' },
      G: { terrain: soil, object: 'gold' },
      S: { terrain: soil, object: 'stone' },
      B: { terrain: soil, object: 'berries' },
    },
    rows: grid.map((row) => row.join('')),
  };
}
