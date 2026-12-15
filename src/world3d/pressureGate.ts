import R from '@dimforge/rapier3d-compat';
import type { Actor3D } from './Actor3D';
import type { PressureGate, PressureGateOptions } from './physics3d';

/** @internal Runs just before the fixed physics step. */
export function makePressureGate(
  world: R.World,
  actor: Actor3D,
  body: R.RigidBody,
  panel: R.Collider,
  options: PressureGateOptions,
  detach: () => void,
) {
  const { x, y, z } = options.plate;
  const { width, depth, lift, speed = 3, delay = 1 } = options;
  if (
    ![x, y, z, width, depth, lift, speed, delay].every(Number.isFinite) ||
    Math.min(width, depth, lift, speed) <= 0 ||
    delay < 0 ||
    panel.shapeType() !== R.ShapeType.Cuboid ||
    panel.isSensor() ||
    actor.rx ||
    actor.rz
  )
    throw RangeError('Expected an upright solid box and valid pressure gate dimensions');
  const origin = new R.Vector3(actor.x, actor.y, actor.z);
  const rotation = panel.rotation();
  const extents = panel.halfExtents()!;
  const centre = panel.translation();
  const area = new R.Cuboid(width / 2, 0.045, depth / 2);
  const plate = new R.Vector3(x, y + 0.045, z);
  const passage = new R.Cuboid(extents.x, extents.y + lift / 2, extents.z + 0.15);
  const opening = new R.Vector3(centre.x, centre.y + lift / 2, centre.z);
  const flags = R.QueryFilterFlags.EXCLUDE_FIXED | R.QueryFilterFlags.EXCLUDE_SENSORS;
  const upright = { x: 0, y: 0, z: 0, w: 1 };
  let pressed = false,
    blocked = false,
    height = 0,
    remaining = 0,
    removed = false;
  const handle: PressureGate = {
    get pressed() {
      return pressed;
    },
    get blocked() {
      return blocked;
    },
    get progress() {
      return height / lift;
    },
    remove() {
      if (removed) return;
      removed = true;
      pressed = blocked = false;
      detach();
    },
  };
  return {
    handle,
    tick(dt: number) {
      pressed = !!world.intersectionWithShape(plate, upright, area, flags, undefined, panel);
      remaining = pressed ? delay : Math.max(0, remaining - dt);
      // Never let proximity alone open a closed gate. Reverse a closing panel if occupied.
      blocked =
        !pressed &&
        !remaining &&
        height > 0 &&
        !!world.intersectionWithShape(opening, rotation, passage, flags, undefined, panel);
      const next =
        pressed || remaining > 0 || blocked
          ? Math.min(lift, height + speed * dt)
          : Math.max(0, height - speed * dt);
      if (next === height) return;
      height = next;
      actor.y = origin.y + height;
      body.setNextKinematicTranslation({ x: origin.x, y: actor.y, z: origin.z });
    },
  };
}
