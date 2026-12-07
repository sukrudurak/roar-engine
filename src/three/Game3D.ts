import { ACESFilmicToneMapping, PCFShadowMap, SRGBColorSpace, Timer, WebGLRenderer } from 'three';
import type { Camera, Scene } from 'three';
import { Input } from '../Input';
import { loadComposer } from './lazy';
import type { Scene3D, Scene3DClass } from './Scene3D';

export interface Game3DOptions {
  /** Fixed game width. Leave out to fill the whole page / parent. */
  width?: number;
  /** Fixed game height. Leave out to fill the whole page / parent. */
  height?: number;
  /** Where to put the game: an element or a CSS selector (default: document.body). */
  parent?: HTMLElement | string;
  /** Background colour before a scene sets its sky. */
  background?: number | string;
  /** Soft shadows (default true). */
  shadows?: boolean;
  /** Smooth edges (default true). */
  antialias?: boolean;
}

/** @internal What an effect needs to build itself. */
export interface EffectContext {
  world: Scene;
  camera: Camera;
  width: number;
  height: number;
  renderer: WebGLRenderer;
}

/** @internal */
export interface EffectEntry {
  name: string;
  /** 'base' replaces the normal drawing step, 'after' goes after colour conversion. */
  slot: 'base' | 'middle' | 'after';
  make: (ctx: EffectContext) => Promise<any>;
  pass?: any;
}

/**
 * Game3D — the heart of a Roar.js 3D game.
 *
 * ```js
 * import { Game3D, Scene3D } from 'roar-engine/3d';
 * new Game3D().start(MyScene);
 * ```
 */
export class Game3D {
  width: number;
  height: number;
  input: Input;
  scene?: Scene3D;
  /** Seconds since the game started. */
  time = 0;
  paused = false;

  /** @internal */
  readonly renderer: WebGLRenderer;
  /** @internal */
  readonly hud: HTMLDivElement;
  /** @internal */
  readonly wrap: HTMLDivElement;
  /** @internal Things to run every frame before drawing (controls...). */
  readonly onFrame = new Set<(dt: number) => void>();
  /** @internal Things to run after drawing (labels, stats...). */
  readonly afterRender = new Set<() => void>();
  /** @internal Things to run when the game area changes size. */
  readonly onResize = new Set<(w: number, h: number) => void>();

  private parentEl: HTMLElement;
  private timer = new Timer();
  private fixed: boolean;

  private effects: EffectEntry[] = [];
  private effectsOwner?: Scene3D;
  private composer?: any;
  private needsRebuild = false;
  private building = false;

  constructor(private opts: Game3DOptions = {}) {
    const p = opts.parent;
    this.parentEl = (typeof p === 'string' ? document.querySelector<HTMLElement>(p) : p) ?? document.body;
    this.fixed = !!(opts.width && opts.height);
    this.width = opts.width ?? (this.parentEl.clientWidth || window.innerWidth);
    this.height = opts.height ?? (this.parentEl.clientHeight || window.innerHeight);

    this.renderer = new WebGLRenderer({ antialias: opts.antialias !== false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = opts.shadows !== false;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.setClearColor(opts.background ?? '#14141f');

    // A wrapper holds the canvas and the on-screen text layer on top.
    this.wrap = document.createElement('div');
    Object.assign(this.wrap.style, { position: 'relative', overflow: 'hidden', margin: '0 auto', touchAction: 'none' });
    this.hud = document.createElement('div');
    Object.assign(this.hud.style, { position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: '2' });
    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    this.wrap.append(canvas, this.hud);
    this.parentEl.appendChild(this.wrap);

    this.input = new Input(canvas, this.width, this.height);
    this.resize();
    window.addEventListener('resize', () => this.resize());

    this.renderer.setAnimationLoop((t: number) => this.frame(t));
  }

  /** The game's <canvas> element. */
  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  /** Start the game with its first scene. */
  async start(first: Scene3DClass | Scene3D): Promise<void> {
    await this.go(first);
  }

  /** Change to another scene. */
  async go(next: Scene3DClass | Scene3D): Promise<void> {
    if (this.scene) this.scene.teardown();
    this.clearEffects();
    this.onFrame.clear();
    this.afterRender.clear();
    this.onResize.clear();
    const scene = typeof next === 'function' ? new next() : next;
    scene.setup(this);
    this.scene = undefined;
    this.effectsOwner = scene;
    this.resize();
    await scene.create();
    this.scene = scene;
    this.resize();
  }

  // ---------- Effects ----------

  /** @internal Add or replace an effect for the current scene. */
  setEffect(owner: Scene3D, entry: EffectEntry): void {
    if (owner !== this.effectsOwner) return;
    this.effects = this.effects.filter((e) => e.name !== entry.name);
    this.effects.push(entry);
    this.needsRebuild = true;
  }

  /** @internal Remove an effect. */
  removeEffect(owner: Scene3D, name: string): void {
    if (owner !== this.effectsOwner) return;
    const before = this.effects.length;
    this.effects = this.effects.filter((e) => e.name !== name);
    if (this.effects.length !== before) this.needsRebuild = true;
  }

  /** @internal Names of the effects that are switched on. */
  effectNames(): string[] {
    return this.effects.map((e) => e.name);
  }

  private clearEffects(): void {
    this.composer?.dispose?.();
    this.composer = undefined;
    this.effects = [];
    this.needsRebuild = false;
  }

  private async buildComposer(scene: Scene3D): Promise<void> {
    const list = [...this.effects];
    if (!list.length) {
      this.composer?.dispose?.();
      this.composer = undefined;
      return;
    }
    const { EffectComposer, RenderPass, OutputPass } = await loadComposer();
    const ctx: EffectContext = {
      world: scene.world,
      camera: scene.camera.cam,
      width: this.width,
      height: this.height,
      renderer: this.renderer,
    };
    for (const e of list) if (!e.pass) e.pass = await e.make(ctx);
    // The scene may have changed while effects were downloading.
    if (this.scene !== scene || this.effectsOwner !== scene) return;

    const composer = new EffectComposer(this.renderer);
    const base = list.find((e) => e.slot === 'base');
    composer.addPass(base ? base.pass : new RenderPass(scene.world, scene.camera.cam));
    list.filter((e) => e.slot === 'middle').forEach((e) => composer.addPass(e.pass));
    composer.addPass(new OutputPass());
    list.filter((e) => e.slot === 'after').forEach((e) => composer.addPass(e.pass));
    composer.setSize(this.width, this.height);
    this.composer = composer;
  }

  // ---------- Loop ----------

  private frame(timestamp: number): void {
    this.timer.update(timestamp);
    const dt = Math.min(this.timer.getDelta(), 1 / 20);
    const scene = this.scene;
    if (!scene || this.paused) {
      this.input.endFrame();
      return;
    }
    this.time += dt;
    this.onFrame.forEach((fn) => fn(dt));
    scene.tick(dt);
    // The scene may have asked to change to another scene during tick().
    if (this.scene !== scene) {
      this.input.endFrame();
      return;
    }

    if (this.needsRebuild && !this.building) {
      this.needsRebuild = false;
      this.building = true;
      this.buildComposer(scene)
        .catch((err) => console.error('[Roar.js] Could not start an effect:', err))
        .finally(() => (this.building = false));
    }

    if (this.composer) this.composer.render(dt);
    else this.renderer.render(scene.world, scene.camera.cam);
    this.afterRender.forEach((fn) => fn());
    this.input.endFrame();
  }

  private resize(): void {
    const isBody = this.parentEl === document.body;
    if (this.fixed) {
      const availW = isBody ? window.innerWidth : this.parentEl.clientWidth;
      const availH = isBody ? window.innerHeight : this.parentEl.clientHeight || window.innerHeight;
      const k = Math.min(availW / this.opts.width!, availH / this.opts.height!);
      this.width = this.opts.width!;
      this.height = this.opts.height!;
      this.renderer.setSize(this.width, this.height, false);
      const cssW = Math.floor(this.width * k);
      const cssH = Math.floor(this.height * k);
      Object.assign(this.canvas.style, { width: `${cssW}px`, height: `${cssH}px` });
      Object.assign(this.wrap.style, { width: `${cssW}px`, height: `${cssH}px` });
    } else {
      this.width = isBody ? window.innerWidth : this.parentEl.clientWidth || window.innerWidth;
      this.height = isBody ? window.innerHeight : this.parentEl.clientHeight || window.innerHeight;
      this.renderer.setSize(this.width, this.height);
      Object.assign(this.wrap.style, { width: `${this.width}px`, height: `${this.height}px` });
    }
    this.input.setSize(this.width, this.height);
    this.composer?.setSize(this.width, this.height);
    const cam = this.scene?.camera.cam;
    if (cam) {
      cam.aspect = this.width / this.height;
      cam.updateProjectionMatrix();
    }
    this.onResize.forEach((fn) => fn(this.width, this.height));
  }
}
