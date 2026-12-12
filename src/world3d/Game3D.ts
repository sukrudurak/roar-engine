import { Input } from '../Input';
import { colorToLinear } from '../engine3d/math';
import { Renderer } from '../engine3d/Renderer';
import type { Scene3D, Scene3DClass } from './Scene3D';

/** An audio context that was closed (scene ended) or not allowed yet rejects; that is expected, not an error. */
const quietAudio = () => undefined;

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
  /**
   * Graphics system: 'auto' (default: WebGPU when the browser runs it on a real graphics card, else WebGL 2),
   * 'webgpu' (WebGPU whenever the browser has it, else WebGL 2) or 'webgl' (always WebGL 2).
   * Every feature works on both; a game that calls scene.vr() switches to WebGL on VR headsets.
   * See game.rendererName.
   */
  renderer?: 'auto' | 'webgpu' | 'webgl';
}

/**
 * Game3D — the heart of a Roar.js 3D game.
 * It draws with Roar's own 3D renderer (WebGPU where the browser has it, else WebGL 2).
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

  private quiet = false;
  /** Silence every sound (games websites do this during an advert). */
  get muted(): boolean { return this.quiet; }
  set muted(on: boolean) {
    this.quiet = on;
    const ctx = (this.scene as unknown as { audio?: AudioContext } | undefined)?.audio;
    if (ctx) (on ? ctx.suspend() : ctx.resume()).catch(quietAudio);
  }

  /** @internal (the WebGPU renderer takes the same place when it is used) */
  renderer: Renderer;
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
    window.addEventListener('resize', this.onWindowResize);

    if (opts.renderer !== 'webgl') this.gpuReady = this.useWebGpu(opts.renderer === 'webgpu');

    const loop = (t: number) => {
      if (this.destroyed) return;
      this.frame(t);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  private onWindowResize = () => this.resize();
  private destroyed = false;

  /**
   * Stop the game and free everything it used: the scene, the graphics card memory, the keys and mouse,
   * and its place on the page. (The editor does this when you press Stop.)
   */
  async destroy(): Promise<void> {
    if (this.destroyed) return;
    this.destroyed = true;
    await this.gpuReady?.catch(() => undefined);
    if (this.pending) this.drop(this.pending);
    if (this.scene) this.drop(this.scene);
    this.pending = this.scene = undefined;
    window.removeEventListener('resize', this.onWindowResize);
    this.input.destroy();
    const r = this.renderer as unknown as { destroy?: () => void };
    if (this.gpu) r.destroy?.();
    else this.canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
    this.wrap.remove();
  }

  private gpuReady?: Promise<void>;
  private gpu = false;
  /** The graphics system drawing the game: 'webgpu' or 'webgl'. */
  get rendererName(): 'webgpu' | 'webgl' { return this.gpu ? 'webgpu' : 'webgl'; }

  /** Swap in the WebGPU renderer when the browser can run it (its code downloads only then). */
  private async useWebGpu(allowSoftware: boolean): Promise<void> {
    let gpu: Awaited<ReturnType<typeof import('../engine3d/gpu/GpuRenderer')['makeGpuRenderer']>>;
    try {
      const { makeGpuRenderer } = await import('../engine3d/gpu/GpuRenderer');
      gpu = await makeGpuRenderer(undefined, { allowSoftware });
    } catch (e) {
      console.warn('[Roar.js] WebGPU could not start, using WebGL 2:', e);
      return; // the WebGL 2 renderer made at the start keeps drawing
    }
    if (!gpu) return;
    if (this.destroyed) { gpu.destroy(); return; }
    const old = this.renderer;
    gpu.setPixelRatio(old.getPixelRatio());
    gpu.shadows = old.shadows;
    gpu.clearColor = [...old.clearColor] as [number, number, number];
    gpu.canvas.style.display = 'block';
    this.wrap.replaceChild(gpu.canvas, old.domElement);
    this.renderer = gpu as unknown as Renderer;
    this.gpu = true;
    this.input.destroy();
    this.input = new Input(gpu.canvas, this.width, this.height);
    this.resize();
    old.domElement.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
    // If the graphics card stops (a driver reset, for example), carry on with WebGL 2.
    void gpu.lost.then((info) => {
      if (this.destroyed || info?.reason === 'destroyed' || (this.renderer as unknown) !== gpu) return;
      console.warn(`[Roar.js] The graphics card stopped (${info?.message || 'device lost'}); switching to WebGL 2.`);
      void this.useWebGl().catch((e) => console.error('[Roar.js] Could not switch to WebGL 2:', e));
    });
  }

  /**
   * @internal Go back to WebGL 2 (VR headsets need it). The scene, its glow and screen effects carry over;
   * pictures and shapes are sent to the graphics card again as they are drawn.
   */
  async useWebGl(): Promise<void> {
    if (!this.gpu) return;
    const gpu = this.renderer as unknown as { canvas: HTMLCanvasElement; destroy(): void; fx?: unknown; glow: Renderer['glow']; post: Renderer['post'] };
    const gl = new Renderer({ antialias: this.opts.antialias !== false });
    gl.setPixelRatio(this.renderer.getPixelRatio());
    gl.shadows = this.renderer.shadows;
    gl.clearColor = [...this.renderer.clearColor] as [number, number, number];
    gl.fx = gpu.fx as Renderer['fx'];
    gl.glow = gpu.glow;
    for (const [k, v] of gpu.post) gl.post.set(k, v);
    if (gl.post.size) {
      const { PostChain } = await import('../engine3d/post');
      gl.postChain = new PostChain(gl.postHost());
    }
    gl.time = this.renderer.time;
    gl.domElement.style.display = 'block';
    this.wrap.replaceChild(gl.domElement, gpu.canvas);
    this.renderer = gl;
    this.gpu = false;
    this.input.destroy();
    this.input = new Input(gl.domElement, this.width, this.height);
    this.resize();
    try { gpu.destroy(); } catch { /* a lost card may already be gone */ }
  }

  /** The game's <canvas> element. */
  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  /** Start the game with its first scene. */
  async start(first: Scene3DClass | Scene3D): Promise<void> {
    await this.gpuReady?.catch(() => undefined); // WebGPU trouble never stops a game: WebGL 2 is already there
    await this.go(first);
  }

  /** Change to another scene. */
  async go(next: Scene3DClass | Scene3D): Promise<void> {
    // Clear away the scene on screen and any scene still getting ready (the newest change wins).
    if (this.scene) this.drop(this.scene);
    if (this.pending) this.drop(this.pending);
    this.pending = undefined;
    if (this.destroyed) return;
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
    try {
      await scene.create();
    } catch (e) {
      if (this.pending !== scene || this.destroyed) return; // a newer change already cleared it away
      this.pending = undefined;
      this.drop(scene);
      console.error(`[Roar.js] The scene could not start: ${(e as Error)?.message ?? e}`);
      throw e;
    }
    if (this.pending !== scene || this.destroyed) { this.drop(scene); return; } // another go() started while this one loaded
    this.pending = undefined;
    this.scene = scene;
    this.resize();
  }

  private pending?: Scene3D;
  private dropped = new WeakSet<Scene3D>();

  /** Stop a scene and free what it made (once). */
  private drop(scene: Scene3D): void {
    if (this.dropped.has(scene)) return;
    this.dropped.add(scene);
    try { scene.teardown(); } catch (e) { console.warn('[Roar.js] Cleaning up a scene:', e); }
  }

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
        const blob: Blob = this.gpu ? await this.gpuPicture(opts.type) : await new Promise((r) => this.canvas.toBlob((b) => r(b!), opts.type ?? 'image/png', 0.92));
        if (opts.onFrame) await opts.onFrame(blob, i);
        else out.push(blob);
      }
    } finally {
      this.recording = false;
    }
    return out;
  }

  /** A WebGPU picture is read back from the graphics card (a WebGPU canvas cannot be copied directly). */
  private async gpuPicture(type?: string): Promise<Blob> {
    const r = this.renderer as unknown as { capture(): Promise<ImageData> };
    const shot = r.capture();
    this.renderer.render(this.scene!.world, this.scene!.camera.cam);
    const img = await shot;
    const c = new OffscreenCanvas(img.width, img.height);
    c.getContext('2d')!.putImageData(img, 0, 0);
    return c.convertToBlob({ type: type ?? 'image/png', quality: 0.92 });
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
