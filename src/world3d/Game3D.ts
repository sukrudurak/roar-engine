import { Input } from '../Input';
import { colorToLinear } from '../engine3d/math';
import { Renderer } from '../engine3d/Renderer';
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

/**
 * Game3D — the heart of a Roar.js 3D game.
 * It draws with Roar's own 3D renderer (WebGL 2).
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
  readonly renderer: Renderer;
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
  private fixed: boolean;
  private last = -1;
  private clear: [number, number, number];

  constructor(private opts: Game3DOptions = {}) {
    const p = opts.parent;
    this.parentEl = (typeof p === 'string' ? document.querySelector<HTMLElement>(p) : p) ?? document.body;
    this.fixed = !!(opts.width && opts.height);
    this.width = opts.width ?? (this.parentEl.clientWidth || window.innerWidth);
    this.height = opts.height ?? (this.parentEl.clientHeight || window.innerHeight);

    this.renderer = new Renderer({ antialias: opts.antialias !== false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadows = opts.shadows !== false;
    this.clear = colorToLinear(opts.background ?? '#14141f');
    this.renderer.clearColor = [...this.clear] as [number, number, number];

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

    const loop = (t: number) => {
      this.frame(t);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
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
    this.onFrame.clear();
    this.afterRender.clear();
    this.onResize.clear();
    // Each scene starts with a clean look.
    this.renderer.glow = null;
    this.renderer.post.clear();
    this.renderer.clearColor = [...this.clear] as [number, number, number];
    const scene = typeof next === 'function' ? new next() : next;
    this.scene = undefined;
    scene.setup(this);
    this.pending = scene;
    this.resize();
    await scene.create();
    if (this.pending !== scene) return; // another go() started while this one loaded
    this.scene = scene;
    this.resize();
  }

  private pending?: Scene3D;

  // ---------- Loop ----------

  /** @internal set while a VR headset drives the frames (see xr.ts) */
  xrActive = false;
  private recording = false;

  /**
   * Make a film frame by frame: the game is stepped at an exact rate (not in real time), and each finished
   * picture is handed to you. Great for trailers — join the pictures into a video afterwards.
   *
   * ```js
   * const frames = await game.renderFrames({ fps: 30, seconds: 4 });   // 120 PNG pictures
   * ```
   */
  async renderFrames(opts: { fps?: number; seconds?: number; type?: 'image/png' | 'image/jpeg'; onFrame?: (picture: Blob, index: number) => void | Promise<void> } = {}): Promise<Blob[]> {
    const fps = opts.fps ?? 30, count = Math.round((opts.seconds ?? 3) * fps);
    const out: Blob[] = [];
    this.recording = true;
    try {
      let t = this.last < 0 ? 0 : this.last;
      for (let i = 0; i < count; i++) {
        t += 1000 / fps;
        this.step(t, (scene) => this.renderer.render(scene.world, scene.camera.cam), 1 / fps);
        const blob: Blob = await new Promise((r) => this.canvas.toBlob((b) => r(b!), opts.type ?? 'image/png', 0.92));
        if (opts.onFrame) await opts.onFrame(blob, i);
        else out.push(blob);
      }
    } finally {
      this.recording = false;
    }
    return out;
  }

  private frame(timestamp: number): void {
    if (this.xrActive || this.recording) return;
    this.step(timestamp, (scene) => this.renderer.render(scene.world, scene.camera.cam));
  }

  /** @internal One frame: game logic, then `draw` (the screen, or each eye of a headset). */
  step(timestamp: number, draw: (scene: Scene3D) => void, exactDt?: number): void {
    const dt = exactDt ?? (this.last < 0 ? 0 : Math.max(0, Math.min((timestamp - this.last) / 1000, 1 / 20)));
    this.last = timestamp;
    const scene = this.scene;
    if (!scene || this.paused) {
      this.input.endFrame();
      return;
    }
    this.time += dt;
    this.renderer.time = this.time;
    this.onFrame.forEach((fn) => fn(dt));
    scene.tick(dt);
    // The scene may have asked to change to another scene during tick().
    if (this.scene !== scene) {
      this.input.endFrame();
      return;
    }
    draw(scene);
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
    const cam = (this.scene ?? this.pending)?.camera?.cam;
    if (cam) {
      cam.aspect = this.width / this.height;
      cam.updateProjection();
    }
    this.onResize.forEach((fn) => fn(this.width, this.height));
  }
}
