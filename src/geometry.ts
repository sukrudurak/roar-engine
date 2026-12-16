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
