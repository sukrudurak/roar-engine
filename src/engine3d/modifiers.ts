import { validSkin } from './skinAttributes';
import { Geometry } from './scene';
type Point = [number, number, number];
const sub = (a: number[], b: number[]) => a.slice(0, 3).map((v, i) => v - b[i]);
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function cross(a: number[], b: number[]) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function normal(a: number[], b: number[], c: number[]) {
  const n = cross(sub(b, a), sub(c, a)),
    l = Math.hypot(...n);
  return n.map((x) => x / (l || 1));
}
function layout(g: Geometry) {
  return [
    3,
    g.uv ? 2 : 0,
    g.normalUv ? 2 : 0,
    g.color ? g.colorSize : 0,
    g.normal ? 3 : 0,
    g.joints ? 4 : 0,
    g.weights ? 4 : 0,
  ];
}
function read(g: Geometry) {
  const sizes = layout(g),
    fields = [g.position, g.uv, g.normalUv, g.color, g.normal, g.joints, g.weights];
  const n = g.vertexCount;
  if (
    !validSkin(g) ||
    !Number.isInteger(n) ||
    n < 3 ||
    n > 1000000 ||
    fields.some((a, i) => a && (a.length !== sizes[i] * n || !a.every(Number.isFinite)))
  )
    throw RangeError('Expected finite triangle geometry');
  const ids = g.index ? Array.from(g.index) : Array.from({ length: n }, (_, i) => i);
  if (!ids.length || ids.length % 3 || ids.some((i) => i >= n))
    throw RangeError('Invalid triangle indices');
  const rows = Array.from({ length: n }, (_, i) =>
    fields.flatMap((a, k) => (a ? Array.from(a.subarray(i * sizes[k], (i + 1) * sizes[k])) : [])),
  );
  return { rows, ids };
}
function write(g: Geometry, rows: number[][], ids: number[], smooth = false) {
  if (!ids.length || rows.length > 1000000) throw RangeError('Empty or oversized result');
  let offset = 0;
  const [position, uv, normalUv, color, normals, joints, weights] = layout(g).map((size) => {
    if (!size) return;
    const data = new Float32Array(rows.length * size);
    rows.forEach((v, i) => data.set(v.slice(offset, offset + size), i * size));
    offset += size;
    return data;
  });
  const out = new Geometry(position!, {
    index: rows.length > 65535 ? new Uint32Array(ids) : new Uint16Array(ids),
    uv,
    normal: smooth ? undefined : normals,
  });
  if (joints) out.joints = new Uint16Array(joints);
  out.weights = weights;
  out.normalUv = normalUv;
  out.color = color;
  out.colorSize = g.colorSize;
  return out;
}
export function mergeMeshes(parts: Geometry[]) {
  const rows: number[][] = [],
    ids: number[] = [];
  for (const part of parts) {
    if (String(layout(part)) !== String(layout(parts[0]))) throw RangeError('Attribute layouts differ');
    const data = read(part);
    for (const id of data.ids) ids.push(rows.length + id);
    for (const v of data.rows) rows.push(v);
  }
  return write(parts[0], rows, ids);
}
export function splitMesh(g: Geometry, group: (triangle: number) => number) {
  const { rows, ids } = read(g);
  const parts = new Map<number, { v: number[][]; t: number[]; map: Map<number, number> }>();
  for (let i = 0; i < ids.length; i += 3) {
    const key = group(i / 3);
    if (!parts.has(key)) parts.set(key, { v: [], t: [], map: new Map() });
    const p = parts.get(key)!;
    for (const id of ids.slice(i, i + 3)) {
      if (!p.map.has(id)) p.map.set(id, p.v.push(rows[id]) - 1);
      p.t.push(p.map.get(id)!);
    }
  }
  return new Map(Array.from(parts, ([k, p]) => [k, write(g, p.v, p.t)] as const));
}
// Vertex clustering. Keep texture and colour seams. Welding also preserves sharp normals.
function cluster(g: Geometry, cell: number, reduce: boolean) {
  if (!Number.isFinite(cell) || cell <= 0) throw RangeError('Invalid cell width');
  const { rows, ids } = read(g),
    out: number[][] = [],
    map = new Map<string, number>(),
    faces: number[] = [];
  // Lock coincident vertices on discontinuous UV, colour and hard-normal boundaries.
  const signatures = new Map<string, string>(),
    seams = new Set<string>();
  if (reduce)
    for (const v of rows) {
      const position = v.slice(0, 3).join(),
        signature = v.slice(3).join();
      if (signatures.has(position) && signatures.get(position) !== signature) seams.add(position);
      signatures.set(position, signature);
    }
  const remap = rows.map((v) => {
    const position = v.slice(0, 3).join();
    const key =
      reduce && seams.has(position)
        ? 'seam:' + v.join()
        : v
            .slice(0, 3)
            .map((x) => Math.round(x / cell))
            .join() +
          ':' +
          (reduce ? (g.joints ? v.slice(-8).join() : '') : v.slice(3).join());
    if (!map.has(key)) map.set(key, out.push(v) - 1);
    return map.get(key)!;
  });
  for (let i = 0; i < ids.length; i += 3) {
    const face = ids.slice(i, i + 3).map((id) => remap[id]);
    if (new Set(face).size === 3) faces.push(...face);
  }
  const compact = new Map<number, number>();
  const used: number[][] = [];
  const indices = faces.map((id) => {
    if (!compact.has(id)) compact.set(id, used.push(out[id]) - 1);
    return compact.get(id)!;
  });
  return write(g, used, indices, reduce);
}
export const weld = (g: Geometry, cell = 1e-6) => cluster(g, cell, false);
export const simplify = (g: Geometry, cell: number) => cluster(g, cell, true);
export function splitEdges(g: Geometry, degrees = 45) {
  if (!(degrees >= 0 && degrees <= 180)) throw RangeError('Invalid angle');
  const { rows, ids } = read(g),
    out: number[][] = [],
    result: number[] = [];
  const groups = rows.map(() => [] as { n: number[]; id: number }[]);
  for (let i = 0; i < ids.length; i += 3) {
    const tri = ids.slice(i, i + 3),
      n = normal(rows[tri[0]], rows[tri[1]], rows[tri[2]]);
    for (const j of tri) {
      let entry = groups[j].find((x) => dot(x.n, n) >= Math.cos((degrees * Math.PI) / 180) - 1e-8);
      if (!entry) groups[j].push((entry = { id: out.push(rows[j]) - 1, n }));
      result.push(entry.id);
    }
  }
  return write(g, out, result, true);
}
/** Shared edge midpoints avoid cracks. Optional projection supports curved surfaces. */
export function subdivide(g: Geometry, levels = 1, project?: (p: Point) => Point) {
  let { rows, ids } = read(g);
  if (!Number.isInteger(levels) || levels < 0 || ids.length * 4 ** levels > 3000000)
    throw RangeError('Subdivision budget exceeded');
  for (let step = 0; step < levels; step++) {
    const edges = new Map<string, number>(),
      next: number[] = [];
    function mid(a: number, b: number) {
      const key = a < b ? a + ':' + b : b + ':' + a;
      if (!edges.has(key)) {
        const v = rows[a].map((x, i) => (x + rows[b][i]) / 2);
        if (g.joints) {
          const influences = new Map<number, number>();
          for (const row of [rows[a], rows[b]])
            for (let i = row.length - 8; i < row.length - 4; i++) {
              if (row[i + 4]) influences.set(row[i], (influences.get(row[i]) ?? 0) + row[i + 4]);
            }
          const best = [...influences].sort(([a, x], [b, y]) => y - x || a - b).slice(0, 4);
          const sum = best.reduce((s, [, w]) => s + w, 0);
          for (let i = 0; i < 4; i++) {
            v[v.length - 8 + i] = best[i]?.[0] ?? 0;
            v[v.length - 4 + i] = (best[i]?.[1] ?? 0) / sum;
          }
        }
        if (project) v.splice(0, 3, ...project([v[0], v[1], v[2]]));
        if (!v.every(Number.isFinite)) throw RangeError('Invalid projection');
        edges.set(key, rows.push(v) - 1);
      }
      return edges.get(key)!;
    }
    for (let i = 0; i < ids.length; i += 3) {
      const [a, b, c] = ids.slice(i, i + 3),
        d = mid(a, b),
        e = mid(b, c),
        f = mid(c, a);
      next.push(a, d, f, d, b, e, f, e, c, d, e, f);
    }
    ids = next;
  }
  return write(g, rows, ids, true);
}
export function tessellate(g: Geometry, maxEdge: number) {
  if (!(maxEdge > 0 && Number.isFinite(maxEdge))) throw RangeError('Invalid edge length');
  const { rows, ids } = read(g);
  let longest = 0;
  ids.forEach((a, i) => {
    longest = Math.max(longest, Math.hypot(...sub(rows[a], rows[ids[i % 3 === 2 ? i - 2 : i + 1]])));
  });
  return subdivide(g, Math.max(0, Math.ceil(Math.log2(longest / maxEdge))));
}
export function surfaceSampler(g: Geometry) {
  const { rows, ids } = read(g),
    cdf: number[] = [];
  let total = 0;
  for (let i = 0; i < ids.length; i += 3) {
    const [a, b, c] = ids.slice(i, i + 3).map((j) => rows[j]);
    total += Math.hypot(...cross(sub(b, a), sub(c, a))) / 2;
    cdf.push(total);
  }
  if (!total) throw RangeError('Zero surface area');
  return (random = Math.random): Point => {
    const pick = random() * total;
    let lo = 0,
      hi = cdf.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (cdf[m] > pick) hi = m;
      else lo = m + 1;
    }
    const [a, b, c] = ids.slice(lo * 3, lo * 3 + 3).map((j) => rows[j]),
      r = Math.sqrt(random()),
      s = random();
    return [0, 1, 2].map((i) => (1 - r) * a[i] + r * ((1 - s) * b[i] + s * c[i])) as Point;
  };
}
export interface OrientedBox {
  centre: Point;
  half: Point;
  axes: [Point, Point, Point];
}
/** Separating axis test. The three axes of each box must be orthonormal. */
export function overlaps(a: OrientedBox, b: OrientedBox) {
  for (const box of [a, b]) {
    if (
      !box.centre.every(Number.isFinite) ||
      box.half.some((x) => x < 0 || !Number.isFinite(x)) ||
      box.axes.some((v, i) => box.axes.some((w, j) => !(Math.abs(dot(v, w) - Number(i === j)) < 1e-5)))
    )
      throw RangeError('Invalid box');
  }
  const radius = (box: OrientedBox, n: number[]) =>
    box.axes.reduce((r, v, i) => r + box.half[i] * Math.abs(dot(n, v)), 0);
  return [...a.axes, ...b.axes, ...a.axes.flatMap((v) => b.axes.map((w) => cross(v, w)))].every(
    (n) => Math.abs(dot(n, sub(a.centre, b.centre))) <= radius(a, n) + radius(b, n) + 1e-9,
  );
}

/** A static point octree. Queries return original point indices. */
export function pointOctree(input: Point[]) {
  if (input.some((v) => !v.every(Number.isFinite))) throw RangeError('Invalid point');
  const points = input.map((p) => p.slice());
  function build(ids: number[], level: number): (p: Point, r: number, out: number[]) => void {
    const min = [Infinity, Infinity, Infinity],
      max = min.map((v) => -v);
    for (const i of ids)
      points[i].forEach((v, k) => {
        min[k] = Math.min(v, min[k]);
        max[k] = Math.max(v, max[k]);
      });
    const mid = min.map((v, i) => (v + max[i]) / 2);
    const cells = Array.from({ length: 8 }, () => [] as number[]);
    if (ids.length > 16 && level < 20)
      for (const i of ids) {
        const p = points[i];
        cells[+(p[0] > mid[0]) + 2 * +(p[1] > mid[1]) + 4 * +(p[2] > mid[2])].push(i);
      }
    const children = cells.filter((c) => c.length && c.length < ids.length).map((c) => build(c, level + 1));
    return (p, r, out) => {
      if (p.some((x, i) => x + r < min[i] || x - r > max[i])) return;
      if (children.length) for (const visit of children) visit(p, r, out);
      else for (const id of ids) if (Math.hypot(...sub(points[id], p)) <= r) out.push(id);
    };
  }
  const root = build(
    points.map((_, i) => i),
    0,
  );
  return (p: Point, r: number) => {
    if (!Number.isFinite(r) || r < 0 || !p.every(Number.isFinite)) throw RangeError('Invalid query');
    const found: number[] = [];
    root(p, r, found);
    return found;
  };
}
export function noise3(x: number, y: number, z: number, seed = 0) {
  if (![x, y, z, seed].every(Number.isFinite)) throw RangeError('Invalid noise coordinate');
  const base = [x, y, z].map(Math.floor);
  const weights = [x, y, z].map((v, i) => {
    const t = v - base[i];
    return t * t * t * (t * (t * 6 - 15) + 10);
  });
  let result = 0;
  for (let i = 0; i < 8; i++) {
    let h = seed | 0,
      w = 1;
    for (let j = 0; j < 3; j++) {
      const bit = (i >> j) & 1;
      h = Math.imul(h ^ (base[j] + bit), 0x45d9f3b);
      w *= bit ? weights[j] : 1 - weights[j];
    }
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    result += w * ((h ^ (h >>> 16)) / 2147483648);
  }
  return result;
}

/** Clip triangle faces against a decal box, with UVs along the box X and Y axes. */
export function decal(source: Geometry, box: OrientedBox, offset = 0.001) {
  if (!overlaps(box, box) || box.half.some((x) => !x) || !Number.isFinite(offset))
    throw RangeError('Invalid projector');
  if (source.joints) throw RangeError('Project decals after skinning');
  const { rows, ids } = read(source);
  const positions: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  const local = (p: number[], axis: number) => dot(sub(p, box.centre), box.axes[axis]);
  for (let i = 0; i < ids.length; i += 3) {
    let polygon = ids.slice(i, i + 3).map((id) => rows[id].slice(0, 3));
    const n = normal(polygon[0], polygon[1], polygon[2]);
    if (dot(n, box.axes[2]) <= 0) continue;
    for (let axis = 0; axis < 3; axis++)
      for (const sign of [-1, 1]) {
        const next: number[][] = [];
        polygon.forEach((p, j) => {
          const q = polygon[(j + 1) % polygon.length];
          const a = sign * local(p, axis) - box.half[axis],
            b = sign * local(q, axis) - box.half[axis];
          if (a <= 0) next.push(p);
          if (a * b < 0) next.push(p.map((v, k) => v + ((q[k] - v) * a) / (a - b)));
        });
        polygon = next;
      }
    if (polygon.length < 3) continue;
    const start = positions.length / 3;
    polygon.forEach((p) => {
      positions.push(...p.map((x, j) => x + offset * n[j]));
      for (const axis of [0, 1])
        uv.push(Math.min(1, Math.max(0, 0.5 + (0.5 * local(p, axis)) / box.half[axis])));
    });
    for (let j = 2; j < polygon.length; j++) indices.push(start, start + j - 1, start + j);
  }
  return new Geometry(new Float32Array(positions), {
    uv: new Float32Array(uv),
    index: new Uint32Array(indices),
  });
}

/** Extract an isosurface from a scalar field by splitting each cube into six tetrahedra. */
export function isoSurface(
  field: (x: number, y: number, z: number) => number,
  resolution = 24,
  threshold = 0,
) {
  if (!Number.isInteger(resolution) || resolution < 2 || resolution > 64 || !Number.isFinite(threshold))
    throw RangeError('Invalid field');
  const points: number[][] = [],
    values: number[] = [],
    vertices: number[] = [],
    faces: number[] = [],
    edges = new Map<string, number>();
  const side = resolution + 1;
  for (let z = 0; z < side; z++)
    for (let y = 0; y < side; y++)
      for (let x = 0; x < side; x++) {
        const p = [x, y, z].map((v) => (2 * v) / resolution - 1);
        const value = field(p[0], p[1], p[2]) - threshold;
        if (!Number.isFinite(value)) throw RangeError('Invalid field sample');
        points.push(p);
        values.push(value);
      }
  function edge(i: number, j: number) {
    const key =
      values[i] === 0 ? String(i) : values[j] === 0 ? String(j) : Math.min(i, j) + ':' + Math.max(i, j);
    if (!edges.has(key)) {
      const t = values[i] / (values[i] - values[j]);
      edges.set(key, vertices.length / 3);
      for (let k = 0; k < 3; k++) vertices.push(points[i][k] + (points[j][k] - points[i][k]) * t);
    }
    return edges.get(key)!;
  }
  for (let z = 0; z < resolution; z++)
    for (let y = 0; y < resolution; y++)
      for (let x = 0; x < resolution; x++) {
        const base = x + side * (y + side * z),
          steps = [1, side, side * side];
        for (const a of steps)
          for (const b of steps) {
            if (a === b) continue;
            const ids = [base, base + a, base + a + b, base + 1 + side + side * side];
            const inner = ids.filter((i) => values[i] < 0),
              outer = ids.filter((i) => values[i] >= 0);
            if (!inner.length || !outer.length) continue;
            const cuts = inner.flatMap((i) => outer.map((j) => edge(i, j)));
            const direction = sub(points[outer[0]], points[inner[0]]);
            const pos = (id: number) => vertices.slice(3 * id, 3 * id + 3);
            function emit(i: number, j: number, k: number) {
              const d = dot(normal(pos(i), pos(j), pos(k)), direction);
              if (d > 0) faces.push(i, j, k);
              else if (d < 0) faces.push(i, k, j);
            }
            emit(cuts[0], cuts[1], cuts[2]);
            if (cuts.length === 4) emit(cuts[1], cuts[2], cuts[3]);
            if (faces.length > 3000000) throw RangeError('Surface budget exceeded');
          }
      }
  return new Geometry(new Float32Array(vertices), { index: new Uint32Array(faces) });
}

/** Indexed terrain with a user-defined height function. Grid coordinates run from -size/2 to +size/2. */
export function heightMesh(size: number, steps: number, height: (x: number, z: number) => number) {
  if (!(size > 0 && Number.isFinite(size) && Number.isInteger(steps) && steps > 0 && steps <= 512))
    throw RangeError('Invalid terrain grid');
  const stride = steps + 1,
    position = new Float32Array(stride * stride * 3),
    uv = new Float32Array(stride * stride * 2),
    index = new Uint32Array(steps * steps * 6);
  let face = 0;
  for (let j = 0; j <= steps; j++)
    for (let i = 0; i <= steps; i++) {
      const k = j * stride + i,
        x = (i / steps - 0.5) * size,
        z = (j / steps - 0.5) * size;
      position.set([x, height(x, z), z], 3 * k);
      uv.set([i / steps, j / steps], 2 * k);
      if (i && j) {
        index.set([k - stride - 1, k - 1, k, k - stride - 1, k, k - stride], face);
        face += 6;
      }
    }
  if (!position.every(Number.isFinite)) throw RangeError('Invalid terrain sample');
  return new Geometry(position, { uv, index });
}
/** Deterministic building transforms for setInstance on a box batch. */
export function cityBlocks(side: number, spacing = 5, seed = 1) {
  if (!Number.isInteger(side) || side < 1 || side > 256 || !(spacing > 0 && Number.isFinite(spacing)))
    throw RangeError('Invalid town grid');
  const buildings = [];
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      if (i % 5 === 2 || j % 5 === 2) continue;
      const height = spacing * (0.4 + 2 * (1 + noise3(i, j, 0, seed)));
      buildings.push({
        x: (i - (side - 1) / 2) * spacing,
        y: height / 2,
        z: (j - (side - 1) / 2) * spacing,
        scale: { x: spacing * 0.76, y: height, z: spacing * 0.76 },
      });
    }
  return buildings;
}

/** Reorder opaque triangles for vertex reuse. Keep input order if simulated LRU misses increase. */
export function optimiseMesh(g: Geometry, cacheSize = 16) {
  if (!Number.isInteger(cacheSize) || cacheSize < 3 || cacheSize > 64)
    throw RangeError('Invalid cache size');
  const { rows, ids } = read(g);
  const links = rows.map(() => [] as number[]);
  ids.forEach((v, i) => links[v].push(Math.floor(i / 3)));
  const done = new Uint8Array(ids.length / 3),
    ordered: number[] = [];
  const cache: number[] = [];
  function touch(v: number) {
    const pos = cache.indexOf(v);
    if (pos >= 0) cache.splice(pos, 1);
    cache.unshift(v);
    if (cache.length > cacheSize) cache.pop();
    return Number(pos < 0);
  }
  let before = 0,
    after = 0,
    start = 0;
  for (const v of ids) before += touch(v);
  cache.length = 0;
  while (ordered.length < ids.length) {
    while (done[start]) start++;
    let best = start,
      score = -1;
    for (const v of cache) {
      const neighbours = links[v];
      while (neighbours.length && done[neighbours[neighbours.length - 1]]) neighbours.pop();
      if (!neighbours.length) continue;
      const face = neighbours[neighbours.length - 1],
        i = face * 3;
      const reuse =
        Number(cache.includes(ids[i])) +
        Number(cache.includes(ids[i + 1])) +
        Number(cache.includes(ids[i + 2]));
      if (reuse > score) {
        score = reuse;
        best = face;
        if (reuse === 3) break;
      }
    }
    done[best] = 1;
    for (let i = best * 3; i < best * 3 + 3; i++) {
      ordered.push(ids[i]);
      after += touch(ids[i]);
    }
  }
  const compact: number[][] = [],
    remap = new Map<number, number>();
  const index = (after < before ? ordered : ids).map((v) => {
    if (!remap.has(v)) remap.set(v, compact.push(rows[v]) - 1);
    return remap.get(v)!;
  });
  return { geometry: write(g, compact, index), before, after: Math.min(before, after) };
}

/** Closest point on a triangle with barycentric coordinates. Handles collapsed faces. */
export function closestTriangle(point: Point, a: Point, b: Point, c: Point) {
  if (![...point, ...a, ...b, ...c].every(Number.isFinite)) throw RangeError('Invalid triangle query');
  const corners = [a, b, c],
    ab = sub(b, a),
    ac = sub(c, a),
    ap = sub(point, a),
    n = cross(ab, ac),
    area = dot(n, n);
  let distance = Infinity,
    weights: Point = [1, 0, 0],
    position: Point = [...a];
  function consider(w: Point) {
    const p = a.map((_, i) => a[i] * w[0] + b[i] * w[1] + c[i] * w[2]) as Point;
    const d = Math.hypot(...sub(point, p));
    if (d < distance) {
      distance = d;
      position = p;
      weights = w;
    }
  }
  if (area > 0) {
    const u = dot(cross(ap, ac), n) / area,
      v = dot(cross(ab, ap), n) / area;
    if (u >= 0 && v >= 0 && u + v <= 1) consider([1 - u - v, u, v]);
  }
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3,
      edge = sub(corners[j], corners[i]),
      len = dot(edge, edge);
    const t = len ? Math.max(0, Math.min(1, dot(sub(point, corners[i]), edge) / len)) : 0;
    const w: Point = [0, 0, 0];
    w[i] = 1 - t;
    w[j] = t;
    consider(w);
  }
  return { position, weights, distance };
}

/** Reduce an indexed mesh by collapsing short, low-curvature edges. The target is a lower bound.
 * Boundary vertices stay fixed unless explicitly unlocked. Attribute rows follow the retained endpoint. */
export function reduceMesh(g: Geometry, targetVertices: number, lockBoundary = true) {
  if (!g.index || !Number.isInteger(targetVertices) || targetVertices < 3 || targetVertices > g.vertexCount)
    throw RangeError('Expected indexed geometry and a valid vertex budget');
  const { rows, ids } = read(g);
  let faces = Array.from({ length: ids.length / 3 }, (_, i) => ids.slice(3 * i, 3 * i + 3));
  const direction = (f: number[]) => normal(rows[f[0]], rows[f[1]], rows[f[2]]);
  const key = (f: number[]) =>
    f
      .slice()
      .sort((a, b) => a - b)
      .join('/');
  while (true) {
    const incident = new Map<number, number[]>(),
      adjacent = new Map<number, Set<number>>();
    const edges = new Map<number, { a: number; b: number; faces: number[] }>();
    faces.forEach((face, i) =>
      face.forEach((a, j) => {
        const b = face[(j + 1) % 3];
        if (!incident.has(a)) {
          incident.set(a, []);
          adjacent.set(a, new Set());
        }
        incident.get(a)!.push(i);
        adjacent.get(a)!.add(b);
        adjacent.get(a)!.add(face[(j + 2) % 3]);
        const id = Math.min(a, b) * rows.length + Math.max(a, b);
        if (!edges.has(id)) edges.set(id, { a, b, faces: [] });
        edges.get(id)!.faces.push(i);
      }),
    );
    let remaining = incident.size - targetVertices;
    if (remaining <= 0) break;
    const normals = faces.map(direction),
      boundary = new Set<number>(),
      fixed = new Set<number>();
    for (const e of edges.values()) {
      if (e.faces.length === 1) {
        boundary.add(e.a);
        boundary.add(e.b);
      }
      if (e.faces.length > 2) {
        fixed.add(e.a);
        fixed.add(e.b);
      }
    }
    const candidates = [];
    for (const e of edges.values()) {
      const { a, b } = e;
      if (fixed.has(a) || fixed.has(b) || (lockBoundary && (boundary.has(a) || boundary.has(b)))) continue;
      if (boundary.has(a) && boundary.has(b) && e.faces.length !== 1) continue;
      const delta = sub(rows[a], rows[b]);
      for (const [from, to] of [
        [a, b],
        [b, a],
      ]) {
        if (boundary.has(from) && !boundary.has(to)) continue;
        const error = incident.get(from)!.reduce((sum, i) => sum + dot(normals[i], delta) ** 2, 0);
        candidates.push({ from, to, cost: error + dot(delta, delta) * 0.001, shared: e.faces.length });
      }
    }
    candidates.sort((a, b) => a.cost - b.cost);
    const blocked = new Set<number>(),
      replace = new Map<number, number>();
    for (const { from, to, shared } of candidates) {
      if (!remaining) break;
      if (blocked.has(from) || blocked.has(to)) continue;
      const left = adjacent.get(from)!,
        right = adjacent.get(to)!;
      if ([...left].filter((i) => right.has(i)).length !== shared) continue;
      const seen = new Set(incident.get(to)!.map((i) => key(faces[i])));
      let valid = true,
        survivors = 0;
      for (const i of incident.get(from)!) {
        if (faces[i].includes(to)) continue;
        const next = faces[i].map((v) => (v === from ? to : v)),
          id = key(next);
        if (seen.has(id) || dot(direction(next), normals[i]) <= 0.01) {
          valid = false;
          break;
        }
        seen.add(id);
        survivors++;
      }
      if (!valid || (!survivors && incident.get(to)!.length === shared)) continue;
      replace.set(from, to);
      remaining--;
      for (const v of left) blocked.add(v);
      for (const v of right) blocked.add(v);
    }
    if (!replace.size) break;
    faces = faces.map((f) => f.map((i) => replace.get(i) ?? i)).filter((f) => new Set(f).size === 3);
  }
  const compact: number[][] = [],
    map = new Map<number, number>();
  const indices = faces.flat().map((i) => {
    if (!map.has(i)) {
      map.set(i, compact.length);
      compact.push(rows[i]);
    }
    return map.get(i)!;
  });
  return write(g, compact, indices, true);
}
