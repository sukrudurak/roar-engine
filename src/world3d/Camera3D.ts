import { Vec3 } from '../engine3d/math';
import { Camera } from '../engine3d/scene';
import type { Actor3D, Vec3Like } from './Actor3D';

export interface FollowOptions {
  /** How far behind the target (default 8). */
  distance?: number;
  /** How high above the target (default 4). */
  height?: number;
  /** 0 = very soft, 1 = instant (default 0.1). */
  smooth?: number;
  /** Stay behind the target when it turns (default false). */
  behind?: boolean;
}

/** @internal Something that can drive the camera (e.g. orbit controls). */
export interface CameraDriver {
  enabled: boolean;
  target: Vec3;
  update(dt: number): void;
  dispose(): void;
}

/**
 * Camera3D — the eye that looks at your 3D world.
 */
export class Camera3D {
  /** @internal */
  readonly cam: Camera;
  /** @internal */
  orbitControls?: CameraDriver;

  private target?: Actor3D;
  private followOpts: Required<FollowOptions> = { distance: 8, height: 4, smooth: 0.1, behind: false };
  private shakeTime = 0;
  private shakePower = 0;
  private lookPoint = new Vec3();
  private hand = { power: 0, t: Math.random() * 100, x: 0, y: 0 };
  /** @internal where the focus blur is sharp, worked out each frame (see focusOn) */
  focusGoal: Actor3D | number | null = null;
  /** @internal */
  focusSpeed = 1;
  /** @internal */
  focusNow = -1;
  /** @internal switches the focus effect on (set by the scene) */
  onFocusStart?: () => void;

  /** @internal */
  constructor(aspect: number) {
    this.cam = new Camera(aspect);
    this.cam.position.set(0, 6, 12);
    this.cam.lookAt(0, 0, 0);
  }

  get x() { return this.cam.position.x; }
  set x(v: number) { this.cam.position.x = v; }
  get y() { return this.cam.position.y; }
  set y(v: number) { this.cam.position.y = v; }
  get z() { return this.cam.position.z; }
  set z(v: number) { this.cam.position.z = v; }

  /** Field of view in degrees (how wide the camera sees). Default 60. */
  get fov() { return this.cam.fov; }
  set fov(v: number) { this.cam.fov = v; }

  /** Put the camera somewhere. */
  moveTo(x: number, y: number, z: number): this {
    this.cam.position.set(x, y, z);
    this.cam.updateWorld();
    return this;
  }

  /** Point the camera at an actor or a position. */
  lookAt(target: Actor3D | Vec3Like | number, y = 0, z = 0): this {
    if (typeof target === 'number') this.lookPoint.set(target, y, z);
    else if ('obj' in target) this.lookPoint.copy(target.obj.position);
    else this.lookPoint.set(target.x, target.y, target.z);
    this.cam.updateWorld();
    this.cam.lookAt(this.lookPoint.x, this.lookPoint.y, this.lookPoint.z);
    this.orbitControls?.target.copy(this.lookPoint);
    return this;
  }

  /** Follow an actor around, like a third-person game. */
  follow(actor: Actor3D, opts: FollowOptions = {}): this {
    this.target = actor;
    this.followOpts = { ...this.followOpts, ...opts };
    return this;
  }

  /** Stop following. */
  unfollow(): this {
    this.target = undefined;
    return this;
  }

  /** Shake the camera. power is in units. */
  shake(power = 0.3, seconds = 0.25): this {
    this.shakePower = power;
    this.shakeTime = seconds;
    return this;
  }

  /**
   * Choose a lens like a film camera, in millimetres: 18 = very wide, 35 = natural, 50 = like the eye,
   * 85 = portrait, 200 = long zoom. (It sets the field of view for a full-frame camera.)
   */
  lens(mm: number): this {
    this.cam.fov = (2 * Math.atan(12 / Math.max(1, mm)) * 180) / Math.PI;
    this.cam.updateProjection();
    return this;
  }

  /**
   * Make an actor (or a distance) sharp and the rest soft, and move the focus smoothly when it changes
   * ("rack focus"). `seconds` = how long the change takes. Switches the focus effect on.
   */
  focusOn(target: Actor3D | number, seconds = 0.8): this {
    this.focusGoal = target;
    this.focusSpeed = Math.max(0.01, seconds);
    this.onFocusStart?.();
    return this;
  }

  /** A gentle sway, as if the camera were held by hand. 0 = off; 1 = normal; 3 = nervous. */
  handheld(power = 1): this {
    this.hand.power = power;
    return this;
  }

  /** This frame's shake offset (taken away again next frame). */
  private shook = { x: 0, y: 0 };

  /** @internal */
  update(dt: number): void {
    // Take last frame's hand-held sway and shake away before anything else moves the camera, so neither
    // leaves the camera somewhere else when it stops.
    this.cam.position.x -= this.hand.x + this.shook.x;
    this.cam.position.y -= this.hand.y + this.shook.y;
    this.hand.x = this.hand.y = this.shook.x = this.shook.y = 0;
    const t = this.target;
    if (t && t.alive) {
      const o = this.followOpts;
      const angle = o.behind ? t.obj.rotation.y : 0;
      const want = new Vec3(t.x - Math.sin(angle) * o.distance, t.y + o.height, t.z - Math.cos(angle) * o.distance);
      const k = 1 - Math.pow(1 - Math.min(Math.max(o.smooth, 0), 1), dt * 60);
      this.cam.position.lerp(want, k);
      this.lookPoint.lerp(t.obj.position as Vec3, k);
      this.cam.updateWorld();
      this.cam.lookAt(this.lookPoint.x, this.lookPoint.y, this.lookPoint.z);
    }
    this.orbitControls?.update(dt);
    if (this.shakeTime > 0) {
      this.shakeTime -= dt;
      const p = this.shakePower;
      this.shook.x = (Math.random() - 0.5) * p;
      this.shook.y = (Math.random() - 0.5) * p;
      this.cam.position.x += this.shook.x;
      this.cam.position.y += this.shook.y;
    }
    if (this.hand.power > 0) {
      const h = this.hand;
      h.t += dt;
      const k = 0.02 * h.power;
      h.x = (Math.sin(h.t * 1.1) + Math.sin(h.t * 2.7 + 1.3) * 0.5) * k;
      h.y = (Math.sin(h.t * 1.7 + 0.4) + Math.sin(h.t * 3.9) * 0.4) * k * 0.8;
      this.cam.position.x += h.x;
      this.cam.position.y += h.y;
    }
    // Rack focus: glide towards the wanted distance.
    if (this.focusGoal !== null) {
      const g = this.focusGoal;
      const want = typeof g === 'number' ? g : this.cam.worldPosition().sub(g.obj.worldPosition()).length();
      if (this.focusNow < 0) this.focusNow = want;
      const k = 1 - Math.exp(-dt * 4 / this.focusSpeed);
      this.focusNow += (want - this.focusNow) * k;
    }
  }
}
