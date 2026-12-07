/** The picture of an actor on screen (Roar's own type). */
export interface View {
  x: number;
  y: number;
  rotation: number;
  alpha: number;
  visible: boolean;
  readonly width: number;
  readonly height: number;
  scale: { x: number; y: number; set(x: number, y?: number): void };
  destroy(): void;
}
import type { Scene } from './Scene';

/**
 * Actor — anything that lives in a scene: a player, a coin, a label.
 *
 * It wraps a PixiJS display object and adds movement (vx, vy),
 * a simple hit box, tags and an optional update() of its own.
 */
export class Actor {
  /** Velocity in pixels per second. */
  vx = 0;
  vy = 0;
  /** Extra values you want to keep on this actor (score, health...). */
  data: Record<string, unknown> = {};
  /** Tags help you find groups of actors, for example scene.withTag('coin'). */
  readonly tags = new Set<string>();
  /** False after destroy(). */
  alive = true;
  /** Your own logic for this actor, called every frame. */
  onUpdate?: (dt: number, self: this) => void;

  scene!: Scene;

  constructor(public readonly view: View, private hitW?: number, private hitH?: number) {}

  get x() { return this.view.x; }
  set x(v: number) { this.view.x = v; }
  get y() { return this.view.y; }
  set y(v: number) { this.view.y = v; }

  get width() { return this.hitW ?? this.view.width; }
  get height() { return this.hitH ?? this.view.height; }

  get rotation() { return this.view.rotation; }
  set rotation(v: number) { this.view.rotation = v; }

  get visible() { return this.view.visible; }
  set visible(v: boolean) { this.view.visible = v; }

  get alpha() { return this.view.alpha; }
  set alpha(v: number) { this.view.alpha = v; }

  /** Set the same scale on x and y. */
  set scale(v: number) { this.view.scale.set(v); }
  get scale() { return this.view.scale.x; }

  tag(...names: string[]): this {
    names.forEach((n) => this.tags.add(n));
    return this;
  }

  is(name: string): boolean {
    return this.tags.has(name);
  }

  /** Set the hit box size (centred on the actor). */
  hitbox(w: number, h = w): this {
    this.hitW = w;
    this.hitH = h;
    return this;
  }

  /** Does this actor touch another actor? (Centred box check.) */
  overlaps(other: Actor): boolean {
    if (!this.alive || !other.alive) return false;
    return (
      Math.abs(this.x - other.x) * 2 < this.width + other.width &&
      Math.abs(this.y - other.y) * 2 < this.height + other.height
    );
  }

  /** Keep the actor fully inside the game area. */
  keepInside(width: number, height: number): this {
    const hw = this.width / 2;
    const hh = this.height / 2;
    this.x = Math.max(hw, Math.min(width - hw, this.x));
    this.y = Math.max(hh, Math.min(height - hh, this.y));
    return this;
  }

  /** Is the actor completely outside the game area? */
  isOffScreen(width: number, height: number, margin = 0): boolean {
    return (
      this.x + this.width / 2 < -margin ||
      this.x - this.width / 2 > width + margin ||
      this.y + this.height / 2 < -margin ||
      this.y - this.height / 2 > height + margin
    );
  }

  /** Remove the actor from its scene. */
  destroy(): void {
    if (!this.alive) return;
    this.alive = false;
    this.scene?.remove(this);
  }

  /** Called by the scene every frame. */
  step(dt: number): void {
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.onUpdate?.(dt, this);
  }
}
