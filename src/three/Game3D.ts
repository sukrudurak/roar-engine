import { ACESFilmicToneMapping, PCFShadowMap, SRGBColorSpace, Timer, Vector2, WebGLRenderer } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Input } from '../Input';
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

  private wrap: HTMLDivElement;
  private parentEl: HTMLElement;
  private timer = new Timer();
  private composer?: EffectComposer;
  private bloomPass?: UnrealBloomPass;
  private fixed: boolean;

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

    // A wrapper holds the canvas and the HUD text layer on top.
    this.wrap = document.createElement('div');
    Object.assign(this.wrap.style, { position: 'relative', overflow: 'hidden', margin: '0 auto', touchAction: 'none' });
    this.hud = document.createElement('div');
    Object.assign(this.hud.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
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
    this.disableBloom();
    const scene = typeof next === 'function' ? new next() : next;
    scene.setup(this);
    this.scene = undefined;
    this.resize();
    await scene.create();
    this.scene = scene;
    this.resize();
  }

  /** @internal */
  enableBloom(strength: number, radius: number, threshold: number): void {
    this.composer?.dispose();
    this.composer = new EffectComposer(this.renderer);
    this.bloomPass = new UnrealBloomPass(new Vector2(this.width, this.height), strength, radius, threshold);
    this.pendingBloom = true;
  }

  private pendingBloom = false;

  private disableBloom(): void {
    this.composer?.dispose();
    this.composer = undefined;
    this.bloomPass = undefined;
    this.pendingBloom = false;
  }

  private frame(timestamp: number): void {
    this.timer.update(timestamp);
    const dt = Math.min(this.timer.getDelta(), 1 / 20);
    const scene = this.scene;
    if (!scene || this.paused) {
      this.input.endFrame();
      return;
    }
    this.time += dt;
    scene.tick(dt);
    // The scene may have asked to change to another scene during tick().
    if (this.scene !== scene) {
      this.input.endFrame();
      return;
    }

    if (this.pendingBloom && this.composer && this.bloomPass) {
      this.composer.addPass(new RenderPass(scene.world, scene.camera.cam));
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
      this.composer.setSize(this.width, this.height);
      this.pendingBloom = false;
    }
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(scene.world, scene.camera.cam);
    this.input.endFrame();
  }

  private resize(): void {
    if (this.fixed) {
      const isBody = this.parentEl === document.body;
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
      const isBody = this.parentEl === document.body;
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
  }
}
