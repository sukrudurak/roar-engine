import { triangle } from './pick';
import { Vec3 } from './math';
import type { Geometry } from './scene';
type XYZ = { x: number; y: number; z: number };
const axes = ['x', 'y', 'z'] as const;
interface Cell {
  min: number[];
  max: number[];
  faces: number[];
  children: Cell[];
}
/** Immutable local-space triangle octree. Faces crossing a split stay at the parent. */
export function triangleOctree(source: Geometry) {
  const p = source.position.slice();
  const indices = source.index?.slice() ?? Uint32Array.from({ length: source.vertexCount }, (_, i) => i);
  if (
    p.length % 3 ||
    indices.length % 3 ||
    !p.every(Number.isFinite) ||
    indices.some((i) => 3 * i >= p.length)
  )
    throw RangeError('Invalid triangle mesh');
  const faces = Array.from({ length: indices.length / 3 }, (_, i) => i);
  const bounds = faces.map((id) => {
    const min: number[] = [],
      max: number[] = [];
    for (let k = 0; k < 3; k++) {
      const x = p[indices[id * 3] * 3 + k],
        y = p[indices[id * 3 + 1] * 3 + k],
        z = p[indices[id * 3 + 2] * 3 + k];
      min.push(Math.min(x, y, z));
      max.push(Math.max(x, y, z));
    }
    return { min, max };
  });
  function build(ids: number[], depth: number): Cell {
    const min = [Infinity, Infinity, Infinity],
      max = [-Infinity, -Infinity, -Infinity];
    for (const id of ids)
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], bounds[id].min[k]);
        max[k] = Math.max(max[k], bounds[id].max[k]);
      }
    if (ids.length <= 12 || depth >= 16) return { min, max, faces: ids, children: [] };
    const mid = min.map((v, i) => (v + max[i]) / 2),
      keep: number[] = [],
      groups = Array.from({ length: 8 }, () => [] as number[]);
    for (const id of ids) {
      let bin = 0;
      for (let k = 0; k < 3; k++) {
        if (bounds[id].min[k] >= mid[k]) bin |= 1 << k;
        else if (bounds[id].max[k] > mid[k]) {
          bin = -1;
          break;
        }
      }
      (bin < 0 ? keep : groups[bin]).push(id);
    }
    if (groups.some((g) => g.length === ids.length)) return { min, max, faces: ids, children: [] };
    return {
      min,
      max,
      faces: keep,
      children: groups.filter((g) => g.length).map((g) => build(g, depth + 1)),
    };
  }
  const root = build(faces, 0);
  return {
    ray(origin: XYZ, direction: XYZ, doubleSided = false) {
      const o = new Vec3().copy(origin),
        d = new Vec3().copy(direction);
      if (!axes.every((k) => Number.isFinite(o[k]) && Number.isFinite(d[k])) || !d.length())
        throw RangeError('Invalid ray');
      d.normalize();
      let distance = Infinity,
        face = -1;
      const vertex = (i: number) => new Vec3(p[i], p[i + 1], p[i + 2]);
      function visit(cell: Cell) {
        let lo = 0,
          hi = distance;
        for (let i = 0; i < 3; i++) {
          const k = axes[i];
          if (!d[k]) {
            if (o[k] < cell.min[i] || o[k] > cell.max[i]) return;
            continue;
          }
          const a = (cell.min[i] - o[k]) / d[k],
            b = (cell.max[i] - o[k]) / d[k];
          lo = Math.max(lo, Math.min(a, b));
          hi = Math.min(hi, Math.max(a, b));
          if (lo > hi) return;
        }
        for (const id of cell.faces) {
          const a = indices[id * 3] * 3,
            b = indices[id * 3 + 1] * 3,
            c = indices[id * 3 + 2] * 3;
          const t = triangle(o, d, p, a, b, c);
          if (t === null || t >= distance) continue;
          const v = vertex(a);
          if (!doubleSided && vertex(b).sub(v).cross(vertex(c).sub(v)).dot(d) >= 0) continue;
          distance = t;
          face = id;
        }
        cell.children.forEach(visit);
      }
      visit(root);
      return face < 0 ? null : { face, distance, point: o.add(d.scale(distance)) };
    },
  };
}
