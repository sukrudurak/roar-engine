/**
 * Real 2D physics (Rapier, built in). Downloaded the first time a game calls
 * scene.physics() or actor.physics() — about 1 MB, so only physics games pay for it.
 * @internal
 */
import RAPIER from '@dimforge/rapier2d-compat';
import { Graphics } from 'pixi.js';
import type { Actor, Behaviour } from '../Actor';
import type { Scene } from '../Scene';
import type { PhysicsBody, PhysicsBodyOptions, PhysicsOptions, PhysicsWorld, TileMap } from '../types2d';

let ready: Promise<void> | undefined;
/** Start the physics engine once for the whole page. */
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

interface Entry {
  actor: Actor;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  type: 'dynamic' | 'static' | 'kinematic';
  /** What we last wrote onto the actor, to notice when the game moves it itself. */
  last: { x: number; y: number; vx: number; vy: number; rotation: number };
  handle: PhysicsBody;
  stub?: Behaviour;
}

const STEP = 1 / 60;

class World2D implements PhysicsWorld {
  readonly world: RAPIER.World;
  private events = new RAPIER.EventQueue(true);
  private entries = new Map<Actor, Entry>();
  private byCollider = new Map<number, Actor | null>();
  private mapBodies = new Map<TileMap, RAPIER.RigidBody>();
  private acc = 0;
  private debugView?: Graphics;
  paused = false;

  constructor(private scene: Scene, private opts: Required<PhysicsOptions>) {
    this.world = new RAPIER.World({ x: 0, y: opts.gravity / opts.scale });
    this.world.timestep = STEP;
    for (const m of scene.maps) this.addMap(m);
  }

  get gravity() { return this.world.gravity.y * this.opts.scale; }
  set gravity(v: number) { this.world.gravity = { x: 0, y: v / this.opts.scale }; }

  debug(on = true): void {
    if (on && !this.debugView) {
      this.debugView = new Graphics();
      this.scene.world.addChild(this.debugView);
    } else if (!on && this.debugView) {
      this.debugView.destroy();
      this.debugView = undefined;
    }
  }

  /** Solid tiles become fixed walls (rows of tiles are joined to keep it fast). */
  addMap(map: TileMap): void {
    const old = this.mapBodies.get(map);
    if (old) this.world.removeRigidBody(old);
    const s = this.opts.scale;
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    for (let r = 0; r < map.rows; r++) {
      let start = -1;
      for (let c = 0; c <= map.cols; c++) {
        const solid = c < map.cols && map.isSolidAt(map.x + (c + 0.5) * map.size, map.y + (r + 0.5) * map.size);
        if (solid && start < 0) start = c;
        if (!solid && start >= 0) {
          const w = (c - start) * map.size, h = map.size;
          const cx = map.x + start * map.size + w / 2, cy = map.y + r * map.size + h / 2;
          const col = this.world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2 / s, h / 2 / s).setTranslation(cx / s, cy / s).setFriction(0.6), body);
          this.byCollider.set(col.handle, null);
          start = -1;
        }
      }
    }
    this.mapBodies.set(map, body);
  }

  removeMap(map: TileMap): void {
    const b = this.mapBodies.get(map);
    if (b) this.world.removeRigidBody(b);
    this.mapBodies.delete(map);
  }

  add(actor: Actor, o: PhysicsBodyOptions): PhysicsBody {
    this.remove(actor);
    const s = this.opts.scale;
    const type = o.type ?? 'dynamic';
    const desc = type === 'static' ? RAPIER.RigidBodyDesc.fixed() : type === 'kinematic' ? RAPIER.RigidBodyDesc.kinematicPositionBased() : RAPIER.RigidBodyDesc.dynamic();
    desc.setTranslation(actor.x / s, actor.y / s).setRotation(actor.rotation).setLinvel(actor.vx / s, actor.vy / s);
    if (o.fixedRotation) desc.lockRotations();
    if (o.fast) desc.setCcdEnabled(true);
    if (o.gravityScale !== undefined) desc.setGravityScale(o.gravityScale);
    if (o.damping) desc.setLinearDamping(o.damping);
    const body = this.world.createRigidBody(desc);

    const shape = o.shape ?? actor.shapeKind;
    const w = actor.width / s, h = actor.height / s;
    const cdesc = shape === 'circle' ? RAPIER.ColliderDesc.ball(Math.max(w, h) / 2) : RAPIER.ColliderDesc.cuboid(w / 2, h / 2);
    cdesc
      .setRestitution(o.bounce ?? 0.2)
      .setFriction(o.friction ?? 0.5)
      .setDensity(o.density ?? 1)
      .setSensor(!!o.sensor)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
    const collider = this.world.createCollider(cdesc, body);
    this.byCollider.set(collider.handle, actor);

    const self = this;
    const handle: PhysicsBody = {
      get type() { return type; },
      get velocity() { const v = body.linvel(); return { x: v.x * s, y: v.y * s }; },
      setVelocity(x: number, y: number) { body.setLinvel({ x: x / s, y: y / s }, true); actor.vx = x; actor.vy = y; entry.last.vx = x; entry.last.vy = y; },
      push(x: number, y: number) {
        const m = body.mass();
        body.applyImpulse({ x: (x / s) * m, y: (y / s) * m }, true);
      },
      spin(degreesPerSecond: number) { body.setAngvel((degreesPerSecond * Math.PI) / 180, true); },
      remove() { self.remove(actor); },
    };
    const entry: Entry = { actor, body, collider, type, handle, last: { x: actor.x, y: actor.y, vx: actor.vx, vy: actor.vy, rotation: actor.rotation } };
    // Dynamic and static bodies are moved by physics, not by vx / vy.
    if (type !== 'kinematic') {
      entry.stub = { name: 'physics' as any, options: { ...o }, enabled: true, moves: true, update() {}, stop: () => self.remove(actor) };
      actor.behaviours.push(entry.stub);
    }
    this.entries.set(actor, entry);
    return handle;
  }

  remove(actor: Actor): void {
    const e = this.entries.get(actor);
    if (!e) return;
    this.byCollider.delete(e.collider.handle);
    this.world.removeRigidBody(e.body);
    if (e.stub) {
      const i = actor.behaviours.indexOf(e.stub);
      if (i >= 0) actor.behaviours.splice(i, 1);
    }
    this.entries.delete(actor);
  }

  step(dt: number): void {
    if (this.paused) return;
    const s = this.opts.scale;
    // Moves the game made itself (teleport, new speed) go into physics first.
    for (const e of this.entries.values()) {
      const a = e.actor;
      if (e.type === 'kinematic') {
        e.body.setNextKinematicTranslation({ x: a.x / s, y: a.y / s });
        e.body.setNextKinematicRotation(a.rotation);
        continue;
      }
      if (a.x !== e.last.x || a.y !== e.last.y) e.body.setTranslation({ x: a.x / s, y: a.y / s }, true);
      if (a.rotation !== e.last.rotation) e.body.setRotation(a.rotation, true);
      if (a.vx !== e.last.vx || a.vy !== e.last.vy) e.body.setLinvel({ x: a.vx / s, y: a.vy / s }, true);
    }
    this.acc = Math.min(this.acc + dt, STEP * 5);
    while (this.acc >= STEP) {
      this.world.step(this.events);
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
      const p = e.body.translation(), v = e.body.linvel();
      const a = e.actor;
      a.x = p.x * s;
      a.y = p.y * s;
      a.rotation = e.body.rotation();
      a.vx = v.x * s;
      a.vy = v.y * s;
      e.last = { x: a.x, y: a.y, vx: a.vx, vy: a.vy, rotation: a.rotation };
    }
    if (this.debugView) this.drawDebug();
  }

  private drawDebug(): void {
    const g = this.debugView!;
    const s = this.opts.scale;
    const { vertices } = this.world.debugRender();
    g.clear();
    for (let i = 0; i < vertices.length; i += 4) g.moveTo(vertices[i] * s, vertices[i + 1] * s).lineTo(vertices[i + 2] * s, vertices[i + 3] * s);
    g.stroke({ width: 1.5, color: 0x3ee6b0 });
    this.scene.world.addChild(g);
  }

  dispose(): void {
    this.debug(false);
    this.world.free();
    this.events.free();
  }
}

export async function makePhysics(scene: Scene, opts: PhysicsOptions = {}): Promise<World2D> {
  await initPhysics();
  return new World2D(scene, { gravity: opts.gravity ?? 980, scale: opts.scale ?? 50 });
}
