/** Native modelling and scene helpers. @module roar-engine/geometry */
import { validSkin } from './engine3d/skinAttributes';
import { DEG, mat4, quat, Vec3, colorToLinear } from './engine3d/math';
import { Geometry, InstancedMesh, Line, LineMaterial, Points, PointsMaterial } from './engine3d/scene';
import { positive, tube } from './engine3d/procedural';
import { Actor3D, worldBox, type Vec3Like } from './world3d/Actor3D';
import type { Scene3D } from './world3d/Scene3D';

export { Geometry, Vec3 };
export { polygon, extrude, sweep, type Profile, type Outline } from './engine3d/contours';
export { bezier, spline, nurbsCurve, nurbsSurface, nurbsVolume, Path3D } from './engine3d/curves';

/** Copy a bind-pose triangle mesh, transform its vertices and rebuild normals and bounds. */
export function deform(source: Geometry, transform: (point: Vec3Like, index: number) => Vec3Like) {
  if (!validSkin(source)) throw RangeError('Invalid skin attributes');
  const positions = source.position.slice();
  for (let i = 0; i < positions.length; i += 3) {
    const p = transform({ x: positions[i], y: positions[i + 1], z: positions[i + 2] }, i / 3);
    positions[i] = p.x;
    positions[i + 1] = p.y;
    positions[i + 2] = p.z;
  }
  if (!positions.every(Number.isFinite)) throw RangeError('Invalid transformed vertex');
  const copy = new Geometry(positions, { index: source.index?.slice(), uv: source.uv?.slice() });
  if (!copy.index) copy.computeNormals();
  copy.normalUv = source.normalUv?.slice();
  copy.color = source.color?.slice();
  copy.weights = source.weights?.slice();
  copy.joints = source.joints?.slice();
  copy.colorSize = source.colorSize;
  return copy;
}

/** A round world-space polyline with uncapped ends. Width is the diameter. */
export function thickLine(points: readonly Vec3Like[], width = 0.1, sides = 8, closed = false) {
  positive(width);
  const segments = points.length - (closed ? 0 : 1);
  return tube((t) => points[Math.round(t * segments)], segments, width / 2, sides, closed);
}

/** Static point markers with a shared size and colour. */
export function pointCloud(
  scene: Scene3D,
  points: readonly Vec3Like[],
  size = 0.1,
  color: number | string = '#ffffff',
) {
  positive(size);
  if (!points.length || points.length > 1_000_000) throw RangeError('Invalid point count');
  const p = new Float32Array(points.length * 3);
  points.forEach(({ x, y, z }, i) => p.set([x, y, z], 3 * i));
  if (!p.every(Number.isFinite)) throw RangeError('Invalid point coordinates');
  const geo = new Geometry(p),
    mat = new PointsMaterial();
  mat.color = colorToLinear(color);
  mat.size = size;
  return scene.add(new Actor3D(new Points(geo, mat)), geo);
}

/** World-axis bounds including descendants and live instances, or null for an empty actor. */
export function bounds(actor: Actor3D) {
  return worldBox(actor.obj);
}

/** A snapshot of the twelve box edges. Destroy the returned actor to remove it. */
export function boundsHelper(scene: Scene3D, actor: Actor3D, color: number | string = '#ffbc46') {
  const box = bounds(actor);
  if (!box) throw RangeError('Actor has no geometry');
  const coords: number[] = [];
  for (let a = 0; a < 8; a++)
    for (const mask of [1, 2, 4])
      if (!(a & mask)) {
        for (const i of [a, a | mask])
          coords.push(
            (i & 1 ? box.max : box.min).x,
            (i & 2 ? box.max : box.min).y,
            (i & 4 ? box.max : box.min).z,
          );
      }
  const geo = new Geometry(new Float32Array(coords)),
    mat = new LineMaterial();
  mat.color = colorToLinear(color);
  return scene.add(new Actor3D(new Line(geo, mat, true)), geo);
}

export interface InstanceTransform extends Vec3Like {
  rx?: number;
  ry?: number;
  rz?: number;
  scale?: number | Vec3Like;
}
/** Replace a local transform in a scene.many batch. Rotations are XYZ degrees. */
export function setInstance(actor: Actor3D, index: number, transform: InstanceTransform) {
  const mesh = actor.obj;
  if (!(mesh instanceof InstancedMesh) || !Number.isInteger(index) || index < 0 || index >= mesh.count)
    throw RangeError('Invalid instance');
  const { x, y, z, rx = 0, ry = 0, rz = 0, scale = 1 } = transform;
  const s = typeof scale === 'number' ? new Vec3(scale, scale, scale) : new Vec3().copy(scale);
  positive(s.x, s.y, s.z);
  const matrix = mat4.create();
  mat4.compose(matrix, new Vec3(x, y, z), quat.fromEuler(quat.create(), rx * DEG, ry * DEG, rz * DEG), s);
  if (!matrix.every(Number.isFinite)) throw RangeError('Invalid instance transform');
  mesh.setMatrixAt(index, matrix);
  actor.invalidateBounds();
}
export * from './engine3d/modifiers';

/** Twist about local Y in radians per unit of height. */
export function twist(g: Geometry, rate: number, origin = 0) {
  return deform(g, ({ x, y, z }) => {
    const a = (y - origin) * rate,
      c = Math.cos(a),
      s = Math.sin(a);
    return { x: x * c + z * s, y, z: z * c - x * s };
  });
}
/** Bend local Y around Z. Stable for very small curvatures. */
export function bend(g: Geometry, curvature: number, origin = 0) {
  return deform(g, ({ x, y, z }) => {
    if (curvature === 0) return { x, y, z };
    const a = (y - origin) * curvature;
    return {
      x: x * Math.cos(a) - (2 * Math.sin(a / 2) ** 2) / curvature,
      y: origin + Math.sin(a) / curvature + x * Math.sin(a),
      z,
    };
  });
}
export * from './engine3d/modelling';
export { surface, roundedBox, hull, loft, teapot, type LoftOptions } from './engine3d/procedural';
export * from './engine3d/fields';

import { extrude, type Profile } from './engine3d/contours';
import { mergeMeshes } from './engine3d/modifiers';
export interface OutlineGlyph {
  advance: number;
  profiles: readonly Profile[];
}
/** Extrude reusable vector glyphs. Glyph dimensions and advances are in em units. */
export function outlineText(
  text: string,
  glyphs: Readonly<Record<string, OutlineGlyph>>,
  size = 1,
  depth = 0.2,
  bevel = 0,
) {
  positive(size, depth);
  let x = 0,
    y = 0;
  const parts: Geometry[] = [];
  for (const char of text) {
    if (char === '\n') {
      x = 0;
      y -= size;
      continue;
    }
    const glyph = glyphs[char] ?? glyphs['?'];
    if (!glyph || !Number.isFinite(glyph.advance)) throw RangeError('Missing or invalid glyph ' + char);
    const scale = (ring: Profile['outer']) =>
      ring.map(([u, v]) => [x + u * size, y + v * size] as [number, number]);
    for (const p of glyph.profiles)
      parts.push(extrude({ outer: scale(p.outer), holes: p.holes?.map(scale) }, depth, bevel));
    x += size * glyph.advance;
  }
  return parts.length ? mergeMeshes(parts) : new Geometry(new Float32Array());
}
export { triangleOctree } from './engine3d/triangleTree';

import { transport } from './engine3d/frames';
import type { Path3D } from './engine3d/curves';
import type { Kernel } from './engine3d/compute';

export interface CurveSettings {
  segments?: number;
  closed?: boolean;
  /** Local X corresponding to the beginning of the path. */
  origin?: number;
  /** Local X span covering one traversal. Defaults to the path length. */
  span?: number;
}

/** Sample once by arc length. Offset is measured in turns along the path. */
export function curveModifier(path: Path3D, options: CurveSettings = {}) {
  const { segments = 256, closed = false, origin = 0, span = path.getLength() } = options;
  if (
    !Number.isInteger(segments) ||
    segments < 3 ||
    segments > 4096 ||
    !Number.isFinite(origin) ||
    !Number.isFinite(span) ||
    span <= 0
  )
    throw RangeError('Invalid curve settings');
  const centres = path.getSpacedPoints(segments);
  if (closed && centres[0].distanceTo(centres[segments]) > 1e-6 * span)
    throw RangeError('Expected a closed path');
  const { axes } = transport(centres, closed);
  const frames = new Float32Array((segments + 1) * 12);
  centres.forEach((centre, i) => {
    for (const [j, v] of [centre, ...axes[i]].entries()) frames.set([v.x, v.y, v.z], 12 * i + 4 * j);
  });
  function fraction(x: number, offset: number) {
    const t = (x - origin) / span + offset;
    if (!Number.isFinite(t)) throw RangeError('Invalid curve position');
    return closed ? t - Math.floor(t) : Math.max(0, Math.min(1, t));
  }
  function point(p: Vec3Like, offset = 0) {
    const t = fraction(p.x, offset) * segments,
      i = Math.min(segments - 1, Math.floor(t)),
      f = t - i;
    function component(k: number) {
      const j = i * 12 + k;
      const a = frames[j] + p.y * frames[j + 4] + p.z * frames[j + 8];
      const b = frames[j + 12] + p.y * frames[j + 16] + p.z * frames[j + 20];
      return a + (b - a) * f;
    }
    return new Vec3(component(0), component(1), component(2));
  }
  function apply(source: Geometry, offset = 0) {
    return deform(source, (p) => point(p, offset));
  }
  /** Reuse one compiled compute pipeline. Geometry is read back for bounds and normals. */
  async function compute(renderer?: object) {
    const { computeKernel } = await import('./engine3d/compute');
    const kernel: Kernel = {
      wgsl: `if(v.w<0.){return v;}
 let t=v.w*${segments}.0;
 let i=min(u32(t),${segments - 1}u);
 let a=i*3u;
 let p=src[a].xyz+v.y*src[a+1u].xyz+v.z*src[a+2u].xyz;
 let q=src[a+3u].xyz+v.y*src[a+4u].xyz+v.z*src[a+5u].xyz;
 return vec4f(mix(p,q,t-f32(i)),1.);`,
      cpu() {
        throw Error('GPU unavailable');
      },
    };
    const runner = await computeKernel(
      kernel,
      undefined,
      (renderer as { computeDevice?: object } | undefined)?.computeDevice,
    );
    let disposed = false;
    return {
      get backend() {
        return runner.backend;
      },
      async apply(source: Geometry, offset = 0) {
        if (disposed) throw Error('Curve modifier disposed');
        if (runner.backend === 'cpu') return apply(source, offset);
        const start = frames.length / 4;
        if (source.vertexCount + start > 1048576) throw RangeError('Curve buffer too large');
        const data = new Float32Array(frames.length + source.vertexCount * 4);
        data.set(frames);
        for (let i = 3; i < frames.length; i += 4) data[i] = -1;
        for (let i = 0; i < source.vertexCount; i++) {
          const j = i * 3;
          data.set(
            [
              source.position[j],
              source.position[j + 1],
              source.position[j + 2],
              fraction(source.position[j], offset),
            ],
            frames.length + i * 4,
          );
        }
        const result = await runner.step(data, 0);
        return deform(source, (_, i) => {
          const j = frames.length + i * 4;
          return { x: result[j], y: result[j + 1], z: result[j + 2] };
        });
      },
      dispose() {
        disposed = true;
        runner.dispose();
      },
    };
  }
  return { point, apply, compute };
}

/** Unique triangle edges as endpoint pairs. Coincident vertices at UV seams share an edge. */
export function wirePairs(mesh: Geometry) {
  const p = mesh.position,
    n = mesh.index?.length ?? p.length / 3;
  if (n % 3 || p.length % 3 || !p.every(Number.isFinite)) throw RangeError('Invalid triangle mesh');
  const edges = new Set<string>(),
    result: Vec3[] = [];
  for (let i = 0; i < n; i += 3) {
    const tri = [0, 1, 2].map((j) => {
      const k = (mesh.index?.[i + j] ?? i + j) * 3;
      if (k >= p.length) throw RangeError('Invalid triangle index');
      return new Vec3(p[k], p[k + 1], p[k + 2]);
    });
    for (let j = 0; j < 3; j++) {
      const a = tri[j],
        b = tri[(j + 1) % 3],
        key = (v: Vec3) => [v.x, v.y, v.z].join(',');
      const x = key(a),
        y = key(b),
        id = x < y ? x + '|' + y : y + '|' + x;
      if (x !== y && !edges.has(id)) {
        edges.add(id);
        result.push(a, b);
      }
    }
  }
  return result;
}

/** Independent round strokes in world units. Dash phase continues over disconnected segments. */
export function strokeMesh(
  points: readonly Vec3Like[],
  options: {
    pairs?: boolean;
    width?: number;
    sides?: number;
    dash?: number;
    gap?: number;
    offset?: number;
  } = {},
) {
  const { pairs = false, width = 0.1, sides = 8, dash = 1, gap = 0, offset = 0 } = options;
  if (
    (pairs && points.length % 2) ||
    ![width, dash, gap, offset, dash + gap].every(Number.isFinite) ||
    width <= 0 ||
    dash <= 0 ||
    gap < 0 ||
    !Number.isInteger(sides) ||
    sides < 3 ||
    sides > 128
  )
    throw RangeError('Invalid stroke');
  const vertices = points.map(({ x, y, z }) => {
    if (![x, y, z].every(Number.isFinite)) throw RangeError('Invalid point');
    return new Vec3(x, y, z);
  });
  const parts: Geometry[] = [],
    segments: { start: Vec3; end: Vec3; from: number; to: number }[] = [];
  let total = 0;
  for (let i = 1; i < vertices.length; i += pairs ? 2 : 1) {
    const start = vertices[i - 1],
      end = vertices[i],
      dx = end.x - start.x,
      dy = end.y - start.y,
      dz = end.z - start.z,
      length = Math.hypot(dx, dy, dz);
    const from = total;
    total += length;
    if (!Number.isFinite(total)) throw RangeError('Invalid length');
    segments.push({ start, end, from, to: total });
    if (!length) continue;
    const point = (s: number) =>
      new Vec3(start.x + dx * (s / length), start.y + dy * (s / length), start.z + dz * (s / length));
    const period = dash + gap,
      phase = ((((from % period) + (offset % period)) % period) + period) % period;
    if (gap && length / period > 500000 / ((sides + 1) * 2)) throw RangeError('Stroke too dense');
    for (let t = gap ? -phase : 0; t < length; t += period) {
      const a = Math.max(0, t),
        b = gap ? Math.min(length, t + dash) : length;
      if (b > a) {
        if ((parts.length + 1) * (sides + 1) * 2 > 500000) throw RangeError('Stroke too dense');
        parts.push(thickLine([point(a), point(b)], width, sides));
      }
      if (!gap) break;
      if (t + period <= t) throw RangeError('Dash interval below precision');
    }
  }
  return {
    segments,
    length: total,
    geometry: parts.length ? mergeMeshes(parts) : new Geometry(new Float32Array()),
  };
}
