import type { Geometry } from './scene';
export function validSkin({ joints, weights, vertexCount }: Geometry) {
  if (!joints && !weights) return true;
  if (!joints || !weights || weights.length !== vertexCount * 4 || joints.length !== weights.length)
    return false;
  for (let i = 0; i < weights.length; i += 4) {
    let sum = 0;
    for (let j = i; j < i + 4; j++) {
      if (!(weights[j] >= 0)) return false;
      sum += weights[j];
    }
    if (Math.abs(sum - 1) > 1e-3) return false;
  }
  return true;
}
