import R from '@dimforge/rapier3d-compat';
import { Vec3, quat, type Quat } from '../engine3d/math';
import type { Actor3D, Vec3Like } from './Actor3D';

/** World positions, ordered left arm, right arm, left leg and right leg. */
export interface RagdollSkeleton {
  hips: Vec3Like;
  limbs: readonly (readonly Vec3Like[])[];
}
export interface RagdollPose extends RagdollSkeleton {
  rotation: Quat;
  weight: number;
}
export interface Ragdoll {
  readonly state: 'fallen' | 'recovering' | 'finished';
  readonly pose: RagdollPose;
  /** Apply a velocity change to the torso or to the end segment of a limb (0 to 3). */
  nudge(delta: Vec3Like, limb?: number): boolean;
  /** Start recovery after a quiet interval. Zero disables it. */
  autoRecover(quietSeconds: number, duration?: number): void;
  /** Try to stand on the ground below the hips. Returns false if there is no room. */
  recover(seconds?: number): boolean;
  /** Release all simulated bodies immediately before resetting the character. */
  cancel(): void;
}
const identity = { x: 0, y: 0, z: 0, w: 1 };
const difference = (a: Vec3Like, b: Vec3Like) => new Vec3(a.x - b.x, a.y - b.y, a.z - b.z);
const point = (b: R.RigidBody, local: Vec3) => {
  const q = b.rotation(),
    axis = new Vec3(q.x, q.y, q.z);
  const t = axis.clone().cross(local).scale(2);
  return local.clone().add(axis.cross(t)).add(t.scale(q.w)).add(new Vec3().copy(b.translation()));
};

/** @internal Rigid torso with a head collider and four two-segment chains. */
export function makeRagdoll(
  world: R.World,
  actor: Actor3D,
  capsule: R.Collider,
  height: number,
  skeleton: RagdollSkeleton,
  velocity: Vec3Like,
  finish: () => void,
) {
  const { hips, limbs } = skeleton;
  if (
    limbs.length !== 4 ||
    limbs.some((chain) => chain.length !== 3) ||
    ![hips, ...limbs.flat(), velocity].every((p) => p && [p.x, p.y, p.z].every(Number.isFinite)) ||
    Math.hypot(velocity.x, velocity.y, velocity.z) > 30 ||
    difference(hips, actor).length() > height * 1.5
  )
    throw RangeError('Invalid ragdoll pose or velocity');
  for (const chain of limbs) {
    if (
      difference(chain[0], hips).length() > height ||
      [1, 2].some((i) => {
        const length = difference(chain[i], chain[i - 1]).length();
        return length < 0.001 || length > height;
      })
    )
      throw RangeError('Invalid ragdoll chain');
  }
  const bodies: R.RigidBody[] = [];
  const own = new Set<number>();
  const makeBody = (p: Vec3Like) => {
    const b = world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(p.x, p.y, p.z)
        .setLinvel(velocity.x, velocity.y, velocity.z)
        .setLinearDamping(0.65)
        .setAngularDamping(2.2)
        .setAdditionalSolverIterations(4)
        .setCcdEnabled(true),
    );
    bodies.push(b);
    return b;
  };
  const shape = (b: R.RigidBody, desc: R.ColliderDesc, mass: number) => {
    // Bodies within the same simplified puppet may overlap near shoulders and hips.
    const c = world.createCollider(desc.setCollisionGroups(0x00020001).setMass(mass).setFriction(0.85), b);
    own.add(c.handle);
  };
  const cleanup = () => {
    for (const b of bodies.splice(0)) world.removeRigidBody(b);
  };
  const segments: { upper: R.RigidBody; lower: R.RigidBody; tip: Vec3 }[] = [];
  let torso: R.RigidBody;
  try {
    torso = makeBody(hips);
    const shoulders = difference(limbs[0][0], hips).add(difference(limbs[1][0], hips)).scale(0.5);
    const length = Math.max(0.17 * height, shoulders.length());
    shape(torso, R.ColliderDesc.capsule(length * 0.36, height * 0.085).setTranslation(0, length / 2, 0), 32);
    shape(torso, R.ColliderDesc.ball(height * 0.066).setTranslation(0, length + height * 0.105, 0), 5);
    torso.setAngvel({ x: velocity.z * 0.9, y: 0, z: -velocity.x * 0.9 }, true);
    const segment = (a: Vec3Like, b: Vec3Like, parent: R.RigidBody, anchor: Vec3, leg: boolean) => {
      const body = makeBody(a),
        delta = difference(b, a),
        len = delta.length();
      const r = Math.min(height * (leg ? 0.039 : 0.029), len * 0.44);
      const axis = new Vec3(delta.z, 0, -delta.x);
      const angle = Math.atan2(axis.length(), delta.y);
      if (axis.length() < 1e-9) axis.set(1, 0, 0);
      const q = quat.fromAxisAngle(quat.create(), axis.normalize(), angle);
      shape(
        body,
        R.ColliderDesc.capsule(len / 2 - r, r)
          .setTranslation(delta.x / 2, delta.y / 2, delta.z / 2)
          .setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }),
        leg ? 5.5 : 2.4,
      );
      world.createImpulseJoint(R.JointData.spherical(anchor, new Vec3()), parent, body, true);
      return body;
    };
    for (const [i, [a, b, c]] of limbs.entries()) {
      const upper = segment(a, b, torso, difference(a, hips), i >= 2);
      const lower = segment(b, c, upper, difference(b, a), i >= 2);
      segments.push({ upper, lower, tip: difference(c, b) });
    }
  } catch (e) {
    cleanup();
    throw e;
  }
  let state: Ragdoll['state'] = 'fallen',
    elapsed = 0,
    duration = 0;
  const read = (): RagdollPose => {
    const q = torso.rotation();
    return {
      hips: new Vec3().copy(torso.translation()),
      rotation: new Float32Array([q.x, q.y, q.z, q.w]),
      weight: 1,
      limbs: segments.map(({ upper, lower, tip }) => [
        upper.translation(),
        lower.translation(),
        point(lower, tip),
      ]),
    };
  };
  let pose = read();
  const external = (c: R.Collider) => !own.has(c.handle) && c.handle !== capsule.handle;
  function stop() {
    if (state === 'finished') return;
    cleanup();
    pose.weight = 0;
    state = 'finished';
    finish();
  }
  let quiet = 0, delay = 0, standTime = .65;
  const handle: Ragdoll = {
    nudge(delta,limb) {
      if (state !== 'fallen') return false;
      const speed = Math.hypot(delta.x,delta.y,delta.z);
      if (!Number.isFinite(speed) || speed > 30 ||
          (limb !== undefined && (!Number.isInteger(limb) || limb < 0 || limb > 3)))
        throw RangeError('Invalid ragdoll adjustment');
      const part = limb === undefined ? torso : segments[limb].lower;
      part.applyImpulse(new Vec3().copy(delta).scale(part.mass()),true);
      quiet = 0;
      return true;
    },
    autoRecover(seconds, duration = .65) {
      if (!Number.isFinite(seconds+duration) || seconds < 0 || duration <= 0)
        throw RangeError('Invalid automatic recovery time');
      delay = seconds;
      standTime = duration;
      quiet = 0;
    },
    get state() {
      return state;
    },
    get pose() {
      return pose;
    },
    cancel: stop,
    recover(seconds = 0.65) {
      if (!Number.isFinite(seconds) || seconds <= 0) throw RangeError('Invalid stand duration');
      if (state !== 'fallen' || Math.abs(torso.linvel().y) > 1.5) return false;
      const { x, y, z } = pose.hips,
        flags = R.QueryFilterFlags.EXCLUDE_SENSORS;
      const hit = world.castRayAndGetNormal(
        new R.Ray({ x, y: y + 0.1, z }, { x: 0, y: -1, z: 0 }),
        height,
        true,
        flags,
        undefined,
        capsule,
        undefined,
        external,
      );
      if (!hit || hit.normal.y < 0.7) return false;
      const floor = y + 0.1 - hit.timeOfImpact + 0.015;
      if (
        world.intersectionWithShape(
          { x, y: floor + height / 2, z },
          identity,
          capsule.shape,
          flags,
          undefined,
          capsule,
          undefined,
          external,
        )
      )
        return false;
      actor.moveTo(x, floor, z);
      cleanup();
      state = 'recovering';
      duration = seconds;
      return true;
    },
  };
  return {
    handle,
    tick(dt: number) {
      if (state === 'fallen') {
        pose = read();
        actor.moveTo(pose.hips.x, actor.y, pose.hips.z);
        if (delay) {
          const v = torso.linvel(), w = torso.angvel();
          quiet = Math.hypot(v.x,v.y,v.z)<.25 && Math.hypot(w.x,w.y,w.z)<.6 ? quiet+dt : 0;
          if (quiet >= delay) { quiet = 0; handle.recover(standTime); }
        }
      } else if (state === 'recovering') {
        elapsed += dt;
        const t = Math.min(1, elapsed / duration);
        pose.weight = 1 - t * t * (3 - 2 * t);
        if (t >= 1) stop();
      }
    },
  };
}
