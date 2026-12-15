import R from '@dimforge/rapier3d-compat';
import { DEG } from '../engine3d/math';
import type { Actor3D } from './Actor3D';
import type { CharacterInput, CharacterTraversal, TraversalZone } from './physics3d';

export function validateTraversal({ water = [], ladders = [], maxClimb = 1.5, floatDepth = 0.72 }: CharacterTraversal) {
  if (!Number.isFinite(maxClimb) || maxClimb < 0) throw RangeError('Invalid climb limit');
  if (!Number.isFinite(floatDepth) || floatDepth < 0 || floatDepth > 1) throw RangeError('Invalid float depth');
  for (const zone of [...water, ...ladders]) {
    const { x, z, width, depth, bottom, top } = zone;
    if (
      ![x, z, width, depth, bottom, top, zone.current?.x ?? 0, zone.current?.z ?? 0].every(Number.isFinite) ||
      width <= 0 ||
      depth <= 0 ||
      bottom >= top
    )
      throw RangeError('Invalid traversal zone');
  }
}

type Action = {
  state: 'slide' | 'roll' | 'climb' | 'vault';
  x: number;
  z: number;
  remaining: number;
  top: number;
  endX: number;
  endZ: number;
  grip?: Readonly<{ x: number; y: number; z: number }>;
};

const flags = R.QueryFilterFlags.EXCLUDE_SENSORS;
const identity = { x: 0, y: 0, z: 0, w: 1 };
const down = { x: 0, y: -1, z: 0 };

/** @internal Plan velocities only. All movement still passes through the capsule controller. */
export function traversal(
  world: R.World,
  actor: Actor3D,
  collider: R.Collider,
  { water = [], ladders = [], maxClimb = 1.5, floatDepth = 0.72 }: CharacterTraversal,
  radius: number,
  height: number,
  stepHeight: number,
  slope: number,
  speed: number,
) {
  let action: Action | undefined;
  let requested: 'slide' | 'roll' | undefined;
  const walkable = Math.cos(slope * DEG);
  const capsule = new R.Capsule(height / 2 - radius, radius);
  function inside(zone: TraversalZone) {
    return (
      Math.abs(actor.x - zone.x) <= zone.width / 2 &&
      Math.abs(actor.z - zone.z) <= zone.depth / 2 &&
      actor.y >= zone.bottom - 0.04 &&
      actor.y <= zone.top + 0.04
    );
  }
  function ledge(x: number, z: number): Action | undefined {
    if (maxClimb <= stepHeight) return;
    const ray = new R.Ray({ x: actor.x, y: actor.y + stepHeight + 0.01, z: actor.z }, { x, y: 0, z });
    const face = world.castRayAndGetNormal(ray, radius + 0.3, true, flags, undefined, collider);
    if (!face || !face.collider.parent()?.isFixed() || face.normal.x * x + face.normal.z * z > -0.7) return;
    const high = actor.y + maxClimb + 0.05;
    function surface(distance: number) {
      const ray = new R.Ray({ x: actor.x + x * distance, y: high, z: actor.z + z * distance }, down);
      const hit = world.castRayAndGetNormal(ray, maxClimb + 0.35, true, flags, undefined, collider);
      if (!hit || hit.normal.y < walkable || !hit.collider.parent()?.isFixed()) return;
      return high - hit.timeOfImpact;
    }
    const top = surface(face.timeOfImpact + 0.06);
    if (top === undefined || top <= actor.y + stepHeight || top > actor.y + maxClimb) return;
    const far = face.timeOfImpact + radius + 0.85;
    const landing = surface(far);
    const vault = top - actor.y <= 0.95 && landing !== undefined && landing < top - 0.15;
    const travel = vault ? far : face.timeOfImpact + radius + 0.08;
    const end = vault ? landing : surface(travel);
    if (end === undefined || (!vault && Math.abs(end - top) > 0.08)) return;
    // Check the ascent, the full overhead clearance and the landing before leaving the ground.
    const crest = top + 0.06;
    const start = { x: actor.x, y: actor.y + height / 2 + 0.02, z: actor.z };
    const endX = actor.x + x * travel,
      endZ = actor.z + z * travel;
    if (
      world.castShape(
        start,
        identity,
        { x: 0, y: crest - actor.y, z: 0 },
        capsule,
        0,
        1,
        true,
        flags,
        undefined,
        collider,
      ) ||
      world.castShape(
        { ...start, y: crest + height / 2 },
        identity,
        { x: x * travel, y: 0, z: z * travel },
        capsule,
        0,
        1,
        true,
        flags,
        undefined,
        collider,
      ) ||
      world.intersectionWithShape(
        { x: endX, y: end + height / 2 + 0.02, z: endZ },
        identity,
        capsule,
        flags,
        undefined,
        collider,
      )
    )
      return;
    const grip = Object.freeze({
      x: actor.x + x * (face.timeOfImpact + 0.06),
      y: top,
      z: actor.z + z * (face.timeOfImpact + 0.06),
    });
    return {
      grip,
      state: vault ? 'vault' : 'climb',
      x,
      z,
      top: crest,
      endX,
      endZ,
      remaining: 1 + maxClimb / 3,
    };
  }
  return {
    get grip() {
      return action?.grip;
    },
    get rollPhase() {
      return action?.state === 'roll' ? Math.min(1, 1 - action.remaining / 0.42) : 0;
    },
    reset() {
      action = requested = undefined;
    },
    press(next: CharacterInput, old: CharacterInput) {
      if (next.roll && !old.roll) requested = 'roll';
      else if (next.slide && !old.slide) requested = 'slide';
    },
    step(
      dt: number,
      input: CharacterInput,
      grounded: boolean,
      crouched: boolean,
      wall: R.Vector | undefined,
      vy: number,
      gravity: number,
      ground: R.Vector | undefined,
    ) {
      const press = requested;
      requested = undefined;
      const dx = input.x ?? 0,
        dz = input.z ?? 0,
        len = Math.hypot(dx, dz);
      const x = len ? dx / len : 0,
        z = len ? dz / len : 0;
      const ladder = (input.climb || input.descend) && ladders.find(inside);
      const pool = water.find(inside);
      if (ladder || pool) action = undefined;
      if (ladder) {
        const y = input.descend
          ? Math.max(-2, (ladder.bottom - actor.y) / dt)
          : Math.min(2, (ladder.top - actor.y) / dt);
        return { state: 'ladder' as const, x: x * 0.65, z: z * 0.65, y };
      }
      if (pool) {
        const surface = Math.max(pool.bottom, pool.top - height * floatDepth);
        const goal = input.descend ? pool.bottom : surface;
        const y = Math.max(-2, Math.min(2, (goal - actor.y) * 6));
        const rate = (speed * 0.6) / Math.max(1, len);
        return {
          state: input.descend ? ('dive' as const) : ('swim' as const),
          x: dx * rate + (pool.current?.x ?? 0),
          z: dz * rate + (pool.current?.z ?? 0),
          y,
        };
      }
      if (action && action.remaining <= 0) action = undefined;
      if (!action && grounded && len && !input.jump) {
        if (press)
          action = {
            state: press,
            x,
            z,
            remaining: press === 'roll' ? 0.42 : 0.65,
            top: 0,
            endX: 0,
            endZ: 0,
          };
        else if (input.climb && !crouched) action = ledge(x, z);
      }
      if (action) {
        const a = action;
        a.remaining -= dt;
        if (a.state === 'roll' || a.state === 'slide') {
          if (!grounded || (wall && a.remaining < 0.3)) {
            action = undefined;
            return;
          }
          // The horizontal part of the surface normal points downhill.
          const grade = ground && a.state === 'slide' ? ground.x * a.x + ground.z * a.z : 0;
          const v =
            speed * (1 + grade * 0.65) * (a.state === 'roll' ? 1.65 : 0.65 + 2.6 * Math.max(0, a.remaining));
          return { state: a.state, x: a.x * v, z: a.z * v, y: undefined };
        }
        const rise = a.top - actor.y;
        if (rise > 0.001) return { state: a.state, x: 0, z: 0, y: Math.min(3.6, rise / dt) };
        const left = (a.endX - actor.x) * a.x + (a.endZ - actor.z) * a.z;
        if (left > 0.001) {
          const v = Math.min(a.state === 'vault' ? 4.8 : 2.6, left / dt);
          return { state: a.state, x: a.x * v, z: a.z * v, y: 0 };
        }
        action = undefined;
      }
      if (!grounded && input.climb && wall && vy < 0 && wall.x * x + wall.z * z < -0.1)
        return {
          state: 'wallSlide' as const,
          x: x * speed,
          z: z * speed,
          y: Math.max(-1.4, vy - gravity * dt),
        };
    },
  };
}
