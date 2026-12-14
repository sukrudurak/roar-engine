import { AnimationPlayer, Clip, checkWeight, uniqueClip, type Track } from '../engine3d/animation';
import { DEG, Vec3, mat4, quat, type Quat } from '../engine3d/math';
import { Node3D, SkinnedMesh } from '../engine3d/scene';
import type { Actor3D, Vec3Like } from './Actor3D';

export interface RetargetOptions {
  /** New clip name. Defaults to the source name. */
  name?: string;
  /** Source bone names to target names. Use null to skip a bone. */
  bones?: Readonly<Record<string, string | null>>;
  /** Also transfer local translation deltas for this source joint, typically the hips. */
  translation?: { bone: string; scale?: number };
}

// Left multiplication is linear, so the same transform applies to cubic tangents.
function product(a: Quat, b: Quat) {
  const [x, y, z, w] = a;
  const [i, j, k, r] = b;
  return new Float32Array([
    w * i + x * r + y * k - z * j,
    w * j + y * r + z * i - x * k,
    w * k + z * r + x * j - y * i,
    w * r - x * i - y * j - z * k,
  ]);
}

function transferRotation(track: Track, from: Quat, to: Quat) {
  const inverse = new Float32Array([-from[0], -from[1], -from[2], from[3]]);
  const change = quat.normalize(quat.create(), product(to, inverse));
  const values = track.values.slice();
  for (let i = 0; i < values.length; i += 4) values.set(product(change, values.subarray(i, i + 4)), i);
  return values;
}

function transferTranslation(track: Track, from: Vec3, to: Vec3, scale: number) {
  const values = track.values.slice();
  const offset = [to.x - from.x * scale, to.y - from.y * scale, to.z - from.z * scale];
  for (let i = 0; i < values.length; i++) {
    const tangent = track.interpolation === 'CUBICSPLINE' && Math.floor(i / 3) % 3 !== 1;
    values[i] = values[i] * scale + (tangent ? 0 : offset[i % 3]);
  }
  return values;
}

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
  const swing = quat.fromAxisAngle(
    quat.create(),
    sin < 1e-10 ? perpendicular(from) : axis.normalize(),
    Math.atan2(sin, cos),
  );
  return quat.normalize(quat.create(), product(swing, q));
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
  private readonly initial = new Map<
    Node3D,
    { rotation: Quat; useQuaternion: boolean; position: Vec3; euler: Vec3 }
  >();

  constructor(private readonly actor: Actor3D) {
    actor.obj.traverse((mesh) => {
      if (!(mesh instanceof SkinnedMesh) || !mesh.skeleton) return;
      for (const bone of mesh.skeleton.bones) {
        if (!bone.name || this.initial.has(bone)) continue;
        this.initial.set(bone, {
          position: bone.position.clone(),
          euler: new Vec3().copy(bone.rotation),
          rotation: bone.currentQuat().slice(),
          useQuaternion: bone.useQuaternion,
        });
        this.joints.set(bone.name, this.joints.has(bone.name) ? null : bone);
      }
    });
  }

  /**
   * Copy a clip between rigs with compatible local joint axes. Construct both rigs
   * in their rest poses. Returns the new clip name for actor.play().
   */
  retargetFrom(source: CharacterRig, clip: string, options: RetargetOptions = {}): string {
    const original = uniqueClip(source.actor.clips, clip);
    const name = options.name ?? clip;
    if (!name.trim() || this.actor.clips.some((c) => c.name === name))
      throw RangeError('Empty or duplicate animation name: ' + name);
    const mapping = options.bones ?? {};
    for (const [key, value] of Object.entries(mapping)) {
      source.joint(key);
      if (value !== null) this.joint(value);
    }
    const scale = options.translation?.scale ?? 1;
    if (!Number.isFinite(scale) || scale < 0) throw RangeError('Invalid translation scale');
    const translated = options.translation && source.joint(options.translation.bone);
    const tracks: Track[] = [];
    const owners = new Map<Node3D, Node3D>();
    for (const track of original.tracks) {
      const bone = track.node;
      const from = source.initial.get(bone);
      if (!from || (track.path !== 'rotation' && !(track.path === 'translation' && bone === translated)))
        continue;
      source.joint(bone.name);
      const key = Object.prototype.hasOwnProperty.call(mapping, bone.name) ? mapping[bone.name] : bone.name;
      if (key === null || !this.joints.has(key)) continue;
      const node = this.joint(key);
      if (!node.matrixAuto) throw RangeError('Fixed target joint: ' + key);
      if (owners.has(node) && owners.get(node) !== bone) throw RangeError('Multiple bones mapped to ' + key);
      owners.set(node, bone);
      const to = this.initial.get(node)!;
      const values =
        track.path === 'rotation'
          ? transferRotation(track, from.rotation, to.rotation)
          : transferTranslation(track, from.position, to.position, scale);
      if (!values.every(Number.isFinite)) throw RangeError('Invalid animation values');
      tracks.push({ ...track, node, times: track.times.slice(), values });
    }
    if (!tracks.length) throw RangeError('No matching animation tracks');
    if (translated && !tracks.some((t) => t.path === 'translation'))
      throw RangeError('Missing mapped translation track');
    const result = new Clip(name, tracks, original.duration);
    this.actor.clips = [...this.actor.clips, result];
    this.actor.animations = [...this.actor.animations, name];
    this.actor.player ??= new AnimationPlayer();
    return name;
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

  /** Apply a world rotation delta about a moving joint, even under a scaled model root. */
  placeJoint(name: string, point: Vec3Like, delta: Quat) {
    const node = this.joint(name);
    if (delta.length !== 4 || !delta.every(Number.isFinite) || Math.abs(Math.hypot(...delta) - 1) > 0.001)
      throw RangeError('Expected a unit rotation');
    const inv = mat4.create(), parent = quat.create();
    if (node.parent) {
      refresh(node.parent);
      if (!mat4.invert(inv, node.parent.worldMatrix)) throw RangeError('Singular rig transform');
      mat4.decompose(node.parent.worldMatrix, new Vec3(), parent, new Vec3());
    }
    const inverse = new Float32Array([-parent[0], -parent[1], -parent[2], parent[3]]);
    const localDelta = product(inverse, product(delta, parent));
    node.position.copy(vector(point).applyMat4(inv));
    quat.normalize(node.quaternion, product(localDelta, node.currentQuat()));
    node.useQuaternion = true;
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
    checkWeight(weight);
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
