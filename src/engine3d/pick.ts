/**
 * Picking: find what is under the mouse or finger.
 * Used by the advanced 3D API.
 */
import { Vec3, mat4 } from './math';
import { Camera, InstancedMesh, Mesh, Node3D } from './scene';

export interface Ray { origin: Vec3; dir: Vec3; }
export interface Hit { node: Mesh; distance: number; point: Vec3; }

/** A ray from the camera through a screen point (nx, ny from -1 to 1). */
export function cameraRay(camera: Camera, nx: number, ny: number): Ray {
  camera.updateProjection();
  camera.updateView();
  const vp = mat4.multiply(mat4.create(), camera.projection, camera.view);
  const inv = mat4.invert(mat4.create(), vp) ?? mat4.create();
  const near = new Vec3(nx, ny, -1).applyMat4(inv);
  const far = new Vec3(nx, ny, 1).applyMat4(inv);
  return { origin: near, dir: far.sub(near).normalize() };
}

/** Every mesh the ray touches, nearest first. */
export function raycast(root: Node3D, ray: Ray): Hit[] {
  const hits: Hit[] = [];
  root.traverse((n) => {
    if (!(n instanceof Mesh) || n instanceof InstancedMesh || !isShown(n)) return;
    const inv = mat4.invert(mat4.create(), n.worldMatrix);
    if (!inv) return;
    const o = ray.origin.clone().applyMat4(inv);
    const d = ray.dir.clone().applyMat4Dir(inv);
    const dl = d.length();
    d.scale(1 / dl);
    const g = n.geometry;
    // Quick test against the bounding sphere first.
    const oc = o.clone().sub(g.sphereCenter);
    const b = oc.dot(d);
    const c = oc.dot(oc) - g.sphereRadius * g.sphereRadius;
    if (c > 0 && b > 0) return;
    if (b * b - c < 0) return;
    // Then every triangle.
    const p = g.position;
    const idx = g.index;
    const tri = idx ? idx.length : p.length / 3;
    let best = Infinity;
    for (let i = 0; i < tri; i += 3) {
      const ia = (idx ? idx[i] : i) * 3, ib = (idx ? idx[i + 1] : i + 1) * 3, ic = (idx ? idx[i + 2] : i + 2) * 3;
      const t = triangle(o, d, p, ia, ib, ic);
      if (t !== null && t < best) best = t;
    }
    if (best === Infinity) return;
    const localPoint = o.clone().add(d.clone().scale(best));
    const point = localPoint.applyMat4(n.worldMatrix);
    hits.push({ node: n, distance: point.distanceTo(ray.origin), point });
  });
  return hits.sort((a, b) => a.distance - b.distance);
}

function isShown(n: Node3D): boolean {
  for (let x: Node3D | null = n; x; x = x.parent) if (!x.visible) return false;
  return true;
}

/** Ray–triangle test (Möller–Trumbore). Returns the distance along the ray, or null. */
export function triangle(o: Vec3, d: Vec3, p: Float32Array, a: number, b: number, c: number): number | null {
  const e1x = p[b] - p[a], e1y = p[b + 1] - p[a + 1], e1z = p[b + 2] - p[a + 2];
  const e2x = p[c] - p[a], e2y = p[c + 1] - p[a + 1], e2z = p[c + 2] - p[a + 2];
  const px = d.y * e2z - d.z * e2y, py = d.z * e2x - d.x * e2z, pz = d.x * e2y - d.y * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;
  const tx = o.x - p[a], ty = o.y - p[a + 1], tz = o.z - p[a + 2];
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) return null;
  const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
  const v = (d.x * qx + d.y * qy + d.z * qz) * inv;
  if (v < 0 || u + v > 1) return null;
  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return t > 1e-6 ? t : null;
}
