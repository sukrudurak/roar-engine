import type { Actor3D, Vec3Like } from './Actor3D';
import { CharacterRig } from './CharacterRig';
import { uniqueJoint, checkWeight } from '../engine3d/animation';
import { DEG, Euler, Vec3, mat4, quat, type Quat } from '../engine3d/math';
import type { Node3D } from '../engine3d/scene';

export type JointChain = readonly [string, string, string];
export type GroundProbe = (x: number, z: number) => number | null;
export interface ProceduralRig {
  hips?: string;
  spine?: string;
  head?: string;
  eyes?: readonly string[];
  lids?: readonly string[];
  jaw?: string;
  fingers?: readonly string[];
  /** Legs whose knees bend away from positive Z, such as front legs of a quadruped. */
  reverseKnees?: readonly number[];
  legs?: readonly JointChain[];
  arms?: readonly JointChain[];
  /** Height of the ankle above the sole in world units. */
  ankle?: number;
  /** Local XYZ limits in degrees, applied last. */
  limits?: Readonly<Record<string, { min: Vec3Like; max: Vec3Like }>>;
  /** Damped secondary rotation about local X. */
  springs?: readonly { bone: string; frequency: number; amplitude: number }[];
}
export interface ProceduralFrame {
  /** Forward speed in world units per second. */
  speed?: number;
  travelDirection?: { x: number; z: number };
  footLock?: boolean;
  platformDelta?: Vec3Like;
  strideScale?: number;
  airborne?: boolean;
  landing?: number;
  weight?: number;
  ground?: GroundProbe;
  lookAt?: Vec3Like;
  hands?: readonly (Vec3Like | null)[];
  /** Breathing cycles per minute. Zero disables breathing. */
  breaths?: number;
  blink?: number;
  jawOpen?: number;
  grip?: number;
  /** Optional secondary motion input in degrees. */
  impulse?: number;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
function finite(...numbers: number[]) {
  if (!numbers.every(Number.isFinite)) throw RangeError('Expected finite procedural motion inputs');
}
function point(p: Vec3Like) {
  finite(p.x, p.y, p.z);
  return new Vec3().copy(p);
}
function heightAt(probe: GroundProbe, x: number, z: number) {
  const h = probe(x, z);
  if (h !== null) finite(h);
  return h;
}
/** @internal */
export function rotate(node: Node3D, x: number, y: number, z: number) {
  const [a, b, c, d] = node.currentQuat();
  const [i, j, k, r] = quat.fromEuler(quat.create(), x, y, z);
  node.quaternion.set([
    d * i + a * r + b * k - c * j,
    d * j + b * r + c * i - a * k,
    d * k + c * r + a * j - b * i,
    d * r - a * i - b * j - c * k,
  ]);
  node.useQuaternion = true;
}

/** Apply a procedural pose after sampling a clip. Restore before sampling the next frame. */
export class ProceduralAnimator {
  private readonly rig: CharacterRig;
  private readonly nodes = new Map<string, Node3D>();
  private readonly base = new Map<Node3D, { q: Quat; use: boolean; position: Vec3 }>();
  private active = false;
  private phase = 0;
  private locks = new Map<number, Vec3>();
  /** Forget planted feet after teleporting or switching platforms. */
  releaseFeet() {
    this.locks.clear();
  }
  /** Reset the gait clock and secondary motion after a teleport or actor reuse. */
  reset() {
    this.restore();
    this.releaseFeet();
    this.phase = this.breath = 0;
    for (const s of this.springs) s.angle = s.velocity = 0;
  }
  private breath = 0;
  private readonly springs: {
    bone: string;
    frequency: number;
    amplitude: number;
    angle: number;
    velocity: number;
  }[];
  private readonly config: ProceduralRig;
  constructor(
    private readonly actor: Actor3D,
    config: ProceduralRig,
  ) {
    this.config = structuredClone(config);
    this.rig = new CharacterRig(actor);
    const bones = new Set(this.rig.bones);
    const add = (name: string) => {
      if (!bones.has(name)) throw RangeError('Unknown procedural bone: ' + name);
      this.nodes.set(name, uniqueJoint(actor.obj, name));
    };
    for (const name of [config.hips, config.spine, config.head, config.jaw, ...(config.lids ?? []), ...(config.fingers ?? []), ...(config.eyes ?? [])])
      if (name !== undefined) add(name);
    for (const chain of [...(config.legs ?? []), ...(config.arms ?? [])]) {
      chain.forEach(add);
      if (
        chain.length !== 3 ||
        this.node(chain[2]).parent !== this.node(chain[1]) ||
        this.node(chain[1]).parent !== this.node(chain[0])
      )
        throw RangeError('Expected a direct bone chain');
    }
    finite(config.ankle ?? 0);
    if ((config.ankle ?? 0) < 0) throw RangeError('Invalid ankle height');
    for (const [key, { min, max }] of Object.entries(config.limits ?? {})) {
      add(key);
      point(min);
      point(max);
      if (min.x > max.x || min.y > max.y || min.z > max.z) throw RangeError('Inverted joint limits');
    }
    this.springs = (config.springs ?? []).map((s) => {
      add(s.bone);
      finite(s.frequency, s.amplitude);
      if (s.frequency <= 0 || s.frequency > 120) throw RangeError('Invalid spring frequency');
      return { ...s, angle: 0, velocity: 0 };
    });
  }
  private node(key: string) {
    return this.nodes.get(key)!;
  }
  /** Remove this frame's offsets before the clip player writes its next pose. */
  restore() {
    if (!this.active) return;
    for (const [node, state] of this.base) {
      node.position.copy(state.position);
      node.quaternion.set(state.q);
      node.useQuaternion = state.use;
    }
    this.active = false;
  }
  /** Move a ground-level, non-physics actor. Missing terrain or an excessive step cancels the move. */
  move(dx: number, dz: number, probe: GroundProbe, maxStep = 0.3) {
    finite(dx, dz, maxStep);
    if (maxStep < 0 || this.actor.physicsDriven || this.actor.body || this.actor.gravity)
      throw RangeError('Expected a kinematic actor and non-negative step height');
    const x = this.actor.x + dx,
      z = this.actor.z + dz;
    const height = heightAt(probe, x, z);
    if (height === null || Math.abs(height - this.actor.y) > maxStep) return false;
    this.actor.moveTo(x, height, z);
    return true;
  }
  private gaze(name: string, target: Vec3Like, limit: number) {
    const n = this.node(name);
    this.rig.position(name);
    const inverse = mat4.create();
    if (!mat4.invert(inverse, n.worldMatrix)) throw RangeError('Invalid gaze transform');
    const local = point(target).applyMat4(inverse);
    if (local.length() < 1e-7) return;
    const yaw = clamp(Math.atan2(local.x, local.z), -limit, limit);
    const pitch = clamp(-Math.atan2(local.y, Math.hypot(local.x, local.z)), -limit, limit);
    rotate(n, pitch, yaw, 0);
  }
  /** Run once per animated frame. Returns which feet found a surface and reached their goal. */
  update(dt: number, frame: ProceduralFrame = {}) {
    const { speed = 0, weight = 1, breaths = 14, impulse = 0, ground, lookAt, hands = [] } = frame;
    finite(dt, speed, breaths, impulse);
    checkWeight(weight);
    const {blink=0, jawOpen=0, grip=0} = frame;
    checkWeight(blink);
    checkWeight(jawOpen);
    checkWeight(grip);
    if (dt < 0 || dt > 1 || breaths < 0 || breaths > 240 || Math.abs(speed) > 100)
      throw RangeError('Invalid motion time, speed or breathing rate');
    if (lookAt) point(lookAt);
    hands.forEach((t) => {
      if (t) point(t);
    });
    const { platformDelta, travelDirection, strideScale = 1, landing = 0 } = frame;
    if (platformDelta) point(platformDelta);
    if (travelDirection) finite(travelDirection.x, travelDirection.z);
    finite(strideScale, landing);
    if (strideScale < 0.25 || strideScale > 3 || landing < 0 || landing > 1)
      throw RangeError('Invalid stride or landing');
    this.restore();
    const locks = new Map<number, Vec3>();
    if (!frame.footLock || frame.airborne || !weight) this.releaseFeet();
    const { hips, spine, head, eyes = [], legs = [], arms = [], ankle = 0, limits = {} } = this.config;
    if (!weight) return legs.map(() => false);
    for (const n of this.nodes.values()) {
      const saved = this.base.get(n);
      if (saved) {
        saved.use = n.useQuaternion;
        saved.q.set(n.currentQuat());
        saved.position.copy(n.position);
      } else this.base.set(n, { use: n.useQuaternion, q: n.currentQuat().slice(), position: n.position.clone() });
    }
    this.active = true;
    const oldPhase = this.phase,
      oldBreath = this.breath;
    try {
      const pace = Math.min(1, Math.abs(speed) / 0.8),
        run = clamp((Math.abs(speed) - 1.3) / 1.5, 0, 1);
      const cadence = (1.15 + 0.95 * run) / strideScale;
      this.phase = (this.phase + dt * cadence * pace) % 1;
      this.breath = (this.breath + (dt * breaths) / 60) % 1;
      const cycle = this.phase * 2 * Math.PI;
      const first = this.nodes.keys().next().value;
      if (first) this.rig.position(first);
      const forward = new Vec3(0, 0, 1).applyMat4Dir(this.actor.obj.worldMatrix);
      forward.y = 0;
      forward.normalize();
      const travel = travelDirection
        ? new Vec3(travelDirection.x, 0, travelDirection.z).normalize()
        : forward;
      if (hips && legs.length)
        this.node(hips).position.y -=
          landing * 0.09 + pace * (0.06 + 0.04 * run + 0.025 * Math.cos(2 * cycle));
      if (spine)
        rotate(
          this.node(spine),
          clamp(speed * 0.075, -0.25, 0.25) + (breaths ? 0.025 * Math.sin(2 * Math.PI * this.breath) : 0),
          0,
          0.035 * pace * Math.sin(cycle),
        );
      const contacts = legs.map(([a, b, c], i) => {
        if (frame.airborne) {
          rotate(this.node(a), i % 2 ? 0.18 : -0.25, 0, 0);
          rotate(this.node(b), -0.45, 0, 0);
          return false;
        }
        const root = point(this.rig.position(a)),
          foot = point(this.rig.position(c));
        const phase = (this.phase + i * 0.5) % 1;
        const stance = 0.5 - 0.15 * run;
        const swing = clamp((phase - stance) / (1 - stance), 0, 1);
        const stride = clamp((speed * stance) / (cadence * Math.max(0.35, pace)), -0.5, 0.5);
        const along = phase < stance ? 0.5 - phase / stance : -0.5 + swing * swing * (3 - 2 * swing);
        const target = foot.clone().lerp(root, pace);
        target.add(travel.clone().scale(stride * along));
        const planting = frame.footLock && (pace === 0 || phase < stance);
        const previous = this.locks.get(i);
        if (planting && previous) {
          const anchor = previous.clone();
          if (platformDelta) anchor.add(point(platformDelta));
          if (Math.hypot(anchor.x - target.x, anchor.z - target.z) < 0.35) {
            target.x = anchor.x;
            target.z = anchor.z;
          }
        }
        const groundY = ground ? heightAt(ground, target.x, target.z) : this.actor.y;
        if (groundY === null) return false;
        target.y = groundY + ankle + pace * (0.11 + 0.12 * run) * Math.sin(Math.PI * swing);
        const pole = root.clone().add(forward.clone().scale(this.config.reverseKnees?.includes(i) ? -1 : 1));
        // Leave the sole facing the same way while the IK solver bends the leg.
        const ankleNode = this.node(c),
          before = ankleNode.worldMatrix.slice();
        const reached = this.rig.reach(a, b, c, target, { pole });
        this.rig.position(b);
        const inverse = mat4.create();
        if (mat4.invert(inverse, this.node(b).worldMatrix)) {
          mat4.multiply(before, inverse, before);
          mat4.decompose(before, new Vec3(), ankleNode.quaternion, new Vec3());
          ankleNode.useQuaternion = true;
        }
        if (planting && reached) locks.set(i, target.clone());
        if (ground && frame.travelDirection) {
          const ahead = heightAt(ground, target.x + 0.08 * forward.x, target.z + 0.08 * forward.z);
          if (ahead !== null && Math.abs(ahead - groundY) < 0.08)
            rotate(ankleNode, -Math.atan2(ahead - groundY, 0.08), 0, 0);
        }
        return reached && (pace === 0 || swing === 0);
      });
      for (const [i, [a, b, c]] of arms.entries()) {
        const root = point(this.rig.position(a));
        const target = hands[i];
        if (target) {
          const pole = root.clone();
          pole.y -= 1;
          this.rig.reach(a, b, c, target, { pole });
        } else if (pace) {
          const hand = point(this.rig.position(c));
          hand.add(forward.clone().scale(-Math.cos(cycle + i * Math.PI) * 0.2 * pace * Math.sign(speed)));
          const pole = root.clone().sub(forward);
          pole.y -= 0.5;
          this.rig.reach(a, b, c, hand, { pole });
        }
      }
      if (blink) for (const key of this.config.lids ?? []) rotate(this.node(key), blink * .85, 0, 0);
      if (jawOpen && this.config.jaw) rotate(this.node(this.config.jaw), jawOpen * .5, 0, 0);
      if (grip) for (const key of this.config.fingers ?? []) rotate(this.node(key), -grip * .85, 0, 0);
      if (lookAt) {
        if (head) this.gaze(head, lookAt, Math.PI / 3);
        for (const eye of eyes) this.gaze(eye, lookAt, Math.PI / 6);
      }
      for (const s of this.springs) {
        // Exact critically damped step for a constant target during this frame.
        const omega = 2 * Math.PI * s.frequency,
          decay = Math.exp(-omega * dt);
        const target = DEG * (impulse + s.amplitude * pace * Math.sin(cycle));
        const delta = s.angle - target,
          v = s.velocity + omega * delta;
        s.angle = target + (delta + v * dt) * decay;
        s.velocity = (s.velocity - omega * v * dt) * decay;
        rotate(this.node(s.bone), s.angle, 0, 0);
      }
      for (const [n, base] of this.base) {
        if (weight < 1) {
          quat.slerp(n.quaternion, base.q, n.currentQuat(), weight);
          n.useQuaternion = true;
          n.position.copy(base.position.clone().lerp(n.position, weight));
        }
        const bounds = Object.prototype.hasOwnProperty.call(limits, n.name) ? limits[n.name] : undefined;
        if (bounds) {
          const e = quat.toEuler(n.currentQuat(), new Euler());
          const bound = (axis: 'x' | 'y' | 'z') =>
            clamp(e[axis], bounds.min[axis] * DEG, bounds.max[axis] * DEG);
          quat.fromEuler(n.quaternion, bound('x'), bound('y'), bound('z'));
          n.useQuaternion = true;
        }
      }
      this.locks = locks;
      return contacts;
    } catch (e) {
      this.restore();
      this.phase = oldPhase;
      this.breath = oldBreath;
      throw e;
    }
  }
}
