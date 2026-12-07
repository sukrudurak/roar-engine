import { Assets, Container, Graphics, Sprite, Text } from 'pixi.js';
import { Actor } from './Actor';
import type { Game } from './Game';
import type { Input } from './Input';
import { Tween, type TweenOptions } from './Tween';
import type { Playable, Timeline, Targets, AnimVars, TimelineVars } from './motion/Motion';
import { SceneMotion } from './motion/SceneMotion';


interface Timer {
  left: number;
  every: number;
  fn: () => void;
  repeat: boolean;
}

/**
 * Scene — one screen of your game (title, level, game over...).
 *
 * Extend it and fill in create() and update(dt).
 */
/** Text style for scene.text(). */
export interface TextStyle {
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: 'normal' | 'bold' | '100' | '200' | '300' | '400' | '500' | '600' | '700' | '800' | '900';
  fill?: number | string;
  letterSpacing?: number;
  /** Where x points to: 'left', 'center' (default) or 'right'. */
  align?: 'left' | 'center' | 'right';
}

export type TextActor = Actor & { set(v: string | number): void };

export class Scene {
  game!: Game;
  /** @internal */
  readonly stage = new Container();
  private actors: Actor[] = [];
  private tweens: Tween[] = [];
  private timers: Timer[] = [];
  private shakeTime = 0;
  private shakePower = 0;

  /** Runs once when the scene starts. Can be async (for loading pictures). */
  create(): void | Promise<void> {}

  /** Runs every frame. dt = seconds since the last frame (about 0.016). */
  update(_dt: number): void {}

  /** Runs when you leave the scene. */
  destroy(): void {}

  // ---------- Handy shortcuts ----------

  get input(): Input { return this.game.input; }
  get width(): number { return this.game.width; }
  get height(): number { return this.game.height; }

  // ---------- Adding things ----------

  /** Add an actor to this scene. */
  add<T extends Actor>(actor: T): T {
    actor.scene = this;
    this.actors.push(actor);
    this.stage.addChild(actor.view as Container);
    return actor;
  }

  /** A coloured rectangle, centred on x, y. */
  rect(x: number, y: number, w: number, h: number, color: number | string = 0xffffff, radius = 0): Actor {
    const g = new Graphics();
    if (radius > 0) g.roundRect(-w / 2, -h / 2, w, h, radius);
    else g.rect(-w / 2, -h / 2, w, h);
    g.fill(color);
    g.position.set(x, y);
    return this.add(new Actor(g, w, h));
  }

  /** A coloured circle, centred on x, y. */
  circle(x: number, y: number, r: number, color: number | string = 0xffffff): Actor {
    const g = new Graphics().circle(0, 0, r).fill(color);
    g.position.set(x, y);
    return this.add(new Actor(g, r * 2, r * 2));
  }

  /** A text label, centred on x, y. */
  text(x: number, y: number, value: string, style: TextStyle = {}): TextActor {
    const { align = 'center', ...rest } = style;
    const t = new Text({
      text: value,
      style: { fontFamily: 'system-ui, sans-serif', fontSize: 24, fill: 0xffffff, ...rest },
    });
    t.anchor.set(align === 'left' ? 0 : align === 'right' ? 1 : 0.5, 0.5);
    t.position.set(x, y);
    const actor = this.add(new Actor(t)) as TextActor;
    actor.set = (v) => { t.text = String(v); };
    return actor;
  }

  /** A picture from a URL (png, jpg, webp, svg). Use await. */
  async sprite(x: number, y: number, url: string): Promise<Actor> {
    const texture = await Assets.load(url);
    const s = new Sprite(texture);
    s.anchor.set(0.5);
    s.position.set(x, y);
    return this.add(new Actor(s));
  }

  /** Remove an actor from this scene. */
  remove(actor: Actor): void {
    actor.alive = false;
    const i = this.actors.indexOf(actor);
    if (i >= 0) this.actors.splice(i, 1);
    actor.view.destroy();
  }

  /** All actors with a tag, for example withTag('coin'). */
  withTag(tag: string): Actor[] {
    return this.actors.filter((a) => a.alive && a.is(tag));
  }

  // ---------- Time and effects ----------

  /** Run fn after some seconds. */
  after(seconds: number, fn: () => void): void {
    this.timers.push({ left: seconds, every: seconds, fn, repeat: false });
  }

  /** Run fn again and again, every few seconds. */
  every(seconds: number, fn: () => void): void {
    this.timers.push({ left: seconds, every: seconds, fn, repeat: true });
  }

  /** Smoothly change numbers on an actor, e.g. tween(coin, { alpha: 0, scale: 2 }, 0.3). */
  tween(target: object, to: Record<string, number>, seconds: number, opts?: TweenOptions): Tween {
    const tw = new Tween(target as Record<string, any>, to, seconds, opts);
    this.tweens.push(tw);
    return tw;
  }

  /** Shake the camera. power is in pixels. */
  shake(power = 8, seconds = 0.25): void {
    this.shakePower = power;
    this.shakeTime = seconds;
  }

  /** A quick burst of little circles — nice for coins and hits. */
  burst(x: number, y: number, color: number | string = 0xffffff, count = 10): void {
    for (let i = 0; i < count; i++) {
      const p = this.circle(x, y, 2 + Math.random() * 3, color);
      const angle = Math.random() * Math.PI * 2;
      const speed = 80 + Math.random() * 160;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed;
      this.tween(p, { alpha: 0, scale: 0.2 }, 0.5, { onDone: () => p.destroy() });
    }
  }

  // ---------- Roar Motion (timelines, stagger, keyframes, paths) ----------
  // The animation code downloads the first time you call one of these.

  /** @internal */
  readonly motion = new SceneMotion();

  /** Optional: download the animation code before you need it (await this.motionReady()). */
  async motionReady(): Promise<void> {
    await this.motion.load();
  }

  /** Animate to new values, e.g. this.to(coin, { y: 100, duration: 1, ease: 'bounce.out' }). Can be awaited. */
  to(targets: Targets, vars: AnimVars): Playable {
    return this.motion.to(targets, vars);
  }

  /** Animate from these values to where things are now. */
  from(targets: Targets, vars: AnimVars): Playable {
    return this.motion.from(targets, vars);
  }

  /** Animate from one set of values to another. */
  fromTo(targets: Targets, fromVars: Record<string, any>, toVars: AnimVars): Playable {
    return this.motion.fromTo(targets, fromVars, toVars);
  }

  /** Set values instantly. */
  set(targets: Targets, vars: Record<string, any>): void {
    this.motion.set(targets, vars);
  }

  /** A timeline: put animations one after another, or overlapping. */
  timeline(vars?: TimelineVars): Timeline {
    return this.motion.timeline(vars);
  }

  /** Stop animations (all of them, or only one target's). */
  stopAnimations(target?: object): void {
    this.motion.kill(target);
  }

  // ---------- Called by the Game ----------

  /** @internal */
  tick(dt: number): void {
    this.update(dt);

    for (const a of [...this.actors]) if (a.alive) a.step(dt);
    this.motion.tick(dt);

    for (const t of this.tweens) t.step(dt);
    this.tweens = this.tweens.filter((t) => !t.done);

    for (const t of [...this.timers]) {
      t.left -= dt;
      if (t.left <= 0) {
        t.fn();
        if (t.repeat) t.left += t.every;
        else this.timers.splice(this.timers.indexOf(t), 1);
      }
    }

    if (this.shakeTime > 0) {
      this.shakeTime -= dt;
      const p = this.shakeTime > 0 ? this.shakePower : 0;
      this.stage.position.set((Math.random() - 0.5) * 2 * p, (Math.random() - 0.5) * 2 * p);
    }
  }
}

export type SceneClass = new () => Scene;
