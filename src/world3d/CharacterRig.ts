import { DEG, Vec3, mat4, quat, type Quat } from '../engine3d/math';
import { Node3D, SkinnedMesh } from '../engine3d/scene';
import type { Actor3D, Vec3Like } from './Actor3D';

export interface ReachOptions {
  /** World point towards which the elbow or knee should bend. */
  pole?: Vec3Like;
  /** Blend from the current pose (0) to the solved pose (1). */
  weight?: number;
}

function vector(v: Vec3Like) {
  if (![v.x, v.y, v.z].every(Number.isFinite)) throw RangeError('Expected a finite 3D point');
  return new Vec3().copy(v);
}

// Refresh only the ancestors of the joint, even in scenes with thousands of meshes.
function refresh(node: Node3D) {
  node.updateMatrix();
  if (node.parent) {
    refresh(node.parent);
    mat4.multiply(node.worldMatrix, node.parent.worldMatrix, node.matrix);
  } else node.worldMatrix.set(node.matrix);
}

function perpendicular(axis: Vec3) {
  return axis
    .clone()
    .cross(Math.abs(axis.x) < 0.8 ? new Vec3(1, 0, 0) : new Vec3(0, 1, 0))
    .normalize();
}

// Rotate a direction by a unit quaternion, or by its inverse.
function rotate(v: Vec3, q: Quat, inverse = false) {
  const xyz = new Vec3(q[0], q[1], q[2]);
  const t = xyz.clone().cross(v).scale(2);
  return v
    .clone()
    .add(xyz.cross(t))
    .add(t.scale(inverse ? -q[3] : q[3]));
}

// Shortest swing from a child offset to the desired direction, preserving existing twist.
function aim(q: Quat, offset: Vec3, desired: Vec3) {
  const from = rotate(offset, q).normalize();
  const to = desired.clone().normalize();
  const axis = from.clone().cross(to);
  const sin = axis.length(),
    cos = from.dot(to);
  if (sin < 1e-10 && cos >= 0) return q.slice();
  const [x, y, z, w] = quat.fromAxisAngle(
    quat.create(),
    sin < 1e-10 ? perpendicular(from) : axis.normalize(),
    Math.atan2(sin, cos),
  );
  const [a, b, c, d] = q;
  return quat.normalize(
    quat.create(),
    new Float32Array([
      w * a + x * d + y * c - z * b,
      w * b + y * d + z * a - x * c,
      w * c + z * d + x * b - y * a,
      w * d - x * a - y * b - z * c,
    ]),
  );
}

function uniformScale(node: Node3D) {
  const { x, y, z } = node.scale;
  if (
    !node.matrixAuto ||
    !(x > 0) ||
    !Number.isFinite(x + y + z) ||
    Math.max(Math.abs(y - x), Math.abs(z - x)) > x * 1e-5
  )
    throw RangeError('IK needs movable joints with positive uniform scales');
  return x;
}

/** Named bone controls for a skinned model. Create once and reuse after animation playback. */
export class CharacterRig {
  private readonly joints = new Map<string, Node3D | null>();
  private readonly initial = new Map<Node3D, { rotation: Quat; useQuaternion: boolean; euler: Vec3 }>();

  constructor(actor: Actor3D) {
    actor.obj.traverse((mesh) => {
      if (!(mesh instanceof SkinnedMesh) || !mesh.skeleton) return;
      for (const bone of mesh.skeleton.bones) {
        if (!bone.name || this.initial.has(bone)) continue;
        this.initial.set(bone, {
          euler: new Vec3().copy(bone.rotation),
          rotation: bone.currentQuat().slice(),
          useQuaternion: bone.useQuaternion,
        });
        this.joints.set(bone.name, this.joints.has(bone.name) ? null : bone);
      }
    });
  }

  /** Unique bone names available on this actor, including any model prefix. */
  get bones(): string[] {
    return [...this.joints.keys()].filter((name) => this.joints.get(name));
  }

  private joint(name: string) {
    const node = this.joints.get(name);
    if (!node) throw RangeError((node === null ? 'Ambiguous bone: ' : 'Unknown bone: ') + name);
    return node;
  }

  /** Current position in world units. */
  position(name: string): Vec3Like {
    const node = this.joint(name);
    refresh(node);
    return node.worldPosition();
  }

  /** Set an absolute local rotation in XYZ degrees. */
  setRotation(name: string, x: number, y: number, z: number): this {
    const node = this.joint(name);
    if (!node.matrixAuto || ![x, y, z].every(Number.isFinite)) throw RangeError('Invalid bone rotation');
    quat.fromEuler(node.quaternion, x * DEG, y * DEG, z * DEG);
    node.useQuaternion = true;
    return this;
  }

  /** Restore rotations captured when this rig was created. */
  reset(name?: string): this {
    for (const node of name === undefined ? this.initial.keys() : [this.joint(name)]) {
      const initial = this.initial.get(node)!;
      node.quaternion.set(initial.rotation);
      node.useQuaternion = initial.useQuaternion;
      node.rotation.set(initial.euler.x, initial.euler.y, initial.euler.z);
    }
    return this;
  }

  /**
   * Aim a direct chain of joints, such as upper arm, forearm and hand.
   * Returns whether the target is within the limb's geometric reach before blending.
   */
  reach(start: string, middle: string, end: string, target: Vec3Like, options: ReachOptions = {}): boolean {
    const root = this.joint(start),
      joint = this.joint(middle),
      tip = this.joint(end);
    if (joint.parent !== root || tip.parent !== joint) throw RangeError('Expected a direct bone chain');
    const weight = options.weight ?? 1;
    if (!Number.isFinite(weight) || weight < 0 || weight > 1)
      throw RangeError('IK weight must be between 0 and 1');
    const scale = uniformScale(root),
      lowerScale = uniformScale(joint);
    const a = joint.position.length() * scale,
      b = tip.position.length() * scale * lowerScale;
    if (!(a > 1e-8 && b > 1e-8 && Number.isFinite(a + b))) throw RangeError('Invalid limb length');

    // Work in the upper joint's parent space so the character can be transformed as a whole.
    const inv = mat4.create();
    if (root.parent) {
      refresh(root.parent);
      if (!mat4.invert(inv, root.parent.worldMatrix)) throw RangeError('Singular rig transform');
    }
    const local = (point: Vec3Like) => vector(point).applyMat4(inv).sub(root.position);
    const offset = local(target);
    const distance = offset.length();
    if (!Number.isFinite(distance)) throw RangeError('Invalid target distance');
    const q0 = root.currentQuat(),
      q1 = joint.currentQuat();
    const upper = rotate(joint.position, q0);
    const direction = distance > 1e-8 ? offset.normalize() : upper.clone().normalize();
    const bend = options.pole ? local(options.pole) : upper.clone();
    bend.sub(direction.clone().scale(bend.dot(direction)));
    if (bend.length() < 1e-8) bend.copy(perpendicular(direction));
    bend.normalize();

    // The cosine rule places the middle joint on the requested side of the limb.
    const length = Math.min(a + b, Math.max(Math.abs(a - b), distance));
    const along =
      length === 0 ? 0 : Math.min(a, Math.max(-a, (a * a - b * b + length * length) / (2 * length)));
    const elbow = direction
      .clone()
      .scale(along)
      .add(bend.scale(Math.sqrt(Math.max(0, a * a - along * along))));
    const upperQ = aim(q0, joint.position, elbow);
    const lowerQ = aim(q1, tip.position, rotate(direction.scale(length).sub(elbow), upperQ, true));
    if (weight > 0) {
      quat.slerp(root.quaternion, q0, upperQ, weight);
      quat.slerp(joint.quaternion, q1, lowerQ, weight);
      root.useQuaternion = joint.useQuaternion = true;
    }
    return Math.abs(length - distance) <= 1e-6 * (a + b);
  }
}
