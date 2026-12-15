import { finish, type Finish } from '../engine3d/finish';
import { Vec3, DEG, colorToLinear } from '../engine3d/math';
import { InstancedMesh, Line, Mesh, Node3D, Points, StandardMaterial } from '../engine3d/scene';
import { AnimationPlayer, type Clip } from '../engine3d/animation';
import type { Scene3D } from './Scene3D';

/** A 3D position or direction. */
export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}
export type { Vec3Like as Vec3 };

/** @internal World-space box around a node and everything inside it. */
export function worldBox(node: Node3D): { min: Vec3; max: Vec3 } | null {
  node.updateWorldFromRoot();
  const min = new Vec3(Infinity, Infinity, Infinity), max = new Vec3(-Infinity, -Infinity, -Infinity);
  let any = false;
  node.traverse((n) => {
    if (!(n instanceof Mesh || n instanceof Line || n instanceof Points)) return;
    const g = n.geometry;
    if (!g.vertexCount) return;
    const batch = n instanceof InstancedMesh ? n : undefined;
    const p = new Vec3();
    for (let i = 0; i < (batch?.count ?? 1); i++) {
      const m = batch?.instanceMatrix.subarray(i * 16, i * 16 + 16);
      any = true;
      for (const x of [g.min.x, g.max.x]) for (const y of [g.min.y, g.max.y]) for (const z of [g.min.z, g.max.z]) {
        p.set(x, y, z);
        if (m) p.applyMat4(m);
        p.applyMat4(n.worldMatrix);
        min.set(Math.min(min.x, p.x), Math.min(min.y, p.y), Math.min(min.z, p.z));
        max.set(Math.max(max.x, p.x), Math.max(max.y, p.y), Math.max(max.z, p.z));
      }
    }
  });
  return any ? { min, max } : null;
}

/**
 * Actor3D — anything that lives in a 3D scene: a player, a gem, a tree, a light.
 *
 * Positions are in "units" (think metres). Rotations are in DEGREES.
 */
export class Actor3D {
  /** Velocity in units per second. */
  vx = 0;
  vy = 0;
  vz = 0;
  /** Spin speed in degrees per second, e.g. actor.spin.y = 90 */
  readonly spin: Vec3Like = { x: 0, y: 0, z: 0 };
  /** Turn on to make the actor fall and land on the ground. */
  gravity = false;
  /** How bouncy the actor is when it lands (0 = no bounce, 1 = super bouncy). */
  bounce = 0;
  /** True while the actor is standing on the ground (needs gravity). */
  onGround = false;
  /** Extra values you want to keep on this actor (score, health...). */
  data: Record<string, unknown> = {};
  readonly tags = new Set<string>();
  alive = true;
  /** Your own logic for this actor, called every frame. */
  onUpdate?(dt: number, self: this): void;
  /** Called when this actor's physics body bumps into another actor (or the ground: null). Needs physics(). */
  onHit?: (other: Actor3D | null) => void;
  /** @internal true while a physics body moves this actor (so step() does not move it again) */
  physicsDriven = false;
  /** @internal the shape it was made as, for physics */
  shapeInfo?: import('./physics3d').ShapeInfo;
  /** Names of the animations inside a loaded model. */
  animations: string[] = [];

  scene!: Scene3D;

  /** @internal */
  readonly obj: Node3D;
  /** @internal */
  clips: Clip[] = [];
  /** @internal */
  player?: AnimationPlayer;
  private _radius?: number;
  private _foot?: number;

  /** @internal */
  constructor(obj: Node3D, clips: Clip[] = []) {
    this.obj = obj;
    obj.userData.actor = this;
    if (clips.length) {
      this.clips = clips;
      this.animations = clips.map((c) => c.name);
      this.player = new AnimationPlayer();
    }
  }

  // ---------- Position ----------
  get x() { return this.obj.position.x; }
  set x(v: number) { this.obj.position.x = v; }
  get y() { return this.obj.position.y; }
  set y(v: number) { this.obj.position.y = v; }
  get z() { return this.obj.position.z; }
  set z(v: number) { this.obj.position.z = v; }

  /** Move to a new position in one go. */
  moveTo(x: number, y: number, z: number): this {
    this.obj.position.set(x, y, z);
    return this;
  }

  // ---------- Rotation (degrees) ----------
  get rx() { return this.obj.rotation.x / DEG; }
  set rx(v: number) { this.obj.rotation.x = v * DEG; this.obj.useQuaternion = false; }
  get ry() { return this.obj.rotation.y / DEG; }
  set ry(v: number) { this.obj.rotation.y = v * DEG; this.obj.useQuaternion = false; }
  get rz() { return this.obj.rotation.z / DEG; }
  set rz(v: number) { this.obj.rotation.z = v * DEG; this.obj.useQuaternion = false; }

  // ---------- Size and look ----------
  /** Same scale on x, y and z. */
  get scale() { return this.obj.scale.x; }
  set scale(v: number) { this.obj.scale.set(v, v, v); this._radius = undefined; this._foot = undefined; }

  /** Stretch the actor on each axis. */
  stretch(x: number, y: number, z: number): this {
    this.obj.scale.set(x, y, z);
    this._radius = undefined;
    this._foot = undefined;
    return this;
  }

  get visible() { return this.obj.visible; }
  set visible(v: boolean) { this.obj.visible = v; }

  /** Change the colour of a shape, e.g. actor.color = '#ff4d6d'. */
  set color(c: number | string) {
    const lin = colorToLinear(c);
    this.eachMesh((m) => { m.material.color = [...lin] as [number, number, number]; });
  }

  /** See-through amount: 1 = solid, 0 = invisible. */
  set opacity(v: number) {
    this.eachMesh((m) => { m.material.opacity = v; m.material.transparent = v < 1; });
  }

  /** Adjust just this actor, even if another actor shares its original material. */
  finish(settings: Finish): this {
    this.eachMesh(mesh => {
      const value = finish(settings, mesh.material.finish);
      if (value !== mesh.material.finish) mesh.material = Object.assign(new StandardMaterial(), mesh.material, { finish: value });
    });
    return this;
  }

  /** Make the actor glow (looks great with scene.bloom()). */
  glow(color: number | string, strength = 1): this {
    const lin = colorToLinear(color);
    this.eachMesh((m) => { m.material.emissive = [...lin] as [number, number, number]; m.material.emissiveIntensity = strength; });
    return this;
  }

  /** Should this actor cast and receive shadows? */
  shadows(cast = true, receive = true): this {
    this.obj.traverse((n) => { if (n instanceof Mesh) { n.castShadow = cast; n.receiveShadow = receive; } });
    return this;
  }

  // ---------- Tags ----------
  tag(...names: string[]): this {
    names.forEach((n) => this.tags.add(n));
    return this;
  }

  is(name: string): boolean {
    return this.tags.has(name);
  }

  /** Clear cached measurements after editing local geometry or instances. */
  invalidateBounds(): void { this._radius = this._foot = undefined; }

  // ---------- Space helpers ----------
  /** The size of the actor's "bubble" used for overlaps(). */
  get radius(): number {
    if (this._radius === undefined) {
      const box = worldBox(this.obj);
      this._radius = box ? box.max.clone().sub(box.min).length() / 2 : 0.5;
    }
    return this._radius;
  }

  /** Set the "bubble" size yourself. */
  hitRadius(r: number): this {
    this._radius = r;
    return this;
  }

  /** Distance to another actor or point. */
  distanceTo(other: Actor3D | Vec3Like): number {
    const p = other instanceof Actor3D ? other.obj.position : other;
    return this.obj.position.distanceTo(p);
  }

  /** Do the two actors touch? (bubble check) */
  overlaps(other: Actor3D): boolean {
    if (!this.alive || !other.alive) return false;
    return this.distanceTo(other) < this.radius + other.radius;
  }

  /** Turn to face another actor or a point. */
  lookAt(target: Actor3D | Vec3Like): this {
    const p = target instanceof Actor3D ? target.obj.position : target;
    this.obj.lookAt(p.x, p.y, p.z);
    return this;
  }

  /** Turn left/right only (keeps the actor upright) to face a target. */
  faceTowards(target: Actor3D | Vec3Like): this {
    const p = target instanceof Actor3D ? target.obj.position : target;
    this.ry = Math.atan2(p.x - this.x, p.z - this.z) / DEG;
    return this;
  }

  /** Move forward in the direction the actor is facing (its ry). */
  moveForward(distance: number): this {
    const a = this.obj.rotation.y;
    this.x += Math.sin(a) * distance;
    this.z += Math.cos(a) * distance;
    return this;
  }

  // ---------- Model animations ----------
  /** Play an animation from a loaded model, e.g. actor.play('Run'). */
  play(name: string, opts: { loop?: boolean; fade?: number; speed?: number } = {}): this {
    if (!this.player) return this;
    const clip = this.clips.find((c) => c.name === name) ?? this.clips[Number(name)];
    if (!clip) {
      console.warn(`[Roar.js] No animation called "${name}". This model has: ${this.animations.join(', ') || 'none'}`);
      return this;
    }
    this.player.play(clip, opts);
    return this;
  }

  /** Stop the current model animation. */
  stop(): this {
    this.player?.stop();
    return this;
  }

  /** Remove the actor from its scene. */
  destroy(): void {
    if (!this.alive) return;
    this.alive = false;
    this.scene?.remove(this);
  }

  /** @internal */
  private _hideSkeleton?: () => void;
  /**
   * Show the bones of a rigged character as lines drawn on top (great for checking a rig). Call again with false to hide.
   */
  async showSkeleton(on = true, color: number | string = '#3ee6b0'): Promise<this> {
    this._hideSkeleton?.();
    this._hideSkeleton = undefined;
    if (on) {
      const [{ skeletonView }, { colorToLinear }] = await Promise.all([import('./rigtools'), import('../engine3d/math')]);
      this._hideSkeleton = skeletonView(this, colorToLinear(color) as [number, number, number]);
    }
    return this;
  }

  /**
   * Give this actor a real physics body (it falls, bounces, stacks and gets pushed). Turns the scene's physics on
   * if needed. Returns { velocity, setVelocity, push, spin, onGround, remove }.
   *
   * ```js
   * const body = await crate.physics({ bounce: 0.3 });
   * body.push(0, 6, 0);    // jump
   * ```
   */
  async physics(opts: import('./physics3d').Body3DOptions = {}): Promise<import('./physics3d').Body3D> {
    const world = await this.scene.physicsWorld();
    this.body = world.add(this, opts);
    return this.body;
  }

  /** The physics body, once physics() has been called (push, setVelocity, …). */
  body?: import('./physics3d').Body3D;

  step(dt: number, gravity: number, groundY: number | null): void {
    if (this.physicsDriven) {
      this.player?.update(dt);
      this.onUpdate?.(dt, this);
      return;
    }
    if (this.gravity) this.vy += gravity * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;
    if (this.spin.x || this.spin.y || this.spin.z) {
      if (this.obj.useQuaternion) {
        // Keep model rotations stable: switch to angles once spinning.
        this.obj.useQuaternion = false;
      }
      this.obj.rotation.x += this.spin.x * DEG * dt;
      this.obj.rotation.y += this.spin.y * DEG * dt;
      this.obj.rotation.z += this.spin.z * DEG * dt;
    }

    this.onGround = false;
    if (this.gravity && groundY !== null) {
      const bottom = this.footOffset();
      if (this.y - bottom <= groundY) {
        this.y = groundY + bottom;
        if (this.vy < 0) this.vy = Math.abs(this.vy) * this.bounce > 1 ? -this.vy * this.bounce : 0;
        this.onGround = true;
      }
    }

    this.player?.update(dt);
    this.onUpdate?.(dt, this);
  }

  /** Distance from the actor's centre down to its lowest point. */
  private footOffset(): number {
    if (this._foot === undefined) {
      const box = worldBox(this.obj);
      this._foot = box ? this.y - box.min.y : 0;
    }
    return this._foot;
  }

  private eachMesh(fn: (m: Mesh) => void): void {
    this.obj.traverse((n) => { if (n instanceof Mesh) fn(n); });
  }
}

