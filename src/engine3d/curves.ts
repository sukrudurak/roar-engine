/** Native paths and rational splines. Loaded on demand by Scene3D.curves(). */
import { Vec3 } from './math';
import { steps } from './procedural';

export type ControlPoint = { x: number; y: number; z?: number; w?: number };
export type SplineAxis = { degree: number; knots: readonly number[] };

function unit(t: number) {
  if (!(t >= 0 && t <= 1)) throw RangeError('Curve parameters must be between 0 and 1');
  return t;
}
function vector(p: ControlPoint) {
  if (![p.x, p.y, p.z ?? 0].every(Number.isFinite)) throw RangeError('Expected finite control points');
  return new Vec3(p.x, p.y, p.z ?? 0);
}

/** A path can be sampled in parameter space or by approximate distance travelled. */
export class Path3D {
  private distances?: Float64Array;
  constructor(
    private readonly evaluate: (t: number) => Vec3,
    private readonly resolution = 512,
  ) {
    steps(resolution, 2);
  }
  getPoint(t: number) {
    return this.evaluate(unit(t));
  }
  private table() {
    if (this.distances) return this.distances;
    const lengths = new Float64Array(this.resolution + 1);
    let prev = this.getPoint(0);
    for (let i = 1; i <= this.resolution; i++) {
      const next = this.getPoint(i / this.resolution);
      lengths[i] = lengths[i - 1] + next.distanceTo(prev);
      prev = next;
    }
    if (!Number.isFinite(lengths[this.resolution])) throw RangeError('Invalid path length');
    return (this.distances = lengths);
  }
  getLength() {
    return this.table()[this.resolution];
  }
  private parameter(fraction: number) {
    unit(fraction);
    if (fraction === 0 || fraction === 1) return fraction;
    const lengths = this.table(),
      distance = fraction * this.getLength();
    if (distance === 0) return 0;
    let a = 0,
      b = this.resolution;
    while (b - a > 1) {
      const mid = (a + b) >>> 1;
      if (lengths[mid] < distance) a = mid;
      else b = mid;
    }
    return (a + (distance - lengths[a]) / (lengths[b] - lengths[a])) / this.resolution;
  }
  getPointAt(fraction: number) {
    return this.getPoint(this.parameter(fraction));
  }
  getTangent(t: number) {
    unit(t);
    return this.getPoint(Math.min(1, t + 1e-5))
      .sub(this.getPoint(Math.max(0, t - 1e-5)))
      .normalize();
  }
  getTangentAt(fraction: number) {
    return this.getTangent(this.parameter(fraction));
  }
  getSpacedPoints(segments = 64) {
    steps(segments);
    return Array.from({ length: segments + 1 }, (_, i) => this.getPointAt(i / segments));
  }
}

/** Two, three or four control points give a line, a quadratic or a cubic Bézier path. */
export function bezier(points: readonly ControlPoint[]) {
  if (points.length < 2 || points.length > 4) throw RangeError('Expected two to four control points');
  const controls = points.map(vector);
  return new Path3D((t) => {
    const row = controls.map((p) => p.clone());
    for (let n = row.length - 1; n; n--) for (let i = 0; i < n; i++) row[i].lerp(row[i + 1], t);
    return row[0];
  });
}

/** Centripetal Catmull–Rom avoids cusps within a segment when points are unevenly spaced. */
export function spline(points: readonly ControlPoint[], closed = false) {
  const count = points.length;
  if (count < (closed ? 3 : 2) || count > 512) throw RangeError('Invalid spline point count');
  const p = points.map(vector),
    spans = closed ? count : count - 1;
  for (let i = 0; i < spans; i++)
    if (p[i].distanceTo(p[(i + 1) % count]) < 1e-10) throw RangeError('Repeated spline point');
  const at = (i: number) =>
    closed
      ? p[(i + count) % count]
      : i < 0
        ? p[0].clone().scale(2).sub(p[1])
        : i >= count
          ? p[count - 1]
              .clone()
              .scale(2)
              .sub(p[count - 2])
          : p[i];
  return new Path3D(
    (t) => {
      const i = Math.min(spans - 1, Math.floor(t * spans)),
        f = t * spans - i;
      const a = at(i - 1),
        b = at(i),
        c = at(i + 1),
        d = at(i + 2);
      const left = Math.sqrt(a.distanceTo(b)),
        width = Math.sqrt(b.distanceTo(c)),
        right = Math.sqrt(c.distanceTo(d));
      const x = f * width;
      const ab = a.clone().lerp(b, 1 + x / left),
        bc = b.clone().lerp(c, f),
        cd = c.clone().lerp(d, (x - width) / right);
      return ab.lerp(bc, (left + x) / (left + width)).lerp(bc.lerp(cd, x / (width + right)), f);
    },
    Math.max(512, spans * 8),
  );
}

// Compute only the non-zero basis functions in the active knot interval.
function axis(spec: SplineAxis) {
  const p = steps(spec.degree),
    k = spec.knots;
  if (p > 16 || k.length > 8192 || k.length < 2 * (p + 1))
    throw RangeError('Invalid spline degree or knot count');
  const knots = Array.from(k),
    count = knots.length - p - 1;
  if (knots.some((v, i) => !Number.isFinite(v) || v < knots[i - 1]) || !(knots[p] < knots[count]))
    throw RangeError('Invalid knot sequence');
  for (let i = p + 1; i < knots.length; i++)
    if (knots[i] === knots[i - p - 1]) throw RangeError('Excessive knot multiplicity');
  return {
    count,
    basis(t: number) {
      unit(t);
      const x = t === 1 ? knots[count] : knots[p] + t * (knots[count] - knots[p]);
      let lo = p,
        hi = count;
      while (hi - lo > 1) {
        const mid = (lo + hi) >>> 1;
        if (knots[mid] <= x) lo = mid;
        else hi = mid;
      }
      const weights = new Float64Array(p + 1);
      weights[0] = 1;
      for (let j = 1; j <= p; j++) {
        let carry = 0;
        for (let i = 0; i < j; i++) {
          const a = knots[lo + 1 - j + i],
            b = knots[lo + 1 + i];
          const factor = b > a ? weights[i] / (b - a) : 0;
          weights[i] = carry + (b - x) * factor;
          carry = (x - a) * factor;
        }
        weights[j] = carry;
      }
      return { start: lo - p, weights };
    },
  };
}

// A tensor product of one, two or three axes. Keep a private copy so callers can reuse the input grid.
function lattice(specs: SplineAxis[], grid: unknown) {
  const axes = specs.map(axis);
  const size = axes.reduce((n, a) => n * a.count, 1);
  if (size > 250000) throw RangeError('Too many spline control points');
  const data = new Float64Array(4 * size);
  let cursor = 0;
  function copy(row: unknown, depth: number) {
    if (depth === axes.length) {
      const p = row as ControlPoint,
        v = vector(p),
        w = p.w ?? 1;
      if (!Number.isFinite(w) || w <= 0) throw RangeError('Expected a positive weight');
      data.set([v.x, v.y, v.z, w], cursor);
      cursor += 4;
    } else {
      if (!Array.isArray(row) || row.length !== axes[depth].count)
        throw RangeError('Control grid does not match knots');
      for (const child of row) copy(child, depth + 1);
    }
  }
  copy(grid, 0);
  return (...params: number[]) => {
    const bases = axes.map((a, i) => a.basis(params[i]));
    let x = 0,
      y = 0,
      z = 0,
      total = 0;
    function accumulate(depth: number, offset: number, coefficient: number) {
      if (depth === axes.length) {
        const j = offset * 4,
          w = data[j + 3] * coefficient;
        x += data[j] * w;
        y += data[j + 1] * w;
        z += data[j + 2] * w;
        total += w;
        return;
      }
      const { start, weights } = bases[depth];
      for (let i = 0; i < weights.length; i++)
        if (weights[i])
          accumulate(depth + 1, offset * axes[depth].count + start + i, coefficient * weights[i]);
    }
    accumulate(0, 0, 1);
    if (!(total > 0) || ![x / total, y / total, z / total].every(Number.isFinite))
      throw RangeError('Undefined spline point');
    return new Vec3(x / total, y / total, z / total);
  };
}

export function nurbsCurve(u: SplineAxis, points: readonly ControlPoint[]) {
  return new Path3D(lattice([u], points));
}
export function nurbsSurface(u: SplineAxis, v: SplineAxis, points: readonly (readonly ControlPoint[])[]) {
  const evaluate = lattice([u, v], points);
  return (s: number, t: number) => evaluate(s, t);
}
export function nurbsVolume(
  u: SplineAxis,
  v: SplineAxis,
  w: SplineAxis,
  points: readonly (readonly (readonly ControlPoint[])[])[],
) {
  const evaluate = lattice([u, v, w], points);
  return (s: number, t: number, r: number) => evaluate(s, t, r);
}
