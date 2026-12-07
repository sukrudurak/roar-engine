import {
  AmbientLight,
  BoxGeometry,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  Raycaster,
  RepeatWrapping,
  Scene,
  SphereGeometry,
  SpotLight,
  SRGBColorSpace,
  TextureLoader,
  TorusGeometry,
  Vector2,
  type BufferGeometry,
  type Object3D,
  type Texture,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Actor3D, type Vec3 } from './Actor3D';
import { Camera3D } from './Camera3D';
import type { Game3D } from './Game3D';
import type { Input } from '../Input';
import { Tween, type TweenOptions } from '../Tween';

/** How a shape looks. */
export interface Look {
  /** Main colour, e.g. '#3ee6b0' or 0x3ee6b0. */
  color?: number | string;
  /** A picture to wrap on the shape (png/jpg URL). */
  texture?: string;
  /** Repeat the picture this many times (good for floors). */
  repeat?: number;
  /** 0 = plastic, 1 = metal. */
  metal?: number;
  /** 0 = shiny mirror, 1 = matte. */
  rough?: number;
  /** Make it glow with this colour. */
  glow?: number | string;
  /** How strong the glow is (default 1). */
  glowStrength?: number;
  /** See-through amount: 1 = solid, 0 = invisible. */
  opacity?: number;
  /** Only draw the lines of the shape. */
  wireframe?: boolean;
  /** Ignore lights (always full colour, like a cartoon). */
  unlit?: boolean;
  /** Cast and receive shadows (default true). */
  shadows?: boolean;
}

export interface HudStyle {
  fontSize?: number;
  color?: string;
  fontWeight?: string | number;
  fontFamily?: string;
  align?: 'left' | 'center' | 'right';
}

/** A piece of text drawn on top of the 3D view (score, lives, titles). */
export interface HudText {
  set(value: string | number): void;
  show(): void;
  hide(): void;
  remove(): void;
}

interface Timer {
  left: number;
  every: number;
  fn: () => void;
  repeat: boolean;
}

/**
 * Scene3D — one screen of a 3D game.
 *
 * Extend it and fill in create() and update(dt).
 */
export class Scene3D {
  game!: Game3D;
  /** @internal */
  readonly world = new Scene();
  /** The camera that looks at the world. */
  camera!: Camera3D;
  /** Pull towards the ground for actors with gravity (units/second²). */
  gravityStrength = -25;
  /** The height of the floor made by ground(). null = no floor. */
  groundY: number | null = null;

  private actors: Actor3D[] = [];
  private tweens: Tween[] = [];
  private timers: Timer[] = [];
  private huds: HTMLElement[] = [];
  private textures = new Map<string, Texture>();
  private raycaster = new Raycaster();
  private static gltf = new GLTFLoader();
  private static texLoader = new TextureLoader();

  /** Runs once when the scene starts. Can be async (for loading models). */
  create(): void | Promise<void> {}

  /** Runs every frame. dt = seconds since the last frame. */
  update(_dt: number): void {}

  /** Runs when you leave the scene. */
  destroy(): void {}

  get input(): Input { return this.game.input; }

  // =====================================================
  // Shapes
  // =====================================================

  /** A box. Size is width, height, depth. */
  box(x: number, y: number, z: number, size: Vec3 | number = 1, look: Look = {}): Actor3D {
    const s = typeof size === 'number' ? { x: size, y: size, z: size } : size;
    return this.shape(new BoxGeometry(s.x, s.y, s.z), x, y, z, look);
  }

  /** A ball. */
  sphere(x: number, y: number, z: number, radius = 0.5, look: Look = {}): Actor3D {
    return this.shape(new SphereGeometry(radius, 32, 16), x, y, z, look).hitRadius(radius);
  }

  /** A tube / pillar. */
  cylinder(x: number, y: number, z: number, radius = 0.5, height = 1, look: Look = {}): Actor3D {
    return this.shape(new CylinderGeometry(radius, radius, height, 32), x, y, z, look);
  }

  /** A cone (party hat, tree top, spike). */
  cone(x: number, y: number, z: number, radius = 0.5, height = 1, look: Look = {}): Actor3D {
    return this.shape(new ConeGeometry(radius, height, 32), x, y, z, look);
  }

  /** A pill shape — great for simple characters. */
  capsule(x: number, y: number, z: number, radius = 0.4, height = 1, look: Look = {}): Actor3D {
    return this.shape(new CapsuleGeometry(radius, height, 8, 16), x, y, z, look);
  }

  /** A ring / doughnut. */
  ring(x: number, y: number, z: number, radius = 0.6, thickness = 0.15, look: Look = {}): Actor3D {
    return this.shape(new TorusGeometry(radius, thickness, 16, 48), x, y, z, look);
  }

  /** A flat floor. Actors with gravity land on it. */
  ground(size = 50, look: Look = {}): Actor3D {
    const a = this.shape(new PlaneGeometry(size, size), 0, 0, 0, { color: '#3a7d44', rough: 0.9, ...look });
    a.rx = -90;
    a.shadows(false, true);
    this.groundY = 0;
    return a;
  }

  /** A flat picture or sign standing up (also good for 2D sprites in 3D). */
  panel(x: number, y: number, z: number, width = 1, height = 1, look: Look = {}): Actor3D {
    return this.shape(new PlaneGeometry(width, height), x, y, z, look);
  }

  /** Load a 3D model (.glb or .gltf). Use await. */
  async model(url: string, x = 0, y = 0, z = 0, opts: { scale?: number; shadows?: boolean } = {}): Promise<Actor3D> {
    const gltf = await Scene3D.gltf.loadAsync(url);
    const root = gltf.scene as Object3D;
    root.position.set(x, y, z);
    if (opts.scale) root.scale.setScalar(opts.scale);
    const actor = this.add(new Actor3D(root, gltf.animations));
    actor.shadows(opts.shadows !== false, opts.shadows !== false);
    return actor;
  }

  /** Put several actors together so they move as one. */
  group(x = 0, y = 0, z = 0, ...children: Actor3D[]): Actor3D {
    const g = new Group();
    g.position.set(x, y, z);
    const actor = this.add(new Actor3D(g));
    for (const c of children) {
      this.actors.splice(this.actors.indexOf(c), 1);
      g.add(c.obj);
    }
    return actor;
  }

  // =====================================================
  // Lights, sky and atmosphere
  // =====================================================

  /** Soft light from everywhere. */
  ambient(color: number | string = '#ffffff', strength = 0.4): void {
    this.world.add(new AmbientLight(color, strength));
  }

  /** Sky-and-ground light: nice soft outdoor lighting. */
  skyLight(sky: number | string = '#bfe3ff', groundColor: number | string = '#3a5a40', strength = 0.8): void {
    this.world.add(new HemisphereLight(sky, groundColor, strength));
  }

  /** Sunlight from a direction, with shadows. */
  sun(x = 10, y = 20, z = 10, opts: { color?: number | string; strength?: number; shadows?: boolean; area?: number } = {}): Actor3D {
    const light = new DirectionalLight(opts.color ?? '#ffffff', opts.strength ?? 2);
    light.position.set(x, y, z);
    if (opts.shadows !== false) {
      light.castShadow = true;
      const a = opts.area ?? 25;
      light.shadow.mapSize.set(2048, 2048);
      Object.assign(light.shadow.camera, { left: -a, right: a, top: a, bottom: -a, near: 0.5, far: 200 });
      light.shadow.bias = -0.0005;
      light.shadow.normalBias = 0.02;
    }
    this.world.add(light.target);
    return this.add(new Actor3D(light));
  }

  /** A light bulb that shines in all directions. */
  bulb(x: number, y: number, z: number, opts: { color?: number | string; strength?: number; range?: number; shadows?: boolean } = {}): Actor3D {
    const light = new PointLight(opts.color ?? '#ffffff', opts.strength ?? 20, opts.range ?? 20);
    light.position.set(x, y, z);
    light.castShadow = !!opts.shadows;
    return this.add(new Actor3D(light));
  }

  /** A torch / stage light pointing at a spot. */
  spotlight(x: number, y: number, z: number, target: Vec3 = { x: 0, y: 0, z: 0 }, opts: { color?: number | string; strength?: number; angle?: number; shadows?: boolean } = {}): Actor3D {
    const light = new SpotLight(opts.color ?? '#ffffff', opts.strength ?? 50);
    light.position.set(x, y, z);
    light.angle = ((opts.angle ?? 30) * Math.PI) / 180;
    light.penumbra = 0.4;
    light.castShadow = opts.shadows !== false;
    light.target.position.set(target.x, target.y, target.z);
    this.world.add(light.target);
    return this.add(new Actor3D(light));
  }

  /** Background colour of the world. */
  sky(color: number | string): void {
    this.world.background = new Color(color);
  }

  /** Mist that hides things far away. */
  fog(color: number | string = '#cfe8ff', near = 20, far = 80): void {
    this.world.fog = new Fog(color, near, far);
  }

  /** Realistic reflections on shiny and metal things. */
  reflections(strength = 1): void {
    const pmrem = new PMREMGenerator(this.game.renderer);
    this.world.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.world.environmentIntensity = strength;
    pmrem.dispose();
  }

  /** Bright things glow and bleed light (needs a glow colour on shapes). */
  bloom(strength = 0.8, radius = 0.4, threshold = 0.85): void {
    this.game.enableBloom(strength, radius, threshold);
  }

  // =====================================================
  // Camera helpers
  // =====================================================

  /** Let the player drag to spin the camera around and scroll to zoom. */
  orbit(target: Vec3 = { x: 0, y: 0, z: 0 }): void {
    const c = new OrbitControls(this.camera.cam, this.game.canvas);
    c.target.set(target.x, target.y, target.z);
    c.enableDamping = true;
    this.camera.orbitControls = c;
  }

  /** Shake the camera. */
  shake(power = 0.3, seconds = 0.25): void {
    this.camera.shake(power, seconds);
  }

  // =====================================================
  // Picking (what is under the mouse / finger?)
  // =====================================================

  /** The actor under the mouse or finger, or null. */
  pick(tag?: string): Actor3D | null {
    const p = this.input.pointer;
    this.raycaster.setFromCamera(new Vector2(p.nx, p.ny), this.camera.cam);
    const hits = this.raycaster.intersectObjects(this.world.children, true);
    for (const h of hits) {
      let o: Object3D | null = h.object;
      while (o && !o.userData.actor) o = o.parent;
      const a = o?.userData.actor as Actor3D | undefined;
      if (a && a.alive && (!tag || a.is(tag))) return a;
    }
    return null;
  }

  /** The point on the ground under the mouse or finger, or null. */
  pickGround(): Vec3 | null {
    if (this.groundY === null) return null;
    const p = this.input.pointer;
    this.raycaster.setFromCamera(new Vector2(p.nx, p.ny), this.camera.cam);
    const r = this.raycaster.ray;
    if (Math.abs(r.direction.y) < 1e-6) return null;
    const t = (this.groundY - r.origin.y) / r.direction.y;
    if (t < 0) return null;
    return { x: r.origin.x + r.direction.x * t, y: this.groundY, z: r.origin.z + r.direction.z * t };
  }

  // =====================================================
  // Text on screen (HUD)
  // =====================================================

  /** Text on top of the 3D view. x and y are in % of the screen (0–100). */
  text(x: number, y: number, value: string, style: HudStyle = {}): HudText {
    const el = document.createElement('div');
    const align = style.align ?? 'center';
    const shift = align === 'left' ? '0' : align === 'right' ? '-100%' : '-50%';
    Object.assign(el.style, {
      position: 'absolute',
      left: `${x}%`,
      top: `${y}%`,
      transform: `translate(${shift}, -50%)`,
      color: style.color ?? '#ffffff',
      fontSize: `${style.fontSize ?? 24}px`,
      fontWeight: String(style.fontWeight ?? 700),
      fontFamily: style.fontFamily ?? 'system-ui, sans-serif',
      textShadow: '0 2px 6px rgba(0,0,0,0.45)',
      pointerEvents: 'none',
      whiteSpace: 'nowrap',
      userSelect: 'none',
    } as Partial<CSSStyleDeclaration>);
    el.textContent = value;
    this.game.hud.appendChild(el);
    this.huds.push(el);
    return {
      set: (v) => { el.textContent = String(v); },
      show: () => { el.style.display = ''; },
      hide: () => { el.style.display = 'none'; },
      remove: () => el.remove(),
    };
  }

  // =====================================================
  // Actors, time and effects
  // =====================================================

  /** @internal */
  add(actor: Actor3D): Actor3D {
    actor.scene = this;
    this.actors.push(actor);
    this.world.add(actor.obj);
    return actor;
  }

  /** Remove an actor from the scene. */
  remove(actor: Actor3D): void {
    actor.alive = false;
    const i = this.actors.indexOf(actor);
    if (i >= 0) this.actors.splice(i, 1);
    actor.obj.removeFromParent();
    actor.obj.traverse((o: any) => {
      if (o.isMesh) {
        o.geometry?.dispose();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m: any) => m?.dispose());
      }
    });
  }

  /** All actors with a tag, for example withTag('gem'). */
  withTag(tag: string): Actor3D[] {
    return this.actors.filter((a) => a.alive && a.is(tag));
  }

  /** Run fn after some seconds. */
  after(seconds: number, fn: () => void): void {
    this.timers.push({ left: seconds, every: seconds, fn, repeat: false });
  }

  /** Run fn again and again, every few seconds. */
  every(seconds: number, fn: () => void): void {
    this.timers.push({ left: seconds, every: seconds, fn, repeat: true });
  }

  /** Smoothly change numbers, e.g. tween(gem, { y: 3, scale: 0 }, 0.4). */
  tween(target: object, to: Record<string, number>, seconds: number, opts?: TweenOptions): Tween {
    const tw = new Tween(target as Record<string, any>, to, seconds, opts);
    this.tweens.push(tw);
    return tw;
  }

  /** A quick burst of little glowing balls. */
  burst(x: number, y: number, z: number, color: number | string = '#ffffff', count = 14): void {
    for (let i = 0; i < count; i++) {
      const p = this.sphere(x, y, z, 0.08 + Math.random() * 0.06, { color, glow: color, glowStrength: 2, shadows: false });
      const a = Math.random() * Math.PI * 2;
      const up = Math.random();
      const speed = 2 + Math.random() * 4;
      p.vx = Math.cos(a) * speed;
      p.vz = Math.sin(a) * speed;
      p.vy = 2 + up * 5;
      p.gravity = true;
      this.tween(p, { scale: 0.01 }, 0.7, { onDone: () => p.destroy() });
    }
  }

  // =====================================================
  // Internal
  // =====================================================

  private shape(geo: BufferGeometry, x: number, y: number, z: number, look: Look): Actor3D {
    const mesh = new Mesh(geo, this.material(look));
    mesh.position.set(x, y, z);
    const shadows = look.shadows !== false;
    mesh.castShadow = shadows;
    mesh.receiveShadow = shadows;
    return this.add(new Actor3D(mesh));
  }

  private material(look: Look) {
    const color = look.color ?? '#ffffff';
    const map = look.texture ? this.texture(look.texture, look.repeat ?? 1) : null;
    const transparent = look.opacity !== undefined && look.opacity < 1;
    if (look.unlit) {
      return new MeshBasicMaterial({ color, map, wireframe: !!look.wireframe, transparent, opacity: look.opacity ?? 1 });
    }
    return new MeshStandardMaterial({
      color,
      map,
      metalness: look.metal ?? 0,
      roughness: look.rough ?? 0.6,
      emissive: look.glow ?? '#000000',
      emissiveIntensity: look.glow ? (look.glowStrength ?? 1) : 1,
      wireframe: !!look.wireframe,
      transparent,
      opacity: look.opacity ?? 1,
    });
  }

  private texture(url: string, repeat: number): Texture {
    const key = `${url}|${repeat}`;
    let t = this.textures.get(key);
    if (!t) {
      t = Scene3D.texLoader.load(url);
      t.colorSpace = SRGBColorSpace;
      t.wrapS = t.wrapT = RepeatWrapping;
      t.repeat.set(repeat, repeat);
      t.anisotropy = 8;
      this.textures.set(key, t);
    }
    return t;
  }

  /** @internal */
  setup(game: Game3D): void {
    this.game = game;
    this.camera = new Camera3D(game.width / game.height);
  }

  /** @internal */
  tick(dt: number): void {
    this.update(dt);
    for (const a of [...this.actors]) if (a.alive) a.step(dt, this.gravityStrength, this.groundY);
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
    this.camera.update(dt);
  }

  /** @internal */
  teardown(): void {
    this.destroy();
    this.huds.forEach((h) => h.remove());
    this.camera.orbitControls?.dispose();
    for (const a of [...this.actors]) this.remove(a);
    this.textures.forEach((t) => t.dispose());
  }
}

export type Scene3DClass = new () => Scene3D;
