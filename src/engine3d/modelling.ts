import { Vec3 } from './math';
import { Path3D } from './curves';
import { Geometry } from './scene';
import { hull, steps, positive } from './procedural';
type XYZ = { x: number; y: number; z: number };
type Triple = [number, number, number];
const tau = 2 * Math.PI;
const axes = ['x', 'y', 'z'] as const;
function finite(...values: number[]) {
  if (!values.every(Number.isFinite)) throw RangeError('Expected finite coordinates');
}

/** A line list for the subdivision boundaries on all six faces. */
export function boxGrid(size: XYZ, divisions: Triple = [1, 1, 1]) {
  const lengths = axes.map((k) => size[k]);
  positive(...lengths);
  const out: number[] = [];
  for (let axis = 0; axis < 3; axis++) {
    const count = steps(divisions[axis]);
    for (let i = 0; i <= count; i++) {
      for (const corner of [0, 1, 3, 2]) {
        const next = corner === 0 ? 1 : corner === 1 ? 3 : corner === 3 ? 2 : 0;
        for (const bits of [corner, next]) {
          const p = [0, 0, 0];
          p[axis] = lengths[axis] * (i / count - 0.5);
          for (let j = 1; j <= 2; j++) {
            const k = (axis + j) % 3;
            p[k] = lengths[k] * (((bits >> (j - 1)) & 1) - 0.5);
          }
          out.push(...p);
        }
      }
    }
  }
  const positions = new Float32Array(out);
  if (!positions.every(Number.isFinite)) throw RangeError('Box exceeds float range');
  return new Geometry(positions);
}

export function helix(radius = 1, height = 1, turns = 1) {
  positive(radius);
  finite(height, turns);
  return new Path3D(
    (t) => new Vec3(radius * Math.cos(tau * turns * t), radius * Math.sin(tau * turns * t), height * t),
  );
}
export function heartPath(scale = 1) {
  positive(scale);
  return new Path3D((t) => {
    const a = t * tau,
      c = Math.cos(a);
    return new Vec3(16 * Math.sin(a) ** 3, 4 + 19 * c - 2 * c * c - 8 * c ** 3 - 8 * c ** 4, 0).scale(
      scale,
    );
  });
}

/** Parameterisations for surface(), with both parameters in [0,1]. */
export const patches = {
  plane: (u: number, v: number) => new Vec3(u, 0, v),
  mobius: (u: number, v: number) => {
    const a = tau * v,
      r = 2 + (u - 0.5) * Math.cos(a / 2);
    return new Vec3(r * Math.cos(a), r * Math.sin(a), (u - 0.5) * Math.sin(a / 2));
  },
  mobiusTube: (u: number, v: number) => {
    const angle = tau * u,
      w = 0.125 * Math.cos(tau * v),
      h = 0.65 * Math.sin(tau * v);
    const a = Math.cos(angle / 2),
      b = Math.sin(angle / 2),
      r = 2.25 + w * a - h * b;
    return new Vec3(r * Math.cos(angle), r * Math.sin(angle), w * b + h * a);
  },
  klein: (u: number, v: number) => {
    const c = Math.cos(tau * v),
      s = Math.sin(tau * v),
      width = 2 - c,
      r = width * Math.cos(tau * u);
    return new Vec3(
      3 * c * (1 + s) + (v < 0.5 ? c * r : -r),
      -width * Math.sin(tau * u),
      -8 * s - (v < 0.5 ? s * r : 0),
    );
  },
};

/** Build the outward planes once for repeated convex containment queries. */
export function convexRegion(points: XYZ[]) {
  const geometry = hull(points),
    p = geometry.position,
    n = geometry.normal!;
  const planes: Array<[Vec3, Vec3]> = [];
  for (let i = 0; i < p.length; i += 9)
    planes.push([new Vec3(p[i], p[i + 1], p[i + 2]), new Vec3(n[i], n[i + 1], n[i + 2])]);
  return {
    geometry,
    contains(point: XYZ, tolerance = geometry.sphereRadius * 1e-6) {
      finite(point.x, point.y, point.z, tolerance);
      if (tolerance < 0) throw RangeError('Negative tolerance');
      return planes.every(
        ([a, b]) => (point.x - a.x) * b.x + (point.y - a.y) * b.y + (point.z - a.z) * b.z <= tolerance,
      );
    },
  };
}

/** A conservative bounds test and a separate exact segment-to-box distance test. */
export function capsuleRegion(start: XYZ, end: XYZ, radius: number) {
  finite(start.x, start.y, start.z, end.x, end.y, end.z, radius);
  if (radius < 0) throw RangeError('Negative radius');
  const a = new Vec3().copy(start),
    b = new Vec3().copy(end),
    d = b.clone().sub(a);
  function check(min: XYZ, max: XYZ) {
    for (const k of axes) {
      finite(min[k], max[k]);
      if (max[k] < min[k]) throw RangeError('Inverted box');
    }
  }
  return {
    centre: () => a.clone().lerp(b, 0.5),
    /** Strict bounds overlap for compatibility. Use intersects to include tangent contacts. */
    mayOverlap(min: XYZ, max: XYZ) {
      check(min, max);
      return axes.every(
        (k) => Math.min(a[k], b[k]) - radius < max[k] && Math.max(a[k], b[k]) + radius > min[k],
      );
    },
    intersects(min: XYZ, max: XYZ) {
      check(min, max);
      // Between crossings of box planes the squared distance is a quadratic.
      const cuts = [0, 1];
      for (const k of axes)
        if (d[k])
          for (const face of [min[k], max[k]]) {
            const t = (face - a[k]) / d[k];
            if (t > 0 && t < 1) cuts.push(t);
          }
      cuts.sort((x, y) => x - y);
      for (let i = 1; i < cuts.length; i++) {
        const left = cuts[i - 1],
          right = cuts[i],
          mid = (left + right) / 2;
        let slope = 0,
          curve = 0;
        for (const k of axes) {
          const x = a[k] + mid * d[k];
          if (x >= min[k] && x <= max[k]) continue;
          slope += d[k] * (a[k] - (x < min[k] ? min[k] : max[k]));
          curve += d[k] ** 2;
        }
        const t = curve ? Math.max(left, Math.min(right, -slope / curve)) : mid;
        const delta = axes.map((k) => {
          const x = a[k] + t * d[k];
          return Math.max(0, min[k] - x, x - max[k]);
        });
        if (Math.hypot(...delta) <= radius) return true;
      }
      return false;
    },
  };
}

/** Radical inverse for deterministic Halton sampling and subpixel jitter. */
export function halton(index: number, base: number) {
  if (!Number.isSafeInteger(index) || index < 0 || !Number.isSafeInteger(base) || base < 2)
    throw RangeError('Invalid Halton parameters');
  let value = 0,
    weight = 1;
  while (index) {
    weight /= base;
    value += (index % base) * weight;
    index = Math.floor(index / base);
  }
  return value;
}
export function jitter(count: number, xBase = 2, yBase = 3): [number, number][] {
  if (!Number.isInteger(count) || count < 0 || count > 1000000) throw RangeError('Invalid sample count');
  return Array.from({ length: count }, (_, i) => [halton(i + 1, xBase), halton(i + 1, yBase)]);
}
const clamp = (v: number) => Math.max(0, Math.min(1, v));
export function hsvToRgb(h: number, s: number, v: number): Triple {
  finite(h, s, v);
  s = clamp(s);
  v = clamp(v);
  const channel = (offset: number) => {
    const k = (6 * (h - Math.floor(h)) + offset) % 6;
    return v * (1 - s * clamp(Math.min(k, 4 - k)));
  };
  return [channel(5), channel(3), channel(1)];
}
export function rgbToHsv(r: number, g: number, b: number): Triple {
  finite(r, g, b);
  r = clamp(r);
  g = clamp(g);
  b = clamp(b);
  const high = Math.max(r, g, b),
    span = high - Math.min(r, g, b);
  if (!span) return [0, 0, high];
  const sector = high === r ? (g - b) / span : high === g ? 2 + (b - r) / span : 4 + (r - g) / span;
  return [((sector + 6) % 6) / 6, span / high, high];
}
