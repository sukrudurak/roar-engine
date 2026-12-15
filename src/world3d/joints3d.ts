/**
 * Joints (hinges, ball joints, sliders, springs, ropes, glue) and ready-made cars for 3D physics.
 * Lives in the physics chunk, so it downloads only with physics.
 * @internal
 */
import RAPIER from '@dimforge/rapier3d-compat';
import type { Actor3D, Vec3Like } from './Actor3D';

/** How two things are joined. */
export type JointKind = 'glue' | 'hinge' | 'ball' | 'slider' | 'spring' | 'rope';

export interface Joint3DOptions {
  /** The point where they join, in the world (default: halfway between them, or the first actor's centre when joined to the world). */
  at?: Vec3Like;
  /** Hinge: the line it turns around. Slider: the line it slides along. 'x', 'y', 'z' or a direction (default 'y' for hinges, 'x' for sliders). */
  axis?: 'x' | 'y' | 'z' | Vec3Like;
  /** Hinge: [min, max] angle in degrees. Slider: [min, max] distance in metres. */
  limits?: [number, number];
  /** Spring and rope: the length (default: the distance between them now). */
  length?: number;
  /** Spring: how strong it pulls (default 20). */
  stiffness?: number;
  /** Spring: how quickly the bouncing dies down (default 1). */
  damping?: number;
  /** Let the two joined things bump into each other (default false). */
  collide?: boolean;
}

/** A joint between two actors (or an actor and the world). */
export interface Joint3D {
  readonly kind: JointKind;
  /** Hinge: how far it has turned since it was made, in degrees. Slider: how far it has slid, in metres. Others: 0. */
  readonly value: number;
  /** Hinge and slider: turn or slide on its own at this speed (degrees or metres per second). strength 0..∞ (default 1). */
  motor(speed: number, strength?: number): this;
  /** Hinge and slider: go to this angle (degrees) or distance (metres) and hold it, like a servo. */
  moveTo(target: number, strength?: number): this;
  /** Hinge and slider: change the limits. */
  limits(min: number, max: number): this;
  /** Switch the motor off (it swings freely again). */
  stop(): this;
  /** Break the joint. */
  remove(): void;
}

export interface CarOptions {
  /** A model or shape to use as the car body (it gets physics if it has none). Default: a box car. */
  body?: Actor3D;
  /** Colour of the default box car. */
  color?: number | string;
  /** Size of the default box car: width, height, length in metres (default 1.8, 0.6, 3.6). */
  size?: [number, number, number];
  /** Wheel radius (default 0.4). */
  wheelRadius?: number;
  /** How hard it pulls away (default 6). */
  power?: number;
  /** Most the front wheels turn, in degrees (default 32). */
  steer?: number;
  /** Stop accelerating at this speed in km/h. Coasting downhill is still possible. */
  maxSpeed?: number;
  /** Speed in km/h at which steering lock is halved. */
  steeringAtHalfLock?: number;
  /** How well the tyres hold the road: low = drifty, high = grippy (default 3). */
  grip?: number;
  /** Springiness: how far the wheels can move up and down in metres (default 0.3). */
  suspension?: number;
  /** Which wheels the engine turns (default 'rear'). */
  drive?: 'front' | 'rear' | 'all';
}

/** A driveable car. */
export interface Car3D {
  /** The car's body (camera.follow it, give it onHit …). */
  readonly body: Actor3D;
  readonly wheels: Actor3D[];
  /** Call every frame: throttle -1..1 (back / forward), steer -1..1 (left / right). Throttle 0 holds it still on hills. */
  drive(throttle: number, steer: number): void;
  /** Brake (0..1, default 1). drive() lets go of the brake. */
  brake(power?: number): void;
  /** Speed in km/h (negative when reversing). */
  readonly speed: number;
  /** True when any wheel touches the ground. */
  readonly onGround: boolean;
  /** Put the car back on its wheels (after a crash). */
  flip(): void;
  remove(): void;
}

type Q = [number, number, number, number];
const qmul = (a: Q, b: Q): Q => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qinv = (q: Q): Q => [-q[0], -q[1], -q[2], q[3]];
const qrot = (q: Q, v: Vec3Like): Vec3Like => {
  const r = qmul(qmul(q, [v.x, v.y, v.z, 0]), qinv(q));
  return { x: r[0], y: r[1], z: r[2] };
};
const qof = (r: { x: number; y: number; z: number; w: number }): Q => [r.x, r.y, r.z, r.w];
/** Smallest turn that takes the x axis to v (same rule the physics uses for joint frames). */
function fromX(v: Vec3Like): Q {
  if (v.x < -0.999999) return [0, 1, 0, 0];
  const q: Q = [0, -v.z, v.y, 1 + v.x];
  const l = Math.hypot(...q);
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
/** Twist angle of q around the x axis (radians, -π..π). */
const twistX = (q: Q) => { let a = 2 * Math.atan2(q[0], q[3]); if (a > Math.PI) a -= 2 * Math.PI; if (a < -Math.PI) a += 2 * Math.PI; return a; };
const unit = (v: Vec3Like): Vec3Like => { const l = Math.hypot(v.x, v.y, v.z) || 1; return { x: v.x / l, y: v.y / l, z: v.z / l }; };
const DEG = Math.PI / 180;

/** @internal the bits of World3D the joints need */
export interface JointHost {
  world: RAPIER.World;
  bodyOf(a: Actor3D): RAPIER.RigidBody | undefined;
  anchor(): RAPIER.RigidBody;
}

export function makeJoint(host: JointHost, a: Actor3D, b: Actor3D | null, kind: JointKind, o: Joint3DOptions): Joint3D {
  const b1 = host.bodyOf(a);
  const b2 = b ? host.bodyOf(b) : host.anchor();
  if (!b1 || !b2) throw new Error('[Roar.js] join(): give both actors physics first');
  const p1 = b1.translation(), p2 = b2.translation();
  const q1 = qof(b1.rotation()), q2 = qof(b2.rotation());
  const at = o.at ?? (b ? { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2, z: (p1.z + p2.z) / 2 } : { x: p1.x, y: p1.y, z: p1.z });
  const local = (p: Vec3Like, q: Q, w: Vec3Like) => qrot(qinv(q), { x: w.x - p.x, y: w.y - p.y, z: w.z - p.z });
  const a1 = local(p1, q1, at), a2 = local(p2, q2, at);
  const ax = o.axis ?? (kind === 'slider' ? 'x' : 'y');
  const axisW = unit(typeof ax === 'string' ? { x: +(ax === 'x'), y: +(ax === 'y'), z: +(ax === 'z') } : ax);
  const ax1 = qrot(qinv(q1), axisW), ax2 = qrot(qinv(q2), axisW);
  const J = RAPIER.JointData;
  let data: RAPIER.JointData;
  switch (kind) {
    case 'glue': data = J.fixed(a1, { x: -q1[0], y: -q1[1], z: -q1[2], w: q1[3] }, a2, { x: -q2[0], y: -q2[1], z: -q2[2], w: q2[3] }); break;
    case 'hinge': data = J.revoluteWithAxes(a1, a2, ax1, ax2); break;
    case 'ball': data = J.spherical(a1, a2); break;
    case 'slider': data = J.prismatic(a1, a2, ax1); break;
    case 'spring':
    case 'rope': {
      // Ends at each body's centre unless 'at' is given (then both ends start there).
      const e1 = o.at ? a1 : { x: 0, y: 0, z: 0 }, e2 = o.at ? a2 : { x: 0, y: 0, z: 0 };
      const len = o.length ?? Math.hypot(p1.x - p2.x, p1.y - p2.y, p1.z - p2.z);
      const m = Math.min(...[b1, b2].filter((x) => x.isDynamic()).map((x) => x.mass()), Infinity);
      const per = Number.isFinite(m) ? m : 1;
      data = kind === 'spring' ? J.spring(len, (o.stiffness ?? 20) * per, (o.damping ?? 1) * per, e1, e2) : J.rope(len, e1, e2);
      break;
    }
    default: throw new Error(`[Roar.js] join(): unknown joint '${kind}'`);
  }
  const joint = host.world.createImpulseJoint(data, b1, b2, true);
  joint.setContactsEnabled(!!o.collide);
  const unitJoint = kind === 'hinge' || kind === 'slider' ? (joint as RAPIER.UnitImpulseJoint) : null;
  // The hinge angle the physics sees at the start (its zero can differ from "now" when the parts are turned differently).
  const frameAngle = () => {
    const f1 = qmul(qof(b1.rotation()), fromX(ax1)), f2 = qmul(qof(b2.rotation()), fromX(ax2));
    return twistX(qmul(qinv(f1), f2));
  };
  const start = kind === 'hinge' ? frameAngle() : 0;
  const scale = kind === 'hinge' ? DEG : -1;
  const ok = () => joint.isValid() && b1.isValid() && b2.isValid();
  const setLimits = (min: number, max: number) => {
    const p = min * scale + start, q = max * scale + start;
    unitJoint!.setLimits(Math.min(p, q), Math.max(p, q));
  };
  if (unitJoint) {
    unitJoint.configureMotorModel(RAPIER.MotorModel.AccelerationBased);
    if (o.limits) setLimits(o.limits[0], o.limits[1]);
  }
  const handle: Joint3D = {
    kind,
    get value() {
      if (!ok()) return 0;
      if (kind === 'hinge') { let d = frameAngle() - start; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d / DEG; }
      if (kind === 'slider') {
        const w1 = qrot(qof(b1.rotation()), a1), w2 = qrot(qof(b2.rotation()), a2);
        const t1 = b1.translation(), t2 = b2.translation(), dir = qrot(qof(b1.rotation()), ax1);
        return -((t2.x + w2.x - t1.x - w1.x) * dir.x + (t2.y + w2.y - t1.y - w1.y) * dir.y + (t2.z + w2.z - t1.z - w1.z) * dir.z);
      }
      return 0;
    },
    motor(speed, strength = 1) {
      if (unitJoint && ok()) { unitJoint.configureMotorVelocity(speed * scale, 10 * strength); b1.wakeUp(); b2.wakeUp(); }
      return handle;
    },
    moveTo(target, strength = 1) {
      if (unitJoint && ok()) { unitJoint.configureMotorPosition(target * scale + start, 400 * strength, 40 * Math.sqrt(strength)); b1.wakeUp(); b2.wakeUp(); }
      return handle;
    },
    limits(min, max) {
      if (unitJoint && ok()) setLimits(min, max);
      return handle;
    },
    stop() {
      if (unitJoint && ok()) unitJoint.configureMotor(0, 0, 0, 0);
      return handle;
    },
    remove() { if (ok()) host.world.removeImpulseJoint(joint, true); },
  };
  return handle;
}

/** @internal a vehicle that the world steps */
export interface VehicleEntry { ctrl: RAPIER.DynamicRayCastVehicleController; sync(): void; dead(): boolean }

export function makeCar(host: JointHost, body: Actor3D, wheels: Actor3D[], o: CarOptions, half: Vec3Like): { car: Car3D; entry: VehicleEntry } {
  for (const value of [o.maxSpeed,o.steeringAtHalfLock])
    if (value !== undefined && (!Number.isFinite(value) || value <= 0)) throw RangeError('Invalid driving speed');
  const chassis = host.bodyOf(body)!;
  // A low weight under the floor keeps the car on its wheels in hard turns and stops.
  const m0 = chassis.mass();
  chassis.setAdditionalMassProperties(m0, { x: 0, y: -half.y * 2.5, z: 0 }, { x: m0 * 0.4, y: m0 * 0.4, z: m0 * 0.4 }, { x: 0, y: 0, z: 0, w: 1 }, true);
  const ctrl = host.world.createVehicleController(chassis);
  ctrl.indexUpAxis = 1;
  ctrl.setIndexForwardAxis = 2; // Roar's forward is +z
  const r = o.wheelRadius ?? 0.4;
  const rest = o.suspension ?? 0.3;
  const grip = o.grip ?? 3;
  const drive = o.drive ?? 'rear';
  const maxSteer = (o.steer ?? 32) * DEG;
  // Front left, front right, back left, back right.
  const spots = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([sx, sz]) => ({ x: sx * (half.x - r * 0.35), y: -half.y * 0.4, z: sz * half.z * 0.68 }));
  spots.forEach((s, i) => {
    ctrl.addWheel(s, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, rest, r);
    ctrl.setWheelSuspensionStiffness(i, 24);
    ctrl.setWheelSuspensionCompression(i, 2.4);
    ctrl.setWheelSuspensionRelaxation(i, 3.2);
    ctrl.setWheelMaxSuspensionTravel(i, rest * 1.6);
    ctrl.setWheelFrictionSlip(i, grip);
    ctrl.setWheelSideFrictionStiffness(i, 1);
    // Wheel pictures ride on the car body.
    const w = wheels[i];
    body.obj.add(w.obj);
  });
  const driven = (i: number) => drive === 'all' || (drive === 'front' ? i < 2 : i >= 2);
  const nDriven = drive === 'all' ? 4 : 2;
  const spin = [0, 0, 0, 0];
  const car: Car3D = {
    body,
    wheels,
    drive(throttle, steer) {
      if (!Number.isFinite(throttle) || !Number.isFinite(steer)) throw RangeError('Invalid car input');
      const speed = car.speed;
      const limit = o.maxSpeed ?? Infinity;
      const t = Math.max(-1, Math.min(1, throttle));
      const s = Math.max(-1, Math.min(1, steer)) / (1 + Math.abs(speed)/(o.steeringAtHalfLock ?? Infinity));
      const force = speed * Math.sign(t) >= limit ? 0 : (t * (o.power ?? 6) * chassis.mass()) / nDriven;
      for (let i = 0; i < 4; i++) {
        ctrl.setWheelEngineForce(i, driven(i) ? force : 0);
        // With no throttle a light hand brake stops it rolling down hills.
        ctrl.setWheelBrake(i, t === 0 ? chassis.mass() * 0.03 : 0);
        if (i < 2) ctrl.setWheelSteering(i, -s * maxSteer);
      }
      if (t !== 0) chassis.wakeUp();
    },
    brake(power = 1) {
      if (!Number.isFinite(power)) throw RangeError('Invalid brake');
      power = Math.min(1,Math.max(0,power));
      for (let i = 0; i < 4; i++) { ctrl.setWheelEngineForce(i, 0); ctrl.setWheelBrake(i, power * chassis.mass() * 0.12); }
    },
    get speed() { return chassis.isSleeping() ? 0 : ctrl.currentVehicleSpeed() * 3.6; },
    get onGround() { for (let i = 0; i < 4; i++) if (ctrl.wheelIsInContact(i)) return true; return false; },
    flip() {
      const p = chassis.translation();
      const q = qof(chassis.rotation());
      // Keep the heading, stand it up, lift it a little.
      const f = qrot(q, { x: 0, y: 0, z: 1 });
      const yaw = Math.atan2(f.x, f.z);
      chassis.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
      chassis.setTranslation({ x: p.x, y: p.y + 1.5, z: p.z }, true);
      chassis.setLinvel({ x: 0, y: 0, z: 0 }, true);
      chassis.setAngvel({ x: 0, y: 0, z: 0 }, true);
      body.x = p.x; body.y = p.y + 1.5; body.z = p.z;
    },
    remove() { entry.dead = () => true; body.destroy(); },
  };
  const entry: VehicleEntry = {
    ctrl,
    dead: () => !chassis.isValid(),
    sync() {
      for (let i = 0; i < 4; i++) {
        const c = spots[i];
        const len = ctrl.wheelSuspensionLength(i) ?? rest;
        const w = wheels[i];
        w.obj.position.set(c.x, c.y - len, c.z);
        spin[i] = ctrl.wheelRotation(i) ?? 0;
        const steer = ctrl.wheelSteering(i) ?? 0;
        // steer around y, roll around x, then lay the cylinder on its side (axis along x).
        const qs: Q = [0, Math.sin(steer / 2), 0, Math.cos(steer / 2)];
        const qr: Q = [Math.sin(spin[i] / 2), 0, 0, Math.cos(spin[i] / 2)];
        const ql: Q = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
        const q = qmul(qmul(qs, qr), ql);
        w.obj.quaternion.set(q);
        w.obj.useQuaternion = true;
      }
    },
  };
  return { car, entry };
}
