/**
 * Roar Rig Lite: tools for rigged characters inside the game. Downloaded the first time a game uses one.
 * @internal
 */
import { Geometry, Line, LineMaterial, SkinnedMesh, type Node3D } from '../engine3d/scene';
import type { Actor3D } from './Actor3D';

/** Lines from every bone to its parent, drawn on top of the character, updated each frame. */
export function skeletonView(actor: Actor3D, color: [number, number, number]): () => void {
  const bones = new Set<Node3D>();
  actor.obj.traverse((n) => { if (n instanceof SkinnedMesh && n.skeleton) n.skeleton.bones.forEach((b) => bones.add(b)); });
  const list = [...bones].filter((b) => b.parent && bones.has(b.parent));
  const mat = new LineMaterial();
  mat.color = color;
  mat.depthTest = false;
  const pos = new Float32Array(Math.max(1, list.length) * 6);
  const line = new Line(new Geometry(pos), mat);
  line.segments = true;
  const root = actor.obj.parent ?? actor.obj;
  root.add(line);
  const prev = actor.onUpdate;
  const update = () => {
    actor.obj.updateWorldFromRoot();
    // The line lives next to the actor, so turn world positions into the parent's space.
    const inv = root.worldMatrix;
    const ix = invert(inv);
    list.forEach((b, i) => {
      for (const [k, n] of [[0, b.parent!], [3, b]] as const) {
        const m = n.worldMatrix;
        const x = m[12], y = m[13], z = m[14];
        pos[i * 6 + k] = ix[0] * x + ix[4] * y + ix[8] * z + ix[12];
        pos[i * 6 + k + 1] = ix[1] * x + ix[5] * y + ix[9] * z + ix[13];
        pos[i * 6 + k + 2] = ix[2] * x + ix[6] * y + ix[10] * z + ix[14];
      }
    });
    line.geometry.computeBounds();
    line.geometry.version++;
  };
  actor.onUpdate = (dt, a) => { prev?.(dt, a); update(); };
  update();
  return () => { line.removeFromParent(); actor.onUpdate = prev; };
}

function invert(m: Float32Array): Float32Array {
  const o = new Float32Array(16);
  const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12, b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
  const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06 || 1;
  const d = 1 / det;
  o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * d; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * d;
  o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * d; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * d;
  o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * d; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * d;
  o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * d; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * d;
  o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * d; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * d;
  o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * d; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * d;
  o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * d; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * d;
  o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * d; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * d;
  return o;
}
