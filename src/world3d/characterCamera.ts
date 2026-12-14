import R from '@dimforge/rapier3d-compat';
import { DEG, Vec3 } from '../engine3d/math';
import type { Actor3D, Vec3Like } from './Actor3D';
import type { Camera3D } from './Camera3D';
import type { CharacterCamera, CharacterCameraOptions, CharacterShot } from './physics3d';

function validate(shot: Required<CharacterShot>, seconds: number) {
  if (
    ![shot.distance, shot.shoulder, shot.lift, seconds].every(Number.isFinite) ||
    shot.distance < 0 ||
    seconds < 0
  )
    throw RangeError('Invalid character shot');
}

/** @internal A manually stepped camera. No scene listeners or extra physics bodies. */
export function characterCamera(
  world: R.World,
  collider: R.Collider,
  actor: Actor3D,
  camera: Camera3D,
  { distance = 4, lift = 1.4, shoulder = 0, radius = 0.16, response = 12 }: CharacterCameraOptions = {},
  height: () => number,
): CharacterCamera {
  let from = { distance, lift, shoulder },
    to = from;
  validate(from, 0);
  if (![radius, response].every((n) => Number.isFinite(n) && n > 0))
    throw RangeError('Invalid camera probe or response');
  const probe = new R.Ball(radius);
  const rotation = { x: 0, y: 0, z: 0, w: 1 };
  const pivot = new Vec3(),
    offset = new Vec3(),
    follow = new Vec3();
  let target: Vec3Like | undefined,
    targetHeight = 0;
  let duration = 0,
    elapsed = 0,
    yaw = 0,
    pitch = 0,
    reach = 1;
  let snap = true,
    blocked = false,
    length = 0;
  let power = 0,
    shakeTime = 0,
    shakeDuration = 0;

  function sample() {
    const t = duration ? Math.min(1, elapsed / duration) : 1;
    const k = t * t * (3 - 2 * t);
    return {
      distance: from.distance + (to.distance - from.distance) * k,
      shoulder: from.shoulder + (to.shoulder - from.shoulder) * k,
      lift: from.lift + (to.lift - from.lift) * k,
    };
  }

  return {
    get yaw() {
      return yaw;
    },
    get distance() {
      return length;
    },
    get blocked() {
      return blocked;
    },
    cut() {
      snap = true;
      elapsed = duration;
      shakeTime = 0;
    },
    transition(shot, seconds = 0.35) {
      const next = { ...to, ...shot };
      validate(next, seconds);
      from = sample();
      to = next;
      duration = seconds;
      elapsed = 0;
    },
    lock(point, height = 0) {
      if (!Number.isFinite(height)) throw RangeError('Invalid target height');
      target = point;
      targetHeight = height;
    },
    shake(strength = 0.08, seconds = 0.22) {
      if (![strength, seconds].every((n) => Number.isFinite(n) && n >= 0))
        throw RangeError('Invalid camera shake');
      power = strength;
      shakeTime = shakeDuration = seconds;
    },
    update(dt, heading) {
      if (!Number.isFinite(dt) || dt < 0 || !Number.isFinite(heading))
        throw RangeError('Invalid camera time or heading');
      pivot.set(actor.x, actor.y + height() * 0.88, actor.z);
      if (target && 'alive' in target && !target.alive) target = undefined;
      const k = snap ? 1 : -Math.expm1(-response * dt);
      if (snap) follow.copy(pivot);
      else follow.lerp(pivot, k);
      elapsed += dt;
      const shot = sample();
      let aim = heading,
        tilt = 0;
      if (target) {
        const dx = target.x - pivot.x,
          dz = target.z - pivot.z;
        const horizontal = Math.hypot(dx, dz);
        if (horizontal > 1e-5) {
          aim = Math.atan2(dx, dz) / DEG;
          tilt = Math.atan2(target.y + targetHeight - pivot.y, horizontal);
        }
      }
      const delta = (aim - yaw) * DEG;
      yaw = snap ? aim : yaw + (Math.atan2(Math.sin(delta), Math.cos(delta)) * k) / DEG;
      pitch += (tilt - pitch) * k;
      const x = Math.sin(yaw * DEG),
        z = Math.cos(yaw * DEG);
      // Apply shake before the sweep so it cannot move the lens through a wall.
      const strength = shakeTime > 0 ? (power * shakeTime) / shakeDuration : 0;
      const side = shot.shoulder + strength * Math.sin(shakeTime * 83);
      const up = shot.lift + strength * Math.sin(shakeTime * 109);
      shakeTime = Math.max(0, shakeTime - dt);
      offset.set(
        follow.x - pivot.x - x * shot.distance - z * side,
        follow.y - pivot.y + up,
        follow.z - pivot.z - z * shot.distance + x * side,
      );
      const span = Math.hypot(offset.x, offset.y, offset.z);
      // Sweep from the real eyes, even while the smoothed anchor trails behind.
      const hit =
        span > 1e-6 &&
        world.castShape(
          pivot,
          rotation,
          offset,
          probe,
          0,
          1,
          true,
          R.QueryFilterFlags.EXCLUDE_SENSORS,
          undefined,
          collider,
        );
      blocked = !!hit;
      const limit = hit ? Math.max(0, hit.time_of_impact - 0.01 / span) : 1;
      reach = snap ? limit : Math.min(limit, reach + (1 - reach) * k);
      snap = false;
      length = reach * span;
      const cx = pivot.x + offset.x * reach,
        cy = pivot.y + offset.y * reach,
        cz = pivot.z + offset.z * reach;
      camera.moveTo(cx, cy, cz);
      if (target) {
        const range = Math.hypot(target.x - pivot.x, target.z - pivot.z);
        if (range > 1e-5) {
          camera.lookAt(pivot.x + x * range, pivot.y + Math.tan(pitch) * range, pivot.z + z * range);
          return;
        }
      }
      // Keep a forward view even when the camera retracts all the way to eye level.
      camera.lookAt(cx + x, cy - (reach * (shot.lift + 0.4)) / Math.max(1, shot.distance), cz + z);
    },
  };
}
