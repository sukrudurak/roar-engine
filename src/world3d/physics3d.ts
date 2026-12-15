/**
 * Real 3D physics (Rapier 3D, built in). Downloaded the first time a game calls scene.physics()
 * or actor.physics(), so only physics games pay for it. Units are metres (1 unit = 1 m), gravity −9.81.
 * @internal
 */
import { validateTraversal } from './characterTraversal';
import { makePressureGate } from './pressureGate';
import { makeGrip } from './physicalGrip';
import { makeRagdoll, type Ragdoll, type RagdollSkeleton } from './ragdoll';
export type { Ragdoll, RagdollPose, RagdollSkeleton } from './ragdoll';
import { makeCharacter } from './characterPhysics';
import type { Camera3D } from './Camera3D';
import type { AnimationController } from './AnimationController';
import RAPIER from '@dimforge/rapier3d-compat';
import { quat, Vec3 } from '../engine3d/math';
import { Geometry, Line, LineMaterial, Mesh } from '../engine3d/scene';
import { worldBox, type Actor3D, type Vec3Like } from './Actor3D';
import type { Scene3D } from './Scene3D';
import { makeCar, makeJoint, type CarOptions, type Joint3D, type Joint3DOptions, type JointKind, type VehicleEntry } from './joints3d';
export type { CarOptions, Car3D, Joint3D, Joint3DOptions, JointKind } from './joints3d';

export interface PressureGateOptions {
  /** Centre of the pressure plate at floor level in world space. */
  plate: Vec3Like;
  width: number;
  depth: number;
  /** Travel in metres. */
  lift: number;
  /** Metres per second, default 3. */
  speed?: number;
  /** Seconds to hold after release, default 1. */
  delay?: number;
}
export interface PressureGate {
  readonly pressed: boolean;
  readonly blocked: boolean;
  /** Fraction open from zero to one. */
  readonly progress: number;
  /** Stop controlling the panel and leave it at its current height. */
  remove(): void;
}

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
  /** Release the grip with a world-space velocity in metres per second. */
  toss(velocity: Vec3Like): boolean;
  release(): void;
}

let ready: Promise<void> | undefined;
export function initPhysics3D(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

export type CharacterState = 'idle' | 'walk' | 'sprint' | 'crouch' | 'jump' | 'fall' | 'land'
  | 'climb' | 'vault' | 'ladder' | 'swim' | 'dive' | 'slide' | 'roll' | 'wallSlide';
/** World-space box centred at x,z. Vertical limits are absolute heights. */
export interface TraversalZone {
  x: number;
  z: number;
  width: number;
  depth: number;
  bottom: number;
  top: number;
  /** Horizontal water velocity in metres per second. */
  current?: {x:number; z:number};
}
export interface CharacterTraversal {
  water?: readonly TraversalZone[];
  ladders?: readonly TraversalZone[];
  /** Maximum climb in metres. Defaults to 1.5. */
  maxClimb?: number;
  /**
   * How far below the water surface a swimmer's feet float, as a share of the character's height.
   * Defaults to 0.72, which suits human proportions. Use a smaller value for a character whose face sits lower,
   * such as a cartoon animal with a big head.
   */
  floatDepth?: number;
}
export interface CharacterInput {
  /** World direction. Magnitudes above one are normalised. */
  x?: number;
  z?: number;
  jump?: boolean;
  crouch?: boolean;
  sprint?: boolean;
  /** Hold to climb, vault, use a ladder or slow a wall descent. */
  climb?: boolean;
  descend?: boolean;
  slide?: boolean;
  roll?: boolean;
}
export interface CharacterOptions {
  traversal?: CharacterTraversal;
  radius?: number;
  height?: number;
  crouchHeight?: number;
  speed?: number;
  sprintSpeed?: number;
  jumpHeight?: number;
  /** Upward speed retained when jump is released, from zero to one. */
  jumpRelease?: number;
  /** Terminal falling speed in metres per second. */
  maxFallSpeed?: number;
  stepHeight?: number;
  snap?: number;
  slope?: number;
  /** Grace windows and sprint capacity are in seconds. */
  coyoteTime?: number;
  jumpBuffer?: number;
  stamina?: number;
  onLand?: (impactSpeed: number) => void;
}
/** Camera offsets in metres relative to the character's eyes. */
export interface CharacterShot {
  distance?: number;
  lift?: number;
  shoulder?: number;
}
export interface CharacterCameraOptions extends CharacterShot {
  /** Radius of the camera collision probe in metres. */
  radius?: number;
  /** Tracking response per second. Higher values follow faster. */
  response?: number;
}
export interface CharacterCamera {
  readonly blocked: boolean;
  readonly distance: number;
  readonly yaw: number;
  /** Update after character movement. Yaw is in degrees. */
  update(dt: number, yaw: number): void;
  /** Snap to the next pose after teleporting. */
  cut(): void;
  transition(shot: CharacterShot, seconds?: number): void;
  lock(target?: Vec3Like, height?: number): void;
  shake(power?: number, seconds?: number): void;
}
export interface PhysicsCharacter {
  /** World contact at the front of a ledge during a climb or vault. */
  readonly grip?: Readonly<Vec3Like>;
  /** Progress through the current roll, from zero to one. */
  readonly rollPhase: number;
  readonly state: CharacterState;
  readonly grounded: boolean;
  readonly crouched: boolean;
  readonly wall: boolean;
  readonly ceiling: boolean;
  readonly stamina: number;
  readonly impact: number;
  readonly ragdoll?: Ragdoll;
  /** Remaining footing, from zero (off balance) to one (steady). */
  readonly balance: number;
  /** Apply a horizontal change in speed in metres per second. */
  stagger(x: number, z: number): void;
  readonly height: number;
  /** Hold until the next input. Jump is edge-triggered. */
  move(input: CharacterInput): void;
  animate(controller: AnimationController, states: Partial<Record<CharacterState, string>>): void;
  camera(camera: Camera3D, options?: CharacterCameraOptions): CharacterCamera;
  /** Position a camera along a yaw in degrees, with zero looking towards positive Z. */
  view(camera: Camera3D, mode: 'first' | 'third', yaw: number, distance?: number): void;
  remove(): void;
}

export interface Physics3DOptions {
  /** Pull downwards in metres per second² (default 9.81). Use a negative number for upside-down worlds. */
  gravity?: number;
}

export interface Body3DOptions {
  /** 'dynamic' falls and bounces (default), 'static' never moves (floors, walls), 'kinematic' moves only when your code moves it (lifts, doors). */
  type?: 'dynamic' | 'static' | 'kinematic';
  /** Collision shape. Default: from the actor (box, ball, capsule, cylinder, cone); models use 'hull'. 'mesh' = exact triangles (static only). */
  shape?: 'box' | 'ball' | 'capsule' | 'cylinder' | 'cone' | 'hull' | 'mesh';
  /** 0 = no bounce, 1 = super bouncy (default 0.2). */
  bounce?: number;
  /** 0 = ice, 1 = rubber (default 0.5). */
  friction?: number;
  /** Heavier things push lighter things (default 1). */
  density?: number;
  /** Never tip over (good for players). */
  fixedRotation?: boolean;
  /** Feels hits (onHit) but nothing bumps into it (coins, goals, trigger zones). */
  sensor?: boolean;
  /** For very fast things, so they never pass through walls. */
  fast?: boolean;
  /** 0 = floats, 1 = normal, 2 = falls twice as fast. */
  gravityScale?: number;
  /** Slows movement down, like air or water (default 0). */
  damping?: number;
}

/** A physics body on a 3D actor. Moving the actor in code still works; physics follows. */
export interface Body3D {
  readonly type: 'dynamic' | 'static' | 'kinematic';
  /** Speed in metres per second. */
  readonly velocity: Vec3Like;
  setVelocity(x: number, y: number, z: number): void;
  /** A kick: adds this much speed (m/s), e.g. push(0, 6, 0) to jump. */
  push(x: number, y: number, z: number): void;
  /** Spin around x, y and z in degrees per second. */
  spin(x: number, y: number, z: number): void;
  /** True when something is right under it (good for "can I jump?"). */
  readonly onGround: boolean;
  remove(): void;
}

/** The physics world of a scene. */
export interface PhysicsLinkGroup {
  readonly active: boolean;
  readonly count: number;
  /** Cut one link by its zero-based index. */
  cut(index: number): boolean;
  remove(): void;
}
export interface FloatOptions {
  /** Submerged fraction at rest, default 0.5. */
  draft?: number;
  drag?: number;
  /** Height of the floating volume centred on the body. */
  height?: number;
}
export interface PhysicsWorld3D {
  /** Sweep a sphere along a segment. Returns its centre at first solid contact. */
  sweep(from: Vec3Like, to: Vec3Like, radius: number, ignore?: Actor3D): {actor: Actor3D|null; centre: Vec3Like; distance:number} | null;
  chain(parts: readonly Actor3D[], length: number): PhysicsLinkGroup;
  /** Join prepared fragments until a contact exceeds the force threshold in newtons. */
  breakable(parts: readonly Actor3D[], force: number): PhysicsLinkGroup;
  float(actor: Actor3D, water: TraversalZone, options?: FloatOptions): () => void;
  readonly stats: { bodies: number; sleeping: number; steps: number; droppedSeconds: number };
  /** Connect a floor plate to a vertical kinematic box gate. */
  pressureGate(panel: Actor3D, options: PressureGateOptions): PressureGate;
  /** Replace the standing capsule with a jointed skeleton until recovery. */
  knockDown(actor: Actor3D, skeleton: RagdollSkeleton, velocity: Vec3Like): Ragdoll;
  /** Begin a physical hold. Returns undefined when too heavy, already held or out of reach. */
  grab(actor: Actor3D, object: Actor3D, options?: GripOptions): PhysicalGrip | undefined;
  /** Attach an upright capsule to a feet-origin actor. */
  character(actor: Actor3D, options?: CharacterOptions): PhysicsCharacter;
  gravity: number;
  paused: boolean;
  /** Show every collision shape as green lines. */
  debug(on?: boolean): void;
  /** The first actor (or ground) a ray hits: from a point, in a direction, up to a distance. */
  ray(from: Vec3Like, dir: Vec3Like, distance?: number): { actor: Actor3D | null; point: Vec3Like; distance: number } | null;
}

interface Entry {
  slept?: boolean;
  actor: Actor3D;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  type: 'dynamic' | 'static' | 'kinematic';
  last: { x: number; y: number; z: number; vx: number; vy: number; vz: number; rx: number; ry: number; rz: number };
  handle: Body3D;
}

const STEP = 1 / 60;

/** The shape an actor was made as (set by scene.box(), sphere() …). */
export type ShapeInfo =
  | { kind: 'box'; x: number; y: number; z: number }
  | { kind: 'ball'; r: number }
  | { kind: 'capsule'; r: number; h: number }
  | { kind: 'cylinder'; r: number; h: number }
  | { kind: 'cone'; r: number; h: number };

export class World3D implements PhysicsWorld3D {
  readonly world: RAPIER.World;
  private characters = new Map<Actor3D, ReturnType<typeof makeCharacter>>();

  character(actor: Actor3D, options: CharacterOptions = {}): PhysicsCharacter {
    if (!actor.alive || actor.physicsDriven || this.entries.has(actor) || actor.body || actor.gravity)
      throw Error('Expected a live actor without a body or gravity');
    const entry = makeCharacter(this.world, actor, options, () => this.remove(actor));
    this.characters.set(actor, entry);
    this.byCollider.set(entry.collider.handle, actor);
    return entry.handle;
  }

  private gates = new Map<Actor3D, ReturnType<typeof makePressureGate>>();

  pressureGate(panel: Actor3D, options: PressureGateOptions) {
    const entry = this.entries.get(panel);
    if (!panel.alive || entry?.type !== 'kinematic' || this.gates.has(panel))
      throw Error('Expected an unused kinematic panel in this world');
    const gate = makePressureGate(this.world, panel, entry.body, entry.collider, options, () => {
      this.gates.delete(panel);
    });
    this.gates.set(panel, gate);
    return gate.handle;
  }

  private falls = new Map<Actor3D, ReturnType<typeof makeRagdoll>>();

  knockDown(actor: Actor3D, skeleton: RagdollSkeleton, velocity: Vec3Like) {
    const character = this.characters.get(actor);
    if (!actor.alive || !character || character.handle.crouched || this.falls.has(actor))
      throw Error('Expected a live, upright character');
    const fall = makeRagdoll(this.world, actor, character.collider, character.handle.height, skeleton, velocity, () => {
      this.falls.delete(actor);
      character.setFall(undefined);
    });
    this.grips.get(actor)?.handle.release();
    this.falls.set(actor, fall);
    character.setFall(fall.handle);
    return fall.handle;
  }

  private grips = new Map<Actor3D, NonNullable<ReturnType<typeof makeGrip>>>();

  grab(actor: Actor3D, object: Actor3D, options: GripOptions = {}) {
    const character = this.characters.get(actor), target = this.entries.get(object);
    if (!character || !actor.alive || !object.alive || target?.type !== 'dynamic' || target.collider.isSensor())
      throw Error('A grip needs a live character and a dynamic solid in the same world');
    if (this.falls.has(actor) || this.grips.has(actor) || this.grips.has(object)) return;
    const hold = makeGrip(actor, object, target.body, options, () => {
      this.grips.delete(actor);
      this.grips.delete(object);
      character.load = 1;
    });
    if (!hold) return;
    const from = new Vec3(actor.x, actor.y + Math.min(1.05, character.handle.height * 0.7), actor.z);
    const delta = new Vec3().copy(target.body.translation()).sub(from);
    const hit = delta.length() > 1e-5 && this.world.castRay(
      new RAPIER.Ray(from, delta), 1, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined, character.collider, undefined, other => other.handle !== target.collider.handle,
    );
    if (hit) {
      hold.handle.release();
      return;
    }
    character.load = hold.handle.speedScale;
    this.grips.set(actor, hold);
    this.grips.set(object, hold);
    return hold.handle;
  }

  private readonly floating = new Map<Actor3D, () => void>();
  private readonly links = new Map<Actor3D, PhysicsLinkGroup>();
  private readonly fragile = new Map<number, { group: PhysicsLinkGroup; force: number }>();
  private steps = 0;
  private dropped = 0;
  get stats() {
    let sleeping = 0;
    for (const e of this.entries.values()) if (e.type === 'dynamic' && e.body.isSleeping()) sleeping++;
    return { bodies:this.entries.size, sleeping, steps:this.steps, droppedSeconds:this.dropped };
  }

  sweep(from: Vec3Like, to: Vec3Like, radius: number, ignore?: Actor3D) {
    const delta = new Vec3(to.x-from.x,to.y-from.y,to.z-from.z);
    const distance = delta.length();
    if (!(distance > 0 && radius > 0 && Number.isFinite(distance+radius))) throw RangeError('Invalid sweep');
    const hit = this.world.castShape(from, {x:0,y:0,z:0,w:1}, delta, new RAPIER.Ball(radius), 0, 1, true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined,
      ignore && (this.entries.get(ignore)?.collider ?? this.characters.get(ignore)?.collider));
    if (!hit) return null;
    return { actor:this.byCollider.get(hit.collider.handle) ?? null,
      centre:new Vec3().copy(from).add(delta.scale(hit.time_of_impact)), distance:distance*hit.time_of_impact };
  }

  float(actor: Actor3D, water: TraversalZone, options: FloatOptions = {}) {
    validateTraversal({water:[water]});
    const e = this.entries.get(actor);
    if (!e || e.type !== 'dynamic' || e.collider.isSensor() || !actor.alive) throw Error('Expected dynamic solid');
    const bounds = worldBox(actor.obj);
    const {draft=.5, drag=4, height=bounds ? bounds.max.y-bounds.min.y : 1} = options;
    if (!(draft > 0 && draft <= 1 && drag >= 0 && height > 0 && Number.isFinite(height+drag)))
      throw RangeError('Invalid float settings');
    const {x,z,width,depth,bottom,top,current} = water;
    const cx = current?.x ?? 0, cz = current?.z ?? 0;
    const tick = () => {
      const body = e.body, p = body.translation();
      if (Math.abs(p.x-x)>width/2 || Math.abs(p.z-z)>depth/2) return;
      const fraction = Math.max(0, Math.min(top,p.y+height/2)-Math.max(bottom,p.y-height/2))/height;
      if (!fraction) return;
      const v = body.linvel(), k = 1-Math.exp(-drag*fraction*STEP);
      const lift = this.gravity*body.gravityScale()*fraction/draft*STEP;
      body.setLinvel({x:v.x+(cx-v.x)*k, y:v.y*(1-k)+lift, z:v.z+(cz-v.z)*k},true);
    };
    this.floating.set(actor,tick);
    return () => { if (this.floating.get(actor) === tick) this.floating.delete(actor); };
  }

  chain(parts: readonly Actor3D[], length: number) { return this.connect(parts, 'rope', length); }
  breakable(parts: readonly Actor3D[], force: number) { return this.connect(parts, 'glue', force); }
  private connect(parts: readonly Actor3D[], kind:'rope'|'glue', value:number): PhysicsLinkGroup {
    if (parts.length < 2 || new Set(parts).size !== parts.length || !(value > 0 && Number.isFinite(value)))
      throw RangeError('Invalid link group');
    const entries = parts.map((actor,i) => {
      const e = this.entries.get(actor);
      if (!actor.alive || !e || e.collider.isSensor() || (i && e.type !== 'dynamic') || this.links.has(actor))
        throw Error('Use unlinked solids with a dynamic body after the first anchor');
      return e;
    });
    const joints = new Map<number,Joint3D>();
    const group: PhysicsLinkGroup = {
      get active(){ return joints.size > 0; },
      get count(){ return joints.size; },
      cut(index) {
        const j = joints.get(index);
        if (!j) return false;
        j.remove();
        joints.delete(index);
        if (!joints.size) group.remove();
        return true;
      },
      remove: () => {
        for (const joint of joints.values()) joint.remove();
        joints.clear();
        for (const e of entries) if (this.links.get(e.actor) === group) {
          this.links.delete(e.actor);
          if (this.fragile.delete(e.collider.handle)) e.collider.setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
          e.body.wakeUp();
        }
      }
    };
    try {
      for (let i=1;i<entries.length;i++)
        joints.set(i-1,this.join(entries[i-1].actor,entries[i].actor,kind,{length:value}));
      for (const e of entries) {
        this.links.set(e.actor,group);
        if (kind === 'glue') {
          this.fragile.set(e.collider.handle,{group,force:value});
          e.collider.setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS | RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS);
        }
      }
    } catch (err) { group.remove(); throw err; }
    return group;
  }

  private events = new RAPIER.EventQueue(true);
  private entries = new Map<Actor3D, Entry>();
  private byCollider = new Map<number, Actor3D | null>();
  private acc = 0;
  private debugLine?: Line;
  private ground?: RAPIER.RigidBody;
  private anchorBody?: RAPIER.RigidBody;
  private vehicles: VehicleEntry[] = [];
  paused = false;

  constructor(private scene: Scene3D, opts: Physics3DOptions) {
    this.world = new RAPIER.World({ x: 0, y: -(opts.gravity ?? 9.81), z: 0 });
    this.world.timestep = STEP;
    this.rebuildGround();
  }

  get gravity() { return -this.world.gravity.y; }
  set gravity(v: number) { this.world.gravity = { x: 0, y: -v, z: 0 }; }

  /** The floor: terrain becomes a heightfield, a flat ground becomes a thick slab. */
  rebuildGround(): void {
    if (this.ground) this.world.removeRigidBody(this.ground);
    this.ground = undefined;
    const t = this.scene.terrainInfo();
    if (t) {
      const n = Math.min(t.detail, 256);
      const heights = new Float32Array((n + 1) * (n + 1));
      // Column-major: column = x, row = z.
      for (let col = 0; col <= n; col++) for (let row = 0; row <= n; row++) {
        const x = -t.size / 2 + (col / n) * t.size, z = -t.size / 2 + (row / n) * t.size;
        heights[col * (n + 1) + row] = t.height(x, z);
      }
      this.ground = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      const c = this.world.createCollider(RAPIER.ColliderDesc.heightfield(n, n, heights, { x: t.size, y: 1, z: t.size }).setFriction(0.8), this.ground);
      this.byCollider.set(c.handle, null);
      return;
    }
    const gy = this.scene.groundAt(0, 0);
    if (gy !== null) {
      this.ground = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, gy - 5, 0));
      const c = this.world.createCollider(RAPIER.ColliderDesc.cuboid(1000, 5, 1000).setFriction(0.8), this.ground);
      this.byCollider.set(c.handle, null);
    }
  }

  debug(on = true): void {
    if (on && !this.debugLine) {
      const m = new LineMaterial();
      m.color = [0.24, 0.9, 0.69];
      this.debugLine = new Line(new Geometry(new Float32Array(6)), m);
      this.debugLine.segments = true;
      this.scene.world.add(this.debugLine);
    } else if (!on && this.debugLine) {
      this.debugLine.removeFromParent();
      this.debugLine = undefined;
    }
  }

  ray(from: Vec3Like, dir: Vec3Like, distance = 1000) {
    const d = new Vec3(dir.x, dir.y, dir.z).normalize();
    const hit = this.world.castRay(new RAPIER.Ray(from, d), distance, true);
    if (!hit) return null;
    const p = { x: from.x + d.x * hit.timeOfImpact, y: from.y + d.y * hit.timeOfImpact, z: from.z + d.z * hit.timeOfImpact };
    return { actor: this.byCollider.get(hit.collider.handle) ?? null, point: p, distance: hit.timeOfImpact };
  }

  add(actor: Actor3D, o: Body3DOptions): Body3D {
    this.remove(actor);
    const type = o.type ?? 'dynamic';
    const obj = actor.obj;
    obj.updateWorldFromRoot();
    const q = obj.useQuaternion ? [...obj.quaternion] : quat.fromEuler(quat.create(), obj.rotation.x, obj.rotation.y, obj.rotation.z);
    const desc = type === 'static' ? RAPIER.RigidBodyDesc.fixed() : type === 'kinematic' ? RAPIER.RigidBodyDesc.kinematicPositionBased() : RAPIER.RigidBodyDesc.dynamic();
    desc.setTranslation(actor.x, actor.y, actor.z)
      .setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] })
      .setLinvel(actor.vx, actor.vy, actor.vz);
    if (o.fixedRotation) desc.lockRotations();
    if (o.fast) desc.setCcdEnabled(true);
    if (o.gravityScale !== undefined) desc.setGravityScale(o.gravityScale);
    if (o.damping) desc.setLinearDamping(o.damping);
    const body = this.world.createRigidBody(desc);

    const cdesc = this.shapeFor(actor, o, type);
    cdesc.setRestitution(o.bounce ?? 0.2).setFriction(o.friction ?? 0.5).setDensity(o.density ?? 1)
      .setSensor(!!o.sensor).setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
    const collider = this.world.createCollider(cdesc, body);
    this.byCollider.set(collider.handle, actor);

    const wb = worldBox(obj);
    const halfY = wb ? (wb.max.y - wb.min.y) / 2 : 0.5;
    const self = this;
    const handle: Body3D = {
      get type() { return type; },
      get velocity() { const v = body.linvel(); return { x: v.x, y: v.y, z: v.z }; },
      setVelocity(x, y, z) { body.setLinvel({ x, y, z }, true); actor.vx = x; actor.vy = y; actor.vz = z; Object.assign(entry.last, { vx: x, vy: y, vz: z }); },
      push(x, y, z) { const m = body.mass(); body.applyImpulse({ x: x * m, y: y * m, z: z * m }, true); },
      spin(x, y, z) { const k = Math.PI / 180; body.setAngvel({ x: x * k, y: y * k, z: z * k }, true); },
      get onGround() {
        const p = body.translation();
        const hit = self.world.castRay(new RAPIER.Ray({ x: p.x, y: p.y, z: p.z }, { x: 0, y: -1, z: 0 }), halfY + 0.12, true, undefined, undefined, collider);
        return !!hit;
      },
      remove() { self.remove(actor); },
    };
    const entry: Entry = { actor, body, collider, type, handle, last: this.snapshot(actor) };
    actor.physicsDriven = type !== 'kinematic';
    this.entries.set(actor, entry);
    return handle;
  }

  /** The physics body of an actor, if it has one. */
  bodyOf(a: Actor3D): RAPIER.RigidBody | undefined { return this.entries.get(a)?.body; }
  /** A body that never moves, for joining things to the world. */
  anchor(): RAPIER.RigidBody { return (this.anchorBody ??= this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed())); }
  join(a: Actor3D, b: Actor3D | null, kind: JointKind, o: Joint3DOptions = {}): Joint3D { return makeJoint(this, a, b, kind, o); }
  addCar(body: Actor3D, wheels: Actor3D[], o: CarOptions, half: Vec3Like) {
    const { car, entry } = makeCar(this, body, wheels, o, half);
    this.vehicles.push(entry);
    return car;
  }

  private shapeFor(actor: Actor3D, o: Body3DOptions, type: string): RAPIER.ColliderDesc {
    const s = actor.obj.scale;
    const info = actor.shapeInfo;
    const want = o.shape ?? (info ? (info.kind === 'ball' ? 'ball' : info.kind) : type === 'static' ? 'mesh' : 'hull');
    const R = RAPIER.ColliderDesc;
    if (info && want === info.kind) {
      switch (info.kind) {
        case 'box': return R.cuboid((info.x * s.x) / 2, (info.y * s.y) / 2, (info.z * s.z) / 2);
        case 'ball': return R.ball(info.r * Math.max(s.x, s.y, s.z));
        case 'capsule': return R.capsule((info.h * s.y) / 2, info.r * Math.max(s.x, s.z));
        case 'cylinder': return R.cylinder((info.h * s.y) / 2, info.r * Math.max(s.x, s.z));
        case 'cone': return R.cone((info.h * s.y) / 2, info.r * Math.max(s.x, s.z));
      }
    }
    // From the actor's triangles (in its own space, with its scale).
    const pts: number[] = [], idx: number[] = [];
    actor.obj.updateWorldFromRoot();
    const inv = new Float32Array(16);
    const rootInv = invertRigid(actor.obj.worldMatrix, inv);
    actor.obj.traverse((n) => {
      if (!(n instanceof Mesh)) return;
      const base = pts.length / 3;
      const p = n.geometry.position;
      const m = n.worldMatrix;
      for (let i = 0; i < p.length; i += 3) {
        // To the actor's space without its rotation and position, but keeping scale.
        const wx = m[0] * p[i] + m[4] * p[i + 1] + m[8] * p[i + 2] + m[12];
        const wy = m[1] * p[i] + m[5] * p[i + 1] + m[9] * p[i + 2] + m[13];
        const wz = m[2] * p[i] + m[6] * p[i + 1] + m[10] * p[i + 2] + m[14];
        pts.push(
          rootInv[0] * wx + rootInv[4] * wy + rootInv[8] * wz + rootInv[12],
          rootInv[1] * wx + rootInv[5] * wy + rootInv[9] * wz + rootInv[13],
          rootInv[2] * wx + rootInv[6] * wy + rootInv[10] * wz + rootInv[14],
        );
      }
      const ix = n.geometry.index;
      if (ix) for (let i = 0; i < ix.length; i++) idx.push(ix[i] + base);
      else for (let i = 0; i < p.length / 3; i++) idx.push(i + base);
    });
    const b = worldBox(actor.obj) ?? { min: new Vec3(-0.5, -0.5, -0.5), max: new Vec3(0.5, 0.5, 0.5) };
    const fallback = () => R.cuboid(Math.max(0.05, (b.max.x - b.min.x) / 2), Math.max(0.05, (b.max.y - b.min.y) / 2), Math.max(0.05, (b.max.z - b.min.z) / 2));
    if (!pts.length || want === 'box') return fallback();
    if (want === 'mesh' && type !== 'dynamic') return R.trimesh(new Float32Array(pts), new Uint32Array(idx));
    if (want === 'ball') return R.ball(Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) / 2);
    return R.convexHull(new Float32Array(pts)) ?? fallback();
  }

  private snapshot(a: Actor3D) {
    return { x: a.x, y: a.y, z: a.z, vx: a.vx, vy: a.vy, vz: a.vz, rx: a.rx, ry: a.ry, rz: a.rz };
  }

  remove(actor: Actor3D): void {
    this.links.get(actor)?.remove();
    this.floating.delete(actor);
    this.gates.get(actor)?.handle.remove();
    this.falls.get(actor)?.handle.cancel();
    this.grips.get(actor)?.handle.release();
    const character = this.characters.get(actor);
    if (character) {
      this.byCollider.delete(character.collider.handle);
      this.characters.delete(actor);
      character.dispose();
    }
    const e = this.entries.get(actor);
    if (!e) return;
    this.byCollider.delete(e.collider.handle);
    this.world.removeRigidBody(e.body);
    actor.physicsDriven = false;
    this.entries.delete(actor);
  }

  step(dt: number): void {
    if (!Number.isFinite(dt) || dt < 0) throw RangeError('Invalid simulation time');
    this.steps = 0;
    if (this.paused) return;
    for (const e of this.entries.values()) {
      const a = e.actor;
      if (!a.alive) { this.remove(a); continue; }
      if (e.type === 'kinematic') {
        e.body.setNextKinematicTranslation({ x: a.x, y: a.y, z: a.z });
        const q = quat.fromEuler(quat.create(), a.rx * Math.PI / 180, a.ry * Math.PI / 180, a.rz * Math.PI / 180);
        e.body.setNextKinematicRotation({ x: q[0], y: q[1], z: q[2], w: q[3] });
        continue;
      }
      const l = e.last;
      // Moves the game made itself (teleport, new speed, turn) go into physics first.
      if (a.x !== l.x || a.y !== l.y || a.z !== l.z) e.body.setTranslation({ x: a.x, y: a.y, z: a.z }, true);
      if (a.vx !== l.vx || a.vy !== l.vy || a.vz !== l.vz) e.body.setLinvel({ x: a.vx, y: a.vy, z: a.vz }, true);
      if (a.rx !== l.rx || a.ry !== l.ry || a.rz !== l.rz) {
        const q = quat.fromEuler(quat.create(), a.rx * Math.PI / 180, a.ry * Math.PI / 180, a.rz * Math.PI / 180);
        e.body.setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }, true);
      }
    }
    this.dropped += Math.max(0,this.acc+dt-STEP*5);
    this.acc = Math.min(this.acc + dt, STEP * 5);
    if (this.vehicles.length) this.vehicles = this.vehicles.filter((v) => {
      if (!v.dead()) return true;
      try { this.world.removeVehicleController(v.ctrl); } catch { /* already gone */ }
      return false;
    });
    while (this.acc >= STEP) {
      this.steps++;
      for (const tick of this.floating.values()) tick();
      for (const v of this.vehicles) v.ctrl.updateVehicle(STEP);
      for (const [owner, grip] of this.grips) if (owner === grip.actor) grip.tick(STEP, this.gravity);
      for (const gate of this.gates.values()) gate.tick(STEP);
      this.world.step(this.events);
      if (this.fragile.size) {
        const broken = new Set<PhysicsLinkGroup>();
        this.events.drainContactForceEvents(event => {
          const a = this.fragile.get(event.collider1()), b = this.fragile.get(event.collider2());
          if (a?.group === b?.group) return;
          const force = event.totalForceMagnitude();
          if (a && force >= a.force) broken.add(a.group);
          if (b && force >= b.force) broken.add(b.group);
        });
        for (const group of broken) group.remove();
      }
      for (const [actor, character] of this.characters) {
        if (!actor.alive) this.remove(actor);
        else {
          const fall = this.falls.get(actor);
          if (fall) fall.tick(STEP);
          else character.tick(STEP);
        }
      }
      this.acc -= STEP;
      this.events.drainCollisionEvents((h1, h2, started) => {
        if (!started) return;
        const a = this.byCollider.get(h1), b = this.byCollider.get(h2);
        if (a && a.alive) a.onHit?.(b ?? null);
        if (b && b.alive) b.onHit?.(a ?? null);
      });
    }
    for (const e of this.entries.values()) {
      if (e.type === 'kinematic') continue;
      const sleeping = e.type === "dynamic" && e.body.isSleeping();
      if (sleeping && e.slept) continue;
      e.slept = sleeping;
      const p = e.body.translation(), v = e.body.linvel(), r = e.body.rotation();
      const a = e.actor;
      a.obj.position.set(p.x, p.y, p.z);
      a.vx = v.x; a.vy = v.y; a.vz = v.z;
      a.obj.quaternion[0] = r.x; a.obj.quaternion[1] = r.y; a.obj.quaternion[2] = r.z; a.obj.quaternion[3] = r.w;
      a.obj.useQuaternion = true;
      quat.toEuler(a.obj.quaternion, a.obj.rotation);
      const l = e.last;
      l.x=a.x; l.y=a.y; l.z=a.z; l.vx=a.vx; l.vy=a.vy; l.vz=a.vz;
      l.rx=a.rx; l.ry=a.ry; l.rz=a.rz;
    }
    for (const v of this.vehicles) v.sync();
    if (this.debugLine) {
      const { vertices } = this.world.debugRender();
      this.debugLine.geometry = new Geometry(new Float32Array(vertices));
    }
  }

  dispose(): void {
    for (const group of this.links.values()) group.remove();
    this.floating.clear();
    for (const gate of this.gates.values()) gate.handle.remove();
    for (const actor of this.characters.keys()) this.remove(actor);
    this.debug(false);
    for (const a of this.entries.keys()) a.physicsDriven = false;
    this.world.free();
    this.events.free();
  }
}

/** Inverse of a matrix made of position + rotation + scale, keeping the scale (so shapes keep their size). */
function invertRigid(m: Float32Array, out: Float32Array): Float32Array {
  // Columns are rotation × scale; remove the rotation and position only.
  const sx = Math.hypot(m[0], m[1], m[2]) || 1, sy = Math.hypot(m[4], m[5], m[6]) || 1, sz = Math.hypot(m[8], m[9], m[10]) || 1;
  // Rotation part R (columns normalised); inverse = Rᵀ.
  const r = [m[0] / sx, m[1] / sx, m[2] / sx, m[4] / sy, m[5] / sy, m[6] / sy, m[8] / sz, m[9] / sz, m[10] / sz];
  out.fill(0);
  out[0] = r[0]; out[4] = r[1]; out[8] = r[2];
  out[1] = r[3]; out[5] = r[4]; out[9] = r[5];
  out[2] = r[6]; out[6] = r[7]; out[10] = r[8];
  out[12] = -(r[0] * m[12] + r[1] * m[13] + r[2] * m[14]);
  out[13] = -(r[3] * m[12] + r[4] * m[13] + r[5] * m[14]);
  out[14] = -(r[6] * m[12] + r[7] * m[13] + r[8] * m[14]);
  out[15] = 1;
  return out;
}

export async function makePhysics3D(scene: Scene3D, opts: Physics3DOptions = {}): Promise<World3D> {
  await initPhysics3D();
  return new World3D(scene, opts);
}
