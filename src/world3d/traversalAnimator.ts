import type { InteractionPose } from './interactions';
import { uniqueJoint, checkWeight } from '../engine3d/animation';
import { DEG, Vec3, quat, type Quat } from '../engine3d/math';
import type { Node3D } from '../engine3d/scene';
import type { Actor3D, Vec3Like } from './Actor3D';
import { CharacterRig } from './CharacterRig';
import type { CharacterState, PhysicsCharacter, RagdollSkeleton, Ragdoll } from './physics3d';
import { rotate, type JointChain } from './procedural';

export interface TraversalRig {
  hips: string;
  spine: string;
  /** Left then right. */
  arms: readonly [JointChain, JointChain];
  legs: readonly [JointChain, JointChain];
  /** Standing height in metres. */
  height?: number;
  /** Crossfade duration in seconds. */
  blend?: number;
  /** Cycles per second in water. */
  strokeRate?: number;
  weight?: number;
}
export interface LadderRungs {
  /** Centre of the lowest rung in world space. */
  first: Vec3Like;
  spacing: number;
  count: number;
}
type Pose = Map<Node3D, { q: Quat; use: boolean; p: Vec3 }>;
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const smooth = (v: number) => v * v * (3 - 2 * v);
type Motion = Pick<PhysicsCharacter, 'state' | 'grip' | 'rollPhase'> & {
  balance?: number;
  ragdoll?: Ragdoll;
};

/** Layer traversal over sampled animation without moving the actor or capsule. */
export class TraversalAnimator {
  readonly rig: CharacterRig;
  private readonly bones = new Map<string, Node3D>();
  private readonly config: Required<TraversalRig>;
  private base: Pose = new Map();
  private applied = false;
  private previous: Pose = new Map();
  private start: Pose = new Map();
  private state?: CharacterState;
  private elapsed = 0;
  private swim = 0;
  private compression = 0;
  private lean = 0;
  private lastYaw?: number;
  constructor(
    private readonly actor: Actor3D,
    config: TraversalRig,
  ) {
    const { height = 1.72, blend = 0.14, strokeRate = 0.95, weight = 1 } = config;
    checkWeight(weight);
    if (![height, blend, strokeRate].every(Number.isFinite) || height <= 0 || blend < 0 || strokeRate <= 0)
      throw RangeError('Invalid traversal pose settings');
    this.config = { ...structuredClone(config), height, blend, strokeRate, weight };
    this.rig = new CharacterRig(actor);
    const { hips, spine, arms, legs } = this.config;
    if (arms.length !== 2 || legs.length !== 2) throw RangeError('Expected two arms and two legs');
    for (const name of [hips, spine, ...arms.flat(), ...legs.flat()]) {
      const node = uniqueJoint(actor.obj, name);
      if (this.bones.has(name) || !node.matrixAuto) throw RangeError('Expected distinct animated joints');
      this.bones.set(name, node);
    }
    for (const chain of [...arms, ...legs]) {
      if (
        chain.length !== 3 ||
        this.node(chain[2]).parent !== this.node(chain[1]) ||
        this.node(chain[1]).parent !== this.node(chain[0])
      )
        throw RangeError('Expected a direct bone chain');
    }
  }
  /** World-space joint positions for world.knockDown(). Sample while the pose is visible. */
  snapshot(): RagdollSkeleton {
    const { hips, arms, legs } = this.config;
    return {
      hips: this.rig.position(hips),
      limbs: [...arms, ...legs].map((chain) => chain.map((name) => this.rig.position(name))),
    };
  }
  private node(name: string) {
    return this.bones.get(name)!;
  }
  private capture(pose: Pose) {
    for (const n of this.bones.values()) {
      const b = pose.get(n);
      if (b) {
        b.q.set(n.currentQuat());
        b.use = n.useQuaternion;
        b.p.copy(n.position);
      } else pose.set(n, { q: n.currentQuat().slice(), use: n.useQuaternion, p: n.position.clone() });
    }
  }
  /** Call before the clip player samples the next frame. */
  restore() {
    if (!this.applied) return;
    for (const [n, b] of this.base) {
      n.position.copy(b.p);
      n.quaternion.set(b.q);
      n.useQuaternion = b.use;
    }
    this.applied = false;
  }
  /** Call after a teleport or before removing the layer. */
  reset() {
    this.restore();
    this.previous.clear();
    this.start.clear();
    this.state = this.lastYaw = undefined;
    this.elapsed = this.swim = this.compression = this.lean = 0;
  }
  /** Supply the speed from the controller's onLand callback. */
  land(speed: number) {
    if (!Number.isFinite(speed) || speed < 0) throw RangeError('Invalid landing speed');
    this.compression = Math.max(this.compression, clamp((speed - 1) / 6));
  }
  private blendFrom(pose: Pose, t: number) {
    if (t >= 1) return;
    for (const [n, b] of pose) {
      quat.slerp(n.quaternion, b.q, n.currentQuat(), t);
      n.useQuaternion = true;
      n.position.lerp(b.p, 1 - t);
    }
  }
  /** Apply after clip sampling. Rung positions are optional for characters away from ladders. */
  update(dt: number, motion: Motion, ladder?: LadderRungs, interaction?: InteractionPose) {
    const { state, grip, rollPhase } = motion;
    if (!Number.isFinite(dt) || dt < 0 || dt > 1) throw RangeError('Invalid pose time');
    checkWeight(rollPhase);
    checkWeight(motion.balance ?? 1);
    if (interaction) checkWeight(interaction.weight);
    if (
      ladder &&
      (!Number.isInteger(ladder.count) ||
        ladder.count < 1 ||
        !Number.isFinite(ladder.spacing) ||
        ladder.spacing <= 0)
    )
      throw RangeError('Invalid ladder spacing or count');
    for (const p of [grip, ladder?.first, interaction?.left, interaction?.right])
      if (p && ![p.x, p.y, p.z].every(Number.isFinite)) throw RangeError('Invalid contact');
    this.restore();
    const { height: h, blend, strokeRate, weight, hips, spine, arms, legs } = this.config;
    if (!weight) return;
    this.capture(this.base);
    this.applied = true;
    if (motion.ragdoll) {
      try {
        const pose = motion.ragdoll.pose;
        this.rig.placeJoint(hips, pose.hips, pose.rotation);
        for (const [i, chain] of [...arms, ...legs].entries()) {
          const [, middle, tip] = pose.limbs[i];
          this.rig.reach(...chain, tip, { pole: middle });
        }
        this.blendFrom(this.base, pose.weight * weight);
        this.previous.clear();
        this.start.clear();
        this.state = undefined;
        return;
      } catch (error) {
        this.reset();
        throw error;
      }
    }
    if (state !== this.state) {
      [this.start, this.previous] = [this.previous, this.start];
      this.elapsed = 0;
      this.state = state;
    }
    this.elapsed += dt;
    const yaw = this.actor.ry * DEG;
    const turn = yaw - (this.lastYaw ?? yaw);
    this.lastYaw = yaw;
    const bank = dt > 0 ? clamp(Math.atan2(Math.sin(turn), Math.cos(turn)) / dt, -3, 3) : 0;
    this.lean += (bank - this.lean) * -Math.expm1(-10 * dt);
    const body = this.node(hips);
    const pos = this.actor;
    const forward = new Vec3(Math.sin(yaw), 0, Math.cos(yaw));
    const right = new Vec3(forward.z, 0, -forward.x);
    const point = (side: number, y: number, z: number) =>
      new Vec3(
        pos.x + (right.x * side + forward.x * z) * h,
        pos.y + y * h,
        pos.z + (right.z * side + forward.z * z) * h,
      );
    const reach = (chain: JointChain, target: Vec3Like, pole: Vec3Like, w = 1) =>
      this.rig.reach(...chain, target, { pole, weight: w });
    const wet = state === 'swim' || state === 'dive';
    const ledge = state === 'vault' || state === 'climb';
    const low = state === 'crouch' || state === 'slide' || state === 'roll';
    const running = state === 'sprint' || state === 'walk';
    try {
      // Read foot transforms before shifting the pelvis only for poses that plant the feet.
      const planted = state === 'crouch' || this.compression > 0.001;
      const feet = planted ? legs.map((chain) => this.rig.position(chain[2])) : undefined;
      const tuck = Math.sin(Math.PI * rollPhase);
      const drop =
        state === 'roll'
          ? 0.18 - 0.16 * tuck
          : low
            ? 0.245
            : state === 'swim'
              ? -0.155
              : ledge
                ? 0.09
                : this.compression * 0.095;
      // Convert metres to the joint parent's local units, including imported centimetre rigs.
      if (!feet && (drop || interaction?.kind === 'seat')) this.rig.position(hips);
      const m = body.parent?.worldMatrix;
      const unit = m ? Math.hypot(m[4], m[5], m[6]) : 1;
      if ((drop || interaction?.kind === 'seat') && unit < 1e-7) throw RangeError('Invalid pelvis transform');
      if (drop) body.position.y -= (drop * h) / unit;
      if (wet) {
        this.swim = (this.swim + dt * strokeRate) % 1;
        rotate(body, (state === 'dive' ? 104 : 72) * DEG, 0, 0);
      }
      if (state === 'roll') rotate(body, rollPhase * Math.PI * 2, 0, 0);
      const bend =
        state === 'swim'
          ? -19
          : state === 'roll'
            ? 55
            : low
              ? state === 'slide'
                ? -12
                : 38
              : ledge
                ? 26
                : running
                  ? state === 'sprint'
                    ? 16
                    : 7
                  : 0;
      rotate(this.node(spine), (bend + 14 * this.compression) * DEG, 0, running ? -this.lean * 0.07 : 0);
      if (wet || ledge || low || feet || (state === 'ladder' && ladder)) {
        for (const i of [0, 1] as const) {
          const side = i === 0 ? 1 : -1;
          const arm = arms[i],
            leg = legs[i];
          const pole = point(side * 0.38, 0.55, -0.22);
          const knee = point(side * 0.1, 0.36, 0.48);
          if (wet) {
            const t = 2 * Math.PI * this.swim + i * Math.PI;
            reach(
              arm,
              point(
                side * (0.17 + 0.07 * Math.sin(t)),
                (state === 'swim' ? 0.72 : 0.49) + 0.22 * Math.sin(t),
                0.28 + 0.32 * Math.cos(t),
              ),
              pole,
            );
            reach(
              leg,
              point(side * 0.065, (state === 'swim' ? 0.5 : 0.61) + 0.09 * side * Math.sin(4 * t), -0.45),
              point(side * 0.1, 0, -0.3),
            );
          } else if (state === 'ladder' && ladder) {
            const { first, spacing, count } = ladder;
            // A planted limb keeps the same rung for half a stride. The other swings to the next one.
            const rung = (lift: number, offset: number, width: number) => {
              const cycle = ((pos.y - first.y + h * lift) / spacing - offset) / 2;
              const base = Math.floor(cycle),
                t = clamp((cycle - base - 0.5) * 2);
              const index = clamp(2 * (base + smooth(t)) + offset, 0, count - 1);
              const p = new Vec3().copy(first).add(right.clone().scale(side * width * h));
              p.y += index * spacing;
              return p.sub(forward.clone().scale(0.08 * h * Math.sin(Math.PI * t)));
            };
            reach(arm, rung(1.06, i, 0.14), pole);
            reach(leg, rung(0.32, 1 - i, 0.08), knee);
          } else if (ledge) {
            if (grip) {
              const hand = new Vec3().copy(grip).add(right.clone().scale(side * h * 0.14));
              const distance = new Vec3().copy(this.rig.position(arm[0])).distanceTo(hand);
              reach(arm, hand, pole, clamp((0.55 - distance / h) * 6));
            }
            reach(leg, point(side * 0.08, i ? 0.08 : 0.26, i ? -0.06 : 0.13), knee);
          } else if (state === 'roll') {
            rotate(this.node(leg[0]), -1.8, 0, 0);
            rotate(this.node(leg[1]), 2.35, 0, 0);
            rotate(this.node(arm[0]), -1, 0, side * 0.4);
          } else if (state === 'slide') {
            reach(leg, point(side * 0.08, 0.07, i ? 0.14 : 0.39), knee);
          } else if (feet) {
            reach(leg, feet[i], knee);
          }
        }
      }
      const stumble = 1 - (motion.balance ?? 1);
      if (stumble && !wet && !ledge && !low && state !== 'ladder') {
        rotate(this.node(spine), 0.4 * stumble, 0, 0.12 * stumble);
        for (const i of [0, 1] as const) {
          const side = i === 0 ? 1 : -1;
          reach(arms[i], point(side * 0.38, 0.7, 0.17), point(side * 0.3, 0.45, 0), stumble);
        }
      }
      if (interaction && !wet && !ledge && !low && state !== 'ladder') {
        const w = interaction.weight;
        if (interaction.kind === 'seat') {
          body.position.y -= (0.265 * h * w) / unit;
          rotate(this.node(spine), 0.12 * w, 0, 0);
          for (const i of [0, 1] as const) {
            const side = i === 0 ? 1 : -1;
            reach(legs[i], point(side * 0.085, 0.055, 0.24), point(side * 0.1, 0.32, 0.55), w);
            reach(arms[i], point(side * 0.1, 0.35, 0.18), point(side * 0.35, 0.36, -0.12), w);
          }
        } else {
          if (interaction.kind === 'push') rotate(this.node(spine), 0.15 * w, 0, 0);
          if (interaction.left) reach(arms[0], interaction.left, point(0.36, 0.5, -0.15), w);
          if (interaction.right) reach(arms[1], interaction.right, point(-0.36, 0.5, -0.15), w);
        }
      }
      this.blendFrom(this.start, blend ? smooth(clamp(this.elapsed / blend)) : 1);
      this.capture(this.previous);
      this.blendFrom(this.base, weight);
      this.compression *= Math.exp(-12 * dt);
    } catch (error) {
      this.reset();
      throw error;
    }
  }
}
