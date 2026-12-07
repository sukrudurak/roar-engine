import { AnimationMixer, Box3, LoopOnce, LoopRepeat, Mesh, Object3D, Sphere, Vector3 } from 'three';
import type { AnimationAction, AnimationClip, Material } from 'three';
import type { Scene3D } from './Scene3D';

const DEG = Math.PI / 180;

/** A 3D position or direction. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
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
  readonly spin: Vec3 = { x: 0, y: 0, z: 0 };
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
  onUpdate?: (dt: number, self: this) => void;
  /** Names of the animations inside a loaded model. */
  animations: string[] = [];

  scene!: Scene3D;

  private _radius?: number;
  private mixer?: AnimationMixer;
  /** @internal */
  clips: AnimationClip[] = [];
  private current?: AnimationAction;

  /** @internal */
  readonly obj: Object3D;

  /** @internal */
  constructor(obj: Object3D, clips: AnimationClip[] = []) {
    this.obj = obj;
    obj.userData.actor = this;
    if (clips.length) {
      this.clips = clips;
      this.animations = clips.map((c) => c.name);
      this.mixer = new AnimationMixer(obj);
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
  set rx(v: number) { this.obj.rotation.x = v * DEG; }
  get ry() { return this.obj.rotation.y / DEG; }
  set ry(v: number) { this.obj.rotation.y = v * DEG; }
  get rz() { return this.obj.rotation.z / DEG; }
  set rz(v: number) { this.obj.rotation.z = v * DEG; }

  // ---------- Size and look ----------
  /** Same scale on x, y and z. */
  get scale() { return this.obj.scale.x; }
  set scale(v: number) { this.obj.scale.set(v, v, v); this._radius = undefined; }

  /** Stretch the actor on each axis. */
  stretch(x: number, y: number, z: number): this {
    this.obj.scale.set(x, y, z);
    this._radius = undefined;
    return this;
  }

  get visible() { return this.obj.visible; }
  set visible(v: boolean) { this.obj.visible = v; }

  /** Change the colour of a shape, e.g. actor.color = '#ff4d6d'. */
  set color(c: number | string) {
    this.eachMaterial((m: any) => m.color?.set(c));
  }

  /** See-through amount: 1 = solid, 0 = invisible. */
  set opacity(v: number) {
    this.eachMaterial((m: any) => {
      m.transparent = v < 1;
      m.opacity = v;
    });
  }

  /** Make the actor glow (looks great with scene.bloom()). */
  glow(color: number | string, strength = 1): this {
    this.eachMaterial((m: any) => {
      m.emissive?.set(color);
      if ('emissiveIntensity' in m) m.emissiveIntensity = strength;
    });
    return this;
  }

  /** Should this actor cast and receive shadows? */
  shadows(cast = true, receive = true): this {
    this.obj.traverse((o: any) => {
      if (o.isMesh) {
        o.castShadow = cast;
        o.receiveShadow = receive;
      }
    });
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

  // ---------- Space helpers ----------
  /** The size of the actor's "bubble" used for overlaps(). */
  get radius(): number {
    if (this._radius === undefined) {
      const box = new Box3().setFromObject(this.obj);
      const s = new Sphere();
      box.getBoundingSphere(s);
      this._radius = isFinite(s.radius) ? s.radius : 0.5;
    }
    return this._radius;
  }

  /** Set the "bubble" size yourself. */
  hitRadius(r: number): this {
    this._radius = r;
    return this;
  }

  /** Distance to another actor or point. */
  distanceTo(other: Actor3D | Vec3): number {
    const p = other instanceof Actor3D ? other.obj.position : other;
    return this.obj.position.distanceTo(new Vector3(p.x, p.y, p.z));
  }

  /** Do the two actors touch? (bubble check) */
  overlaps(other: Actor3D): boolean {
    if (!this.alive || !other.alive) return false;
    return this.distanceTo(other) < this.radius + other.radius;
  }

  /** Turn to face another actor or a point. */
  lookAt(target: Actor3D | Vec3): this {
    const p = target instanceof Actor3D ? target.obj.position : target;
    this.obj.lookAt(p.x, p.y, p.z);
    return this;
  }

  /** Turn left/right only (keeps the actor upright) to face a target. */
  faceTowards(target: Actor3D | Vec3): this {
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
    if (!this.mixer) return this;
    const clip = this.clips.find((c) => c.name === name) ?? this.clips[Number(name)];
    if (!clip) return this;
    const next = this.mixer.clipAction(clip);
    next.reset();
    next.setLoop(opts.loop === false ? LoopOnce : LoopRepeat, Infinity);
    next.clampWhenFinished = opts.loop === false;
    next.timeScale = opts.speed ?? 1;
    const fade = opts.fade ?? 0.2;
    if (this.current && this.current !== next) this.current.crossFadeTo(next, fade, false);
    next.play();
    this.current = next;
    return this;
  }

  /** Stop the current model animation. */
  stop(): this {
    this.current?.stop();
    this.current = undefined;
    return this;
  }

  /** Remove the actor from its scene. */
  destroy(): void {
    if (!this.alive) return;
    this.alive = false;
    this.scene?.remove(this);
  }

  /** @internal */
  step(dt: number, gravity: number, groundY: number | null): void {
    if (this.gravity) this.vy += gravity * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;
    this.obj.rotation.x += this.spin.x * DEG * dt;
    this.obj.rotation.y += this.spin.y * DEG * dt;
    this.obj.rotation.z += this.spin.z * DEG * dt;

    this.onGround = false;
    if (this.gravity && groundY !== null) {
      const bottom = this.footOffset();
      if (this.y - bottom <= groundY) {
        this.y = groundY + bottom;
        if (this.vy < 0) this.vy = Math.abs(this.vy) * this.bounce > 1 ? -this.vy * this.bounce : 0;
        this.onGround = true;
      }
    }

    this.mixer?.update(dt);
    this.onUpdate?.(dt, this);
  }

  private _foot?: number;
  /** Distance from the actor's centre down to its lowest point. */
  private footOffset(): number {
    if (this._foot === undefined) {
      const box = new Box3().setFromObject(this.obj);
      this._foot = isFinite(box.min.y) ? this.y - box.min.y : 0;
    }
    return this._foot;
  }

  private eachMaterial(fn: (m: Material) => void): void {
    this.obj.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach(fn);
    });
  }
}
