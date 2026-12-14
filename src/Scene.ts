import { Assets, Container, Graphics, Sprite, Text } from 'pixi.js';
import { Actor, type Behaviour, type BehaviourName } from './Actor';
import { Camera2D } from './Camera2D';
import type { AnimatedActor, PhysicsOptions, PhysicsWorld, SheetOptions, Sound, TileMap, TileMapOptions } from './types2d';
import type { Game } from './Game';
import type { Input } from './Input';
import { Tween, type TweenOptions } from './Tween';
import type { Playable, Timeline, Targets, AnimVars, TimelineVars } from './motion/Motion';
import { SceneMotion } from './motion/SceneMotion';

// Each extra lives in its own small file and downloads the first time a game uses it.
let sheetModule: Promise<typeof import('./two/sheet')> | undefined;
let soundModule: Promise<typeof import('./two/sound')> | undefined;
let mapModule: Promise<typeof import('./two/tilemap')> | undefined;
let behaviourModule: Promise<typeof import('./two/behaviours')> | undefined;
let physicsModule: Promise<typeof import('./two/physics')> | undefined;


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
  /** @internal Everything in the world (moves with the camera). */
  readonly world = new Container();
  /** @internal Things fixed to the screen (scores, buttons). */
  readonly screen = new Container();
  /** @internal Tile maps that block movement. */
  readonly maps: TileMap[] = [];
  private actors: Actor[] = [];
  private tweens: Tween[] = [];
  private timers: Timer[] = [];
  private sounds: { dispose(): void }[] = [];
  private _camera?: Camera2D;
  private ender = new AbortController();

  /**
   * Aborted when the scene ends (a scene change, a restart or game.destroy()). Pass it to fetch() and check it
   * in long work, so nothing keeps running for a scene that is gone.
   */
  get signal(): AbortSignal { return this.ender.signal; }
  /** True once the scene has ended. */
  get ended(): boolean { return this.ender.signal.aborted; }
  /** Stop here if the scene ended while we were waiting (so a closed scene never gets new things). */
  private assertOpen(): void {
    if (this.ended) throw sceneEnded();
  }
  private physicsWorld?: Promise<PhysicsWorld & { step(dt: number): void; remove(a: Actor): void; addMap(m: TileMap): void; removeMap(m: TileMap): void; dispose(): void }>;
  private physicsLive?: Awaited<NonNullable<Scene['physicsWorld']>>;

  constructor() {
    this.stage.addChild(this.world, this.screen);
  }

  /** The camera: follow(actor), zoom, bounds(...), shake(). */
  get camera(): Camera2D {
    return (this._camera ??= new Camera2D(this.game.width, this.game.height));
  }

  /** Where the mouse or finger is in the world (takes the camera into account). */
  get pointer(): { x: number; y: number; down: boolean; pressed: boolean } {
    const p = this.input.pointer;
    const w = this.camera.toWorld(p.x, p.y);
    return { x: w.x, y: w.y, down: p.down, pressed: p.pressed };
  }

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
  /**
   * The most objects one scene may hold (default 200,000). A game that keeps making objects without removing
   * them stops with a clear message instead of using up the computer's memory. Raise it if you really need more.
   */
  static maxObjects = 200_000;

  add<T extends Actor>(actor: T): T {
    if (this.ended) { try { actor.view.destroy(); } catch { /* already gone */ } throw sceneEnded(); }
    if (this.actors.length >= Scene.maxObjects) {
      throw new Error(`[Roar.js] This scene already has ${Scene.maxObjects.toLocaleString('en-GB')} objects. Remove objects you no longer need (actor.destroy()), or raise Scene.maxObjects.`);
    }
    actor.scene = this;
    this.actors.push(actor);
    this.world.addChild(actor.view as Container);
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
    const a = this.add(new Actor(g, r * 2, r * 2));
    a.shapeKind = 'circle';
    return a;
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
    this.assertOpen();
    const s = new Sprite(texture);
    s.anchor.set(0.5);
    s.position.set(x, y);
    return this.add(new Actor(s));
  }

  /**
   * An animated character from a sprite sheet (one picture with all the frames). Use await.
   *
   * ```js
   * const hero = await this.spriteSheet(100, 300, 'hero.png', {
   *   frameWidth: 32, frameHeight: 32, animations: { idle: '0-1', run: '2-7', jump: [8] },
   * });
   * hero.play('run');
   * ```
   */
  async spriteSheet(x: number, y: number, url: string, opts: SheetOptions): Promise<AnimatedActor> {
    sheetModule ??= import('./two/sheet');
    const actor = await (await sheetModule).makeSheet(url, opts, !!this.game.pixelArt);
    if (this.ended) { actor.view.destroy(); throw sceneEnded(); }
    actor.x = x;
    actor.y = y;
    const first = actor.animations[0];
    if (first) actor.play(first);
    return this.add(actor);
  }

  /**
   * Load a sound (mp3, ogg, wav). Use await, then sound.play().
   * Browsers only play sound after the player has clicked, tapped or pressed a key once.
   */
  async sound(url: string, opts: { loop?: boolean; volume?: number } = {}): Promise<Sound> {
    soundModule ??= import('./two/sound');
    const s = await (await soundModule).makeSound(url, opts);
    if (this.ended) { s.dispose(); throw sceneEnded(); }
    this.sounds.push(s);
    return s;
  }

  /**
   * A level made of tiles. Give rows of text, or the address of a map made in the free Tiled editor (.json).
   * Solid tiles stop actors that use the platformer, eightDirection and bullet behaviours.
   *
   * ```js
   * const map = await this.tilemap({
   *   tiles: 'tiles.png', size: 32,
   *   map: ['..........',
   *         '..C....C..',
   *         '0000..0000'],
   * });
   * for (const c of map.find('C')) this.circle(c.x, c.y, 8, 'gold').tag('coin');
   * ```
   */
  async tilemap(source: TileMapOptions | string, at: { x?: number; y?: number } = {}): Promise<TileMap> {
    mapModule ??= import('./two/tilemap');
    const mod = await mapModule;
    const pixelArt = !!this.game.pixelArt;
    const map = typeof source === 'string' ? await mod.loadTiled(source, pixelArt, at) : await mod.makeTileMap(source, pixelArt);
    if (this.ended) { map.destroy(); throw sceneEnded(); }
    this.world.addChildAt(map.view, 0);
    this.maps.push(map);
    this.physicsLive?.addMap(map);
    const destroy = map.destroy.bind(map);
    map.destroy = () => {
      const i = this.maps.indexOf(map);
      if (i >= 0) this.maps.splice(i, 1);
      this.physicsLive?.removeMap(map);
      destroy();
    };
    const setTile = map.setTile.bind(map);
    map.setTile = (col, row, what) => {
      setTile(col, row, what);
      this.physicsLive?.addMap(map);
    };
    // Big levels: keep the camera inside the map.
    if (!this.camera.hasBounds && (map.width > this.width || map.height > this.height)) this.camera.bounds(map.x, map.y, map.width, map.height);
    return map;
  }

  /** Is there a solid tile (or an actor tagged 'solid') at this point in the world? */
  isSolidAt(x: number, y: number): boolean {
    if (this.maps.some((m) => m.isSolidAt(x, y))) return true;
    return this.withTag('solid').some((a) => Math.abs(a.x - x) * 2 < a.width && Math.abs(a.y - y) * 2 < a.height);
  }

  /**
   * Switch on real physics for this scene (downloads the first time, about 1 MB).
   * Solid tiles become walls. actor.physics() calls this for you.
   *
   * ```js
   * const physics = await this.physics({ gravity: 980 });
   * physics.debug(); // see every shape
   * ```
   */
  physics(opts: PhysicsOptions = {}): Promise<PhysicsWorld> {
    if (!this.physicsWorld) {
      if (this.ended) return Promise.reject(sceneEnded());
      physicsModule ??= import('./two/physics');
      this.physicsWorld = physicsModule.then((m) => m.makePhysics(this, opts)).then((w) => {
        // The scene ended while physics was downloading: free the world now (it is WebAssembly memory).
        if (this.ended) { w.dispose(); throw sceneEnded(); }
        return (this.physicsLive = w);
      });
      this.physicsWorld.catch(() => { /* reported to whoever awaits it */ });
    } else if (opts.gravity !== undefined) {
      this.physicsWorld.then((w) => { w.gravity = opts.gravity!; }, () => { /* scene ended */ });
    }
    return this.physicsWorld;
  }

  /** @internal Used by actor.behave(). */
  async addBehaviour(actor: Actor, name: BehaviourName, options: Record<string, unknown>): Promise<Behaviour> {
    behaviourModule ??= import('./two/behaviours');
    const mod = await behaviourModule;
    this.assertOpen();
    return mod.makeBehaviour(actor, name, options);
  }

  /** @internal Used by actor.fixToScreen(). */
  toScreenLayer(actor: Actor): void {
    this.screen.addChild(actor.view as Container);
  }

  /** Remove an actor from this scene. */
  remove(actor: Actor): void {
    actor.alive = false;
    const i = this.actors.indexOf(actor);
    if (i >= 0) this.actors.splice(i, 1);
    this.physicsLive?.remove(actor);
    actor.keepLastPlace();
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
    const tw = new Tween(target as Record<string, unknown>, to, seconds, opts);
    this.tweens.push(tw);
    return tw;
  }

  /** Shake the camera. power is in pixels. */
  shake(power = 8, seconds = 0.25): void {
    this.camera.shake(power, seconds);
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
  fromTo(targets: Targets, fromVars: Record<string, unknown>, toVars: AnimVars): Playable {
    return this.motion.fromTo(targets, fromVars, toVars);
  }

  /** Set values instantly. */
  set(targets: Targets, vars: Record<string, unknown>): void {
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
    this.physicsLive?.step(dt);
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

    const cam = this.camera;
    cam.update(dt);
    this.world.scale.set(cam.zoom);
    this.world.position.set(this.width / 2 - cam.x * cam.zoom + cam.shakeX, this.height / 2 - cam.y * cam.zoom + cam.shakeY);
  }

  /** @internal Called by the Game when the scene ends. */
  teardown(): void {
    this.ender.abort(sceneEnded());
    this.tweens = [];
    this.timers = [];
    this.destroy();
    this.motion.kill();
    this.sounds.forEach((s) => s.dispose());
    this.sounds = [];
    this.physicsLive?.dispose();
    this.physicsLive = undefined;
    // Let go of everything, so a scene that game code still points to does not keep its objects alive.
    for (const a of this.actors) a.alive = false;
    this.actors = [];
    this.maps.length = 0;
  }
}

export type SceneClass = new () => Scene;

/** The error a closed scene's late work stops with. Roar ignores it when a newer scene replaced this one. */
function sceneEnded(): Error {
  const e = new Error('[Roar.js] The scene ended before this finished loading.');
  e.name = 'AbortError';
  return e;
}
