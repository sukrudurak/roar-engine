import type { Scene3D } from '../world3d/Scene3D';
import type { Mesh } from '../engine3d/scene';
import { colorToLinear } from '../engine3d/math';

export interface TerrainOptions {
  seed?: number;
  /** Side length in metres. */
  size?: number;
  /** Cells along one edge, up to 256 to match the physics heightfield. */
  detail?: number;
  /** Vertical scale in metres. */
  relief?: number;
  /** Override the valley generator with an absolute height in metres. */
  height?: (x: number, z: number) => number;
}

export function randomSource(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (v: number) => v * v * (3 - 2 * v);
function noise(x: number, z: number, seed: number) {
  const i = Math.floor(x),
    j = Math.floor(z);
  function corner(a: number, b: number) {
    let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ seed;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  const t = smooth(x - i);
  return mix(
    mix(corner(i, j), corner(i + 1, j), t),
    mix(corner(i, j + 1), corner(i + 1, j + 1), t),
    smooth(z - j),
  );
}

/** A centred heightfield. Queries interpolate the very same triangles as Scene3D.terrain. */
export class TerrainField {
  readonly size: number;
  readonly detail: number;
  readonly seed: number;
  private readonly heights: Float32Array;
  constructor(options: TerrainOptions = {}) {
    const { size = 96, detail = 144, seed = 41, relief = 18, height } = options;
    if (
      !Number.isFinite(size) ||
      size <= 0 ||
      !Number.isInteger(detail) ||
      detail < 2 ||
      detail > 256 ||
      !Number.isSafeInteger(seed) ||
      !Number.isFinite(relief) ||
      relief <= 0
    )
      throw RangeError('Invalid terrain settings');
    this.size = size;
    this.detail = detail;
    this.seed = seed;
    const heights = (this.heights = new Float32Array((detail + 1) ** 2));
    for (let j = 0; j <= detail; j++)
      for (let i = 0; i <= detail; i++) {
        const x = i / detail - 0.5,
          z = j / detail - 0.5;
        let value: number;
        if (height) value = height(x * size, z * size);
        else {
          let n = 0;
          for (let k = 0; k < 5; k++) {
            const f = 5 * 2 ** k;
            n += (noise(x * f, z * f, seed + k) - 0.5) * 0.52 ** k;
          }
          const bank = Math.abs(x - 0.068 * Math.sin(z * 10 + seed * 0.1));
          const ridge = Math.hypot(bank, z * 0.68);
          value =
            relief * ((ridge - 0.185) * 1.22 + n * (0.22 + ridge * 0.68) + Math.max(0, -z - 0.18) * 1.05);
        }
        heights[j * (detail + 1) + i] = value;
        if (!Number.isFinite(heights[j * (detail + 1) + i])) throw RangeError('Invalid terrain height');
      }
  }
  /** Coordinates beyond the field clamp to its edge. */
  heightAt(x: number, z: number) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw RangeError('Invalid terrain coordinates');
    const n = this.detail,
      w = n + 1,
      h = this.heights;
    const u = Math.min(n, Math.max(0, (x / this.size + 0.5) * n)),
      v = Math.min(n, Math.max(0, (z / this.size + 0.5) * n));
    const i = Math.min(n - 1, Math.floor(u)),
      j = Math.min(n - 1, Math.floor(v)),
      a = j * w + i;
    const s = u - i,
      t = v - j;
    return s + t <= 1
      ? h[a] * (1 - s - t) + h[a + 1] * s + h[a + w] * t
      : h[a + w + 1] * (s + t - 1) + h[a + 1] * (1 - t) + h[a + w] * (1 - s);
  }
  /** Inclination in degrees from horizontal. */
  slopeAt(x: number, z: number) {
    const e = (this.size / this.detail) * 0.5;
    return (
      (Math.atan(
        Math.hypot(
          this.heightAt(x + e, z) - this.heightAt(x - e, z),
          this.heightAt(x, z + e) - this.heightAt(x, z - e),
        ) /
          (2 * e),
      ) *
        180) /
      Math.PI
    );
  }
  install(scene: Scene3D, waterLevel = 0, snowLine = 9) {
    if (!Number.isFinite(waterLevel) || !Number.isFinite(snowLine))
      throw RangeError('Invalid landscape levels');
    const terrain = scene.terrain(
      this.size,
      (x, z) => this.heightAt(x, z),
      { color: '#73934f', rock: '#777176', snow: snowLine },
      this.detail,
    );
    const geo = (terrain.obj as Mesh).geometry,
      colors = geo.color!;
    const sand = colorToLinear('#d9bd86'),
      bed = colorToLinear('#236368');
    for (let i = 0; i < geo.position.length; i += 3) {
      const y = geo.position[i + 1] - waterLevel;
      const gravel = smooth(Math.max(0, Math.min(1, (y + 0.95) / 1.1)));
      const meadow = smooth(Math.max(0, Math.min(1, (y - 0.12) / 0.64)));
      // Wet ground just above the waterline is darker, as at a real lake shore.
      const wet = y >= 0 ? 1 - 0.3 * (1 - smooth(Math.min(1, y / 0.45))) : 1;
      for (let k = 0; k < 3; k++) colors[i + k] = mix(mix(bed[k], sand[k], gravel), colors[i + k], meadow) * wet;
    }
    return terrain;
  }
}
