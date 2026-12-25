// Moving water: ripples and sun glints on open water, foam that washes along the
// bank and the damp ground beside it. One mesh over the whole map with one small
// lookup texture, so it costs a single draw call however long the shoreline is.
//
// Presentation only. The shore field is a pure function of the map and the clock
// is the sim's own tick time, so a paused battle holds still.

import {
  BufferImageSource, Mesh, MeshGeometry, RendererType, Shader, Texture, type Renderer,
} from 'pixi.js';
import type { GameMap } from '@bf/sim/types';
import { HALF_H, HALF_W } from './camera';

/** Shore-field samples per tile edge. */
export const SHORE_RES = 4;
/** Distances are stored up to this many tiles either side of the waterline. */
export const SHORE_REACH = 2;

/** How much each water terrain moves (0 = dry). */
const WATER_MOTION: Readonly<Record<string, number>> = { water: 1, shallows: 0.6 };
/** Ground that darkens where water laps it; cliffs, decks and roads stay as drawn. */
const TAKES_WET = new Set(['grass', 'dirt', 'sand', 'snow', 'farmland', 'forest']);

/**
 * RGBA per sample: R water motion, G signed distance to the waterline (0.5 at the
 * line, higher over water), B whether this ground shows damp, A unused (opaque).
 * Null when the map has no water.
 */
export function shoreField(map: GameMap): { width: number; height: number; data: Uint8Array } | null {
  const { width: w, height: h } = map;
  const motion = new Float32Array(w * h);
  const wets = new Uint8Array(w * h);
  let any = false;
  for (let i = 0; i < w * h; i++) {
    const id = map.terrainIds[map.terrain[i]] ?? '';
    motion[i] = WATER_MOTION[id] ?? 0;
    if (motion[i] > 0) any = true;
    if (TAKES_WET.has(id)) wets[i] = 1;
  }
  if (!any) return null;

  const width = w * SHORE_RES;
  const height = h * SHORE_RES;
  const data = new Uint8Array(width * height * 4);
  const opposite: number[] = [];
  for (let ty = 0; ty < h; ty++) {
    for (let tx = 0; tx < w; tx++) {
      const tile = ty * w + tx;
      const water = motion[tile] > 0;
      opposite.length = 0;
      for (let ny = Math.max(0, ty - SHORE_REACH); ny <= Math.min(h - 1, ty + SHORE_REACH); ny++) {
        for (let nx = Math.max(0, tx - SHORE_REACH); nx <= Math.min(w - 1, tx + SHORE_REACH); nx++) {
          if ((motion[ny * w + nx] > 0) !== water) opposite.push(nx, ny);
        }
      }
      for (let sy = 0; sy < SHORE_RES; sy++) {
        for (let sx = 0; sx < SHORE_RES; sx++) {
          const px = tx + (sx + 0.5) / SHORE_RES;
          const py = ty + (sy + 0.5) / SHORE_RES;
          let nearest = SHORE_REACH;
          for (let k = 0; k < opposite.length; k += 2) {
            const dx = Math.max(opposite[k] - px, 0, px - opposite[k] - 1);
            const dy = Math.max(opposite[k + 1] - py, 0, py - opposite[k + 1] - 1);
            nearest = Math.min(nearest, Math.hypot(dx, dy));
          }
          const signed = (water ? nearest : -nearest) / SHORE_REACH;
          const o = ((ty * SHORE_RES + sy) * width + tx * SHORE_RES + sx) * 4;
          data[o] = Math.round(motion[tile] * 255);
          data[o + 1] = Math.round((signed * 0.5 + 0.5) * 255);
          data[o + 2] = wets[tile] * 255;
          data[o + 3] = 255;
        }
      }
    }
  }
  return { width, height, data };
}

const VERTEX = `
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
out vec2 vWorld;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
  vWorld = aPosition;
}`;

const FRAGMENT = `
precision highp float;
in vec2 vUV;
in vec2 vWorld;
out vec4 finalColor;
uniform sampler2D uShore;
uniform float uTime;

float hash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

void main() {
  vec4 shore = texture(uShore, vUV);
  float d = (shore.g - 0.5) * ${(SHORE_REACH * 2).toFixed(1)};
  // Dry ground away from the bank is most of most maps: leave before any noise.
  if (d < -0.6) discard;

  // The tile grid is straight; the bank should not be.
  float wobble = noise(vWorld * 0.055) - 0.5;
  float line = d + wobble * 0.42;
  vec4 c = vec4(0.0);

  // Damp ground, drying inland.
  float damp = shore.b * smoothstep(-0.5, -0.05, line) * step(d, 0.0);
  c = vec4(vec3(0.13, 0.10, 0.06), 1.0) * damp * 0.3;

  float wet = smoothstep(-0.02, 0.06, d) * shore.r;
  if (wet > 0.0) {
    // Two wave sheets crossing each other; where they agree the light catches.
    vec2 p = vWorld * vec2(0.032, 0.085);
    float a = noise(p + vec2(uTime * 0.22, uTime * 0.13));
    float b = noise(p * 1.7 + vec2(-uTime * 0.19, uTime * 0.21) + 17.0);
    float wave = a * 0.55 + b * 0.45;
    float crest = smoothstep(0.60, 0.80, wave);
    float trough = smoothstep(0.42, 0.22, wave);
    float ripple = crest * 0.20 * wet;
    c += vec4(vec3(0.72, 0.88, 0.95), 1.0) * ripple;
    c.a += trough * 0.13 * wet;

    // Foam: a lip that breathes against the bank, and a thinner line rolling in.
    float swash = 0.17 + 0.07 * sin(uTime * 0.9 + noise(vWorld * 0.018) * 9.0);
    float grain = noise(vWorld * vec2(0.21, 0.34) + uTime * 0.12);
    float lip = smoothstep(swash + 0.10, swash - 0.06, line) * (0.45 + 0.55 * grain);
    float phase = fract(uTime * 0.09 + noise(vWorld * 0.012) * 2.0);
    float roller = 1.0 - smoothstep(0.0, 0.07, abs(line - (1.25 - phase)));
    roller *= smoothstep(0.35, 0.65, grain) * phase * (1.0 - phase) * 2.4;
    float foam = clamp(lip * 0.62 + roller * 0.5, 0.0, 0.8) * smoothstep(-0.02, 0.06, d);
    c = c * (1.0 - foam) + vec4(vec3(0.93, 0.97, 0.96), 1.0) * foam;
  }
  finalColor = c;
}`;

/** Water motion for a map, or null when it has no water or cannot be drawn. */
export class WaterLayer {
  private constructor(readonly mesh: Mesh<MeshGeometry, Shader>, private readonly texture: Texture) {}

  static create(renderer: Renderer, map: GameMap): WaterLayer | null {
    if (renderer.type !== RendererType.WEBGL) return null;
    const field = shoreField(map);
    if (!field) return null;
    const source = new BufferImageSource({
      resource: field.data, width: field.width, height: field.height,
      format: 'rgba8unorm', scaleMode: 'linear', alphaMode: 'no-premultiply-alpha',
    });
    const { width: w, height: h } = map;
    const geometry = new MeshGeometry({
      positions: new Float32Array([
        0, 0, w * HALF_W, w * HALF_H, (w - h) * HALF_W, (w + h) * HALF_H, -h * HALF_W, h * HALF_H,
      ]),
      uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    const shader = Shader.from({
      gl: { vertex: VERTEX, fragment: FRAGMENT },
      resources: {
        uShore: source,
        uShoreSampler: source.style,
        waterUniforms: { uTime: { value: 0, type: 'f32' } },
      },
    });
    return new WaterLayer(new Mesh({ geometry, shader }), new Texture({ source }));
  }

  /** `seconds` of sim time. */
  update(seconds: number): void {
    (this.mesh.shader!.resources.waterUniforms as { uniforms: { uTime: number } }).uniforms.uTime = seconds;
  }

  destroy(): void {
    this.mesh.shader?.destroy();
    this.mesh.geometry.destroy();
    this.mesh.destroy();
    this.texture.destroy(true);
  }
}
