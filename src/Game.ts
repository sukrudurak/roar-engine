import { Application, loadTextures } from 'pixi.js';
// Lets 2D games run on websites with a strict security policy (no eval), such as school portals.
import 'pixi.js/unsafe-eval';

// Pictures are decoded on the main thread (the browser still decodes them in the background) instead of in a
// worker made from a blob, so games run where workers are not allowed, such as the editor's locked Play frame.
if (loadTextures.config) loadTextures.config.preferWorkers = false;
import { Input } from './Input';
import type { Scene, SceneClass } from './Scene';

export interface GameOptions {
  /** Game width in pixels (default 800). */
  width?: number;
  /** Game height in pixels (default 600). */
  height?: number;
  /** Background colour, e.g. '#1d2b53' or 0x1d2b53. */
  background?: number | string;
  /** Where to put the game: an element or a CSS selector (default: document.body). */
  parent?: HTMLElement | string;
  /** Scale the game to fit its parent and keep the shape (default true). */
  fit?: boolean;
  /** Sharp pixels for pixel-art games (default false). */
  pixelArt?: boolean;
  /**
   * Which graphics system to draw with: 'auto' (default) uses WebGPU from a real graphics card and WebGL otherwise;
   * 'webgpu' prefers WebGPU (still falls back); 'webgl' always uses WebGL. See game.rendererName for the one in use.
   */
  renderer?: 'auto' | 'webgpu' | 'webgl';
}

/**
 * Game — the heart of Roar.js.
 *
 * It creates the canvas, runs the game loop and switches scenes.
 *
 * ```js
 * const game = new Game({ width: 800, height: 600 });
 * game.start(MyScene);
 * ```
 */
export class Game {
  readonly width: number;
  readonly height: number;
  /** @internal */
  readonly app = new Application();
  input!: Input;
  scene?: Scene;
  /** Seconds since the game started. */
  time = 0;
  /** Pause the game loop. */
  paused = false;

  private quiet = false;
  /** Turn every sound off (true) or back on (false) — for example while an advert plays. */
  get muted(): boolean { return this.quiet; }
  set muted(on: boolean) {
    this.quiet = on;
    void import('./two/sound').then((m) => m.muteAll(on));
  }

  private ready: Promise<void>;
  private parentEl: HTMLElement;

  constructor(private opts: GameOptions = {}) {
    this.width = opts.width ?? 800;
    this.height = opts.height ?? 600;
    const p = opts.parent;
    this.parentEl = (typeof p === 'string' ? document.querySelector<HTMLElement>(p) : p) ?? document.body;
    this.ready = this.boot().catch((e) => {
      this.failed = e as Error;
      throw new Error(`[Roar.js] The game could not start its graphics (${(e as Error)?.message ?? e}). Try another browser, or new Game({ renderer: 'webgl' }).`);
    });
    this.ready.catch(() => { /* reported by start() */ });
  }
  private failed?: Error;

  /** 'auto' takes WebGPU only from a real graphics card: WebGPU drawn by the processor alone is slower than WebGL. */
  private async pickRenderer(): Promise<'webgl' | 'webgpu'> {
    if (this.opts.renderer === 'webgl') return 'webgl';
    if (this.opts.renderer === 'webgpu') return 'webgpu';
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(o?: object): Promise<any> } }).gpu;
    if (!gpu) return 'webgl';
    try {
      const a = (await gpu.requestAdapter({ powerPreference: 'high-performance' })) as { isFallbackAdapter?: boolean; info?: { isFallbackAdapter?: boolean } } | null;
      return a && !(a.info?.isFallbackAdapter || a.isFallbackAdapter) ? 'webgpu' : 'webgl';
    } catch {
      return 'webgl';
    }
  }

  private async boot(): Promise<void> {
    const preference = await this.pickRenderer();
    if (this.destroyed) return;   // destroyed before the graphics were even asked for
    await this.app.init({
      width: this.width,
      height: this.height,
      background: this.opts.background ?? '#14141f',
      antialias: !this.opts.pixelArt,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      // The drawing code for the other one is downloaded only if needed.
      preference,
    });
    const canvas = this.app.canvas;
    canvas.style.display = 'block';
    if (this.opts.pixelArt) canvas.style.imageRendering = 'pixelated';
    this.parentEl.appendChild(canvas);

    this.input = new Input(canvas, this.width, this.height);

    if (this.opts.fit !== false) {
      this.fit();
      window.addEventListener('resize', this.onResize);
    }

    this.app.ticker.add((ticker) => {
      if (this.paused || !this.scene) {
        this.input.endFrame();
        return;
      }
      // Cap dt so a slow frame (or a hidden tab) does not break physics.
      const dt = Math.min(ticker.deltaMS / 1000, 1 / 20);
      this.time += dt;
      this.scene.tick(dt);
      this.input.endFrame();
    });
  }

  /** The graphics system in use: 'webgpu' or 'webgl' (known once the game has started). */
  get rendererName(): 'webgpu' | 'webgl' | 'canvas' {
    return ((this.app.renderer as { name?: string } | undefined)?.name ?? 'webgl') as 'webgpu' | 'webgl' | 'canvas';
  }

  /** @internal Sharp pixels for pixel-art games. */
  get pixelArt(): boolean {
    return !!this.opts.pixelArt;
  }

  private onResize = () => this.fit();
  private destroyed = false;

  /** Stop the game and remove it from the page (for example when an editor stops playing). */
  async destroy(): Promise<void> {
    if (this.destroyed) return;
    this.destroyed = true;   // set first, so a destroy() during start-up is seen by boot() and go()
    try { await this.ready; } catch { /* the graphics never started: free what there is */ }
    if (this.scene) this.drop(this.scene);
    if (this.loading) this.drop(this.loading);
    this.scene = this.loading = undefined;
    window.removeEventListener('resize', this.onResize);
    this.input?.destroy();
    try {
      if (this.app.renderer) this.app.destroy(true, { children: true });
      else this.app.canvas?.remove?.();
    } catch (e) {
      console.warn('[Roar.js] Freeing the graphics:', e);
    }
  }

  /** True once destroy() has been called. */
  get isDestroyed(): boolean { return this.destroyed; }

  /** The game's <canvas> element. */
  get canvas(): HTMLCanvasElement {
    return this.app.canvas;
  }

  /** Scale the canvas with CSS so it fits the parent and keeps its shape. */
  private fit(): void {
    const canvas = this.app.canvas;
    const isBody = this.parentEl === document.body;
    const availW = isBody ? window.innerWidth : this.parentEl.clientWidth;
    const availH = isBody ? window.innerHeight : this.parentEl.clientHeight || window.innerHeight;
    const scale = Math.min(availW / this.width, availH / this.height);
    canvas.style.width = `${Math.floor(this.width * scale)}px`;
    canvas.style.height = `${Math.floor(this.height * scale)}px`;
    canvas.style.margin = '0 auto';
  }

  /** Start the game with its first scene. */
  async start(first: SceneClass | Scene): Promise<void> {
    await this.ready;
    await this.go(first);
  }

  /** Change to another scene. If another change starts before this one finishes, the newest one wins. */
  async go(next: SceneClass | Scene): Promise<void> {
    await this.ready;
    const id = ++this.changes;
    // Clear away the scene on screen and any scene still getting ready.
    if (this.scene) this.drop(this.scene);
    if (this.loading) this.drop(this.loading);
    this.scene = this.loading = undefined; // no updates while the new scene is loading
    if (this.destroyed) return;
    const scene = typeof next === 'function' ? new next() : next;
    scene.game = this;
    this.loading = scene;
    this.app.stage.addChild(scene.stage);
    try {
      await scene.create();
    } catch (e) {
      if (id !== this.changes || this.destroyed) return; // a newer change already cleared it away
      this.loading = undefined;
      this.drop(scene);
      console.error(`[Roar.js] The scene could not start: ${(e as Error)?.message ?? e}`);
      throw e;
    }
    if (id !== this.changes || this.destroyed) { this.drop(scene); return; } // a newer scene was asked for
    this.loading = undefined;
    this.scene = scene;
  }

  private changes = 0;
  private loading?: Scene;
  private dropped = new WeakSet<Scene>();

  /** Stop a scene and free what it made (once). */
  private drop(scene: Scene): void {
    if (this.dropped.has(scene)) return;
    this.dropped.add(scene);
    try { scene.teardown(); } catch (e) { console.warn('[Roar.js] Cleaning up a scene:', e); }
    if (!scene.stage.destroyed) {
      this.app.stage.removeChild(scene.stage);
      // context: true frees each shape's drawing data too (PixiJS keeps it otherwise); pictures are shared, so not those.
      scene.stage.destroy({ children: true, context: true });
    }
  }
}
