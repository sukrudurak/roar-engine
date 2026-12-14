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
import type { PhysicsBody, PhysicsBodyOptions } from './types2d';

/** Ready-made behaviours you can give an actor with actor.behave(name). */
export type BehaviourName = 'platformer' | 'eightDirection' | 'bullet' | 'wrap' | 'fade';

/** A behaviour working on an actor. Change its options at any time, e.g. b.options.speed = 400. */
export interface Behaviour {
  readonly name: BehaviourName;
  /** Its settings (speed, jump...). */
  options: Record<string, unknown>;
  /** Switch it off for a while (true = working). */
  enabled: boolean;
  /** Remove the behaviour from the actor. */
  stop(): void;
  /** @internal */
  update(dt: number): void;
  /** @internal True if this behaviour moves the actor itself. */
  readonly moves: boolean;
  /** Platformer only: jump now (handy for touch buttons). */
  jump?(): void;
}

/**
 * Actor — anything that lives in a scene: a player, a coin, a label.
 *
 * It holds a picture on screen and adds movement (vx, vy),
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
  onUpdate?(dt: number, self: this): void;
  /** Called when this actor's physics body bumps into another actor (or a wall: null). */
  onHit?(other: Actor | null): void;
  /** @internal The shape used by physics. */
  shapeKind: 'box' | 'circle' = 'box';
  /** True while standing on something (set by the platformer behaviour). */
  onGround = false;
  /** @internal */
  readonly behaviours: Behaviour[] = [];

  scene!: Scene;

  constructor(public readonly view: View, private hitW?: number, private hitH?: number) {}

  /** Where the actor was when it was removed (reading x and y stays safe afterwards). */
  private last?: { x: number; y: number; rotation: number; alpha: number; scale: number };

  get x() { return this.last ? this.last.x : this.view.x; }
  set x(v: number) { if (!this.last) this.view.x = v; }
  get y() { return this.last ? this.last.y : this.view.y; }
  set y(v: number) { if (!this.last) this.view.y = v; }

  get width() { return this.hitW ?? (this.last ? 0 : this.view.width); }
  get height() { return this.hitH ?? (this.last ? 0 : this.view.height); }

  get rotation() { return this.last ? this.last.rotation : this.view.rotation; }
  set rotation(v: number) { if (!this.last) this.view.rotation = v; }

  get visible() { return this.last ? false : this.view.visible; }
  set visible(v: boolean) { if (!this.last) this.view.visible = v; }

  get alpha() { return this.last ? this.last.alpha : this.view.alpha; }
  set alpha(v: number) { if (!this.last) this.view.alpha = v; }

  /** Set the same scale on x and y. */
  set scale(v: number) { if (!this.last) this.view.scale.set(this.flipX ? -v : v, v); }
  get scale() { return this.last ? this.last.scale : Math.abs(this.view.scale.x); }

  tag(...names: string[]): this {
    names.forEach((n) => this.tags.add(n));
    return this;
  }

  is(name: string): boolean {
    return this.tags.has(name);
  }

  /** Face left (true) or right (false) by mirroring the picture. */
  get flipX() { return !this.last && this.view.scale.x < 0; }
  set flipX(v: boolean) { if (!this.last) this.view.scale.x = Math.abs(this.view.scale.x) * (v ? -1 : 1); }

  /**
   * Give the actor a ready-made behaviour (downloads the first time):
   * 'platformer', 'eightDirection', 'bullet', 'wrap' or 'fade'.
   *
   * ```js
   * await player.behave('platformer', { speed: 250, jump: 520 });
   * ```
   */
  async behave(name: BehaviourName, options: Record<string, unknown> = {}): Promise<Behaviour> {
    return this.scene.addBehaviour(this, name, options);
  }

  /**
   * Give the actor real physics: it falls, bounces, slides and stacks (downloads the first time).
   *
   * ```js
   * await ball.physics({ bounce: 0.8 });
   * await floor.physics({ type: 'static' });
   * ```
   */
  async physics(options: PhysicsBodyOptions = {}): Promise<PhysicsBody> {
    const world = await this.scene.physics();
    return (world as any).add(this, options);
  }

  /** Keep the actor in the same place on the screen when the camera moves (scores, buttons, lives). */
  fixToScreen(): this {
    this.scene.toScreenLayer(this);
    return this;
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

  /** @internal Remember the last place before the picture is removed. */
  keepLastPlace(): void {
    if (!this.last) this.last = { x: this.view.x, y: this.view.y, rotation: this.view.rotation, alpha: this.view.alpha, scale: Math.abs(this.view.scale.x) };
  }

  /** @internal Called by the scene every frame. */
  step(dt: number): void {
    const mover = this.behaviours.find((b) => b.moves && b.enabled);
    if (mover) mover.update(dt);
    else {
      this.x += this.vx * dt;
      this.y += this.vy * dt;
    }
    for (const b of this.behaviours) if (b !== mover && b.enabled && this.alive) b.update(dt);
    if (this.alive) this.onUpdate?.(dt, this);
  }
}
