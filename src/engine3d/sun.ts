import { mat4, Vec3 } from './math';
import type { DirectionalLight, Camera } from './scene';

/** Each tile stores its clip-space scale, XY translation and far split in metres. */
export function sunMatrix(light: DirectionalLight, camera: Camera, tiles: Float32Array) {
  const from = light.worldPosition(),
    to = light.target.worldPosition();
  const { near, far, area, cascades, mapSize } = light.shadow;
  const view = mat4.lookAt(mat4.create(), from, to);
  let radius = area;
  for (let i = 0; i < 4; i++) tiles.set([1, 0, 0, 0], 4 * i);
  if (cascades && !camera.manual && area > camera.near) {
    const end = Math.min(camera.far, area),
      start = camera.near;
    const m = camera.worldMatrix;
    const forward = new Vec3(-m[8], -m[9], -m[10]).normalize();
    const eye = camera.worldPosition();
    const cone = Math.tan((camera.fov * Math.PI) / 360) * Math.hypot(1, camera.aspect);
    // Keep one depth interval so off-camera casters can shadow every slice.
    view[12] = view[13] = view[14] = 0;
    const middle = eye
      .clone()
      .add(forward.clone().scale((start + end) / 2))
      .applyMat4(view);
    view[14] = -middle.z - (near + far) / 2;
    view[12] = -middle.x;
    view[13] = -middle.y;
    radius = Math.hypot(end * cone, (end - start) / 2);
    const split = (t: number) => (start * (end / start) ** t + start + (end - start) * t) / 2;
    for (let i = 0; i < 4; i++) {
      const a = split(i / 4),
        b = split((i + 1) / 4);
      const c = eye
        .clone()
        .add(forward.clone().scale((a + b) / 2))
        .applyMat4(view);
      const extent = Math.hypot(b * cone, (b - a) / 2) * (1 + 4 / mapSize);
      const texel = (4 * extent) / mapSize;
      const offset = (x: number, base: number) => (Math.round((x + base) / texel) * texel - base) / extent;
      tiles.set([radius / extent, -offset(c.x, middle.x), -offset(c.y, middle.y), b], 4 * i);
    }
  }
  const proj = mat4.ortho(mat4.create(), -radius, radius, -radius, radius, near, far);
  return mat4.multiply(mat4.create(), proj, view);
}
