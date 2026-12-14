import type { Actor3D, Vec3Like } from './Actor3D';
import type { GroundProbe } from './procedural';

export interface LocomotionSettings {
  acceleration?: number;
  braking?: number;
  /** Degrees per second. */
  turnRate?: number;
  stepHeight?: number;
  /** Maximum continuous slope in degrees. */
  slope?: number;
  jumpHeight?: number;
  strideScale?: number;
  footLock?: boolean;
  breaths?: number;
  weight?: number;
}
export const movementDefaults = Object.freeze({
  acceleration: 6,
  braking: 9,
  turnRate: 270,
  stepHeight: 0.24,
  slope: 42,
  jumpHeight: 0.65,
  strideScale: 1,
  footLock: true,
  breaths: 14,
  weight: 1,
});
export function movementSettings(settings: LocomotionSettings = {}): Required<LocomotionSettings> {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings))
    throw RangeError('Expected locomotion settings');
  const result = { ...movementDefaults, ...settings };
  for (const [key, val] of Object.entries(result)) {
    if (!Object.prototype.hasOwnProperty.call(movementDefaults, key))
      throw RangeError('Unknown locomotion setting: ' + key);
    if (key === 'footLock') {
      if (typeof val !== 'boolean') throw RangeError('Invalid foot lock');
      continue;
    }
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 10000)
      throw RangeError('Invalid locomotion setting: ' + key);
  }
  if (
    !result.acceleration ||
    !result.braking ||
    !result.turnRate ||
    result.slope >= 90 ||
    result.breaths > 240 ||
    result.weight > 1 ||
    result.strideScale < 0.25 ||
    result.strideScale > 3
  )
    throw RangeError('Locomotion setting out of range');
  return result;
}
export interface MoveInput {
  /** Desired world-space velocity in metres per second. */
  x: number;
  z: number;
  ground: GroundProbe;
  /** World displacement of the supporting platform since the previous frame. */
  platformDelta?: Vec3Like;
  /** Optional independent facing in degrees. */
  facing?: number;
  jump?: boolean;
}
function sample(probe: GroundProbe, x: number, z: number) {
  const h = probe(x, z);
  if (h !== null && !Number.isFinite(h)) throw RangeError('Invalid ground height');
  return h;
}
/** Cumulative horizontal root displacement at a normalised clip phase. */
export type WarpPath = (phase: number) => { x: number; z: number };

/** A ground-level, upright character moved by the game rather than the physics solver. */
export class CharacterLocomotion {
  readonly settings: Readonly<Required<LocomotionSettings>>;
  private vx = 0;
  private vz = 0;
  private vy = 0;
  private airborne = false;
  private landing = 0;
  private held = false;
  private warp?: { destination: WarpPath; duration: number; remaining: number };
  constructor(
    private readonly actor: Actor3D,
    settings?: LocomotionSettings,
  ) {
    this.settings = Object.freeze(movementSettings(settings));
  }
  /** Correct horizontal travel to a reachable point over a fixed time window. */
  warpTo(x: number, z: number, seconds: number, path?: WarpPath) {
    if (
      ![x, z, seconds].every(Number.isFinite) ||
      seconds <= 0 ||
      Math.hypot(x - this.actor.x, z - this.actor.z) / seconds > 100
    )
      throw RangeError('Invalid warp destination or duration');
    const startX = this.actor.x,
      startZ = this.actor.z,
      dx = x - startX,
      dz = z - startZ;
    const origin = path?.(0) ?? { x: 0, z: 0 },
      end = path?.(1) ?? { x: 0, z: 1 };
    const sx = end.x - origin.x,
      sz = end.z - origin.z;
    const squared = sx * sx + sz * sz;
    if (!Number.isFinite(squared) || squared < 1e-12) throw RangeError('Warp path needs net displacement');
    // Rotate and scale the trajectory onto the target vector, retaining its lateral shape.
    const cos = (dx * sx + dz * sz) / squared,
      sin = (dz * sx - dx * sz) / squared;
    const destination: WarpPath = (phase) => {
      if (phase >= 1) return { x, z };
      const p = path?.(phase) ?? { x: 0, z: phase };
      const px = p.x - origin.x,
        pz = p.z - origin.z;
      return { x: startX + px * cos - pz * sin, z: startZ + px * sin + pz * cos };
    };
    this.warp = { destination, duration: seconds, remaining: seconds };
  }
  reset() {
    this.vx = this.vy = this.vz = this.landing = 0;
    this.airborne = this.held = false;
    this.warp = undefined;
  }
  advance(dt: number, input: MoveInput) {
    const a = this.actor,
      c = this.settings;
    const delta = input.platformDelta ?? { x: 0, y: 0, z: 0 };
    if (a.body || a.gravity || a.physicsDriven) throw RangeError('Locomotion requires a kinematic actor');
    if (
      ![dt, input.x, input.z, input.facing ?? 0, delta.x, delta.y, delta.z].every(Number.isFinite) ||
      dt < 0 ||
      dt > 1 ||
      Math.hypot(input.x, input.z) > 100
    )
      throw RangeError('Invalid movement input');
    const carried = this.airborne || dt === 0 ? { x: 0, y: 0, z: 0 } : delta;
    let x = a.x + carried.x,
      y = a.y + carried.y,
      z = a.z + carried.z;
    const change = Math.hypot(input.x - this.vx, input.z - this.vz);
    const slowing = input.x * this.vx + input.z * this.vz < this.vx * this.vx + this.vz * this.vz;
    const gain = change ? Math.min(1, ((slowing ? c.braking : c.acceleration) * dt) / change) : 0;
    let vx = this.vx + (input.x - this.vx) * gain,
      vz = this.vz + (input.z - this.vz) * gain;
    let travel = dt;
    if (this.warp && dt > 0) {
      travel = Math.min(dt, this.warp.remaining);
      const goal = this.warp.destination(1 - (this.warp.remaining - travel) / this.warp.duration);
      vx = (goal.x - x) / travel;
      vz = (goal.z - z) / travel;
      if (!(Math.hypot(vx, vz) <= 100.00001)) throw RangeError('Warp exceeds movement limit');
    }
    let vy = this.vy,
      air = this.airborne,
      landing = Math.max(0, this.landing - dt);
    const surface = sample(input.ground, x, z);
    if (dt > 0 && !air && surface === null) air = true;
    if (dt > 0 && input.jump && !this.held && !air && c.jumpHeight > 0) {
      vy = Math.sqrt(2 * 9.81 * c.jumpHeight);
      air = true;
      landing = 0;
    }
    const distance = Math.hypot(vx, vz) * travel;
    const steps = Math.max(1, Math.ceil(distance / 0.05));
    let blocked = false;
    for (let i = 0; dt > 0 && i < steps; i++) {
      const nx = x + (vx * travel) / steps,
        nz = z + (vz * travel) / steps;
      const h = sample(input.ground, nx, nz);
      if (!air) {
        if (h === null || Math.abs(h - y) > c.stepHeight + 1e-6) {
          blocked = true;
          break;
        }
        // Compare the rise on both sides to distinguish a continuous incline from an isolated riser.
        if (
          distance > 0 &&
          Math.abs(h - y) > (distance / steps) * Math.tan((c.slope * Math.PI) / 180) + 1e-6
        ) {
          const next = sample(input.ground, nx + (vx * travel) / steps, nz + (vz * travel) / steps);
          if (
            next !== null &&
            (next - h) * (h - y) > 0 &&
            Math.abs(next - h) > (distance / steps) * Math.tan((c.slope * Math.PI) / 180)
          ) {
            blocked = true;
            break;
          }
        }
        y = h;
      }
      x = nx;
      z = nz;
    }
    if (air && dt > 0) {
      y += vy * dt - 4.905 * dt * dt;
      vy -= 9.81 * dt;
      const floor = sample(input.ground, x, z);
      if (floor !== null && vy <= 0 && y <= floor) {
        air = false;
        y = floor;
        vy = 0;
        landing = 0.16;
      }
    }
    if (blocked) {
      vx = vz = 0;
      this.warp = undefined;
    }
    const speed = Math.hypot(vx, vz);
    const heading = input.facing ?? (speed > 1e-6 ? (Math.atan2(vx, vz) * 180) / Math.PI : a.ry);
    const diff = ((((heading - a.ry) % 360) + 540) % 360) - 180;
    const turn = Math.max(-c.turnRate * dt, Math.min(c.turnRate * dt, diff));
    a.moveTo(x, y, z);
    if (turn) a.ry += turn;
    this.vx = vx;
    this.vz = vz;
    this.vy = vy;
    this.airborne = air;
    this.landing = landing;
    if (dt > 0) this.held = !!input.jump;
    if (this.warp && (this.warp.remaining -= dt) <= 1e-9) {
      this.warp = undefined;
      this.vx = this.vz = 0;
    }
    const state = air
      ? vy > 0
        ? 'jump'
        : 'fall'
      : landing > 0
        ? 'land'
        : speed > 1.8
          ? 'run'
          : speed > 0.001
            ? 'walk'
            : Math.abs(turn) > 0.001
              ? 'pivot'
              : 'idle';
    return {
      state,
      blocked,
      speed,
      ground: input.ground,
      weight: c.weight,
      breaths: c.breaths,
      travelDirection: { x: vx, z: vz },
      platformDelta: carried,
      footLock: c.footLock && !air,
      airborne: air,
      landing: landing / 0.16,
      strideScale: c.strideScale,
    };
  }
}
