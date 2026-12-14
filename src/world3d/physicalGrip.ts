import type R from '@dimforge/rapier3d-compat';
import { DEG, Vec3 } from '../engine3d/math';
import type { Actor3D } from './Actor3D';

export interface GripOptions {
  /** Drag keeps gravity and moves only horizontally. */
  mode?: 'carry' | 'drag';
  /** Carry target relative to the character's feet in metres. */
  height?: number;
  distance?: number;
  side?: number;
  /** Maximum object mass in kg and maximum reach in metres. */
  capacity?: number;
  reach?: number;
  /** Maximum force in newtons. */
  force?: number;
}

export interface PhysicalGrip {
  readonly active: boolean;
  readonly mass: number;
  readonly speedScale: number;
  release(): void;
}

/** @internal Damped, force-limited control of a dynamic body. No transform writes. */
export function makeGrip(
  actor: Actor3D,
  object: Actor3D,
  body: R.RigidBody,
  options: GripOptions,
  detach: () => void,
) {
  const drag = options.mode === 'drag';
  const {
    height = 1.05,
    distance = 0.58,
    side = 0,
    capacity = drag ? 80 : 20,
    reach = 1.5,
    force = drag ? 650 : 450,
  } = options;
  if (
    ![height, distance, side, capacity, reach, force].every(Number.isFinite) ||
    height < 0 ||
    distance <= 0 ||
    capacity <= 0 ||
    reach <= 0 ||
    force <= 0 ||
    (!drag && Math.hypot(distance, side) > reach)
  )
    throw RangeError('Invalid grip settings');
  const mass = body.mass();
  const start = body.translation();
  const dx = start.x - actor.x,
    dz = start.z - actor.z;
  if (!(mass > 0 && mass <= capacity) || Math.hypot(dx, dz, start.y - actor.y - height) > reach) return;
  let active = true;
  const ccd = body.isCcdEnabled();
  body.enableCcd(true);
  const handle: PhysicalGrip = {
    get active() {
      return active;
    },
    mass,
    speedScale: 1 / (1 + (1.6 * mass) / capacity),
    release() {
      if (!active) return;
      active = false;
      if (body.isValid()) body.enableCcd(ccd);
      detach();
    },
  };
  const error = new Vec3(), last = new Vec3().copy(actor);
  return {
    actor,
    object,
    handle,
    tick(dt: number, gravity: number) {
      const p = body.translation(),
        v = body.linvel(),
        yaw = actor.ry * DEG;
      const x = drag ? dx : Math.sin(yaw) * distance + Math.cos(yaw) * side;
      const z = drag ? dz : Math.cos(yaw) * distance - Math.sin(yaw) * side;
      error.set(actor.x + x - p.x, actor.y + height - p.y, actor.z + z - p.z);
      if (
        !actor.alive ||
        !object.alive ||
        error.length() > reach ||
        Math.hypot(p.x - actor.x, p.z - actor.z) > reach
      ) {
        handle.release();
        return;
      }
      // Critically damped spring. Leave vertical momentum alone when dragging.
      const k = 20;
      error.set(
        k * k * error.x - 2 * k * (v.x - (actor.x - last.x) / dt),
        drag ? 0 : k * k * error.y - 2 * k * v.y + gravity * body.gravityScale(),
        k * k * error.z - 2 * k * (v.z - (actor.z - last.z) / dt),
      );
      last.copy(actor);
      const max = Math.min(force / mass, 65);
      error.scale(mass * dt * Math.min(1, max / Math.max(1e-8, error.length())));
      body.applyImpulse(error, true);
    },
  };
}
