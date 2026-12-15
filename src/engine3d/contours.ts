import earcut, { deviation } from 'earcut';
import { Vec3 } from './math';
import { Draft, positive } from './procedural';
import { sweepSections } from './profiles';
import type { Vec3Like } from '../world3d/Actor3D';

type XY = [number, number];
export type Outline = readonly (readonly [number, number])[];
export interface Profile {
  outer: Outline;
  holes?: readonly Outline[];
}
const turn = (a: XY, b: XY, c: XY) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const equal = (a: XY, b: XY) => a[0] === b[0] && a[1] === b[1];
function inside([x, y]: XY, ring: XY[]) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a[1] > y !== b[1] > y && x < a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1])) hit = !hit;
  }
  return hit;
}
function intersects(a: XY, b: XY, c: XY, d: XY) {
  for (const k of [0, 1]) {
    if (Math.max(a[k], b[k]) < Math.min(c[k], d[k]) || Math.max(c[k], d[k]) < Math.min(a[k], b[k]))
      return false;
  }
  return turn(a, b, c) * turn(a, b, d) <= 0 && turn(c, d, a) * turn(c, d, b) <= 0;
}

// Check topology at the precision that will actually be sent to the renderer.
function prepare({ outer, holes = [] }: Profile) {
  if (holes.length > 256 || holes.reduce((n, r) => n + r.length, outer.length) > 2048)
    throw RangeError('Profile exceeds 2048 points or 256 holes');
  const rings = [outer, ...holes].map((input, hole) => {
    const ring = input.map(([x, y]): XY => [Math.fround(x), Math.fround(y)]);
    if (ring.length > 1 && equal(ring[0], ring[ring.length - 1])) ring.pop();
    if (ring.length < 3) throw RangeError('A contour needs three vertices');
    let area = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length],
        c = ring[(i + 2) % ring.length];
      if (
        !a.every(Number.isFinite) ||
        equal(a, b) ||
        (!turn(a, b, c) && (a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1]) > 0)
      )
        throw RangeError('Invalid profile edge');
      area += turn(ring[0], a, b);
    }
    if (!area) throw RangeError('Empty contour');
    if (area < 0 !== !!hole) ring.reverse();
    return ring;
  });
  const pts = rings.flat(),
    starts: number[] = [],
    next: number[] = [];
  for (const ring of rings) {
    const start = next.length;
    if (start) starts.push(start);
    for (let i = 0; i < ring.length; i++) next.push(start + ((i + 1) % ring.length));
  }
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++) {
      if (next[i] !== j && next[j] !== i && intersects(pts[i], pts[next[i]], pts[j], pts[next[j]]))
        throw RangeError('Contours cannot cross or touch');
    }
  for (let i = 1; i < rings.length; i++)
    for (let j = 0; j < rings.length; j++) {
      if (i !== j && inside(rings[i][0], rings[j]) !== (j === 0))
        throw RangeError('Holes must be inside the outer contour and separate');
    }
  const flat = pts.flat(),
    caps = earcut(flat, starts, 2);
  if (!caps.length || !(deviation(flat, starts, 2, caps) < 1e-7))
    throw RangeError('Incomplete profile triangulation');
  return { rings, pts, next, caps };
}

/** A flat XY face pointing along positive Z. */
export function polygon(profile: Profile) {
  const { pts, caps } = prepare(profile);
  const d = new Draft();
  for (const [x, y] of pts) d.add(new Vec3(x, y, 0), x, y, new Vec3(0, 0, 1));
  d.indices.push(...caps);
  return d.finish();
}

function inset(ring: XY[], amount: number) {
  const normals = ring.map(([x, y], i) => {
    const [a, b] = ring[(i + 1) % ring.length],
      len = Math.hypot(a - x, b - y);
    return [(y - b) / len, (a - x) / len];
  });
  const result = ring.map(([x, y], i): XY => {
    const a = normals[(i + ring.length - 1) % ring.length],
      b = normals[i];
    const den = 1 + a[0] * b[0] + a[1] * b[1];
    if (den < 1e-8) throw RangeError('Bevel corner too sharp');
    return [Math.fround(x + (amount * (a[0] + b[0])) / den), Math.fround(y + (amount * (a[1] + b[1])) / den)];
  });
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    if (
      (result[j][0] - result[i][0]) * (ring[j][0] - ring[i][0]) +
        (result[j][1] - result[i][1]) * (ring[j][1] - ring[i][1]) <=
      0
    )
      throw RangeError('Bevel collapses an edge');
  }
  return result;
}

/** Extrude along positive Z with an optional 45 degree bevel on both faces. */
export function extrude(profile: Profile, depth = 0.2, bevel = 0) {
  positive(depth);
  if (!Number.isFinite(bevel) || bevel < 0 || bevel * 2 >= depth) throw RangeError('Invalid bevel width');
  const body = prepare(profile);
  let ends = body;
  if (bevel) {
    const [outer, ...holes] = body.rings.map((r) => inset(r, bevel));
    ends = prepare({ outer, holes });
    if (
      ends.pts.length !== body.pts.length ||
      ends.rings.some((r, i) => !equal(r[0], (i ? holes[i - 1] : outer)[0]))
    )
      throw RangeError('Bevel changes contour topology');
  }
  const d = new Draft(),
    n = ends.pts.length;
  for (const z of [0, depth]) for (const [x, y] of ends.pts) d.add(new Vec3(x, y, z), x, y);
  for (let i = 0; i < ends.caps.length; i += 3) {
    const a = ends.caps[i],
      b = ends.caps[i + 1],
      c = ends.caps[i + 2];
    d.indices.push(c, b, a, a + n, b + n, c + n);
  }
  function wall(lo: XY[], hi: XY[], start: number, end: number) {
    body.next.forEach((j, i) =>
      d.grid(1, 1, (u, v) => {
        const [x, y] = (v ? hi : lo)[u ? j : i];
        d.add(new Vec3(x, y, v ? end : start), u, v);
      }),
    );
  }
  if (bevel) wall(ends.pts, body.pts, 0, bevel);
  wall(body.pts, body.pts, bevel, depth - bevel);
  if (bevel) wall(body.pts, ends.pts, depth - bevel, depth);
  return d.finish();
}

export function sweep(
  profile: Profile,
  path: { getPointAt(t: number): Vec3Like },
  segments = 64,
  closed = false,
) {
  const { pts, caps, next } = prepare(profile);
  return sweepSections(pts, caps, next, path, segments, closed);
}
