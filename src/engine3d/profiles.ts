import { transport } from './frames';
import { Draft, triangulate, steps } from './procedural';
import { Vec3 } from './math';

type Pair = [number, number];

export function fill(outline: Pair[]) {
  const { pts: xy, triangles: caps } = triangulate(outline),
    mesh = new Draft();
  for (const [x, y] of xy) mesh.add(new Vec3(x, y, 0), x, y, new Vec3(0, 0, 1));
  mesh.indices.push(...caps);
  return mesh.finish();
}

/** Carry a polygon along a path. Parallel transport keeps its orientation stable through bends. */
export function sweepProfile(
  outline: Pair[],
  path: { getPointAt(t: number): { x: number; y: number; z: number } },
  segments = 64,
  closed = false,
) {
  const { pts, triangles } = triangulate(outline);
  return sweepSections(
    pts,
    triangles,
    pts.map((_, i) => (i + 1) % pts.length),
    path,
    segments,
    closed,
  );
}

export function sweepSections(
  xy: Pair[],
  caps: number[],
  successors: number[],
  path: { getPointAt(t: number): { x: number; y: number; z: number } },
  segments: number,
  closed: boolean,
) {
  steps(segments, closed ? 3 : 1);
  const count = xy.length;
  if (count * (segments + 2) * 2 > 1_000_000) throw RangeError('Too many sweep vertices');
  const centres = Array.from({ length: segments + 1 }, (_, i) =>
    new Vec3().copy(path.getPointAt(i / segments)),
  );
  if (closed && centres[0].distanceTo(centres[segments]) > 1e-6)
    throw RangeError('A closed sweep needs matching endpoints');
  const { axes, tangents } = transport(centres, closed);
  const mesh = new Draft();
  function at(i: number, j: number) {
    const [u, v] = xy[j],
      [a, b] = axes[i];
    return centres[i].clone().add(a.clone().scale(u)).add(b.clone().scale(v));
  }
  if (!closed) {
    for (const i of [0, segments])
      xy.forEach(([u, v], j) => mesh.add(at(i, j), u, v, tangents[i].clone().scale(i ? 1 : -1)));
    for (let i = 0; i < caps.length; i += 3) {
      const a = caps[i],
        b = caps[i + 1],
        c = caps[i + 2];
      mesh.indices.push(c, b, a, a + count, b + count, c + count);
    }
  }
  for (let j = 0; j < count; j++) {
    const next = successors[j];
    mesh.grid(1, segments, (u, v) => {
      const i = Math.round(v * segments);
      const normal = at(i, next).sub(at(i, j)).cross(tangents[i]).normalize();
      mesh.add(at(i, u ? next : j), u, v, normal);
    });
  }
  return mesh.finish();
}
