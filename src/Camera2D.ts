import type { Actor } from './Actor';

export interface Follow2DOptions {
  /** 0 = very soft, 1 = instant (default 0.12). */
  smooth?: number;
  /** Look a little ahead or above the actor (pixels). */
  offsetX?: number;
  offsetY?: number;
  /** The actor can move this far from the centre before the camera moves (pixels). */
  deadzone?: number;
}

/**
 * Camera2D — which part of the world you see.
 *
 * x and y are the point in the middle of the screen.
 * By default it shows the game area exactly, so small games never need it.
 */
export class Camera2D {
  /** Middle of the view in world pixels. */
  x: number;
  y: number;
  /** 1 = normal, 2 = everything twice as big. */
  zoom = 1;

  private target?: Actor;
  private opts: Required<Follow2DOptions> = { smooth: 0.12, offsetX: 0, offsetY: 0, deadzone: 0 };
  private limits?: { x: number; y: number; w: number; h: number };
  private shakeTime = 0;
  private shakePower = 0;
  /** @internal Shake offset added this frame. */
  shakeX = 0;
  /** @internal */
  shakeY = 0;

  /** @internal */
  constructor(private screenW: number, private screenH: number) {
    this.x = screenW / 2;
    this.y = screenH / 2;
  }

  /** Follow an actor around the world. */
  follow(actor: Actor, opts: Follow2DOptions = {}): this {
    this.target = actor;
    this.opts = { ...this.opts, ...opts };
    return this;
  }

  /** Stop following. */
  unfollow(): this {
    this.target = undefined;
    return this;
  }

  /** Never show anything outside this area (e.g. the size of your level). */
  bounds(x: number, y: number, width: number, height: number): this {
    this.limits = { x, y, w: width, h: height };
    return this;
  }

  /** Remove the bounds again. */
  noBounds(): this {
    this.limits = undefined;
    return this;
  }

  /** @internal Has bounds been set? */
  get hasBounds(): boolean {
    return !!this.limits;
  }

  /** Jump straight to a point (no smoothing). */
  moveTo(x: number, y: number): this {
    this.x = x;
    this.y = y;
    this.clamp();
    return this;
  }

  /** Shake the camera. power is in pixels. */
  shake(power = 8, seconds = 0.25): this {
    this.shakePower = power;
    this.shakeTime = seconds;
    return this;
  }

  /** Turn a point on the screen (like input.pointer) into a point in the world. */
  toWorld(screenX: number, screenY: number): { x: number; y: number } {
    return {
      x: (screenX - this.screenW / 2) / this.zoom + this.x,
      y: (screenY - this.screenH / 2) / this.zoom + this.y,
    };
  }

  /** Turn a point in the world into a point on the screen. */
  toScreen(worldX: number, worldY: number): { x: number; y: number } {
    return {
      x: (worldX - this.x) * this.zoom + this.screenW / 2,
      y: (worldY - this.y) * this.zoom + this.screenH / 2,
    };
  }

  /** @internal */
  update(dt: number): void {
    const t = this.target;
    if (t && t.alive) {
      const o = this.opts;
      const wantX = t.x + o.offsetX;
      const wantY = t.y + o.offsetY;
      let dx = wantX - this.x;
      let dy = wantY - this.y;
      const dz = o.deadzone;
      if (dz > 0) {
        dx = Math.abs(dx) <= dz ? 0 : dx - Math.sign(dx) * dz;
        dy = Math.abs(dy) <= dz ? 0 : dy - Math.sign(dy) * dz;
      }
      const k = 1 - Math.pow(1 - Math.min(Math.max(o.smooth, 0), 1), dt * 60);
      this.x += dx * k;
      this.y += dy * k;
    }
    this.clamp();
    if (this.shakeTime > 0) {
      this.shakeTime -= dt;
      const p = this.shakeTime > 0 ? this.shakePower : 0;
      this.shakeX = (Math.random() - 0.5) * 2 * p;
      this.shakeY = (Math.random() - 0.5) * 2 * p;
    } else {
      this.shakeX = this.shakeY = 0;
    }
  }

  private clamp(): void {
    const b = this.limits;
    if (!b) return;
    const halfW = this.screenW / 2 / this.zoom;
    const halfH = this.screenH / 2 / this.zoom;
    this.x = b.w <= halfW * 2 ? b.x + b.w / 2 : Math.min(Math.max(this.x, b.x + halfW), b.x + b.w - halfW);
    this.y = b.h <= halfH * 2 ? b.y + b.h / 2 : Math.min(Math.max(this.y, b.y + halfH), b.y + b.h - halfH);
  }
}
