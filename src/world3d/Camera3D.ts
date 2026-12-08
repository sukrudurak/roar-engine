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

  /** @internal */
  update(dt: number): void {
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
      this.cam.position.x += (Math.random() - 0.5) * p;
      this.cam.position.y += (Math.random() - 0.5) * p;
    }
  }
}
