import { validateReflection } from '../engine3d/postinfo';
import { finish, type Finish } from '../engine3d/finish';
import * as native from '../engine3d/procedural';
import { graphics, lab, type StageOptions, type CompatibilityStage, type Stage, type Experiment } from './extensions';
import { copyTriangles, type TriangleBuffer } from '../engine3d/buffer';
import { Vec3, DEG, mat4, quat, colorToLinear } from '../engine3d/math';
import {
  AmbientLight,
  DirectionalLight,
  Geometry,
  HemisphereLight,
  InstancedMesh,
  Line,
  LineMaterial,
  Mesh,
  Node3D,
  PointLight,
  Points,
  PointsMaterial,
  Scene,
  SpotLight,
  Sprite,
  SpriteMaterial,
  StandardMaterial,
  Texture,
  shapes,
} from '../engine3d/scene';
import { cameraRay, raycast } from '../engine3d/pick';
import { Actor3D, worldBox, type Vec3Like } from './Actor3D';
import { Camera3D } from './Camera3D';
import type { Game3D } from './Game3D';
import type { Input } from '../Input';
import { Tween, type TweenOptions } from '../Tween';
import type { Playable, Timeline, Targets, AnimVars, TimelineVars } from '../motion/Motion';
import { SceneMotion } from '../motion/SceneMotion';
import { fetchBytes } from '../engine3d/fetchfile';

/** An audio context that was closed (scene ended) or not allowed yet rejects; that is expected, not an error. */
const quietAudio = () => undefined;

/** How a shape looks. */
export interface Look extends Finish {
  /** Tangent-space normal texture URL. Uses the same UV scale as the colour map. */
  normalMap?: string;
  /** Packed linear ambient occlusion, roughness and metalness on base UVs. */
  ormMap?: string;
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
  /** Draw both sides of a surface. */
  doubleSided?: boolean;
  /** Discard texture pixels with alpha below this value. */
  alphaCutoff?: number;
  /** Test against existing surfaces and update the depth buffer. */
  depthTest?: boolean;
  depthWrite?: boolean;
  /** Cast and receive shadows (default true). */
  shadows?: boolean;
  /** Old and used: dirt, scuffs and calmer shine (0–1). */
  wear?: number;
  /** Patches of rust (0–1), best on metal. */
  rust?: number;
}

export interface HudStyle {
  fontSize?: number;
  color?: string;
  fontWeight?: string | number;
  fontFamily?: string;
  align?: 'left' | 'center' | 'right';
  /** Background colour behind the text (labels only). */
  background?: string;
}

/** A piece of text drawn on top of the 3D view (score, lives, titles). */
export interface HudText {
  set(value: string | number): void;
  show(): void;
  hide(): void;
  remove(): void;
}

/** A sound you can play, stop and change. */
export interface Sound {
  play(): void;
  stop(): void;
  /** 0 = silent, 1 = normal. */
  volume(v: number): void;
}

/** Something you can switch off again (controls, debug tools...). */
export interface Handle {
  stop(): void;
}

/** Effects you can switch on with scene.effect(name). */
export type EffectName =
  | 'bloom'
  | 'outline'
  | 'focus'
  | 'ao'
  | 'ssr'
  | 'film'
  | 'glitch'
  | 'pixel'
  | 'trail'
  | 'smooth'
  | 'halftone'
  | 'dots'
  | 'vignette'
  | 'posterise'
  | 'invert'
  | 'sepia'
  | 'rgbShift'
  | 'godRays'
  | 'motionBlur'
  | 'chromatic'
  | 'grade'
  | 'letterbox';

/** Settings for scene.effect(). Each effect uses the ones that make sense for it. */
export interface EffectOptions {
  /** How strong: bloom, ao, outline, film, glitch, trail (how long it lasts, 0–1), vignette, sepia, rgbShift. */
  strength?: number;
  /** Glow spread for bloom, corner size for ao or maximum ray distance for ssr (default 12 units). */
  radius?: number;
  /** bloom: how bright something must be to glow (0–1). */
  threshold?: number;
  /** outline: which actors get an outline. */
  actors?: Actor3D[];
  /** outline: line colour. */
  color?: number | string;
  /** focus: distance that is sharp. */
  focus?: number;
  /** focus: how blurry the rest is. */
  blur?: number;
  /** pixel, dots, halftone: size of the pixels or dots. outline: line width in pixels. */
  size?: number;
  /** film: black and white. */
  grey?: boolean;
  /** focus: oval blur like an anamorphic film lens. */
  anamorphic?: boolean;
  /** grade: 'film', 'tealOrange', 'warm', 'cool', 'bleach', 'noir' or 'dream'. letterbox: use size for the shape (2.39 = cinema). */
  preset?: string;
}

/** Settings for scene.cinematic(): a film look in one call. */
export interface CinematicOptions {
  /** Colour look: 'film' (default), 'tealOrange', 'warm', 'cool', 'bleach', 'noir', 'dream' — or false. */
  grade?: string | false;
  /** Screen-space reflection strength (0–1). Disabled by default. */
  ssr?: number;
  /** Ambient occlusion strength. Disabled by default. */
  ao?: number;
  /** Film grain 0–1 (default 0.15). */
  grain?: number;
  /** Darker corners 0–1 (default 0.45). */
  vignette?: number;
  /** Cinema bars: true (2.39 : 1) or a shape such as 1.85. */
  bars?: boolean | number;
  /** Shafts of sunlight (default on). */
  rays?: boolean;
  /** Motion blur when the camera moves (default on). */
  blur?: boolean;
  /** Lens colour fringes 0–1 (default 0.35). */
  fringe?: number;
  /** Something to keep sharp (rack focus); the rest goes soft. */
  focus?: Actor3D | number;
  /** Oval out-of-focus blur like an anamorphic lens. */
  anamorphic?: boolean;
}

/** Options for particles(). */
export interface ParticleOptions {
  count?: number;
  color?: number | string;
  /** Size of each dot. */
  size?: number;
  /** Size of the box the particles live in. */
  area?: Vec3Like;
  /** Centre of that box. */
  centre?: Vec3Like;
  /** Movement in units per second (snow: { x: 0, y: -1, z: 0 }). */
  speed?: Vec3Like;
  /** Glow and add up (good for stars, sparks, fire). */
  glow?: boolean;
}

interface Timer {
  left: number;
  every: number;
  fn: () => void;
  repeat: boolean;
}

/** One camera shot for scene.shots([...]). Points are [x, y, z]. */
export interface Shot {
  /** How long the shot lasts. */
  seconds: number;
  /** Where the camera starts (and ends, if `to` is missing). */
  from: [number, number, number];
  /** Where the camera ends. */
  to?: [number, number, number];
  /** What the camera looks at (a point or an actor). */
  look: [number, number, number] | Actor3D;
  /** What it looks at by the end (for a pan). */
  lookTo?: [number, number, number] | Actor3D;
  /** Lens in mm (24 wide … 85 close … 200 long). */
  lens?: number;
  /** Keep this sharp (rack focus to it). */
  focus?: Actor3D | number;
  focusSeconds?: number;
  /** Hand-held sway (0 = on a tripod). */
  handheld?: number;
  /** Words on screen during the shot. */
  caption?: string;
  /** 'smooth' (default) or 'linear'. */
  ease?: 'smooth' | 'linear';
  /** Called when the shot starts (change the sky, start an animation…). */
  start?: () => void;
}

/** Times of day for realSky({ time }). */
export type SkyTime = 'dawn' | 'morning' | 'midday' | 'golden' | 'sunset' | 'blue' | 'night';
const SKY_TIMES: Record<SkyTime, { sunHeight: number; clouds: number; haze: number; brightness: number }> = {
  dawn: { sunHeight: 2, clouds: 0.3, haze: 0.7, brightness: 0.9 },
  morning: { sunHeight: 20, clouds: 0.35, haze: 0.4, brightness: 1 },
  midday: { sunHeight: 65, clouds: 0.3, haze: 0.2, brightness: 1 },
  golden: { sunHeight: 9, clouds: 0.35, haze: 0.5, brightness: 1 },
  sunset: { sunHeight: 3, clouds: 0.5, haze: 0.65, brightness: 1 },
  blue: { sunHeight: -4, clouds: 0.2, haze: 0.4, brightness: 1.2 },
  night: { sunHeight: -15, clouds: 0.15, haze: 0.2, brightness: 1 },
};

/** A colour as 0–1 screen values (effects work after tone mapping, so no linear conversion). */
function colorToSRGB(c: number | string): [number, number, number] {
  const n = typeof c === 'number' ? c : parseInt(c.replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const told = new Set<string>();
/** Say once that a feature is not ready yet in Roar's own renderer. */
function comingSoon(what: string): void {
  if (told.has(what)) return;
  told.add(what);
  console.info(`[Roar.js] ${what} is coming soon in Roar's own renderer. Your game keeps running without it.`);
}

let orbitModule: Promise<typeof import('../engine3d/orbit')> | undefined;
let controlsModule: Promise<typeof import('../engine3d/controls')> | undefined;
let gltfModule: Promise<typeof import('../engine3d/gltf')> | undefined;
let engineModule: Promise<typeof import('../engine3d/index')> | undefined;
let postModule: Promise<typeof import('../engine3d/post')> | undefined;
let worldfxModule: Promise<typeof import('../engine3d/worldfx')> | undefined;
let fbxModule: Promise<typeof import('../engine3d/fbx')> | undefined;
let loadersModule: Promise<typeof import('../engine3d/loaders')> | undefined;

/**
 * Scene3D — one screen of a 3D game.
 *
 * Extend it and fill in create() and update(dt).
 * Extra features (models, controls...) download only the first time you use them.
 */
export class Scene3D {
  game!: Game3D;
  /** @internal */
  readonly world = new Scene();
  /** The camera that looks at the world. */
  camera!: Camera3D;
  /** Pull towards the ground for actors with gravity (units/second²). */
  gravityStrength = -25;
  /** The height of the flat floor made by ground(). null = no floor. */
  groundY: number | null = null;

  private groundFn?: (x: number, z: number) => number;
  private actors: Actor3D[] = [];
  private tweens: Tween[] = [];
  private timers: Timer[] = [];
  private huds: HTMLElement[] = [];
  private textures = new Map<string, Texture>();
  private owned = new Set<Geometry>();
  private audio?: AudioContext;
  private sounds: { stop(): void }[] = [];
  private cleanups: (() => void)[] = [];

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
  box(x: number, y: number, z: number, size: Vec3Like | number = 1, look: Look = {}): Actor3D {
    const s = typeof size === 'number' ? { x: size, y: size, z: size } : size;
    const a = this.shape(shapes.box(s.x, s.y, s.z), x, y, z, look);
    a.shapeInfo = { kind: 'box', x: s.x, y: s.y, z: s.z };
    return a;
  }

  /** A ball. */
  sphere(x: number, y: number, z: number, radius = 0.5, look: Look = {}): Actor3D {
    const a = this.shape(shapes.sphere(radius, 32, 16), x, y, z, look).hitRadius(radius);
    a.shapeInfo = { kind: 'ball', r: radius };
    return a;
  }

  /** A tube / pillar. */
  cylinder(x: number, y: number, z: number, radius = 0.5, height = 1, look: Look = {}): Actor3D {
    const a = this.shape(shapes.cylinder(radius, radius, height, 32), x, y, z, look);
    a.shapeInfo = { kind: 'cylinder', r: radius, h: height };
    return a;
  }

  /** A cone (party hat, tree top, spike). */
  cone(x: number, y: number, z: number, radius = 0.5, height = 1, look: Look = {}): Actor3D {
    const a = this.shape(shapes.cylinder(0, radius, height, 32), x, y, z, look);
    a.shapeInfo = { kind: 'cone', r: radius, h: height };
    return a;
  }

  /** A pill shape — great for simple characters. */
  capsule(x: number, y: number, z: number, radius = 0.4, height = 1, look: Look = {}): Actor3D {
    const a = this.shape(shapes.capsule(radius, height, 8, 16), x, y, z, look);
    a.shapeInfo = { kind: 'capsule', r: radius, h: height };
    return a;
  }

  /** A ring / doughnut. */
  ring(x: number, y: number, z: number, radius = 0.6, thickness = 0.15, look: Look = {}): Actor3D {
    return this.shape(shapes.torus(radius, thickness, 16, 48), x, y, z, look);
  }

  /** A flat floor. Actors with gravity land on it. */
  ground(size = 50, look: Look = {}): Actor3D {
    const a = this.shape(shapes.plane(size, size), 0, 0, 0, { color: '#3a7d44', rough: 0.9, ...look });
    a.rx = -90;
    a.shadows(false, true);
    this.groundY = 0;
    this.groundFn = undefined;
    return a;
  }

  /**
   * Hills and valleys. height(x, z) returns how high the land is at that spot.
   * Actors with gravity walk on it.
   */
  terrain(size: number, height: (x: number, z: number) => number, look: Look & { snow?: number; rock?: number | string | boolean } = {}, detail = 128): Actor3D {
    const geo = shapes.plane(size, size, detail, detail).rotateX(-Math.PI / 2);
    const p = geo.position;
    for (let i = 0; i < p.length; i += 3) p[i + 1] = height(p[i], p[i + 2]);
    geo.computeNormals();
    geo.computeBounds();
    // Steep slopes show bare rock; above the snow line, flat-enough ground is white.
    const paint = look.snow !== undefined || look.rock;
    if (paint) {
      const grass = colorToLinear(look.color ?? '#4c9a52');
      const rock = colorToLinear(typeof look.rock === 'string' || typeof look.rock === 'number' ? look.rock : '#6f6a62');
      const snow = colorToLinear('#f4f7fb');
      const col = new Float32Array(p.length);
      const n = geo.normal!;
      const noise = (x: number, z: number) => Math.sin(x * 0.37 + z * 0.21) * 0.6 + Math.sin(x * 0.11 - z * 0.53) * 0.4;
      for (let i = 0; i < p.length; i += 3) {
        const slope = n[i + 1];
        const steep = look.rock ? 1 - Math.max(0, Math.min(1, (slope - 0.62) / 0.15)) : 0;
        let c = grass.map((v, k) => v + (rock[k] - v) * steep);
        if (look.snow !== undefined) {
          const above = (p[i + 1] + noise(p[i], p[i + 2]) * 1.2 - look.snow) / 1.5;
          const white = Math.max(0, Math.min(1, above)) * Math.max(0, Math.min(1, (slope - 0.45) / 0.2));
          c = c.map((v, k) => v + (snow[k] - v) * white);
        }
        col.set(c, i);
      }
      geo.color = col;
    }
    const a = this.shape(geo, 0, 0, 0, { color: '#4c9a52', rough: 0.95, ...look, ...(paint ? { color: '#ffffff' } : {}) });
    if (paint) (a.obj as Mesh).material.vertexColors = true;
    a.shadows(false, true);
    this.groundFn = height;
    this.groundY = 0;
    this._terrain = { size, height, detail };
    this._physics?.rebuildGround();
    return a;
  }

  private _terrain?: { size: number; height: (x: number, z: number) => number; detail: number };
  private _physics?: import('./physics3d').World3D;
  private _physicsLoading?: Promise<import('./physics3d').World3D>;
  /** @internal for physics: the terrain's size and height rule */
  terrainInfo() { return this._terrain; }

  /**
   * Switch on real 3D physics (about 1.6 MB compressed, downloaded the first time). Units are metres.
   * The terrain or flat ground becomes solid. Then give actors bodies with actor.physics().
   * Returns { gravity, paused, debug(), ray(from, dir) }.
   */
  async physics(opts: import('./physics3d').Physics3DOptions = {}): Promise<import('./physics3d').PhysicsWorld3D> {
    const w = await this.physicsWorld(opts);
    if (opts.gravity !== undefined) w.gravity = opts.gravity;
    return w;
  }

  /** @internal the physics world, made once */
  physicsWorld(opts: import('./physics3d').Physics3DOptions = {}): Promise<import('./physics3d').World3D> {
    if (this._physics) return Promise.resolve(this._physics);
    if (this.ended) return Promise.reject(ended3D());
    this._physicsLoading ??= import('./physics3d').then(async ({ makePhysics3D }) => {
      if (this.ended) throw ended3D();
      const w = await makePhysics3D(this, opts);
      // The scene ended while physics was starting: its cleanups already ran, so free this world now.
      if (this.ended) { w.dispose(); throw ended3D(); }
      this._physics = w;
      this.cleanups.push(() => { this._physics?.dispose(); this._physics = undefined; });
      return this._physics;
    });
    this._physicsLoading.catch(() => { /* reported to whoever awaits it */ });
    return this._physicsLoading;
  }

  /**
   * Join two actors with a joint (both get physics if they have none). Pass null as the second actor to pin to the world.
   * Kinds: 'hinge' (doors, wheels, see-saws), 'ball' (chains, ragdolls), 'slider' (pistons, lifts), 'spring', 'rope', 'glue'.
   * @example
   * const door = this.box(2, 1.5, 0, { x: 1.6, y: 3, z: 0.15 });
   * const hinge = await this.join(door, null, 'hinge', { at: { x: 1.2, y: 1.5, z: 0 }, axis: 'y', limits: [-100, 100] });
   * hinge.moveTo(90); // swing it open like a motor
   */
  async join(a: Actor3D, b: Actor3D | null, kind: import('./physics3d').JointKind, opts: import('./physics3d').Joint3DOptions = {}): Promise<import('./physics3d').Joint3D> {
    const w = await this.physicsWorld();
    if (!w.bodyOf(a)) await a.physics();
    if (b && !w.bodyOf(b)) await b.physics();
    return w.join(a, b, kind, opts);
  }

  /**
   * A driveable car with real wheels and springs. Call car.drive(throttle, steer) every frame.
   * @example
   * this.myCar = await this.car(0, 2, 0, { color: 0xff5544 });
   * update() { this.myCar.drive(-this.input.axisY(), this.input.axisX()); }
   */
  async car(x: number, y: number, z: number, opts: import('./physics3d').CarOptions = {}): Promise<import('./physics3d').Car3D> {
    const w = await this.physicsWorld();
    let body = opts.body;
    let half: Vec3Like;
    if (!body) {
      const [sx, sy, sz] = opts.size ?? [1.8, 0.6, 3.6];
      body = this.box(x, y, z, { x: sx, y: sy, z: sz }, { color: opts.color ?? 0xff5a3c, rough: 0.35, metal: 0.2 });
      const cabin = this.box(0, sy * 0.85, -sz * 0.08, { x: sx * 0.82, y: sy * 0.75, z: sz * 0.48 }, { color: 0x223344, rough: 0.15, metal: 0.4 });
      body.obj.add(cabin.obj);
      half = { x: sx / 2, y: sy / 2, z: sz / 2 };
    } else {
      body.x = x;
      body.y = y;
      body.z = z;
      const b = worldBox(body.obj);
      half = b ? { x: (b.max.x - b.min.x) / 2, y: (b.max.y - b.min.y) / 2, z: (b.max.z - b.min.z) / 2 } : { x: 0.9, y: 0.3, z: 1.8 };
    }
    if (!w.bodyOf(body)) await body.physics({ friction: 0.3, density: 2 });
    const r = opts.wheelRadius ?? 0.4;
    const wheels = [0, 1, 2, 3].map(() => this.cylinder(0, 0, 0, r, r * 0.7, { color: 0x1c1c22, rough: 0.8 }));
    return w.addCar(body, wheels, opts, half);
  }

  /** How high the floor is at a spot (flat ground or terrain). */
  groundAt(x: number, z: number): number | null {
    if (this.groundFn) return this.groundFn(x, z);
    return this.groundY;
  }

  /** A flat picture or sign standing up. */
  panel(x: number, y: number, z: number, width = 1, height = 1, look: Look = {}): Actor3D {
    return this.shape(shapes.plane(width, height), x, y, z, look);
  }

  /** A picture that always faces the camera (trees in the distance, icons, 2D characters in 3D). */
  billboard(url: string, x: number, y: number, z: number, scale = 1): Actor3D {
    const mat = new SpriteMaterial();
    mat.map = this.texture(url, 1);
    const s = new Sprite(mat);
    s.position.set(x, y, z);
    s.scale.set(scale, scale, 1);
    return this.add(new Actor3D(s));
  }

  /** A line through some points (paths, laser beams, drawings). */
  line(points: Vec3Like[], color: number | string = '#ffffff'): Actor3D {
    const geo = new Geometry(new Float32Array(points.flatMap((p) => [p.x, p.y, p.z])));
    this.owned.add(geo);
    const mat = new LineMaterial();
    mat.color = colorToLinear(color);
    return this.add(new Actor3D(new Line(geo, mat)));
  }

  /**
   * Lots of copies of one shape, drawn super fast (forests, crowds, coins, stars).
   * place(i) says where copy number i goes.
   */
  many(
    kind: 'box' | 'sphere' | 'cone' | 'cylinder' | 'capsule' | 'ring',
    count: number,
    place: (i: number) => { x: number; y: number; z: number; scale?: number; ry?: number; color?: number | string },
    look: Look = {},
  ): Actor3D {
    const geos = {
      box: () => shapes.box(1, 1, 1),
      sphere: () => shapes.sphere(0.5, 16, 12),
      cone: () => shapes.cylinder(0, 0.5, 1, 16),
      cylinder: () => shapes.cylinder(0.5, 0.5, 1, 16),
      capsule: () => shapes.capsule(0.3, 0.6, 4, 12),
      ring: () => shapes.torus(0.5, 0.15, 12, 32),
    };
    const geo = geos[kind]();
    this.owned.add(geo);
    const mesh = new InstancedMesh(geo, this.material(look), count);
    const m = mat4.create();
    const q = quat.create();
    const up = new Vec3(0, 1, 0);
    for (let i = 0; i < count; i++) {
      const p = place(i);
      const s = p.scale ?? 1;
      quat.fromAxisAngle(q, up, (p.ry ?? 0) * DEG);
      mat4.compose(m, new Vec3(p.x, p.y, p.z), q, new Vec3(s, s, s));
      mesh.setMatrixAt(i, m);
      if (p.color !== undefined) mesh.setColorAt(i, p.color);
    }
    mesh.castShadow = mesh.receiveShadow = look.shadows !== false;
    return this.add(new Actor3D(mesh));
  }

  /** Floating dots: snow, rain, stars, dust, sparks. */
  particles(opts: ParticleOptions = {}): Actor3D {
    const count = opts.count ?? 1000;
    const area = opts.area ?? { x: 40, y: 20, z: 40 };
    const c = opts.centre ?? { x: 0, y: area.y / 2, z: 0 };
    const speed = opts.speed ?? { x: 0, y: -1, z: 0 };
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3] = c.x + (Math.random() - 0.5) * area.x;
      arr[i * 3 + 1] = c.y + (Math.random() - 0.5) * area.y;
      arr[i * 3 + 2] = c.z + (Math.random() - 0.5) * area.z;
    }
    const geo = new Geometry(arr);
    this.owned.add(geo);
    const mat = new PointsMaterial();
    mat.color = colorToLinear(opts.color ?? '#ffffff');
    mat.size = opts.size ?? 0.1;
    mat.additive = !!opts.glow;
    const actor = this.add(new Actor3D(new Points(geo, mat)));
    const wrap = (v: number, mid: number, size: number) => {
      const lo = mid - size / 2;
      return ((((v - lo) % size) + size) % size) + lo;
    };
    actor.onUpdate = (dt) => {
      for (let i = 0; i < count; i++) {
        const k = i * 3;
        arr[k] = wrap(arr[k] + speed.x * dt, c.x, area.x);
        arr[k + 1] = wrap(arr[k + 1] + speed.y * dt, c.y, area.y);
        arr[k + 2] = wrap(arr[k + 2] + speed.z * dt, c.z, area.z);
      }
      geo.version++;
    };
    return actor;
  }

  // =====================================================
  // Models (the loader downloads only when used)
  // =====================================================

  /**
   * Load a 3D model. Use await.
   * Works with .glb, .gltf (compressed ones too), .fbx, .obj, .stl and .ply files. Animations come from .glb/.gltf.
   */
  async model(
    url: string,
    x = 0,
    y = 0,
    z = 0,
    opts: { scale?: number; shadows?: boolean; materials?: string; look?: Look; maxMB?: number; budget?: Partial<import('../engine3d/fetchfile').LoadBudget> } = {},
  ): Promise<Actor3D> {
    const path = url.split(/[?#]/)[0];
    const ext = (path.startsWith('blob:') && url.includes('#.') ? url : path).split('.').pop()!.toLowerCase();
    const get = { signal: this.loads.signal, maxBytes: opts.maxMB ? opts.maxMB * 1024 * 1024 : undefined, budget: opts.budget };
    let root: Node3D;
    let clips: import('../engine3d/animation').Clip[] = [];
    if (ext === 'glb' || ext === 'gltf') {
      gltfModule ??= import('../engine3d/gltf');
      const loaded = await (await gltfModule).loadGLTF(url, get);
      root = loaded.scene;
      clips = loaded.clips;
    } else if (ext === 'obj' || ext === 'stl' || ext === 'ply') {
      loadersModule ??= import('../engine3d/loaders');
      const L = await loadersModule;
      const bytes = await fetchBytes(url, get);
      const geo = ext === 'obj' ? L.parseOBJ(new TextDecoder().decode(bytes)) : ext === 'stl' ? L.parseSTL(bytes) : L.parsePLY(bytes);
      const { budgetFor } = await import('../engine3d/fetchfile');
      budgetFor(opts.budget).spend('vertices', geo.position.length / 3);
      const mat = this.material({ color: geo.color ? '#ffffff' : '#c8ccd4', rough: 0.6, ...(opts.look ?? {}) });
      if (geo.color) mat.vertexColors = true;
      root = new Mesh(geo, mat);
    } else if (ext === 'vtk') {
      const { parseArtwork } = await import('../engine3d/artwork');
      const geometry = await parseArtwork(ext, await fetchBytes(url, { ...get, maxBytes: Math.min(get.maxBytes ?? Infinity, 64 * 1024 * 1024) }), opts.budget);
      root = new Mesh(geometry, this.material(opts.look ?? {}));
    } else if (ext === 'fbx') {
      fbxModule ??= import('../engine3d/fbx');
      root = (await (await fbxModule).loadFBX(url, get)).scene;
    } else {
      comingSoon(`Loading .${ext} models (use .glb, .gltf, .fbx, .obj, .stl, .ply or .vtk)`);
      root = new Node3D();
    }
    if (this.loads.signal.aborted) throw new Error('[Roar.js] The scene ended before the model finished loading.');
    root.position.set(x, y, z);
    if (opts.scale) root.scale.setScalar(opts.scale);
    const actor = this.add(new Actor3D(root, clips));
    actor.shadows(opts.shadows !== false, opts.shadows !== false);
    return actor;
  }

  /** Show a live canvas on a native 3D plane. Return false from paint to skip an upload. */
  screen(canvas: HTMLCanvasElement, x: number, y: number, z: number, width: number, height: number,
    paint: (dt: number) => boolean | void, dispose?: () => void): Actor3D {
    const actor = this.shape(shapes.plane(width, height), x, y, z, {unlit: true, shadows: false});
    const texture = new Texture(canvas);
    texture.wrap = 'clamp';
    (actor.obj as Mesh).material.map = texture;
    const stop = () => {
      this.game.onFrame.delete(tick);
      this.signal.removeEventListener('abort', stop);
      this.game.renderer.disposeTexture(texture);
      dispose?.();
    };
    const tick = (dt: number) => {
      if (!actor.alive) return stop();
      if (actor.visible && paint(dt) !== false) texture.version++;
    };
    this.signal.addEventListener('abort', stop, {once: true});
    this.game.onFrame.add(tick);
    return actor;
  }

  /** Build a native solid. Specialised add-on geometry is available through advancedSolid. */
  solid(kind: string, x: number, y: number, z: number, args: number[] = [], look: Look = {}): Actor3D {
    return this.shape(native.solid(kind, args), x, y, z, look);
  }

  knot(x: number, y: number, z: number, radius = 1, thickness = 0.25, look: Look = {}): Actor3D {
    return this.shape(native.knot(radius, thickness), x, y, z, look);
  }

  roundedBox(
    x: number,
    y: number,
    z: number,
    size: number | Vec3Like = 1,
    rounding = 0.1,
    look: Look = {},
  ): Actor3D {
    return this.shape(native.roundedBox(size, rounding), x, y, z, look);
  }

  pipe(points: Vec3Like[], radius = 0.1, look: Look = {}, closed = false): Actor3D {
    return this.shape(native.pipe(points, radius, closed), 0, 0, 0, look);
  }

  vase(x: number, y: number, z: number, profile: [number, number][], look: Look = {}): Actor3D {
    return this.shape(native.vase(profile), x, y, z, look);
  }

  extrude(
    x: number,
    y: number,
    z: number,
    outline: [number, number][],
    depth = 0.2,
    look: Look = {},
  ): Actor3D {
    return this.shape(native.extrude(outline, depth), x, y, z, look);
  }

  hull(points: Vec3Like[], look: Look = {}): Actor3D {
    return this.shape(native.hull(points), 0, 0, 0, look);
  }

  surface(point: (u: number, v: number) => Vec3Like, look: Look = {}, columns = 48, rows = 48): Actor3D {
    return this.shape(native.surface(point, columns, rows), 0, 0, 0, look);
  }

  /** Load a Roar Lab lesson by number or shader name. */
  async experiment(
    id: number | string,
    x = 0,
    y = 0,
    z = 0,
    width?: number,
    height?: number,
  ): Promise<Actor3D & Experiment> {
    return (await lab()).experiment(this, id, x, y, z, width, height);
  }

  /** Advanced renderers run on a separate canvas. */
  stage(
    x?: number,
    y?: number,
    z?: number,
    options?: StageOptions & { backend?: 'native' },
  ): Promise<Actor3D & { stage: Stage }>;
  stage(
    x: number | undefined,
    y: number | undefined,
    z: number | undefined,
    options: StageOptions & { backend: 'compatibility' },
  ): Promise<Actor3D & { stage: CompatibilityStage }>;
  stage(
    x?: number,
    y?: number,
    z?: number,
    options?: StageOptions,
  ): Promise<Actor3D & { stage: Stage | CompatibilityStage }>;
  async stage(
    x = 0,
    y = 0,
    z = 0,
    options: StageOptions = {},
  ): Promise<Actor3D & { stage: Stage | CompatibilityStage }> {
    if (options.backend === 'compatibility') return (await graphics()).stage(this, x, y, z, options);
    return (await import('../engine3d/stage')).stage(this, x, y, z, options);
  }

  tool(name: 'postprocessing/FilmPass'): Promise<Pick<typeof import('../engine3d/stage'), 'FilmPass'>>;
  tool(name: 'roar'): Promise<typeof import('../engine3d/index')>;
  tool(name: string): Promise<Record<string, unknown>>;
  async tool(name: string): Promise<Record<string, unknown>> {
    if (name === 'postprocessing/FilmPass') return { FilmPass: (await import('../engine3d/stage')).FilmPass };
    if (name === 'roar') return import('../engine3d/index');
    return (await graphics()).tool(name.replace(/^compatibility\//, ''));
  }

  /** Load native Bézier, Catmull–Rom and NURBS tools only when needed. */
  curves() {
    return import('../engine3d/curves');
  }

  /** Fill a simple 2D outline in the XY plane. */
  async polygon(
    x: number,
    y: number,
    z: number,
    outline: [number, number][],
    look: Look = {},
  ): Promise<Actor3D> {
    const { fill } = await import('../engine3d/profiles');
    this.signal.throwIfAborted();
    return this.shape(fill(outline), x, y, z, look);
  }

  /** Sweep an outline along an open or closed path, with caps on open paths. */
  async sweep(
    outline: [number, number][],
    path: { getPointAt(t: number): Vec3Like },
    look: Look = {},
    segments = 64,
    closed = false,
  ): Promise<Actor3D> {
    const { sweepProfile } = await import('../engine3d/profiles');
    this.signal.throwIfAborted();
    return this.shape(sweepProfile(outline, path, segments, closed), 0, 0, 0, look);
  }

  /** Join consecutive cross-sections to build a shell. */
  loft(sections: Vec3Like[][], look: Look = {}, closed: boolean | native.LoftOptions = true): Actor3D {
    return this.shape(native.loft(sections, closed), 0, 0, 0, look);
  }

  /** Sweep a tube along a parametric path. */
  tube(
    path: (t: number) => Vec3Like,
    radius = 0.1,
    look: Look = {},
    closed = false,
    segments = 64,
    sides = 12,
  ): Actor3D {
    return this.shape(native.tube(path, segments, radius, sides, closed), 0, 0, 0, look);
  }

  /** Export static geometry to a Blob without triggering a browser download. */
  async exportMesh(
    format: import('../engine3d/meshExport').MeshFormat = 'glb',
    actor?: Actor3D,
  ): Promise<Blob> {
    const { exportMesh } = await import('../engine3d/meshExport');
    return exportMesh(actor?.obj ?? this.world, format);
  }

  async advancedSolid(
    kind: string,
    x: number,
    y: number,
    z: number,
    args: unknown[] = [],
    look: Look = {},
  ): Promise<Actor3D> {
    if (kind.startsWith('compatibility/'))
      return (await graphics()).advancedSolid(this, kind.slice(14), x, y, z, args, look);
    if (kind === 'convex' && Array.isArray(args[0])) return this.hull(args[0], look).moveTo(x, y, z);
    if (kind === 'lathe' && Array.isArray(args[0]) && args.length <= 2) {
      const profile: [number, number][] = args[0].map((p) => [p.x ?? p[0], p.y ?? p[1]]);
      return this.shape(native.vase(profile, args[1] as number | undefined), x, y, z, look);
    }
    if (kind === 'parametric' && typeof args[0] === 'function') {
      const fn = args[0];
      return this.surface(
        (u, v) => {
          const out = new Vec3();
          return fn(u, v, out) ?? out;
        },
        look,
        Number(args[1] ?? 48),
        Number(args[2] ?? 48),
      ).moveTo(x, y, z);
    }
    const path = args[0] as { getPointAt?: (t: number) => Vec3Like } | undefined;
    if (kind === 'tube' && typeof path?.getPointAt === 'function') {
      return this.tube(
        (t) => path.getPointAt!(t),
        Number(args[2] ?? 1),
        look,
        Boolean(args[4]),
        Number(args[1] ?? 64),
        Number(args[3] ?? 8),
      ).moveTo(x, y, z);
    }
    const argc: Record<string, number> = {
      box: 3,
      sphere: 3,
      cylinder: 4,
      cone: 3,
      capsule: 4,
      plane: 4,
      torus: 4,
      torusKnot: 6,
      roundedBox: 5,
      circle: 4,
      ring: 6,
      icosahedron: 1,
      tetrahedron: 1,
      dodecahedron: 1,
      octahedron: 1,
      teapot: 2,
    };
    if (
      Object.prototype.hasOwnProperty.call(argc, kind) &&
      args.length <= argc[kind] &&
      args.every((n) => n === undefined || typeof n === 'number')
    )
      return this.solid(kind, x, y, z, args as number[], look);
    const geometry = (await import('../engine3d/sections')).section(kind, args);
    this.signal.throwIfAborted();
    if (geometry) return this.shape(geometry, x, y, z, look);
    return (await graphics()).advancedSolid(this, kind, x, y, z, args, look);
  }

  async adopt(object: unknown, clips?: unknown[]): Promise<Actor3D> {
    if (object instanceof Actor3D) return this.copy(object);
    if (object instanceof Node3D) {
      const { cloneTree } = await import('../engine3d/gltf');
      const model = cloneTree(object, (clips ?? []) as import('../engine3d/animation').Clip[]);
      return this.add(new Actor3D(model.scene, model.clips));
    }
    if (object instanceof ArrayBuffer) return this.fromGLB(object);
    const { convertObject } = await import('../engine3d/adopt');
    this.signal.throwIfAborted();
    const model = convertObject(object, clips);
    if (model) return this.add(new Actor3D(model.scene, model.clips)).shadows(true, true);
    return (await graphics()).adopt(this, object, clips);
  }

  /** Native formats use Roar's own loader. Only use optional loaders for trusted files. */
  async artwork(
    url: string,
    x = 0,
    y = 0,
    z = 0,
    look: Look = {},
    mode: 'native' | 'compatibility' = 'native',
  ): Promise<Actor3D> {
    if (/\.(glb|gltf|obj|stl|ply|fbx)$/i.test(url.split(/[?#]/)[0]))
      return this.model(url, x, y, z, { look });
    const ext = url.split(/[?#]/)[0].split('.').pop()!.toLowerCase();
    if (
      mode === 'native' &&
      ['3ds', 'md2', 'vtk', 'dae', '3mf', 'amf', 'kmz', 'wrl', 'vrml', 'usd', 'usda', 'usdz'].includes(ext)
    ) {
      const { parseArtwork } = await import('../engine3d/artwork');
      const data = await fetchBytes(url, { signal: this.signal, maxBytes: 64 * 1024 * 1024 });
      if (ext === 'usd' && new TextDecoder().decode(data.slice(0, 8)) === 'PXR-USDC')
        return (await graphics()).artwork(this, url, x, y, z, look);
      const geo = await parseArtwork(ext, data);
      this.signal.throwIfAborted();
      return this.shape(geo, x, y, z, look);
    }
    return (await graphics()).artwork(this, url, x, y, z, look);
  }

  /** Adopt triangle geometry as a native actor, with a fresh Roar material. */
  mesh(data: TriangleBuffer, x = 0, y = 0, z = 0, look: Look = {}): Actor3D {
    const geo = copyTriangles(data);
    const actor = this.shape(geo, x, y, z, geo.color ? {color: '#ffffff', ...look} : look);
    if (geo.color) (actor.obj as Mesh).material.vertexColors = true;
    return actor;
  }

  /** Read a binary model directly from memory. Keeps the scene's loading limits. */
  async fromGLB(bytes: ArrayBuffer, budget?: Partial<import('../engine3d/fetchfile').LoadBudget>): Promise<Actor3D> {
    const signal = this.loads.signal;
    signal.throwIfAborted();
    gltfModule ??= import('../engine3d/gltf');
    const {scene, clips} = await (await gltfModule).parseGLTF(bytes, '', {signal, budget});
    signal.throwIfAborted();
    return this.add(new Actor3D(scene, clips)).shadows(true, true);
  }

  /** Make a copy of an actor (works with animated models too). Use await. */
  async copy(actor: Actor3D, x = actor.x, y = actor.y, z = actor.z): Promise<Actor3D> {
    gltfModule ??= import('../engine3d/gltf');
    const { cloneTree } = await gltfModule;
    const { scene, clips } = cloneTree(actor.obj, actor.clips);
    scene.position.set(x, y, z);
    return this.add(new Actor3D(scene, clips));
  }

  /** Put several actors together so they move as one. */
  group(x = 0, y = 0, z = 0, ...children: Actor3D[]): Actor3D {
    const g = new Node3D();
    g.position.set(x, y, z);
    const actor = this.add(new Actor3D(g));
    for (const c of children) {
      const i = this.actors.indexOf(c);
      if (i >= 0) this.actors.splice(i, 1);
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
  sun(x = 10, y = 20, z = 10, opts: { color?: number | string; strength?: number; shadows?: boolean; area?: number; softness?: number; shadowStrength?: number; cascades?: boolean } = {}): Actor3D {
    const light = new DirectionalLight(opts.color ?? '#ffffff', opts.strength ?? 2);
    light.position.set(x, y, z);
    if (opts.shadows !== false) {
      light.castShadow = true;
      const strength = opts.shadowStrength ?? 1;
      if (!Number.isFinite(strength) || strength < 0 || strength > 1) throw RangeError('Invalid shadow strength');
      light.shadow.cascades = opts.cascades ?? false;
      light.shadow.strength = strength;
      light.shadow.area = opts.area ?? 25;
      if (opts.softness !== undefined) {
        if (!Number.isFinite(opts.softness) || opts.softness < 0 || opts.softness > 4) throw RangeError('Invalid shadow softness');
        light.shadow.softness = opts.softness;
      }
    }
    this.world.add(light.target);
    return this.add(new Actor3D(light));
  }

  /** Rectangular emitter in the local XZ plane. Rotate the returned actor to aim it. */
  areaLight(x:number,y:number,z:number,width:number,depth:number,opts:{color?:number|string;strength?:number;range?:number}={}):Actor3D {
    if (![x,y,z,width,depth,opts.strength??1,opts.range??0].every(Number.isFinite) ||
      width<=0 || depth<=0 || (opts.strength??1)<0 || (opts.range??0)<0) throw RangeError('Invalid area light');
    const actor=this.bulb(x,y,z,{range:0,strength:1,...opts});
    (actor.obj as PointLight).panel=[width,depth];
    return actor;
  }

  /** A light bulb that shines in all directions. */
  bulb(x: number, y: number, z: number, opts: { color?: number | string; strength?: number; range?: number; shadows?: boolean } = {}): Actor3D {
    const light = new PointLight(opts.color ?? '#ffffff', opts.strength ?? 20, opts.range ?? 20);
    light.position.set(x, y, z);
    // Shadows in every direction (one bulb at a time casts them; the first one wins).
    if (opts.shadows) { light.castShadow = true; void this.worldFx(); }
    return this.add(new Actor3D(light));
  }

  /** A torch / stage light pointing at a spot. */
  spotlight(x: number, y: number, z: number, target: Vec3Like = { x: 0, y: 0, z: 0 }, opts: { color?: number | string; strength?: number; angle?: number; shadows?: boolean } = {}): Actor3D {
    const light = new SpotLight(opts.color ?? '#ffffff', opts.strength ?? 50);
    light.position.set(x, y, z);
    light.angle = (opts.angle ?? 30) * DEG;
    light.penumbra = 0.4;
    light.target.position.set(target.x, target.y, target.z);
    this.world.add(light.target);
    return this.add(new Actor3D(light));
  }

  /** Background colour of the world. */
  sky(color: number | string): void {
    this.world.background = colorToLinear(color);
  }

  /** Mist that hides things far away. */
  fog(color: number | string = '#cfe8ff', near = 20, far = 80): void {
    this.world.fog = { color: colorToLinear(color), near, far };
  }

  /** Soft reflections on shiny and metal things. */
  async reflections(strength = 1, rotationRadians = 0): Promise<void> {
    if (!Number.isFinite(rotationRadians) || !Number.isFinite(strength) || strength < 0) throw RangeError('Invalid reflections');
    this.world.reflectionTurns = rotationRadians / (2 * Math.PI);
    this.world.envStrength = strength;
  }

  /** @internal load the world features (sky, mirrors, water, bulb shadows) once */
  private async worldFx(): Promise<void> {
    const r = this.game.renderer;
    if (r.fx) return;
    worldfxModule ??= import('../engine3d/worldfx');
    r.fx = await worldfxModule;
  }

  /**
   * A 360° photo as the sky (an "equirectangular" picture, twice as wide as tall — search for "HDRI" or
   * "360 panorama"). Shiny and metal things reflect it.
   * - `background: false` keeps your sky colour behind and only uses the picture for reflections and light.
   * - `light: false` shows it but does not light the world with it.
   */
  async skybox(url: string | Texture, opts: { light?: boolean; background?: boolean } = {}): Promise<void> {
    await this.worldFx();
    const tex = typeof url==='string'?Texture.fromUrl(url):url;
    tex.wrap = 'repeat';
    this.world.sky = null;
    this.world.skyPicture = tex;
    this.world.skyBackground = opts.background !== false;
    if (opts.light !== false && this.world.envStrength === 0) this.world.envStrength = 1;
    await tex.ready;
  }

  /**
   * A realistic sky with a sun, haze and clouds — and a matching sunlight with shadows.
   * Call it again to change the time of day (it moves the same sun).
   * - `sunHeight`: degrees above the horizon (90 = midday overhead, 5 = sunset, below 0 = night).
   * - `sunTurn`: compass direction of the sun in degrees.
   * - `clouds`, `haze`: 0 (none) to 1 (lots). `brightness`: 1 = normal.
   * - `time`: a ready time of day — 'dawn', 'morning', 'midday', 'golden' (golden hour), 'sunset', 'blue' (blue hour), 'night'.
   * - `storm`: true (or 0–1) for dark clouds, lightning and rain. `wind`: how fast the clouds drift (1 = gentle).
   * - `volumeClouds`: real 3D clouds lit by the sun (heavier to draw; lovely for film shots).
   * - `cloudShadows`: 0–1, shadows of the clouds drifting over the ground.
   */
  async realSky(opts: { time?: SkyTime; sunHeight?: number; sunTurn?: number; clouds?: number; haze?: number; brightness?: number; storm?: boolean | number; wind?: number; volumeClouds?: boolean; cloudShadows?: number } = {}): Promise<Actor3D> {
    await this.worldFx();
    const preset = opts.time ? SKY_TIMES[opts.time] : undefined;
    if (preset) opts = { ...preset, ...opts, sunHeight: opts.sunHeight ?? preset.sunHeight };
    const up = (opts.sunHeight ?? 35) * DEG, turn = (opts.sunTurn ?? 30) * DEG;
    const sun: [number, number, number] = [Math.cos(up) * Math.cos(turn), Math.sin(up), Math.cos(up) * Math.sin(turn)];
    this.world.skyPicture = null;
    this.world.skyBackground = true;
    this.world.sky = {
      sun,
      clouds: opts.clouds ?? 0.4,
      haze: opts.haze ?? 0.3,
      brightness: opts.brightness ?? 1,
      storm: opts.storm === true ? 1 : opts.storm === false || opts.storm === undefined ? 0 : opts.storm,
      flash: 0,
      wind: opts.wind ?? (opts.storm ? 4 : 1),
      volume: !!opts.volumeClouds,
      shadows: opts.cloudShadows ?? 0,
      version: (this.world.sky?.version ?? 0) + 1,
    };
    this._setStorm(this.world.sky.storm);
    if (this.world.envStrength === 0) this.world.envStrength = 1;
    // The sunlight follows the painted sun: warmer and weaker when it is low, off at night.
    const day = Math.max(0, Math.min(1, (sun[1] + 0.05) / 0.3));
    const low = 1 - Math.max(0, Math.min(1, sun[1] / 0.45));
    const color = (255 << 16) | (Math.round(255 - 95 * low) << 8) | Math.round(250 - 150 * low);
    if (!this._skySun) this._skySun = this.sun(0, 1, 0, { area: 30 });
    const light = this._skySun.obj as DirectionalLight;
    light.position.set(sun[0] * 60, sun[1] * 60, sun[2] * 60);
    light.color = colorToLinear(color);
    light.intensity = 2.6 * day * (1 - 0.75 * this.world.sky.storm);
    return this._skySun;
  }

  private _skySun?: Actor3D;
  private _storm?: { rain: Actor3D; bolt: Actor3D; stop: () => void };

  /** Lightning now and then, a white flash light and falling rain (or switch them off with 0). */
  private _setStorm(power: number): void {
    this._storm?.stop();
    this._storm = undefined;
    if (power <= 0) return;
    // A storm turns the mist slate grey (and gives it back afterwards).
    const fog = this.world.fog;
    const oldFog = fog ? { color: [...fog.color] as [number, number, number], near: fog.near, far: fog.far } : null;
    if (fog) {
      const slate = colorToLinear('#4d535c');
      fog.color = fog.color.map((v, k) => v + (slate[k] - v) * power) as [number, number, number];
      fog.near *= 1 - 0.4 * power; fog.far *= 1 - 0.3 * power;
    }
    const rain = this.particles({ count: Math.round(2500 * power), color: '#aab6c8', size: 0.05, area: { x: 70, y: 30, z: 70 }, centre: { x: 0, y: 14, z: 0 }, speed: { x: -2, y: -22, z: 0 } });
    const flashLight = new DirectionalLight('#dfe8ff', 0);
    flashLight.position.set(-20, 40, -10);
    this.world.add(flashLight.target);
    const bolt = this.add(new Actor3D(flashLight));
    let next = 1.5 + Math.random() * 3, t = 0, flash = 0;
    const tick = (dt: number) => {
      t += dt;
      if (t > next) {
        t = 0;
        next = 2.5 + Math.random() * 6 / power;
        flash = 1;
        // Often a quick double flash, like real lightning.
        if (Math.random() < 0.6) this.after(0.12, () => { flash = 0.8; });
      }
      flash = Math.max(0, flash - dt * 5);
      if (this.world.sky) this.world.sky.flash = flash;
      flashLight.intensity = flash * 6;
    };
    this.game.onFrame.add(tick);
    const stop = () => {
      this.game.onFrame.delete(tick); rain.destroy(); bolt.destroy();
      if (this.world.sky) this.world.sky.flash = 0;
      if (oldFog && this.world.fog) Object.assign(this.world.fog, oldFog);
    };
    this.cleanups.push(stop);
    this._storm = { rain, bolt, stop };
  }

  /**
   * A fire: flickering flames that always face the camera, glow (with bloom) and light up what is around them.
   * `size` = height in units. `light: false` gives flames without a light. Returns the flame; its light follows it.
   */
  async flame(x: number, y: number, z: number, opts: { size?: number; color?: number | string; light?: boolean; strength?: number } = {}): Promise<Actor3D> {
    await this.worldFx();
    const size = opts.size ?? 1;
    const geo = shapes.plane(1, 1).translate(0, 0.5, 0);
    this.owned.add(geo);
    const mat = new StandardMaterial();
    mat.kind = 'flame';
    mat.transparent = true;
    mat.setColor(opts.color ?? '#ffa030');
    const mesh = new Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(size * 0.6, size, 1);
    const a = this.add(new Actor3D(mesh));
    a.shadows(false, false);
    if (opts.light !== false) {
      const bulb = this.bulb(x, y + size * 0.5, z, { color: opts.color ?? '#ff9a40', strength: (opts.strength ?? 12) * size, range: 10 * size });
      const base = bulb.obj as PointLight;
      const strength = base.intensity;
      let t = Math.random() * 10;
      bulb.onUpdate = (dt) => {
        t += dt;
        base.intensity = strength * (0.8 + 0.12 * Math.sin(t * 13) + 0.08 * Math.sin(t * 31 + 1.7));
        bulb.x = a.x; bulb.y = a.y + size * 0.5; bulb.z = a.z;
      };
      a.data.light = bulb;
    }
    return a;
  }

  /**
   * A flock of birds that fly together (boids: they keep apart, line up and stay together) and flap their wings.
   * They stay inside `area` around `centre`.
   */
  flock(opts: { count?: number; centre?: Vec3Like; area?: Vec3Like; speed?: number; color?: number | string; size?: number } = {}): Actor3D {
    const count = opts.count ?? 60, speed = opts.speed ?? 6, size = opts.size ?? 0.5;
    const c = opts.centre ?? { x: 0, y: 12, z: 0 }, area = opts.area ?? { x: 50, y: 10, z: 50 };
    // One bird: a body and two wings in a shallow V (tips up); squashing it flips the wings up and down = flapping.
    const geo = new Geometry(new Float32Array([
      0, 0, 0.45,  -1, 0.35, -0.1,  0, 0.02, -0.25,
      0, 0, 0.45,  0, 0.02, -0.25,  1, 0.35, -0.1,
    ]), { index: new Uint16Array([0, 1, 2, 3, 4, 5]) });
    this.owned.add(geo);
    const mat = this.material({ color: opts.color ?? '#1c1c22', rough: 0.9 });
    mat.doubleSided = true;
    const mesh = new InstancedMesh(geo, mat, count);
    const a = this.add(new Actor3D(mesh));
    a.shadows(false, false);
    const pos = Array.from({ length: count }, () => new Vec3(c.x + (Math.random() - 0.5) * area.x, c.y + (Math.random() - 0.5) * area.y, c.z + (Math.random() - 0.5) * area.z));
    const vel = Array.from({ length: count }, () => new Vec3(Math.random() - 0.5, (Math.random() - 0.5) * 0.2, Math.random() - 0.5).normalize().scale(speed));
    const phase = Array.from({ length: count }, () => Math.random() * 6.28);
    const m = mat4.create(), q = quat.create();
    const tmp = new Vec3(), sep = new Vec3(), ali = new Vec3(), coh = new Vec3();
    a.onUpdate = (dt) => {
      for (let i = 0; i < count; i++) {
        sep.set(0, 0, 0); ali.set(0, 0, 0); coh.set(0, 0, 0);
        let n = 0;
        for (let j = 0; j < count; j++) {
          if (i === j) continue;
          tmp.copy(pos[i]).sub(pos[j]);
          const d = tmp.length();
          if (d > 6) continue;
          n++;
          if (d < 1.6) sep.add(tmp.scale(1 / Math.max(d * d, 0.05)));
          ali.add(vel[j]);
          coh.add(pos[j]);
        }
        const v = vel[i];
        if (n) {
          v.add(sep.scale(2.2 * dt));
          v.add(ali.scale(1 / n).sub(v).scale(0.9 * dt));
          v.add(coh.scale(1 / n).sub(pos[i]).scale(0.6 * dt));
        }
        // Stay in the area, above the ground.
        const p = pos[i];
        if (Math.abs(p.x - c.x) > area.x / 2) v.x -= Math.sign(p.x - c.x) * 6 * dt;
        if (Math.abs(p.y - c.y) > area.y / 2) v.y -= Math.sign(p.y - c.y) * 6 * dt;
        if (Math.abs(p.z - c.z) > area.z / 2) v.z -= Math.sign(p.z - c.z) * 6 * dt;
        const ground = this.groundAt(p.x, p.z);
        if (ground !== null && p.y < ground + 3) v.y += 8 * dt;
        const sp = v.length();
        v.scale(Math.min(Math.max(sp, speed * 0.6), speed * 1.3) / (sp || 1));
        p.add(tmp.copy(v).scale(dt));
        // Face where it flies and flap (faster when climbing).
        phase[i] += dt * (9 + Math.max(0, v.y) * 2);
        const yaw = Math.atan2(v.x, v.z), pitch = -Math.asin(Math.max(-1, Math.min(1, v.y / (v.length() || 1))));
        quat.fromEuler(q, pitch, yaw, 0);
        const flap = Math.sin(phase[i]);
        mat4.compose(m, p, q, new Vec3(size, size * Math.sign(flap || 1) * Math.max(Math.abs(flap), 0.12), size));   // never flat: a zero size breaks the lighting maths
        mesh.setMatrixAt(i, m);
      }
    };
    return a;
  }

  /**
   * Grass that waves in the wind, on the terrain or ground. Thousands of blades drawn in one go. Use await.
   * @example await this.grass({ area: 60, count: 30000, height: 0.5 });
   */
  async grass(opts: import('./nature').GrassOptions = {}): Promise<Actor3D> {
    const { makeGrass } = await import('./nature');
    return makeGrass(this, opts, (g) => this.owned.add(g));
  }

  /** Leaves that flutter down, rest on the ground for a moment and fall again. Use await. */
  async leaves(opts: import('./nature').LeavesOptions = {}): Promise<Actor3D> {
    const { makeLeaves } = await import('./nature');
    return makeLeaves(this, opts, (g) => this.owned.add(g));
  }

  /**
   * A cloth that hangs and blows in the wind: a flag, a banner, a curtain, a sail. (x, y, z) is its top-left corner.
   * Change the wind later with cloth.wind = 2. Use await.
   * @example const flag = await this.cloth(0, 6, 0, { width: 3, height: 2, pin: 'left', texture: myFlagPicture });
   */
  async cloth(x: number, y: number, z: number, opts: import('./nature').ClothOptions = {}): Promise<Actor3D & { wind: number; cloth: import('./nature').ClothControls }> {
    const { makeCloth } = await import('./nature');
    const { actor, cloth } = makeCloth(this, x, y, z, opts, (g) => this.owned.add(g));
    Object.defineProperty(actor, 'wind', { get: () => cloth.wind, set: (v: number) => { cloth.wind = v; } });
    Object.defineProperty(actor, 'cloth', { value: cloth });
    return actor as Actor3D & { wind: number; cloth: import('./nature').ClothControls };
  }

  /** Floating specks of dust in the light (a ready mix of particles). */
  dust(opts: { count?: number; centre?: Vec3Like; area?: Vec3Like; color?: number | string } = {}): Actor3D {
    return this.particles({ count: opts.count ?? 500, color: opts.color ?? '#ffe2b0', size: 0.045, area: opts.area ?? { x: 30, y: 8, z: 30 }, centre: opts.centre ?? { x: 0, y: 4, z: 0 }, speed: { x: 0.15, y: 0.04, z: 0.1 }, glow: true });
  }

  /**
   * Play camera shots one after another, like a film: each shot moves the camera, chooses a lens, keeps something
   * sharp and can show a caption. Resolves when the last shot ends.
   *
   * ```js
   * await this.shots([
   *   { seconds: 4, lens: 24, from: [-30, 10, 30], to: [-20, 8, 22], look: [0, 2, 0], caption: 'THE VALLEY' },
   *   { seconds: 3, lens: 85, from: [6, 2, 8], look: hero, focus: hero, handheld: 0.8 },
   * ]);
   * ```
   */
  async shots(list: Shot[]): Promise<void> {
    const cap = this._captionEl();
    for (const s of list) {
      if (s.lens) this.camera.lens(s.lens);
      this.camera.handheld(s.handheld ?? 0);
      if (s.focus !== undefined) this.camera.focusOn(s.focus, s.focusSeconds ?? 1);
      cap.textContent = s.caption ?? '';
      cap.style.opacity = s.caption ? '1' : '0';
      s.start?.();
      const start = this.game.time;
      const to = s.to ?? s.from;
      const lookAt = (k: number) => {
        const l = s.look, l2 = s.lookTo ?? s.look;
        const pt = (v: Actor3D | [number, number, number]) => (v instanceof Actor3D ? [v.x, v.y, v.z] : v);
        const a = pt(l), b = pt(l2);
        return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
      };
      await new Promise<void>((done) => {
        const step = () => {
          if (this.game.scene !== this) { this.game.onFrame.delete(step); done(); return; }
          const t = Math.min(1, (this.game.time - start) / Math.max(0.01, s.seconds));
          const e = s.ease === 'linear' ? t : t * t * (3 - 2 * t);
          this.camera.moveTo(s.from[0] + (to[0] - s.from[0]) * e, s.from[1] + (to[1] - s.from[1]) * e, s.from[2] + (to[2] - s.from[2]) * e);
          const l = lookAt(e);
          this.camera.lookAt(l[0], l[1], l[2]);
          if (t > 0.8) cap.style.opacity = '0';
          if (t >= 1) { this.game.onFrame.delete(step); done(); }
        };
        this.game.onFrame.add(step);
      });
    }
    cap.style.opacity = '0';
  }

  private _caption?: HTMLDivElement;
  private _captionEl(): HTMLDivElement {
    if (this._caption) return this._caption;
    const el = document.createElement('div');
    Object.assign(el.style, {
      position: 'absolute', left: '0', right: '0', top: '13%', textAlign: 'center', color: '#fff', pointerEvents: 'none',
      font: '300 clamp(16px, 2.6vw, 32px) Georgia, "Times New Roman", serif', letterSpacing: '.18em',
      textShadow: '0 2px 18px #000a', opacity: '0', transition: 'opacity 1s',
    });
    this.game.hud.appendChild(el);
    this._caption = el;
    this.cleanups.push(() => el.remove());
    return el;
  }

  /**
   * A real mirror: it shows the world in front of it (drawn a second time, from a mirrored camera).
   * It faces +Z; turn it with `ry`. Mirrors do not show other mirrors or water.
   */
  async mirror(x: number, y: number, z: number, width = 4, height = 3, color: number | string = '#e8eef2'): Promise<Actor3D> {
    await this.worldFx();
    const a = this.shape(shapes.plane(width, height), x, y, z, { color });
    const mat = (a.obj as Mesh).material;
    mat.kind = 'mirror';
    a.shadows(false, false);
    return a;
  }

  /**
   * A lake or sea with moving waves. It reflects the world and the sky, sparkles in the sun and
   * you can see a little into it. `waves`: 0 (flat) to 3 (rough); `y`: height of the surface.
   * `depth(x, z)`: how deep the water is at a world point, in metres (negative on dry land). Give it for a
   * shoreline: shallow water turns clear and turquoise, foam laps at the edge and the water fades out on land.
   */
  async water(
    size = 100,
    opts: { color?: number | string; y?: number; waves?: number; depth?: (x: number, z: number) => number } = {},
  ): Promise<Actor3D> {
    await this.worldFx();
    const seg = Math.min(200, Math.max(32, Math.round(size * 1.5)));
    const geometry = shapes.plane(size, size, seg, seg);
    if (opts.depth) {
      // The plane lies in local x/y and is turned to face up, so local (x, y) is world (x, -z).
      const p = geometry.position;
      const depth = new Float32Array(p.length);
      for (let i = 0; i < p.length; i += 3) {
        const d = opts.depth(p[i], -p[i + 1]);
        if (!Number.isFinite(d)) throw RangeError('Water depth must be a finite number of metres');
        depth[i] = d;
      }
      geometry.color = depth;
      geometry.colorSize = 3;
    }
    const w = this.shape(geometry, 0, opts.y ?? 0, 0, { color: opts.color ?? '#0b3d5c', opacity: 0.55 });
    w.rx = -90;
    w.shadows(false, false);
    const mat = (w.obj as Mesh).material;
    mat.kind = 'water';
    mat.waves = opts.waves ?? 1;
    mat.transparent = true;
    if (opts.depth) mat.vertexColors = true;
    return w;
  }

  // =====================================================
  // Effects
  // =====================================================

  /** Bright things glow and bleed light (needs a glow colour on shapes). */
  bloom(strength = 0.8, radius = 0.4, threshold = 0.85): void {
    void this.effect('bloom', { strength, radius, threshold });
  }

  /**
   * Switch on a screen effect. Call again to change it, or effectOff(name) to remove it.
   * bloom · outline · focus · ao · ssr (radius in scene units) · film · glitch · pixel · trail · smooth · halftone · dots · posterise (size sets levels per channel) · invert · vignette · sepia · rgbShift.
   * They always run in the same order, so the look does not depend on the order you switch them on.
   * The effects (apart from bloom) download the first time you use one (about 10 KB).
   *
   * ```js
   * this.effect('vignette', { strength: 0.6 });
   * this.effect('focus', { focus: 8, blur: 1 });            // sharp 8 units away
   * this.effect('outline', { actors: [hero], color: '#ffcc00' });
   * ```
   */
  async effect(name: EffectName, opts: EffectOptions = {}): Promise<void> {
    if (this.ended || (this.game.scene && this.game.scene !== this)) return;
    const r = this.game.renderer;
    if (name === 'bloom') {
      r.glow = { strength: opts.strength ?? 0.8, radius: opts.radius ?? 0.4, threshold: opts.threshold ?? 0.85 };
      return;
    }
    if (name === 'ssr') validateReflection(opts);
    const meshes: Mesh[] = [];
    if (name === 'outline') for (const a of opts.actors ?? []) a.obj.traverse((n) => { if (n instanceof Mesh) meshes.push(n); });
    const defaults: Partial<Record<EffectName, number>> = { trail: 0.9, vignette: 0.5, sepia: 1, film: 0.5, rgbShift: 1, glitch: 1, ao: 1, ssr: 0.35, outline: 1, godRays: 1, motionBlur: 1, chromatic: 1, grade: 1 };
    r.post.set(name, {
      strength: opts.strength ?? defaults[name] ?? 1,
      radius: opts.radius,
      color: opts.color !== undefined ? colorToSRGB(opts.color) : undefined,
      meshes,
      focus: opts.focus,
      blur: opts.blur,
      size: opts.size,
      grey: opts.grey,
      anamorphic: opts.anamorphic,
      preset: opts.preset,
    });
    if ('prepareEffects' in r && typeof r.prepareEffects === 'function') await r.prepareEffects();
    if (!r.postChain) {
      postModule ??= import('../engine3d/post');
      const { PostChain } = await postModule;
      r.postChain ??= new PostChain(r.postHost());
    }
  }

  /**
   * A film look in one call: smooth edges, colour grading, gentle glow, sun rays, motion blur, lens fringes,
   * film grain and dark corners — plus cinema bars and focus if you ask. Pair it with camera.lens(),
   * camera.focusOn() and camera.handheld(). Turn it off with cinematicOff().
   *
   * ```js
   * await this.cinematic({ grade: 'tealOrange', bars: true, focus: hero });
   * ```
   */
  async cinematic(opts: CinematicOptions = {}): Promise<void> {
    const r = this.game.renderer;
    if (this.ended || (this.game.scene && this.game.scene !== this)) return;
    validateReflection({ strength: opts.ssr });
    if (opts.ao !== undefined && (!Number.isFinite(opts.ao) || opts.ao < 0))
      throw RangeError('Ambient occlusion strength must be non-negative');
    this.cinematicOff();
    const before = new Map(r.post);
    const glow = r.glow;
    const { focusGoal, focusNow, focusSpeed } = this.camera;
    const installed = new Map<string, import('../engine3d/postinfo').PostOptions>();
    const pending: Promise<void>[] = [];
    const apply = (name: EffectName, options?: EffectOptions) => {
      // effect registers settings synchronously before loading the shared shader module.
      pending.push(this.effect(name, options));
      installed.set(name, r.post.get(name)!);
    };
    const cinemaGlow = r.glow ??= { strength: 0.45, radius: 0.5, threshold: 0.9 };
    this.restoreCinema = () => {
      const current = this.game.renderer;
      for (const [name, settings] of installed) {
        if (current.post.get(name) !== settings) continue;
        const original = before.get(name);
        if (original) current.post.set(name, original);
        else current.post.delete(name);
      }
      if (current.glow === cinemaGlow) current.glow = glow;
      if (opts.focus !== undefined) Object.assign(this.camera, { focusGoal, focusNow, focusSpeed });
    };
    if (opts.ssr) apply('ssr', { strength: opts.ssr });
    if (opts.ao) apply('ao', { strength: opts.ao });
    apply('smooth');
    if (opts.grade !== false) apply('grade', { preset: opts.grade ?? 'film' });
    if (opts.rays !== false) apply('godRays', { strength: 1 });
    if (opts.blur !== false) apply('motionBlur', { strength: 0.6 });
    apply('chromatic', { strength: opts.fringe ?? 0.35 });
    apply('film', { strength: opts.grain ?? 0.15 });
    apply('vignette', { strength: opts.vignette ?? 0.45 });
    if (opts.bars) apply('letterbox', { size: opts.bars === true ? 2.39 : opts.bars });
    if (opts.focus !== undefined) {
      apply('focus', { focus: 10, blur: 0.45, anamorphic: opts.anamorphic });
      this.camera.focusOn(opts.focus);
    }
    await Promise.all(pending);
  }

  private restoreCinema?: () => void;

  /** Restore the effects, glow and focus settings that preceded cinematic mode. */
  cinematicOff(): void {
    this.restoreCinema?.();
    this.restoreCinema = undefined;
  }

  /** @internal camera.focusOn() switches the focus effect on if it is off */
  private ensureFocus(): void {
    if (!this.game.renderer.post.has('focus')) void this.effect('focus', { focus: 10, blur: 1 });
  }

  /** Switch an effect off again. */
  effectOff(name: EffectName): void {
    if (name === 'bloom') this.game.renderer.glow = null;
    else this.game.renderer.post.delete(name);
  }

  /** The effects that are switched on right now. */
  get effects(): string[] {
    const r = this.game.renderer;
    return [...(r.glow ? ['bloom'] : []), ...r.post.keys()];
  }

  // =====================================================
  // Camera and controls
  // =====================================================

  /** Let the player drag to spin the camera around and scroll to zoom. */
  async orbit(target: Vec3Like = { x: 0, y: 0, z: 0 }): Promise<Handle> {
    orbitModule ??= import('../engine3d/orbit');
    const { OrbitControls } = await orbitModule;
    this.camera.orbitControls?.dispose();
    const c = new OrbitControls(this.camera.cam, this.game.canvas);
    c.target.set(target.x, target.y, target.z);
    this.camera.orbitControls = c;
    const stop = () => { c.dispose(); if (this.camera.orbitControls === c) this.camera.orbitControls = undefined; };
    this.cleanups.push(stop);
    return { stop };
  }

  /**
   * First-person view: look with the mouse (click the game to lock it, Esc to free it)
   * or drag on touch screens; walk with WASD or the arrows. Shift runs.
   */
  async firstPerson(opts: { speed?: number; eyeHeight?: number } = {}): Promise<Handle> {
    return this.useLook({ speed: opts.speed ?? 5, fly: false, eyeHeight: opts.eyeHeight ?? 1.7 });
  }

  /** Fly freely like a drone: WASD or arrows to move where you look, E or Space up, Q or Shift down. */
  async fly(opts: { speed?: number } = {}): Promise<Handle> {
    return this.useLook({ speed: opts.speed ?? 10, fly: true, eyeHeight: 0 });
  }

  /** Let the player drag actors across the floor with the mouse or a finger. They follow hills. */
  async drag(actors: Actor3D[], opts: { onDrag?: (a: Actor3D) => void; onDrop?: (a: Actor3D) => void } = {}): Promise<Handle> {
    controlsModule ??= import('../engine3d/controls');
    const { DragControls } = await controlsModule;
    let lift: number | null = null;
    const d = new DragControls<Actor3D>(this.camera.cam, this.game.canvas, {
      items: () => actors.filter((a) => a.alive && a.obj.visible),
      node: (a) => a.obj,
      world: this.world,
      onStart: (a) => {
        if (this.camera.orbitControls) this.camera.orbitControls.enabled = false;
        const g = this.groundAt(a.x, a.z);
        lift = g === null ? null : a.y - g;
      },
      onDrag: (a) => {
        // Follow hills and valleys: keep the same height above the ground.
        const g = this.groundAt(a.x, a.z);
        if (lift !== null && g !== null) a.y = g + lift;
        opts.onDrag?.(a);
      },
      onDrop: (a) => {
        if (this.camera.orbitControls) this.camera.orbitControls.enabled = true;
        opts.onDrop?.(a);
      },
    });
    const stop = () => d.dispose();
    this.cleanups.push(stop);
    return { stop };
  }

  private async useLook(o: { speed: number; fly: boolean; eyeHeight: number }): Promise<Handle> {
    controlsModule ??= import('../engine3d/controls');
    const { LookControls } = await controlsModule;
    this.camera.orbitControls?.dispose();
    this.camera.unfollow();
    const c = new LookControls(this.camera.cam, this.game.canvas, this.input, { ...o, groundAt: (x, z) => this.groundAt(x, z) });
    this.camera.orbitControls = c;
    const stop = () => { c.dispose(); if (this.camera.orbitControls === c) this.camera.orbitControls = undefined; };
    this.cleanups.push(stop);
    return { stop };
  }

  /**
   * Arrows to move, rings to turn and cubes to stretch an actor with the mouse or a finger, like in a game editor.
   * Hold Shift while turning for steps of 15°. Returns `{ stop(), mode('move' | 'rotate' | 'scale') }`.
   * `onChange` is called while the actor changes (for example to show its position).
   */
  async gizmo(actor: Actor3D, mode: 'move' | 'rotate' | 'scale' = 'move', onChange?: (actor: Actor3D) => void): Promise<Handle & { mode(m: 'move' | 'rotate' | 'scale'): void }> {
    const { Gizmo } = await import('./gizmo');
    const g = new Gizmo(actor, this.camera.cam, this.game.canvas, () => this.camera.orbitControls, mode, onChange);
    this.world.add(g.root);
    const follow = () => g.update();
    this.game.onFrame.add(follow);
    const stop = () => { this.game.onFrame.delete(follow); g.dispose(); };
    this.cleanups.push(stop);
    return { stop, mode: (m) => g.mode(m) };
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
    this.world.updateWorld();
    const hits = raycast(this.world, cameraRay(this.camera.cam, p.nx, p.ny));
    for (const h of hits) {
      let o: Node3D | null = h.node;
      while (o && !o.userData.actor) o = o.parent;
      const a = o?.userData.actor as Actor3D | undefined;
      if (a && a.alive && (!tag || a.is(tag))) return a;
    }
    return null;
  }

  /** The line from the camera through the mouse or finger: where it starts and which way it points (for throwing, shooting, aiming). */
  pointerRay(): { origin: Vec3Like; dir: Vec3Like } {
    const p = this.input.pointer;
    const r = cameraRay(this.camera.cam, p.nx, p.ny);
    return { origin: { x: r.origin.x, y: r.origin.y, z: r.origin.z }, dir: { x: r.dir.x, y: r.dir.y, z: r.dir.z } };
  }

  /** The point on the ground under the mouse or finger, or null. */
  pickGround(): Vec3Like | null {
    if (this.groundY === null) return null;
    const p = this.input.pointer;
    const r = cameraRay(this.camera.cam, p.nx, p.ny);
    if (Math.abs(r.dir.y) < 1e-6) return null;
    const t = (this.groundY - r.origin.y) / r.dir.y;
    if (t < 0) return null;
    return { x: r.origin.x + r.dir.x * t, y: this.groundY, z: r.origin.z + r.dir.z * t };
  }

  // =====================================================
  // Text: on screen, labels and 3D letters
  // =====================================================

  /** Text on top of the 3D view. x and y are in % of the screen (0–100). */
  text(x: number, y: number, value: string, style: HudStyle = {}): HudText {
    const el = this.makeTextEl(value, style);
    const align = style.align ?? 'center';
    const shift = align === 'left' ? '0' : align === 'right' ? '-100%' : '-50%';
    Object.assign(el.style, { position: 'absolute', left: `${x}%`, top: `${y}%`, transform: `translate(${shift}, -50%)` });
    this.game.hud.appendChild(el);
    this.huds.push(el);
    return {
      set: (v) => { el.textContent = String(v); },
      show: () => { el.style.display = ''; },
      hide: () => { el.style.display = 'none'; },
      remove: () => el.remove(),
    };
  }

  /** A name tag that floats above an actor and follows it. */
  async label(actor: Actor3D, value: string, style: HudStyle = {}, height?: number): Promise<HudText> {
    const el = this.makeTextEl(value, { fontSize: 14, background: 'rgba(20,20,31,0.7)', ...style });
    Object.assign(el.style, { position: 'absolute', left: '0', top: '0', padding: '2px 8px', borderRadius: '999px', zIndex: '1' });
    this.game.wrap.appendChild(el);
    const lift = height ?? actor.radius * 1.3 + 0.3;
    let shown = true;
    const vp = mat4.create();
    const place = () => {
      const cam = this.camera.cam;
      const pos = actor.obj.worldPosition();
      pos.y += lift;
      mat4.multiply(vp, cam.projection, cam.view);
      const w = vp[3] * pos.x + vp[7] * pos.y + vp[11] * pos.z + vp[15];
      const ndc = pos.applyMat4(vp);
      const onScreen = shown && actor.alive && actor.obj.visible && w > 0 && Math.abs(ndc.x) <= 1.2 && Math.abs(ndc.y) <= 1.2;
      el.style.display = onScreen ? '' : 'none';
      if (!onScreen) return;
      const rect = this.game.canvas.getBoundingClientRect();
      const sx = ((ndc.x + 1) / 2) * rect.width;
      const sy = ((1 - ndc.y) / 2) * rect.height;
      el.style.transform = `translate(-50%, -50%) translate(${sx}px, ${sy}px)`;
    };
    this.game.afterRender.add(place);
    const remove = () => { this.game.afterRender.delete(place); el.remove(); };
    this.cleanups.push(remove);
    return {
      set: (v) => { el.textContent = String(v); },
      show: () => { shown = true; },
      hide: () => { shown = false; },
      remove,
    };
  }

  /**
   * Real 3D letters you can light, spin and colour like any shape.
   * `size` = height of the capital letters, `depth` = thickness, `font` = any CSS font on the computer.
   */
  async text3d(value: string, x: number, y: number, z: number, opts: Look & { size?: number; depth?: number; font?: string; weight?: number } = {}): Promise<Actor3D> {
    loadersModule ??= import('../engine3d/loaders');
    const { textGeometry } = await loadersModule;
    const geo = textGeometry(value, { size: opts.size ?? 1, depth: opts.depth ?? 0.3, font: opts.font, weight: opts.weight });
    return this.shape(geo, x, y, z, opts);
  }

  // =====================================================
  // Sound (3D sound gets quieter far away)
  // =====================================================

  /**
   * Load a sound. If you give an actor, the sound comes from that actor in 3D.
   * Browsers only play sound after the player clicks or taps once.
   */
  async sound(url: string, opts: { at?: Actor3D; loop?: boolean; volume?: number; range?: number; autoplay?: boolean } = {}): Promise<Sound> {
    if (this.ended) throw ended3D();
    const ctx = (this.audio ??= new AudioContext());
    if (this.game.muted) ctx.suspend().catch(quietAudio);
    const buffer = await ctx.decodeAudioData(await fetchBytes(url, { signal: this.loads.signal, maxBytes: 64 * 1024 * 1024 }));
    if (this.ended) throw ended3D();
    const gain = ctx.createGain();
    gain.gain.value = opts.volume ?? 1;
    let out: AudioNode = gain;
    if (opts.at) {
      const panner = ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = opts.range ?? 5;
      gain.connect(panner);
      out = panner;
      const at = opts.at;
      const follow = () => {
        const p = at.obj.worldPosition();
        panner.positionX.value = p.x;
        panner.positionY.value = p.y;
        panner.positionZ.value = p.z;
      };
      this.game.afterRender.add(follow);
      this.cleanups.push(() => this.game.afterRender.delete(follow));
      this.followListener();
    }
    out.connect(ctx.destination);
    let src: AudioBufferSourceNode | null = null;
    const stop = () => { try { src?.stop(); } catch { /* not started */ } src = null; };
    const play = () => {
      stop();
      if (ctx.state === 'suspended') ctx.resume().catch(quietAudio);
      src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = !!opts.loop;
      src.connect(gain);
      src.start();
    };
    this.sounds.push({ stop });
    const handle: Sound = { play, stop, volume: (v) => { gain.gain.value = v; } };
    if (opts.autoplay) handle.play();
    return handle;
  }

  private listening = false;
  private followListener(): void {
    if (this.listening || !this.audio) return;
    this.listening = true;
    const l = this.audio.listener;
    const fwd = new Vec3();
    const step = () => {
      const cam = this.camera.cam;
      const p = cam.worldPosition();
      const m = cam.worldMatrix;
      fwd.set(-m[8], -m[9], -m[10]).normalize();
      if (l.positionX) {
        l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z;
        l.forwardX.value = fwd.x; l.forwardY.value = fwd.y; l.forwardZ.value = fwd.z;
        l.upX.value = m[4]; l.upY.value = m[5]; l.upZ.value = m[6];
      }
    };
    this.game.afterRender.add(step);
    this.cleanups.push(() => this.game.afterRender.delete(step));
  }

  // =====================================================
  // Tools
  // =====================================================

  /** Helpers while building: FPS meter, floor grid and x/y/z arrows. */
  async debug(opts: { fps?: boolean; grid?: boolean; axes?: boolean } = {}): Promise<Handle> {
    const extras: Node3D[] = [];
    const lines = (pts: number[], color: string) => {
      const geo = new Geometry(new Float32Array(pts));
      this.owned.add(geo);
      const mat = new LineMaterial();
      mat.color = colorToLinear(color);
      const l = new Line(geo, mat, true);
      extras.push(l);
      this.world.add(l);
    };
    if (opts.grid !== false) {
      const minor: number[] = [], major: number[] = [];
      for (let i = -25; i <= 25; i++) {
        const list = i === 0 ? major : minor;
        list.push(i, 0, -25, i, 0, 25, -25, 0, i, 25, 0, i);
      }
      lines(minor, '#444444');
      lines(major, '#888888');
    }
    if (opts.axes !== false) {
      lines([0, 0.01, 0, 3, 0.01, 0], '#ff3b3b');
      lines([0, 0.01, 0, 0, 3, 0], '#3bff6b');
      lines([0, 0.01, 0, 0, 0.01, 3], '#3b8bff');
    }
    let fpsEl: HTMLDivElement | undefined;
    let tick: (() => void) | undefined;
    if (opts.fps !== false) {
      fpsEl = document.createElement('div');
      Object.assign(fpsEl.style, {
        position: 'absolute', right: '0', top: '0', zIndex: '3', padding: '4px 8px',
        font: '12px monospace', color: '#3ee6b0', background: 'rgba(0,0,0,0.6)', pointerEvents: 'none',
      });
      this.game.wrap.appendChild(fpsEl);
      let frames = 0, last = performance.now();
      const el = fpsEl;
      tick = () => {
        frames++;
        const now = performance.now();
        if (now - last >= 500) {
          el.textContent = `${Math.round((frames * 1000) / (now - last))} FPS · ${this.game.renderer.info.drawCalls} draws`;
          frames = 0;
          last = now;
        }
      };
      this.game.afterRender.add(tick);
    }
    const stop = () => {
      extras.forEach((e) => e.removeFromParent());
      fpsEl?.remove();
      if (tick) this.game.afterRender.delete(tick);
    };
    this.cleanups.push(stop);
    return { stop };
  }

  /**
   * Adds an "Enter VR" button for VR headsets (WebXR, for example the browser of a Meta Quest).
   * The player stands where the camera is and looks around by turning their head.
   * On devices without VR the button says so. Glow and screen effects are off inside the headset.
   */
  async vr(): Promise<void> {
    const { addVRButton, vrSupported } = await import('./xr');
    // VR runs on WebGL 2: on a headset a WebGPU game switches over before the button appears.
    if (this.game.rendererName === 'webgpu' && (await vrSupported())) await this.game.useWebGl();
    if (!this.ended) await addVRButton(this.game, this.game.hud, this.signal);
  }

  /**
   * Download the whole 3D world as a .glb file that Blender, Unity, Godot and most 3D tools open:
   * shapes, models, terrain and many-copies with their colours, metal / rough, glow and pictures.
   * (Lights, particles, pictures that face the camera and lines are left out.)
   */
  async exportModel(fileName = 'roar-scene.glb'): Promise<Blob> {
    const { exportGLB } = await import('../engine3d/exportglb');
    const blob = await exportGLB(this.world);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName.endsWith('.glb') ? fileName : `${fileName}.glb`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    return blob;
  }

  /**
   * For advanced students: Roar's own 3D engine pieces (nodes, meshes, materials, lights).
   * Use add(obj) to turn any object you make into a Roar actor.
   */
  async advanced() {
    engineModule ??= import('../engine3d/index');
    const engine = await engineModule;
    return {
      engine,
      world: this.world,
      camera: this.camera.cam,
      renderer: this.game.renderer,
      add: (obj: Node3D) => this.add(new Actor3D(obj)),
    };
  }

  // =====================================================
  // Actors, time and effects
  // =====================================================

  /** @internal */
  /**
   * The most objects one 3D scene may hold (default 100,000; use scene.many() or particles for big crowds).
   * A game that keeps making objects without removing them stops with a clear message instead of using up memory.
   */
  static maxObjects = 100_000;

  add(actor: Actor3D, ownedGeometry?: Geometry): Actor3D {
    if (this.ended) throw ended3D();   // a closed scene never gets new things
    if (this.actors.length >= Scene3D.maxObjects) {
      throw new Error(`[Roar.js] This scene already has ${Scene3D.maxObjects.toLocaleString('en-GB')} objects. Remove objects you no longer need (actor.destroy()), or use scene.many() for crowds of the same shape.`);
    }
    if (ownedGeometry) this.owned.add(ownedGeometry);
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
    actor.obj.traverse((n) => {
      const geo = (n as any).geometry as Geometry | undefined;
      if (geo && this.owned.has(geo)) {
        this.owned.delete(geo);
        this.game.renderer.disposeGeometry(geo);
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
    const tw = new Tween(target as Record<string, unknown>, to, seconds, opts);
    this.tweens.push(tw);
    return tw;
  }

  /** A quick burst of little glowing balls. */
  burst(x: number, y: number, z: number, color: number | string = '#ffffff', count = 14): void {
    for (let i = 0; i < count; i++) {
      const p = this.sphere(x, y, z, 0.08 + Math.random() * 0.06, { color, glow: color, glowStrength: 2, shadows: false });
      const a = Math.random() * Math.PI * 2;
      const speed = 2 + Math.random() * 4;
      p.vx = Math.cos(a) * speed;
      p.vz = Math.sin(a) * speed;
      p.vy = 2 + Math.random() * 5;
      p.gravity = true;
      this.tween(p, { scale: 0.01 }, 0.7, { onDone: () => p.destroy() });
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

  // =====================================================
  // Internal
  // =====================================================

  private makeTextEl(value: string, style: HudStyle): HTMLDivElement {
    const el = document.createElement('div');
    Object.assign(el.style, {
      color: style.color ?? '#ffffff',
      fontSize: `${style.fontSize ?? 24}px`,
      fontWeight: String(style.fontWeight ?? 700),
      fontFamily: style.fontFamily ?? 'system-ui, sans-serif',
      textShadow: '0 2px 6px rgba(0,0,0,0.45)',
      background: style.background ?? 'transparent',
      pointerEvents: 'none',
      whiteSpace: 'nowrap',
      userSelect: 'none',
    } as Partial<CSSStyleDeclaration>);
    el.textContent = value;
    return el;
  }

  /** Add a generated geometry to the scene. Use a fresh geometry for each actor. */
  shape(geo: Geometry, x = 0, y = 0, z = 0, look: Look = {}): Actor3D {
    const mesh = new Mesh(geo, this.material(look));
    mesh.position.set(x, y, z);
    const shadows = look.shadows !== false;
    mesh.castShadow = shadows;
    mesh.receiveShadow = shadows;
    return this.add(new Actor3D(mesh), geo);
  }

  private material(look: Look): StandardMaterial {
    const m = new StandardMaterial();
    m.setColor(look.color ?? '#ffffff');
    m.finish = finish(look);
    if (look.ormMap) m.ormMap = this.texture(look.ormMap, look.repeat ?? 1, false);
    if (look.normalMap) m.normalMap = this.texture(look.normalMap, look.repeat ?? 1, false);
    if (look.texture) m.map = this.texture(look.texture, look.repeat ?? 1);
    m.depthTest = look.depthTest ?? true;
    m.depthWrite = look.depthWrite ?? true;
    m.doubleSided = look.doubleSided ?? false;
    m.alphaCutoff = look.alphaCutoff ?? 0;
    m.opacity = look.opacity ?? 1;
    m.transparent = m.opacity < 1;
    m.wireframe = !!look.wireframe;
    if (look.unlit) {
      m.unlit = true;
      return m;
    }
    m.metalness = look.metal ?? 0;
    m.roughness = look.rough ?? 0.6;
    m.wear = look.wear ?? 0;
    m.rust = look.rust ?? 0;
    if (look.glow !== undefined) {
      m.setEmissive(look.glow);
      m.emissiveIntensity = look.glowStrength ?? 1;
    }
    return m;
  }

  private texture(url: string, repeat: number, srgb = true): Texture {
    const key = `${url}|${repeat}|${srgb}`;
    let t = this.textures.get(key);
    if (!t) {
      t = Texture.fromUrl(url);
      t.srgb = srgb;
      t.wrap = 'repeat';
      t.repeat = [repeat, repeat];
      this.textures.set(key, t);
    }
    return t;
  }

  /** @internal */
  setup(game: Game3D): void {
    this.game = game;
    this.camera = new Camera3D(game.width / game.height);
    this.camera.onFocusStart = () => this.ensureFocus();
  }

  /** @internal */
  tick(dt: number): void {
    this.update(dt);
    this._physics?.step(dt);
    for (const a of [...this.actors]) if (a.alive) a.step(dt, this.gravityStrength, a.gravity ? this.groundAt(a.x, a.z) : null);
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
    this.camera.update(dt);
    const f = this.game.renderer.post.get('focus');
    if (f && this.camera.focusGoal !== null && this.camera.focusNow > 0) f.focus = this.camera.focusNow;
  }

  /** @internal */
  /** @internal Downloads for this scene; stopped when the scene ends. */
  private loads = new AbortController();

  /** Aborted when the scene ends. Pass it to fetch() and check it in long work. */
  get signal(): AbortSignal { return this.loads.signal; }
  /** True once the scene has ended. */
  get ended(): boolean { return this.loads.signal.aborted; }

  teardown(): void {
    this.restoreCinema = undefined;
    this.loads.abort(); // stop models and sounds still downloading for this scene
    this.destroy();
    this.motion.kill();
    this.huds.forEach((h) => h.remove());
    this.cleanups.forEach((fn) => { try { fn(); } catch { /* already gone */ } });
    this.camera.orbitControls?.dispose();
    this.sounds.forEach((s) => s.stop());
    this.audio?.close().catch(quietAudio);
    const r = this.game.renderer;
    this.world.traverse((n) => {
      const geo = (n as any).geometry as Geometry | undefined;
      if (geo) this.owned.add(geo);
    });
    for (const a of [...this.actors]) this.remove(a);
    this.owned.forEach((g) => r.disposeGeometry(g));
    this.owned.clear();
    this.textures.forEach((t) => r.disposeTexture(t));
  }
}

export type Scene3DClass = new () => Scene3D;

function ended3D(): Error {
  const e = new Error('[Roar.js] The scene ended before this finished loading.');
  e.name = 'AbortError';
  return e;
}
