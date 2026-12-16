import { localPose } from './pose';
import { mat4, type Mat4 } from './math';
import type { Mesh, Node3D, InstancedMesh } from './scene';
import type { Scene3D } from '../world3d/Scene3D';
import { velocityBlur, depthOcclusion, pipeline, type Pixels } from './cinema';

const mul = (a: Mat4, b: Mat4) => mat4.multiply(mat4.create(), a, b);
type Vertex = number[];
function clip(vertices: Vertex[], plane: number, sign: number) {
  const out: Vertex[] = [];
  let a = vertices[vertices.length - 1];
  for (const b of vertices) {
    const u = sign * (a[2] - plane),
      v = sign * (b[2] - plane);
    if (u >= 0 !== v >= 0) out.push(a.map((x, i) => x + ((b[i] - x) * u) / (u - v)));
    if (v >= 0) out.push(b);
    a = b;
  }
  return out;
}
/** Renderer-independent offline depth and pixel motion for perspective cameras and opaque meshes.
 * Call once per captured frame. Reset the history on a camera cut. */
export function motionPass(width: number, height: number) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height > 16777216
  )
    throw RangeError('Invalid motion resolution');
  let poses = new WeakMap<Node3D, Float32Array>();
  let previous = new WeakMap<Mesh, Mat4[]>();
  function capture(scene: Scene3D) {
    const camera = scene.camera.cam;
    if (camera.manual) throw Error('Expected a perspective camera');
    scene.world.updateWorld();
    if (!camera.parent) camera.updateWorld();
    camera.updateView();
    camera.updateProjection();
    const fresh = new WeakMap<Node3D, Float32Array>();
    const next = new WeakMap<Mesh, Mat4[]>(),
      depth = new Float32Array(width * height).fill(camera.far),
      velocity = new Float32Array(width * height * 2);
    function raster(a: Vertex, b: Vertex, c: Vertex) {
      const dx = b[0] - a[0],
        dy = b[1] - a[1],
        ex = c[0] - a[0],
        ey = c[1] - a[1],
        det = dx * ey - dy * ex;
      if (Math.abs(det) < 1e-10) return;
      const left = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]) - 0.5)),
        right = Math.min(width - 1, Math.floor(Math.max(a[0], b[0], c[0]) - 0.5));
      const top = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]) - 0.5)),
        bottom = Math.min(height - 1, Math.floor(Math.max(a[1], b[1], c[1]) - 0.5));
      for (let y = top; y <= bottom; y++)
        for (let x = left; x <= right; x++) {
          const px = x + 0.5 - a[0],
            py = y + 0.5 - a[1],
            v = (px * ey - py * ex) / det,
            w = (py * dx - px * dy) / det,
            u = 1 - v - w;
          if (Math.min(u, v, w) < -1e-8) continue;
          const i = y * width + x,
            ra = u / a[2],
            rb = v / b[2],
            rc = w / c[2],
            z = 1 / (ra + rb + rc);
          if (z >= depth[i]) continue;
          depth[i] = z;
          const oldW = ra * a[5] + rb * b[5] + rc * c[5];
          velocity[i * 2] =
            oldW > 1e-7 ? x + 0.5 - width * 0.5 * (1 + (ra * a[3] + rb * b[3] + rc * c[3]) / oldW) : 0;
          velocity[i * 2 + 1] =
            oldW > 1e-7 ? y + 0.5 - height * 0.5 * (1 - (ra * a[4] + rb * b[4] + rc * c[4]) / oldW) : 0;
        }
    }
    function visit(node: Node3D) {
      if (!node.visible) return;
      const mesh = node as InstancedMesh,
        g = mesh.geometry;
      if (g && mesh.material?.depthWrite && !mesh.material.transparent) {
        const pos = localPose(mesh),
          last = poses.get(mesh);
        const prior = last?.length === pos.length ? last : pos;
        fresh.set(mesh, pos);
        const matrices: Mat4[] = [];
        next.set(mesh, matrices);
        for (let j = 0; j < (mesh.instanceMatrix ? mesh.count : 1); j++) {
          const model = mesh.instanceMatrix
            ? mul(mesh.worldMatrix, mesh.instanceMatrix.subarray(j * 16, j * 16 + 16))
            : mesh.worldMatrix;
          const current = mul(camera.projection, mul(camera.view, model)),
            old = previous.get(mesh)?.[j] ?? current;
          matrices.push(current);

          const vertex = (k: number) => {
            const i = (g.index ? g.index[k] : k) * 3;
            const row = (m: Mat4, r: number, p = m === current ? pos : prior) =>
              m[r] * p[i] + m[r + 4] * p[i + 1] + m[r + 8] * p[i + 2] + m[r + 12];
            return [
              row(current, 0),
              row(current, 1),
              row(current, 3),
              row(old, 0),
              row(old, 1),
              row(old, 3),
            ];
          };
          for (let k = 0; k + 2 < (g.index?.length ?? g.vertexCount); k += 3) {
            const polygon = clip(
              clip([vertex(k), vertex(k + 1), vertex(k + 2)], camera.near, 1),
              camera.far,
              -1,
            );
            for (const v of polygon) {
              v[0] = width * 0.5 * (1 + v[0] / v[2]);
              v[1] = height * 0.5 * (1 - v[1] / v[2]);
            }
            for (let i = 2; i < polygon.length; i++) raster(polygon[0], polygon[i - 1], polygon[i]);
          }
        }
      }
      for (const child of node.children) visit(child);
    }
    visit(scene.world);
    previous = next;
    poses = fresh;
    return { depth, velocity };
  }
  return {
    capture,
    reset() {
      poses = new WeakMap();
      previous = new WeakMap();
    },
    process(scene: Scene3D, frame: Pixels, samples = 5) {
      if (frame.width !== width || frame.height !== height) throw RangeError('Frame size mismatch');
      const { depth, velocity } = capture(scene);
      return pipeline(depthOcclusion(depth), velocityBlur(velocity, samples))(frame, 0);
    },
  };
}
