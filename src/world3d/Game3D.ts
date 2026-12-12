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
/**
 * Give a WebGL 2 context back to the browser now, instead of waiting for the page to forget the canvas (browsers
 * allow only a few at once). Skipped if the browser already took it back; the canvas is shrunk so its picture
 * memory goes at once.
 */
function releaseGl(canvas: HTMLCanvasElement): void {
  const gl = canvas.getContext('webgl2');
  if (gl && !gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
  canvas.width = canvas.height = 0;
}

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

  private _renderer?: Renderer;
  /** An empty canvas that holds the game's place until WebGPU or WebGL 2 is chosen. */
  private placeholder?: HTMLCanvasElement;
  /**
   * @internal The renderer (the WebGPU renderer takes the same place when it is used). Asking for it before WebGPU
   * has been decided starts WebGL 2 at once, as before.
   */
  get renderer(): Renderer {
    if (!this._renderer) this.startWebGl();
    return this._renderer!;
  }
  set renderer(r: Renderer) { this._renderer = r; }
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

    this.clear = colorToLinear(opts.background ?? '#14141f');

    // A wrapper holds the canvas and the on-screen text layer on top.
    this.wrap = document.createElement('div');
    Object.assign(this.wrap.style, { position: 'relative', overflow: 'hidden', margin: '0 auto', touchAction: 'none' });
    this.hud = document.createElement('div');
    Object.assign(this.hud.style, { position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: '2' });
    // WebGPU is tried first, without making a WebGL 2 context that would be thrown away. WebGL 2 is made only
    // if WebGPU is not used (or if something asks for the renderer before WebGPU is ready).
    const tryGpu = opts.renderer !== 'webgl' && !!(navigator as Navigator & { gpu?: unknown }).gpu;
    let canvas: HTMLCanvasElement;
    if (tryGpu) {
      canvas = this.placeholder = document.createElement('canvas');
      canvas.width = this.width;
      canvas.height = this.height;
    } else {
      this._renderer = this.makeWebGl();
      canvas = this._renderer.domElement;
    }
    canvas.style.display = 'block';
    this.wrap.append(canvas, this.hud);
    this.parentEl.appendChild(this.wrap);

    this.input = new Input(canvas, this.width, this.height);
    this.resize();
    window.addEventListener('resize', this.onWindowResize);

    if (tryGpu) this.gpuReady = this.chooseRenderer(opts.renderer === 'webgpu');

    const loop = (t: number) => {
      if (this.destroyed) return;
      // Ask for the next frame first: one frame that fails must never stop the game for good.
      requestAnimationFrame(loop);
      if (!this._renderer || this.contextLost) return;
      // The browser says the graphics are lost a moment after it happens: do not draw in between.
      const gl = (this._renderer as unknown as { gl?: WebGL2RenderingContext }).gl;
      if (!this.gpu && gl?.isContextLost()) return;
      try {
        this.frame(t);
      } catch (e) {
        if (!this.gpu && gl?.isContextLost()) return;   // lost during this frame: the restore code takes over
        this.frameErrors++;
        if (this.frameErrors <= 3) console.error('[Roar.js] A frame failed (the game keeps going):', e);
        if (this.frameErrors === 3) console.error('[Roar.js] More frame errors are not shown.');
      }
    };
    requestAnimationFrame(loop);
  }

  private onWindowResize = () => this.resize();
  /** Frames that threw an error (only the first 3 are reported). */
  private frameErrors = 0;
  private destroyed = false;
  /** True once destroy() has started: the game cannot be used again (same as the 2D Game). */
  get isDestroyed(): boolean { return this.destroyed; }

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
    clearTimeout(this.lostTimer);
    this.input.destroy();
    const r = this._renderer as unknown as { destroy?: () => void; domElement?: HTMLCanvasElement } | undefined;
    if (this.gpu) r?.destroy?.();
    else if (r?.domElement) releaseGl(r.domElement);
    this.wrap.remove();
  }

  private gpuReady?: Promise<void>;
  private gpu = false;
  /** The graphics system drawing the game: 'webgpu' or 'webgl'. */
  get rendererName(): 'webgpu' | 'webgl' { return this.gpu ? 'webgpu' : 'webgl'; }

  /** A WebGL 2 renderer with this game's settings. Throws a clear message if the browser has no WebGL 2. */
  private makeWebGl(): Renderer {
    const r = new Renderer({ antialias: this.opts.antialias !== false });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.shadows = this.opts.shadows !== false;
    r.clearColor = [...this.clear] as [number, number, number];
    this.watchContext(r);
    return r;
  }

  /** True while the WebGL 2 graphics are lost (nothing is drawn; the game waits). */
  private contextLost = false;
  private lostTimer?: ReturnType<typeof setTimeout>;
  /** How many times the graphics were rebuilt after being lost (for tests). */
  restored = 0;

  /**
   * If the browser loses the WebGL 2 graphics (a driver reset, too many games open, a phone sending the tab to the
   * background), wait for them to come back, then carry on with a fresh renderer: pictures and shapes are sent
   * to the graphics card again as they are drawn. If they do not come back within 3 seconds, try anyway.
   */
  private watchContext(r: Renderer): void {
    const c = r.domElement;
    c.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();   // ask the browser to give the graphics back
      if (this._renderer !== r || this.destroyed) return;
      this.contextLost = true;
      console.warn('[Roar.js] The graphics were lost (for example a driver reset). The game waits for them to come back.');
      clearTimeout(this.lostTimer);
      this.lostTimer = setTimeout(() => void this.rebuildWebGl(r), 3000);
    });
    c.addEventListener('webglcontextrestored', () => {
      if (this._renderer !== r || this.destroyed) return;
      void this.rebuildWebGl(r);
    });
  }

  private async rebuildWebGl(old: Renderer, tries = 0): Promise<void> {
    clearTimeout(this.lostTimer);
    if (this.destroyed || this._renderer !== old) return;
    let gl: Renderer;
    try {
      gl = await this.carryOver(new Renderer({ antialias: this.opts.antialias !== false }), old);
      if (this.destroyed || this._renderer !== old) { releaseGl(gl.domElement); return; }
    } catch {
      // Still no graphics: try again a little later (up to a minute).
      if (tries < 20) this.lostTimer = setTimeout(() => void this.rebuildWebGl(old, tries + 1), 3000);
      else console.error('[Roar.js] The graphics did not come back. Reload the page to keep playing.');
      return;
    }
    this.watchContext(gl);
    this._renderer = gl;
    this.gpu = false;
    this.install(gl.domElement);
    this.contextLost = false;
    this.restored++;
    console.info('[Roar.js] The graphics are back.');
  }

  /** Give a new WebGL 2 renderer the old one's settings, glow and screen effects (from WebGL 2 or WebGPU). */
  private async carryOver(gl: Renderer, from: Renderer): Promise<Renderer> {
    gl.setPixelRatio(from.getPixelRatio());
    gl.shadows = from.shadows;
    gl.clearColor = [...from.clearColor] as [number, number, number];
    gl.fx = from.fx;
    gl.glow = from.glow;
    for (const [k, v] of from.post) gl.post.set(k, v);
    if (gl.post.size) {
      const { PostChain } = await import('../engine3d/post');
      gl.postChain = new PostChain(gl.postHost());
    }
    gl.time = from.time;
    return gl;
  }

  /** Put a renderer's canvas where the game is shown, and listen to keys and the mouse on it. */
  private install(canvas: HTMLCanvasElement): void {
    canvas.style.display = 'block';
    const old = this.placeholder ?? (this.wrap.firstElementChild !== this.hud ? this.wrap.firstElementChild : null);
    if (old && old.parentNode === this.wrap) this.wrap.replaceChild(canvas, old);
    else this.wrap.prepend(canvas);
    this.placeholder = undefined;
    this.input.destroy();
    this.input = new Input(canvas, this.width, this.height);
    this.resize();
  }

  /** Start WebGL 2 now (WebGPU is not used, or something needed the renderer before WebGPU was ready). */
  private startWebGl(): void {
    if (this._renderer) return;
    this._renderer = this.makeWebGl();
    this.gpu = false;
    this.install(this._renderer.domElement);
  }

  /**
   * Choose the graphics system: WebGPU when the browser can run it (its code downloads only then), else WebGL 2.
   * WebGPU trouble is never fatal: unavailable, a refused adapter or device, or an error all lead to WebGL 2.
   */
  private async chooseRenderer(allowSoftware: boolean): Promise<void> {
    let gpu: Awaited<ReturnType<typeof import('../engine3d/gpu/GpuRenderer')['makeGpuRenderer']>> = null;
    try {
      const { makeGpuRenderer } = await import('../engine3d/gpu/GpuRenderer');
      gpu = await makeGpuRenderer(undefined, { allowSoftware });
    } catch (e) {
      console.warn('[Roar.js] WebGPU could not start, using WebGL 2:', e);
    }
    if (this.destroyed) { gpu?.destroy(); return; }
    if (!gpu) { this.startWebGl(); return; }
    const old = this._renderer;   // WebGL 2 made early because something needed it before WebGPU was ready
    gpu.setPixelRatio(old ? old.getPixelRatio() : Math.min(window.devicePixelRatio || 1, 2));
    gpu.shadows = old ? old.shadows : this.opts.shadows !== false;
    gpu.clearColor = [...(old ? old.clearColor : this.clear)] as [number, number, number];
    this._renderer = gpu as unknown as Renderer;
    this.gpu = true;
    this.install(gpu.canvas);
    if (old) releaseGl(old.domElement);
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
    if (!this.gpu || !this._renderer) return;
    const gpu = this._renderer as unknown as { destroy(): void };
    const gl = await this.carryOver(new Renderer({ antialias: this.opts.antialias !== false }), this._renderer);
    if (this.destroyed || !this.gpu) { releaseGl(gl.domElement); return; }
    this.watchContext(gl);
    this._renderer = gl;
    this.gpu = false;
    this.install(gl.domElement);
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
    if (this.gpuReady && !this._renderer) await this.gpuReady.catch(() => undefined);   // WebGPU or WebGL 2 first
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
      this._renderer?.setSize(this.width, this.height, false);
      const cssW = Math.floor(this.width * k);
      const cssH = Math.floor(this.height * k);
      Object.assign((this._renderer?.domElement ?? this.placeholder)!.style, { width: `${cssW}px`, height: `${cssH}px` });
      Object.assign(this.wrap.style, { width: `${cssW}px`, height: `${cssH}px` });
    } else {
      this.width = isBody ? window.innerWidth : this.parentEl.clientWidth || window.innerWidth;
      this.height = isBody ? window.innerHeight : this.parentEl.clientHeight || window.innerHeight;
      if (this._renderer) this._renderer.setSize(this.width, this.height);
      else if (this.placeholder) Object.assign(this.placeholder.style, { width: `${this.width}px`, height: `${this.height}px` });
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
