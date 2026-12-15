import { traversal, validateTraversal } from './characterTraversal';
import { characterCamera } from './characterCamera';
import R from '@dimforge/rapier3d-compat';
import { DEG, Vec3, mat4 } from '../engine3d/math';
import type { Actor3D } from './Actor3D';
import type {
  Ragdoll,
  CharacterInput,
  CharacterOptions,
  CharacterState,
  PhysicsCharacter,
} from './physics3d';

const identity = { x: 0, y: 0, z: 0, w: 1 };
const noSensors = R.QueryFilterFlags.EXCLUDE_SENSORS;
function transform(body: R.RigidBody) {
  const q = body.rotation(),
    m = mat4.create();
  mat4.compose(
    m,
    new Vec3().copy(body.translation()),
    new Float32Array([q.x, q.y, q.z, q.w]),
    new Vec3(1, 1, 1),
  );
  return m;
}

/** @internal One fixed-step capsule. Its physics origin is at the actor's feet. */
export function makeCharacter(world: R.World, actor: Actor3D, options: CharacterOptions, remove: () => void) {
  const {
    radius = 0.3,
    height = 1.8,
    crouchHeight = 1.1,
    speed = 3,
    sprintSpeed = 6,
    jumpHeight = 1.1,
    jumpRelease = 1,
    maxFallSpeed = Number.MAX_VALUE,
    stepHeight = 0.28,
    snap = 0.16,
    slope = 48,
    coyoteTime = 0.1,
    jumpBuffer = 0.12,
    stamina = 3,
    onLand,
  } = options;
  if (
    ![
      radius,
      height,
      crouchHeight,
      speed,
      sprintSpeed,
      jumpHeight,
      jumpRelease,
      maxFallSpeed,
      stepHeight,
      snap,
      slope,
      coyoteTime,
      jumpBuffer,
      stamina,
    ].every((v) => Number.isFinite(v) && v >= 0) ||
    jumpRelease > 1 || maxFallSpeed <= 0 || radius < 0.01 ||
    height < crouchHeight ||
    crouchHeight <= 2 * radius ||
    slope >= 90 ||
    sprintSpeed < speed
  )
    throw RangeError('Invalid capsule dimensions or movement settings');
  if (options.traversal) validateTraversal(options.traversal);
  const body = world.createRigidBody(
    R.RigidBodyDesc.kinematicPositionBased().setTranslation(actor.x, actor.y, actor.z),
  );
  const collider = world.createCollider(
    R.ColliderDesc.capsule(height / 2 - radius, radius)
      .setTranslation(0, height / 2, 0)
      .setActiveEvents(R.ActiveEvents.COLLISION_EVENTS),
    body,
  );
  const moves =
    options.traversal &&
    traversal(world, actor, collider, options.traversal, radius, height, stepHeight, slope, speed);
  let ragdoll: Ragdoll | undefined;
  let speedScale = 1;
  const recoil = new Vec3();
  let balance = 1;
  const motor = world.createCharacterController(0.01);
  motor.setSlideEnabled(true);
  motor.setMaxSlopeClimbAngle(slope * DEG);
  motor.setMinSlopeSlideAngle(slope * DEG);
  if (stepHeight) motor.enableAutostep(stepHeight, radius * 0.5, false);
  if (snap) motor.enableSnapToGround(snap);
  let input: CharacterInput = {},
    state: CharacterState = 'idle',
    grounded = false,
    crouched = false,
    wall = false,
    ceiling = false;
  let groundNormal: R.Vector | undefined, wallNormal: R.Vector | undefined;
  let energy = stamina,
    exhausted = false,
    vy = 0,
    buffer = -1,
    grace = -1,
    impact = 0,
    landing = 0;
  let jumping = false;
  let pending = false,
    dead = false,
    started = false;
  let support: { body: R.RigidBody; local: Vec3; point: Vec3 } | undefined;
  let momentum = new Vec3();
  let animation: ((state: CharacterState) => void) | undefined;
  actor.physicsDriven = true;
  function resize(want: boolean) {
    if (want === crouched) return;
    const h = want ? crouchHeight : height;
    const shape = new R.Capsule(h / 2 - radius, radius);
    const pos = { x: actor.x, y: actor.y + h / 2, z: actor.z };
    if (!want && world.intersectionWithShape(pos, identity, shape, noSensors, undefined, collider)) return;
    collider.setShape(shape);
    collider.setTranslationWrtParent({ x: 0, y: h / 2, z: 0 });
    world.propagateModifiedBodyPositionsToColliders();
    crouched = want;
  }
  function atFeet() {
    const ray = new R.Ray({ x: actor.x, y: actor.y + radius, z: actor.z }, { x: 0, y: -1, z: 0 });
    return world.castRayAndGetNormal(ray, radius + 0.04, true, noSensors, undefined, collider);
  }
  const handle: PhysicsCharacter = {
    get ragdoll() {
      return ragdoll;
    },
    get grip() {
      return moves?.grip;
    },
    get rollPhase() {
      return moves?.rollPhase ?? 0;
    },
    get state() {
      return state;
    },
    get crouched() {
      return crouched;
    },
    get grounded() {
      return grounded;
    },
    get wall() {
      return wall;
    },
    get ceiling() {
      return ceiling;
    },
    get stamina() {
      return energy;
    },
    get height() {
      return crouched ? crouchHeight : height;
    },
    get impact() {
      return impact;
    },
    get balance() {
      return balance;
    },
    stagger(x, z) {
      if (dead) throw Error('Character removed');
      const amount = Math.hypot(x, z);
      if (!Number.isFinite(amount) || amount > 30) throw RangeError('Invalid impact speed');
      recoil.x += x;
      recoil.z += z;
      if (recoil.length() > 12) recoil.normalize().scale(12);
      balance = Math.max(0, balance - amount / 5);
    },
    move(next) {
      if (dead) throw Error('Character removed');
      if (![next.x ?? 0, next.z ?? 0].every(Number.isFinite)) throw RangeError('Invalid movement direction');
      if (next.jump && !input.jump) pending = true;
      moves?.press(next, input);
      input = { ...next };
    },
    animate(controller, states) {
      animation = (key) => {
        const id = states[key];
        if (id && controller.state !== id) controller.play(id);
      };
    },
    camera(camera, options) {
      return characterCamera(world, collider, actor, camera, options, () => {
        if (dead) throw Error('Character removed');
        return this.height;
      });
    },
    view(camera, mode, yaw, distance = 4) {
      if (!Number.isFinite(yaw) || !Number.isFinite(distance) || distance < 0)
        throw RangeError('Invalid character view');
      const x = Math.sin(yaw * DEG),
        z = Math.cos(yaw * DEG),
        eye = actor.y + this.height * 0.88;
      if (mode === 'first') camera.moveTo(actor.x, eye, actor.z).lookAt(actor.x + x, eye, actor.z + z);
      else
        camera
          .moveTo(actor.x - x * distance, eye + distance * 0.35, actor.z - z * distance)
          .lookAt(actor.x, eye - 0.4, actor.z);
    },
    remove: () => {
      if (!dead) remove();
    },
  };
  function tick(dt: number) {
    const pos = body.translation();
    if (Math.hypot(pos.x - actor.x, pos.y - actor.y, pos.z - actor.z) > 0.0001) {
      body.setTranslation(actor.obj.position, true);
      world.propagateModifiedBodyPositionsToColliders();
      grounded = started = wall = false;
      recoil.set(0, 0, 0);
      balance = 1;
      moves?.reset();
      support = undefined;
      jumping = false;
      vy = 0;
      grace = -1;
      momentum.set(0, 0, 0);
    }
    const gravity = Math.max(0, -world.gravity.y);
    if (!started) {
      const hit = atFeet();
      grounded = !!hit && hit.normal.y >= Math.cos(slope * DEG);
      groundNormal = hit?.normal;
      started = true;
    }
    const move = moves?.step(
      dt,
      input,
      grounded,
      crouched,
      wall ? wallNormal : undefined,
      vy,
      gravity,
      groundNormal,
    );
    const controlled = move?.y !== undefined;
    resize(move ? move.state === 'slide' || move.state === 'roll' : !!input.crouch);
    const wasGrounded = grounded;
    const carry = new Vec3();
    if (support?.body.isValid() && grounded) {
      carry.copy(support.local).applyMat4(transform(support.body)).sub(support.point);
    }
    if (grounded) {
      grace = coyoteTime;
      momentum.copy(carry).scale(1 / dt);
    } else grace -= dt;
    if (pending) {
      buffer = jumpBuffer;
      pending = false;
    } else buffer -= dt;
    if (move) {
      jumping = false;
      buffer = grace = -1;
      momentum.set(0, 0, 0);
    }
    const jump = balance >= 0.6 && buffer >= 0 && grace >= 0 && !crouched && gravity > 0 && jumpHeight > 0;
    if (jump) {
      jumping = true;
      vy = Math.sqrt(2 * gravity * jumpHeight) + momentum.y;
      grace = buffer = -1;
      grounded = false;
    }
    const x = input.x ?? 0,
      z = input.z ?? 0,
      len = Math.hypot(x, z);
    const sprint =
      balance >= 0.85 &&
      !move &&
      !!input.sprint &&
      len > 0 &&
      !crouched &&
      energy > 0 &&
      !exhausted &&
      grounded;
    energy = sprint ? Math.max(0, energy - dt) : Math.min(stamina, energy + dt * 0.5);
    if (!energy) exhausted = true;
    else if (energy >= stamina * 0.3) exhausted = false;
    const rate =
      (balance * speedScale * (crouched ? speed * 0.5 : sprint ? sprintSpeed : speed)) / Math.max(1, len);
    if (jumping && (!input.jump || vy <= 0)) {
      if (vy > 0) vy *= jumpRelease;
      jumping = false;
    }
    vy = move?.y ?? Math.max(-maxFallSpeed, vy - gravity * dt);
    const desired = {
      x: (move?.x ?? x * rate) * dt + (grounded && !controlled ? carry.x : momentum.x * dt),
      y: vy * dt + (grounded && !controlled ? carry.y : 0),
      z: (move?.z ?? z * rate) * dt + (grounded && !controlled ? carry.z : momentum.z * dt),
    };
    if (!controlled) {
      desired.x += recoil.x * dt;
      desired.z += recoil.z * dt;
    }
    recoil.scale(Math.exp(-6 * dt));
    if (grounded) balance = Math.min(1, balance + 1.4 * dt);
    // Keep ground actions tangent to descending slopes instead of briefly falling each tick.
    if (
      snap &&
      grounded &&
      groundNormal &&
      groundNormal.y >= Math.cos(slope * DEG) &&
      (move?.state === 'slide' || move?.state === 'roll')
    ) {
      const drop = (desired.x * groundNormal.x + desired.z * groundNormal.z) / groundNormal.y;
      desired.y -= Math.min(snap, Math.max(0, drop));
    }
    if (snap) {
      if (grounded && !jump && !controlled) motor.enableSnapToGround(snap);
      else motor.disableSnapToGround();
    }
    // The saved local anchor already includes platform motion. Avoid adding its friction twice.
    const platformHandle = !controlled && support?.body.isValid() ? support.body.handle : undefined;
    motor.computeColliderMovement(
      collider,
      desired,
      noSensors,
      undefined,
      platformHandle === undefined ? undefined : (other) => other.parent()?.handle !== platformHandle,
    );
    const delta = motor.computedMovement();
    wall = ceiling = false;
    for (let i = 0; i < motor.numComputedCollisions(); i++) {
      const hit = motor.computedCollision(i);
      if (!hit) continue;
      if (hit.normal1.y < -0.5) ceiling = true;
      else if (Math.abs(hit.normal1.y) < 0.5) {
        wall = true;
        wallNormal = hit.normal1;
      }
    }
    if (ceiling && vy > 0) vy = 0;
    // Large ground slabs can produce an imprecise downward shape cast.
    // Bound downward travel by the actual walkable surface below the centre.
    let dy = delta.y;
    if (dy < 0 || (grounded && carry.y !== 0)) {
      const ray = new R.Ray(
        { x: actor.x + delta.x, y: actor.y + Math.max(0, carry.y) + radius, z: actor.z + delta.z },
        { x: 0, y: -1, z: 0 },
      );
      const surface = world.castRayAndGetNormal(
        ray,
        radius + Math.max(0, carry.y) - dy + 0.01,
        true,
        noSensors,
        undefined,
        collider,
      );
      if (surface && surface.normal.y >= Math.cos(slope * DEG) && surface.timeOfImpact >= radius - 0.001)
        dy = Math.max(dy, Math.max(0, carry.y) + radius + 0.01 - surface.timeOfImpact);
    }
    // Ignore tiny horizontal separation corrections while standing on a flat floor.
    const still = grounded && !desired.x && !desired.z && Math.hypot(delta.x, delta.z) < 0.001;
    actor.moveTo(actor.x + (still ? 0 : delta.x), actor.y + dy, actor.z + (still ? 0 : delta.z));
    body.setTranslation(actor.obj.position, true);
    world.propagateModifiedBodyPositionsToColliders();
    const hit = atFeet();
    grounded = vy <= 0 && (motor.computedGrounded() || (!!hit && hit.normal.y >= Math.cos(slope * DEG)));
    groundNormal = hit?.normal;
    support = undefined;
    const platform = hit?.collider.parent();
    if (grounded && platform?.isKinematic()) {
      const inverse = mat4.create();
      if (mat4.invert(inverse, transform(platform))) {
        const point = actor.obj.position.clone();
        support = { body: platform, point, local: point.clone().applyMat4(inverse) };
      }
    }
    impact = grounded && !controlled && !wasGrounded ? Math.max(0, -vy) : 0;
    if (grounded) vy = 0;
    actor.onGround = grounded;
    landing = impact > 0 ? 0.12 : Math.max(0, landing - dt);
    state =
      move?.state ??
      (!grounded
        ? vy > 0
          ? 'jump'
          : 'fall'
        : crouched
          ? 'crouch'
          : landing
            ? 'land'
            : len > 0 && Math.hypot(delta.x - carry.x, delta.z - carry.z) > 0.0005
              ? sprint
                ? 'sprint'
                : 'walk'
              : 'idle');
    animation?.(state);
    if (impact) onLand?.(impact);
  }
  return {
    handle,
    setFall(fall: Ragdoll | undefined) {
      ragdoll = fall;
      collider.setEnabled(!fall);
      body.setTranslation(actor.obj.position, true);
      world.propagateModifiedBodyPositionsToColliders();
      actor.onGround = grounded = ceiling = wall = started = pending = false;
      state = 'fall';
      jumping = false;
      impact = landing = vy = 0;
      balance = fall ? 0 : 1;
      support = undefined;
      momentum.set(0, 0, 0);
      recoil.set(0, 0, 0);
      input = {};
      buffer = grace = -1;
      moves?.reset();
    },
    set load(value: number) {
      speedScale = value;
    },
    tick,
    collider,
    dispose() {
      dead = true;
      actor.physicsDriven = false;
      actor.onGround = false;
      world.removeCharacterController(motor);
      world.removeRigidBody(body);
    },
  };
}
