import type { Mesh, SkinnedMesh } from './scene';

export const computedPoses = new WeakMap<Mesh, () => Promise<Float32Array>>();
/** Snapshot local coordinates once per capture, before instance transforms. */
export function localPose(mesh: Mesh) {
  const { position, joints, weights } = mesh.geometry;
  const p = position.slice();
  mesh.deformPose?.(p);
  const skeleton = (mesh as SkinnedMesh).skeleton;
  if (joints && weights && skeleton) {
    skeleton.update(mesh.worldMatrix);
    const m = skeleton.boneMatrices;
    for (let i = 0, j = 0; i < p.length; i += 3, j += 4) {
      const x = p[i],
        y = p[i + 1],
        z = p[i + 2];
      p.fill(0, i, i + 3);
      for (let k = j; k < j + 4; k++) {
        const w = weights[k];
        if (!w) continue;
        const b = joints[k] * 16;
        for (let r = 0; r < 3; r++)
          p[i + r] += w * (m[b + r] * x + m[b + r + 4] * y + m[b + r + 8] * z + m[b + r + 12]);
      }
    }
  }
  return p;
}
