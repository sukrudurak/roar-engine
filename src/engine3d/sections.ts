// Loaded on demand by advancedSolid. All angular parameters are in radians.
import { Draft, steps, positive, solid, vase } from './procedural';
import { Vec3 } from './math';

const tau = 2 * Math.PI;
const limit = 1_000_000;
function budget(n: number) {
  if (!Number.isSafeInteger(n) || n > limit) throw RangeError('Too many vertices');
}

function box(w = 1, h = 1, d = 1, nx = 1, ny = 1, nz = 1) {
  positive(w, h, d);
  const size = [w, h, d],
    n = [steps(nx), steps(ny), steps(nz)];
  budget(2 * n.reduce((sum, v, i) => sum + (v + 1) * (n[(i + 1) % 3] + 1), 0));
  const mesh = new Draft();
  for (let axis = 0; axis < 3; axis++)
    for (const sign of [-1, 1]) {
      const a = (axis + 1) % 3,
        b = (axis + 2) % 3;
      const p = [0, 0, 0],
        normal = new Vec3();
      normal.set(axis === 0 ? sign : 0, axis === 1 ? sign : 0, axis === 2 ? sign : 0);
      p[axis] = (sign * size[axis]) / 2;
      mesh.grid(n[a], n[b], (u, v) => {
        p[a] = (u - 0.5) * size[a] * sign;
        p[b] = (v - 0.5) * size[b];
        mesh.add(new Vec3(...p), u, v, normal);
      });
    }
  return mesh.finish();
}

// Use explicit triangles at the poles, where a quad collapses to a triangle.
function revolve(
  cols: number,
  rows: number,
  start: number,
  span: number,
  sample: (v: number) => [number, number, number, number, number],
  sphere = false,
) {
  steps(cols, 3);
  steps(rows);
  positive(span);
  budget((cols + 1) * (rows + 1));
  const mesh = new Draft();
  let last = 0;
  for (let j = 0; j <= rows; j++) {
    const [r, y, nr, ny, v] = sample(j / rows);
    for (let i = 0; i <= cols; i++) {
      const u = i / cols,
        t = start + span * u;
      const x = sphere ? -Math.cos(t) : Math.sin(t),
        z = sphere ? Math.sin(t) : Math.cos(t);
      const k = mesh.add(new Vec3(r * x, y, r * z), u, v, new Vec3(nr * x, ny, nr * z).normalize());
      if (i && j) {
        const a = k - cols - 2;
        if (last !== 0) mesh.indices.push(a, a + 1, k - 1);
        if (r !== 0) mesh.indices.push(k - 1, a + 1, k);
      }
    }
    last = r;
  }
  return mesh;
}

function sphere(r = 1, cols = 32, rows = 16, start = 0, span = tau, top = 0, height = Math.PI) {
  positive(r, height);
  steps(rows, 2);
  if (top < 0 || top >= Math.PI) throw RangeError('Invalid polar angle');
  const bottom = Math.min(Math.PI, top + height);
  return revolve(
    cols,
    rows,
    start,
    span,
    (v) => {
      const angle = bottom + (top - bottom) * v;
      const s = angle === Math.PI || angle === 0 ? 0 : Math.sin(angle),
        c = Math.cos(angle);
      return [r * s, r * c, s, c, v];
    },
    true,
  ).finish();
}

function cylinder(rt = 1, rb = 1, height = 1, cols = 32, rows = 1, open = 0, start = 0, span = tau) {
  positive(height);
  if (rt < 0 || rb < 0 || !(rt + rb)) throw RangeError('Invalid radii');
  budget((cols + 1) * (rows + 1) + (open ? 0 : 2 * (cols + 2)));
  const mesh = revolve(cols, rows, start, span, (v) => [
    rb * (1 - v) + rt * v,
    (v - 0.5) * height,
    1,
    (rb - rt) / height,
    v,
  ]);
  if (!open)
    for (const side of [-1, 1]) {
      const radius = side > 0 ? rt : rb;
      if (!radius) continue;
      const y = (side * height) / 2,
        normal = new Vec3(0, side, 0);
      const centre = mesh.add(new Vec3(0, y, 0), 0.5, 0.5, normal);
      for (let i = 0; i <= cols; i++) {
        const t = start + (i * span) / cols,
          x = Math.sin(t),
          z = Math.cos(t);
        const k = mesh.add(new Vec3(radius * x, y, radius * z), 0.5 + x * 0.5, 0.5 + side * z * 0.5, normal);
        if (i) mesh.indices.push(centre, side > 0 ? k - 1 : k, side > 0 ? k : k - 1);
      }
    }
  return mesh.finish();
}

function capsule(r = 1, h = 1, caps = 4, cols = 8, middle = 1) {
  positive(r);
  steps(caps);
  steps(middle);
  if (h < 0) throw RangeError('Negative height');
  const rows = 2 * caps + middle;
  return revolve(cols, rows, 0, tau, (v) => {
    const i = Math.round(v * rows),
      offset = (Math.min(middle, Math.max(0, i - caps)) * h) / middle;
    const angle = ((i < caps ? i - caps : Math.max(0, i - caps - middle)) * Math.PI) / (2 * caps);
    const s = i === 0 || i === rows ? 0 : Math.cos(angle),
      c = Math.sin(angle);
    return [r * s, offset - h / 2 + r * c, s, c, (offset + r * (angle + Math.PI / 2)) / (h + Math.PI * r)];
  }).finish();
}

function torus(r = 1, tube = 0.4, rows = 12, cols = 48, arc = tau, start = 0, span = tau) {
  positive(r, tube, arc, span);
  steps(rows, 3);
  steps(cols, 3);
  const mesh = new Draft();
  mesh.grid(cols, rows, (u, v) => {
    const x = Math.cos(arc * u),
      y = Math.sin(arc * u),
      angle = start + span * v;
    const n = new Vec3(x * Math.cos(angle), y * Math.cos(angle), Math.sin(angle));
    mesh.add(
      n
        .clone()
        .scale(tube)
        .add(new Vec3(r * x, r * y, 0)),
      u,
      v,
      n,
    );
  });
  return mesh.finish();
}

// Split each triangle in barycentric coordinates and project its points onto the sphere.
function polyhedron(vertices: ArrayLike<number>, indices: ArrayLike<number>, radius = 1, detail = 0) {
  positive(radius);
  const n = steps(detail + 1);
  if (!vertices.length || !indices.length || vertices.length % 3 || indices.length % 3)
    throw RangeError('Invalid polyhedron');
  budget(vertices.length / 3);
  budget(indices.length * n * n);
  const mesh = new Draft();
  const read = (i: number) => {
    if (!Number.isInteger(i) || i < 0 || i >= vertices.length / 3) throw RangeError('Invalid face index');
    return new Vec3(vertices[i * 3], vertices[i * 3 + 1], vertices[i * 3 + 2]);
  };
  for (let t = 0; t < indices.length; t += 3) {
    const a = read(indices[t]),
      b = read(indices[t + 1]).sub(a),
      c = read(indices[t + 2]).sub(a);
    const normal = b.clone().cross(c).normalize();
    if (!normal.length()) throw RangeError('Invalid face');
    const point = (i: number, j: number) => {
      const p = a
        .clone()
        .add(b.clone().scale(i / n))
        .add(c.clone().scale(j / n));
      if (!p.length()) throw RangeError('Cannot project the origin');
      return p.normalize();
    };
    const face = (...points: Vec3[]) => {
      const us = points.map((p) => 0.5 + Math.atan2(-p.z, p.x) / tau);
      const seam = Math.max(...us) - Math.min(...us) > 0.5;
      points.forEach((p, k) => {
        const u = us[k] + (seam && us[k] < 0.5 ? 1 : 0);
        mesh.indices.push(
          mesh.add(
            p.clone().scale(radius),
            u,
            0.5 + Math.asin(Math.max(-1, Math.min(1, p.y))) / Math.PI,
            detail ? p : normal,
          ),
        );
      });
    };
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n - i; j++) {
        const p = point(i + 1, j),
          q = point(i, j + 1);
        face(point(i, j), p, q);
        if (i + j + 1 < n) face(q, p, point(i + 1, j + 1));
      }
  }
  return mesh.finish();
}

export function section(kind: string, args: unknown[]) {
  if (kind === 'polyhedron' && args.length <= 4 && Array.isArray(args[0]) && Array.isArray(args[1]))
    return polyhedron(args[0], args[1], Number(args[2] ?? 1), Number(args[3] ?? 0));
  if (kind === 'lathe' && Array.isArray(args[0]) && args.length <= 4) {
    const [count = 12, start = 0, span = tau] = args
      .slice(1)
      .map((v) => (v === undefined ? undefined : Number(v)));
    positive(span);
    return vase(
      args[0].map((p) => [p.x ?? p[0], p.y ?? p[1]]),
      count,
      start,
      Math.min(span, tau),
    );
  }
  const counts: Record<string, number> = {
    box: 6,
    sphere: 7,
    torus: 7,
    cylinder: 8,
    cone: 7,
    capsule: 5,
    tetrahedron: 2,
    octahedron: 2,
    icosahedron: 2,
    dodecahedron: 2,
  };
  if (!Object.prototype.hasOwnProperty.call(counts, kind) || args.length > counts[kind]) return null;
  const values = args.map((v, i) => {
    if (typeof v === 'boolean' && ((kind === 'cone' && i === 4) || (kind === 'cylinder' && i === 5)))
      return Number(v);
    if (v !== undefined && !Number.isFinite(v)) throw RangeError('Expected finite shape parameters');
    return v as number;
  });
  switch (kind) {
    case 'box':
      return box(...values);
    case 'sphere':
      return sphere(...values);
    case 'torus':
      return torus(...values);
    case 'cone':
      return cylinder(0, ...values);
    case 'cylinder':
      return cylinder(...values);
    case 'capsule':
      return capsule(...values);
    default: {
      const base = solid(kind, [1]);
      return polyhedron(base.position, base.index!, ...values);
    }
  }
}
