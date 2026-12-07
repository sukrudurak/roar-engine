import {
  AmbientLight,
  AudioListener,
  AudioLoader,
  Audio,
  AxesHelper,
  BoxGeometry,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DynamicDrawUsage,
  EquirectangularReflectionMapping,
  Float32BufferAttribute,
  Fog,
  GridHelper,
  Group,
  HemisphereLight,
  InstancedMesh,
  Line,
  LineBasicMaterial,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  Points,
  PointsMaterial,
  PositionalAudio,
  Quaternion,
  Raycaster,
  RepeatWrapping,
  Scene,
  SphereGeometry,
  SpotLight,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TextureLoader,
  CanvasTexture,
  TorusGeometry,
  Vector2,
  Vector3,
  type Texture,
} from 'three';
import { Actor3D, type Vec3 } from './Actor3D';
import { Camera3D } from './Camera3D';
import type { Game3D, EffectContext } from './Game3D';
import type { Input } from '../Input';
import { Tween, type TweenOptions } from '../Tween';
import type { Playable, Timeline, Targets, AnimVars, TimelineVars } from '../motion/Motion';
import { SceneMotion } from '../motion/SceneMotion';

import * as lazy from './lazy';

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
  | 'film'
  | 'glitch'
  | 'pixel'
  | 'trail'
  | 'smooth'
  | 'halftone'
  | 'dots'
  | 'vignette'
  | 'sepia'
  | 'rgbShift';

/** Settings for scene.effect(). Each effect uses the ones that make sense for it. */
export interface EffectOptions {
  /** bloom, film, trail, vignette, sepia, rgbShift: how strong. */
  strength?: number;
  /** bloom: how far the glow spreads. */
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
  /** pixel: size of the pixels. */
  size?: number;
  /** film: black and white. */
  grey?: boolean;
}

/** Options for particles(). */
export interface ParticleOptions {
  count?: number;
  color?: number | string;
  /** Size of each dot. */
  size?: number;
  /** Size of the box the particles live in. */
  area?: Vec3;
  /** Centre of that box. */
  centre?: Vec3;
  /** Movement in units per second (snow: { x: 0, y: -1, z: 0 }). */
  speed?: Vec3;
  /** Glow and add up (good for stars, sparks, fire). */
  glow?: boolean;
}

interface Timer {
  left: number;
  every: number;
  fn: () => void;
  repeat: boolean;
}

const DEG = Math.PI / 180;

/**
 * Scene3D — one screen of a 3D game.
 *
 * Extend it and fill in create() and update(dt).
 * Extra features (effects, sky, water, controls, loaders...) download
 * only the first time you use them.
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
  private raycaster = new Raycaster();
  private listener?: AudioListener;
  private sounds: { isPlaying: boolean; stop(): unknown }[] = [];
  private labelRenderer?: any;
  private cleanups: (() => void)[] = [];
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
    this.groundFn = undefined;
    return a;
  }

  /**
   * Hills and valleys. height(x, z) returns how high the land is at that spot.
   * Actors with gravity walk on it.
   */
  terrain(size: number, height: (x: number, z: number) => number, look: Look = {}, detail = 128): Actor3D {
    const geo = new PlaneGeometry(size, size, detail, detail);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, height(pos.getX(i), pos.getZ(i)));
    geo.computeVertexNormals();
    const a = this.shape(geo, 0, 0, 0, { color: '#4c9a52', rough: 0.95, ...look });
    a.shadows(false, true);
    this.groundFn = height;
    this.groundY = 0;
    return a;
  }

  /** How high the floor is at a spot (flat ground or terrain). */
  groundAt(x: number, z: number): number | null {
    if (this.groundFn) return this.groundFn(x, z);
    return this.groundY;
  }

  /** A flat picture or sign standing up. */
  panel(x: number, y: number, z: number, width = 1, height = 1, look: Look = {}): Actor3D {
    return this.shape(new PlaneGeometry(width, height), x, y, z, look);
  }

  /** A picture that always faces the camera (trees in the distance, icons, 2D characters in 3D). */
  billboard(url: string, x: number, y: number, z: number, scale = 1): Actor3D {
    const tex = this.texture(url, 1);
    const s = new Sprite(new SpriteMaterial({ map: tex, transparent: true }));
    s.position.set(x, y, z);
    s.scale.set(scale, scale, 1);
    return this.add(new Actor3D(s));
  }

  /** A line through some points (paths, laser beams, drawings). */
  line(points: Vec3[], color: number | string = '#ffffff'): Actor3D {
    const geo = new BufferGeometry().setFromPoints(points.map((p) => new Vector3(p.x, p.y, p.z)));
    return this.add(new Actor3D(new Line(geo, new LineBasicMaterial({ color }))));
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
      box: () => new BoxGeometry(1, 1, 1),
      sphere: () => new SphereGeometry(0.5, 16, 12),
      cone: () => new ConeGeometry(0.5, 1, 16),
      cylinder: () => new CylinderGeometry(0.5, 0.5, 1, 16),
      capsule: () => new CapsuleGeometry(0.3, 0.6, 4, 12),
      ring: () => new TorusGeometry(0.5, 0.15, 12, 32),
    };
    const mesh = new InstancedMesh(geos[kind](), this.material(look), count);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    const m = new Matrix4();
    const q = new Quaternion();
    for (let i = 0; i < count; i++) {
      const p = place(i);
      const s = p.scale ?? 1;
      q.setFromAxisAngle(new Vector3(0, 1, 0), (p.ry ?? 0) * DEG);
      m.compose(new Vector3(p.x, p.y, p.z), q, new Vector3(s, s, s));
      mesh.setMatrixAt(i, m);
      if (p.color !== undefined) mesh.setColorAt(i, new Color(p.color));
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
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(arr, 3));
    const mat = new PointsMaterial({
      color: opts.color ?? '#ffffff',
      size: opts.size ?? 0.1,
      transparent: true,
      depthWrite: !opts.glow,
      blending: opts.glow ? 2 /* additive */ : 1,
    });
    const actor = this.add(new Actor3D(new Points(geo, mat)));
    const pos = geo.attributes.position;
    const wrap = (v: number, mid: number, size: number) => {
      const lo = mid - size / 2;
      return ((((v - lo) % size) + size) % size) + lo;
    };
    actor.onUpdate = (dt) => {
      for (let i = 0; i < count; i++) {
        pos.setXYZ(
          i,
          wrap(pos.getX(i) + speed.x * dt, c.x, area.x),
          wrap(pos.getY(i) + speed.y * dt, c.y, area.y),
          wrap(pos.getZ(i) + speed.z * dt, c.z, area.z),
        );
      }
      pos.needsUpdate = true;
    };
    return actor;
  }

  // =====================================================
  // Models (loaded only when used)
  // =====================================================

  /**
   * Load a 3D model. Use await.
   * Works with .glb, .gltf, .fbx, .obj, .stl and .ply files.
   */
  async model(
    url: string,
    x = 0,
    y = 0,
    z = 0,
    opts: { scale?: number; shadows?: boolean; materials?: string; look?: Look } = {},
  ): Promise<Actor3D> {
    const ext = url.split('?')[0].split('.').pop()!.toLowerCase();
    let root: Object3D;
    let clips: any[] = [];

    if (ext === 'glb' || ext === 'gltf') {
      const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([lazy.loadGLTF(), lazy.loadMeshopt()]);
      const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      const gltf = await loader.loadAsync(url);
      root = gltf.scene;
      clips = gltf.animations;
    } else if (ext === 'fbx') {
      const { FBXLoader } = await lazy.loadFBX();
      root = await new FBXLoader().loadAsync(url);
      clips = (root as any).animations ?? [];
    } else if (ext === 'obj') {
      const { OBJLoader } = await lazy.loadOBJ();
      const loader = new OBJLoader();
      if (opts.materials) {
        const { MTLLoader } = await lazy.loadMTL();
        const mats = await new MTLLoader().loadAsync(opts.materials);
        mats.preload();
        loader.setMaterials(mats);
      }
      root = await loader.loadAsync(url);
    } else if (ext === 'stl' || ext === 'ply') {
      const geo =
        ext === 'stl'
          ? await new (await lazy.loadSTL()).STLLoader().loadAsync(url)
          : await new (await lazy.loadPLY()).PLYLoader().loadAsync(url);
      geo.computeVertexNormals();
      root = new Mesh(geo, this.material({ color: '#cccccc', ...opts.look }));
    } else {
      throw new Error(`[Roar.js] I can't open .${ext} models yet. Try .glb, .gltf, .fbx, .obj, .stl or .ply`);
    }

    root.position.set(x, y, z);
    if (opts.scale) root.scale.setScalar(opts.scale);
    const actor = this.add(new Actor3D(root, clips));
    actor.shadows(opts.shadows !== false, opts.shadows !== false);
    return actor;
  }

  /** Make a copy of an actor (works with animated models too). Use await. */
  async copy(actor: Actor3D, x = actor.x, y = actor.y, z = actor.z): Promise<Actor3D> {
    const { clone } = await lazy.loadSkeletonUtils();
    const obj = clone(actor.obj);
    obj.position.set(x, y, z);
    return this.add(new Actor3D(obj, actor.clips));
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
    light.angle = (opts.angle ?? 30) * DEG;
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
  async reflections(strength = 1): Promise<void> {
    const { RoomEnvironment } = await lazy.loadRoomEnv();
    const pmrem = new PMREMGenerator(this.game.renderer);
    this.world.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.world.environmentIntensity = strength;
    pmrem.dispose();
  }

  /**
   * A 360° picture as the sky, which also lights the world.
   * Works with .hdr, .exr, .jpg and .png panoramas.
   */
  async skybox(url: string, opts: { light?: boolean; background?: boolean } = {}): Promise<void> {
    const ext = url.split('?')[0].split('.').pop()!.toLowerCase();
    let tex: Texture;
    if (ext === 'hdr') tex = await new (await lazy.loadHDR()).HDRLoader().loadAsync(url);
    else if (ext === 'exr') tex = await new (await lazy.loadEXR()).EXRLoader().loadAsync(url);
    else {
      tex = await Scene3D.texLoader.loadAsync(url);
      tex.colorSpace = SRGBColorSpace;
    }
    tex.mapping = EquirectangularReflectionMapping;
    if (opts.background !== false) this.world.background = tex;
    if (opts.light !== false) this.world.environment = tex;
  }

  /**
   * A realistic sky with a sun and clouds.
   * sunHeight: 0 = sunrise, 90 = midday. sunTurn: which way the sun is (0–360).
   */
  async realSky(opts: { sunHeight?: number; sunTurn?: number; clouds?: number; haze?: number; brightness?: number } = {}): Promise<Actor3D> {
    const { Sky } = await lazy.loadSky();
    const sky = new Sky();
    sky.scale.setScalar(450000);
    const mat: any = sky.material;
    // A real sky is many times brighter than everything else. Scale it down so the
    // camera does not need special settings and glow effects still work.
    mat.uniforms.skyScale = { value: opts.brightness ?? 0.07 };
    mat.fragmentShader = 'uniform float skyScale;\n' +
      mat.fragmentShader.replace('gl_FragColor = vec4( texColor, 1.0 );', 'gl_FragColor = vec4( min( texColor * skyScale, vec3( 3.0 ) ), 1.0 );');
    mat.needsUpdate = true;
    const u = mat.uniforms;
    u.turbidity.value = opts.haze ?? 2;
    u.rayleigh.value = 1.5;
    u.mieCoefficient.value = 0.005;
    u.mieDirectionalG.value = 0.8;
    if (u.cloudCoverage) u.cloudCoverage.value = opts.clouds ?? 0.4;
    const sun = new Vector3().setFromSphericalCoords(1, (90 - (opts.sunHeight ?? 35)) * DEG, (opts.sunTurn ?? 180) * DEG);
    u.sunPosition.value.copy(sun);
    this.world.background = null;
    const actor = this.add(new Actor3D(sky));
    actor.onUpdate = () => {
      sky.position.copy(this.camera.cam.position);
      if (u.time) u.time.value = this.game.time;
    };
    return actor;
  }

  /** A real mirror (reflects the world). */
  async mirror(x: number, y: number, z: number, width = 4, height = 3, color: number | string = '#c8d0d8'): Promise<Actor3D> {
    const { Reflector } = await lazy.loadReflector();
    const pr = this.game.renderer.getPixelRatio();
    const m = new Reflector(new PlaneGeometry(width, height), {
      clipBias: 0.003,
      textureWidth: this.game.width * pr,
      textureHeight: this.game.height * pr,
      color: new Color(color).getHex(),
    });
    m.position.set(x, y, z);
    return this.add(new Actor3D(m));
  }

  /** A lake or sea with moving waves and reflections. */
  async water(size = 100, opts: { color?: number | string; y?: number; waves?: number } = {}): Promise<Actor3D> {
    const { Water } = await lazy.loadWater();
    const normals = new CanvasTexture(makeWaterNormals());
    normals.wrapS = normals.wrapT = RepeatWrapping;
    const w = new Water(new PlaneGeometry(size, size), {
      textureWidth: 512,
      textureHeight: 512,
      waterNormals: normals,
      sunDirection: new Vector3(0.7, 0.7, 0),
      sunColor: 0xffffff,
      waterColor: new Color(opts.color ?? '#0b3d5c').getHex(),
      distortionScale: opts.waves ?? 3,
      fog: !!this.world.fog,
    });
    w.rotation.x = -Math.PI / 2;
    w.position.y = opts.y ?? 0;
    const actor = this.add(new Actor3D(w));
    actor.onUpdate = (dt) => { (w.material as any).uniforms.time.value += dt * 0.6; };
    return actor;
  }

  // =====================================================
  // Effects (each downloads only when switched on)
  // =====================================================

  /** Bright things glow and bleed light (needs a glow colour on shapes). */
  bloom(strength = 0.8, radius = 0.4, threshold = 0.85): void {
    this.effect('bloom', { strength, radius, threshold });
  }

  /**
   * Switch on a screen effect. Call again to change it, or effectOff(name) to remove it.
   *
   * bloom · outline · focus · ao · film · glitch · pixel · trail · smooth ·
   * halftone · dots · vignette · sepia · rgbShift
   */
  effect(name: EffectName, opts: EffectOptions = {}): void {
    const v2 = (c: EffectContext) => new Vector2(c.width, c.height);
    const shader = (load: () => Promise<any>, key: string, set: (u: any) => void) => async () => {
      const [{ ShaderPass }, mod] = await Promise.all([lazy.loadShaderPass(), load()]);
      const pass = new ShaderPass(mod[key]);
      set(pass.uniforms);
      return pass;
    };
    const recipes: Record<EffectName, { slot: 'base' | 'middle' | 'after'; make: (c: EffectContext) => Promise<any> }> = {
      bloom: {
        slot: 'middle',
        make: async (c) =>
          new (await lazy.loadBloom()).UnrealBloomPass(v2(c), opts.strength ?? 0.8, opts.radius ?? 0.4, opts.threshold ?? 0.85),
      },
      outline: {
        slot: 'middle',
        make: async (c) => {
          const p = new (await lazy.loadOutline()).OutlinePass(v2(c), c.world, c.camera, (opts.actors ?? []).map((a) => a.obj));
          p.edgeStrength = opts.strength ?? 4;
          p.visibleEdgeColor.set(opts.color ?? '#ffffff');
          return p;
        },
      },
      focus: { slot: 'middle', make: async (c) => new (await lazy.loadBokeh()).BokehPass(c.world, c.camera, { focus: opts.focus ?? 10, aperture: (opts.blur ?? 1) * 0.002, maxblur: 0.01 }) },
      ao: {
        slot: 'middle',
        make: async (c) => {
          const pass: any = new (await lazy.loadGTAO()).GTAOPass(c.world, c.camera, c.width, c.height);
          // Billboards confuse the shading step, so hide them while it measures the scene.
          const hide = pass._overrideVisibility.bind(pass);
          pass._overrideVisibility = () => {
            hide();
            c.world.traverse((o: any) => {
              if (o.isSprite && o.visible) { pass._visibilityCache.push(o); o.visible = false; }
            });
          };
          return pass;
        },
      },
      trail: { slot: 'middle', make: async () => new (await lazy.loadAfterimage()).AfterimagePass(opts.strength ?? 0.9) },
      pixel: { slot: 'base', make: async (c) => new (await lazy.loadPixel()).RenderPixelatedPass(opts.size ?? 4, c.world, c.camera) },
      film: { slot: 'after', make: async () => new (await lazy.loadFilm()).FilmPass(opts.strength ?? 0.5, !!opts.grey) },
      glitch: { slot: 'after', make: async () => new (await lazy.loadGlitch()).GlitchPass() },
      smooth: { slot: 'after', make: async () => new (await lazy.loadSMAA()).SMAAPass() },
      halftone: { slot: 'after', make: async () => new (await lazy.loadHalftone()).HalftonePass({ radius: opts.size ?? 4 }) },
      dots: { slot: 'after', make: async () => new (await lazy.loadDotScreen()).DotScreenPass(new Vector2(0, 0), 0.5, opts.size ?? 0.8) },
      vignette: { slot: 'after', make: shader(lazy.loadVignette, 'VignetteShader', (u) => { u.offset.value = 1; u.darkness.value = opts.strength ?? 1.2; }) },
      sepia: { slot: 'after', make: shader(lazy.loadSepia, 'SepiaShader', (u) => { u.amount.value = opts.strength ?? 0.9; }) },
      rgbShift: { slot: 'after', make: shader(lazy.loadRGBShift, 'RGBShiftShader', (u) => { u.amount.value = (opts.strength ?? 1) * 0.003; }) },
    };
    const r = recipes[name];
    if (!r) throw new Error(`[Roar.js] Unknown effect "${name}"`);
    this.game.setEffect(this, { name, slot: r.slot, make: r.make });
  }

  /** Switch an effect off again. */
  effectOff(name: EffectName): void {
    this.game.removeEffect(this, name);
  }

  /** The effects that are switched on right now. */
  get effects(): string[] {
    return this.game.effectNames();
  }

  // =====================================================
  // Camera and controls (each downloads only when used)
  // =====================================================

  /** Let the player drag to spin the camera around and scroll to zoom. */
  async orbit(target: Vec3 = { x: 0, y: 0, z: 0 }): Promise<Handle> {
    const { OrbitControls } = await lazy.loadOrbit();
    const c = new OrbitControls(this.camera.cam, this.game.canvas);
    c.target.set(target.x, target.y, target.z);
    c.enableDamping = true;
    this.camera.orbitControls = c;
    const stop = () => { c.dispose(); this.camera.orbitControls = undefined; };
    this.cleanups.push(stop);
    return { stop };
  }

  /**
   * First-person view: click to look around with the mouse, move with WASD / arrows.
   * Press Esc to get the mouse back.
   */
  async firstPerson(opts: { speed?: number; eyeHeight?: number } = {}): Promise<Handle> {
    const { PointerLockControls } = await lazy.loadPointerLock();
    const c = new PointerLockControls(this.camera.cam, this.game.canvas);
    this.camera.unfollow();
    const speed = opts.speed ?? 6;
    const eye = opts.eyeHeight ?? 1.7;
    const click = () => c.lock();
    this.game.canvas.addEventListener('click', click);
    const step = (dt: number) => {
      c.moveForward(-this.input.axisY() * speed * dt);
      c.moveRight(this.input.axisX() * speed * dt);
      const g = this.groundAt(this.camera.x, this.camera.z);
      if (g !== null) this.camera.y = g + eye;
    };
    this.game.onFrame.add(step);
    const stop = () => { this.game.onFrame.delete(step); this.game.canvas.removeEventListener('click', click); c.unlock(); c.dispose(); };
    this.cleanups.push(stop);
    return { stop };
  }

  /** Fly freely like a drone: WASD to move, R/F up and down, drag to look. */
  async fly(opts: { speed?: number } = {}): Promise<Handle> {
    const { FlyControls } = await lazy.loadFly();
    const c = new FlyControls(this.camera.cam, this.game.canvas);
    c.movementSpeed = opts.speed ?? 10;
    c.rollSpeed = 0.6;
    c.dragToLook = true;
    this.camera.unfollow();
    const step = (dt: number) => c.update(dt);
    this.game.onFrame.add(step);
    const stop = () => { this.game.onFrame.delete(step); c.dispose(); };
    this.cleanups.push(stop);
    return { stop };
  }

  /** Let the player drag actors around with the mouse or finger. */
  async drag(actors: Actor3D[], opts: { onDrag?: (a: Actor3D) => void; onDrop?: (a: Actor3D) => void } = {}): Promise<Handle> {
    const { DragControls } = await lazy.loadDrag();
    const c = new DragControls(actors.map((a) => a.obj), this.camera.cam, this.game.canvas);
    (c as any).transformGroup = true;
    const find = (o: Object3D | null) => { while (o && !o.userData.actor) o = o.parent; return o?.userData.actor as Actor3D | undefined; };
    c.addEventListener('dragstart', (e: any) => {
      if (this.camera.orbitControls) this.camera.orbitControls.enabled = false;
      const a = find(e.object); if (a) opts.onDrag?.(a);
    });
    c.addEventListener('dragend', (e: any) => {
      if (this.camera.orbitControls) this.camera.orbitControls.enabled = true;
      const a = find(e.object); if (a) opts.onDrop?.(a);
    });
    const stop = () => c.dispose();
    this.cleanups.push(stop);
    return { stop };
  }

  /** Arrows to move / rotate / scale an actor — like in a game editor. */
  async gizmo(actor: Actor3D, mode: 'move' | 'rotate' | 'scale' = 'move'): Promise<Handle & { mode(m: 'move' | 'rotate' | 'scale'): void }> {
    const { TransformControls } = await lazy.loadTransform();
    const c = new TransformControls(this.camera.cam, this.game.canvas);
    const modes = { move: 'translate', rotate: 'rotate', scale: 'scale' } as const;
    c.setMode(modes[mode]);
    c.attach(actor.obj);
    c.addEventListener('dragging-changed', (e: any) => {
      if (this.camera.orbitControls) this.camera.orbitControls.enabled = !e.value;
    });
    const helper = c.getHelper();
    this.world.add(helper);
    const stop = () => { c.detach(); helper.removeFromParent(); c.dispose(); };
    this.cleanups.push(stop);
    return { stop, mode: (m) => c.setMode(modes[m]) };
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
    const { CSS2DRenderer, CSS2DObject } = await lazy.loadCSS2D();
    if (!this.labelRenderer) {
      const lr = new CSS2DRenderer();
      lr.setSize(this.game.width, this.game.height);
      Object.assign(lr.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: '1' });
      this.game.wrap.appendChild(lr.domElement);
      this.game.afterRender.add(() => lr.render(this.world, this.camera.cam));
      this.game.onResize.add((w, h) => lr.setSize(w, h));
      this.labelRenderer = lr;
      this.cleanups.push(() => lr.domElement.remove());
    }
    const el = this.makeTextEl(value, { fontSize: 14, background: 'rgba(20,20,31,0.7)', ...style });
    Object.assign(el.style, { padding: '2px 8px', borderRadius: '999px' });
    const tag = new CSS2DObject(el);
    tag.position.set(0, height ?? actor.radius * 1.3 + 0.3, 0);
    actor.obj.add(tag);
    return {
      set: (v) => { el.textContent = String(v); },
      show: () => { tag.visible = true; },
      hide: () => { tag.visible = false; },
      remove: () => { tag.removeFromParent(); el.remove(); },
    };
  }

  /** Real 3D letters. Use await. */
  async text3d(value: string, x: number, y: number, z: number, opts: Look & { size?: number; depth?: number } = {}): Promise<Actor3D> {
    const [{ FontLoader }, { TextGeometry }, data] = await Promise.all([lazy.loadFontLoader(), lazy.loadTextGeometry(), lazy.loadFontData()]);
    const font = new FontLoader().parse((data as any).default ?? data);
    const geo = new TextGeometry(value, {
      font,
      size: opts.size ?? 1,
      depth: opts.depth ?? 0.3,
      curveSegments: 8,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.02,
      bevelSegments: 3,
    });
    geo.center();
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
    if (!this.listener) {
      this.listener = new AudioListener();
      this.camera.cam.add(this.listener);
    }
    const buffer = await new AudioLoader().loadAsync(url);
    const s = opts.at ? new PositionalAudio(this.listener) : new Audio(this.listener);
    s.setBuffer(buffer);
    s.setLoop(!!opts.loop);
    s.setVolume(opts.volume ?? 1);
    if (opts.at && s instanceof PositionalAudio) {
      s.setRefDistance(opts.range ?? 5);
      opts.at.obj.add(s);
    }
    this.sounds.push(s);
    const handle: Sound = {
      play: () => { if (s.isPlaying) s.stop(); s.play(); },
      stop: () => { if (s.isPlaying) s.stop(); },
      volume: (v) => s.setVolume(v),
    };
    if (opts.autoplay) handle.play();
    return handle;
  }

  // =====================================================
  // Tools
  // =====================================================

  /** Helpers while building: FPS meter, floor grid and x/y/z arrows. */
  async debug(opts: { fps?: boolean; grid?: boolean; axes?: boolean } = {}): Promise<Handle> {
    const extras: Object3D[] = [];
    if (opts.grid !== false) extras.push(new GridHelper(50, 50, 0x888888, 0x444444));
    if (opts.axes !== false) extras.push(new AxesHelper(3));
    extras.forEach((e) => this.world.add(e));
    let stats: any;
    if (opts.fps !== false) {
      const Stats = (await lazy.loadStats()).default;
      stats = new Stats();
      Object.assign(stats.dom.style, { position: 'absolute', left: 'auto', right: '0', top: '0', zIndex: '3' });
      this.game.wrap.appendChild(stats.dom);
      this.game.afterRender.add(() => stats.update());
    }
    const stop = () => { extras.forEach((e) => e.removeFromParent()); stats?.dom.remove(); };
    this.cleanups.push(stop);
    return { stop };
  }

  /** Adds an "Enter VR" button for VR headsets. */
  async vr(): Promise<void> {
    const { VRButton } = await lazy.loadVRButton();
    this.game.renderer.xr.enabled = true;
    const btn = VRButton.createButton(this.game.renderer);
    this.game.wrap.appendChild(btn);
    this.cleanups.push(() => btn.remove());
  }

  /** Download the whole 3D world as a .glb file (open it in Blender or Unity). */
  async exportModel(fileName = 'roar-scene.glb'): Promise<void> {
    const { GLTFExporter } = await lazy.loadExporter();
    const data = await new GLTFExporter().parseAsync(this.world, { binary: true });
    const blob = new Blob([data as ArrayBuffer], { type: 'model/gltf-binary' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  /**
   * For advanced students: the full original 3D toolkit with its own names.
   * Use add(obj) to turn any object you make into a Roar actor.
   */
  async advanced(): Promise<{ engine: any; world: any; camera: any; renderer: any; add: (obj: any) => Actor3D }> {
    const engine = await lazy.loadEverything();
    return {
      engine,
      world: this.world,
      camera: this.camera.cam,
      renderer: this.game.renderer,
      add: (obj: any) => this.add(new Actor3D(obj)),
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
      if (o.isMesh || o.isPoints || o.isLine || o.isSprite) {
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
  }

  /** @internal */
  teardown(): void {
    this.destroy();
    this.motion.kill();
    this.huds.forEach((h) => h.remove());
    this.cleanups.forEach((fn) => { try { fn(); } catch { /* already gone */ } });
    this.camera.orbitControls?.dispose();
    this.sounds.forEach((s) => { if (s.isPlaying) s.stop(); });
    for (const a of [...this.actors]) this.remove(a);
    this.textures.forEach((t) => t.dispose());
  }
}

export type Scene3DClass = new () => Scene3D;

/** A small wavy "normal map" drawn in code, so water needs no extra files. */
function makeWaterNormals(): HTMLCanvasElement {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  const h = (x: number, y: number) =>
    Math.sin((x / size) * Math.PI * 8) * 0.5 +
    Math.sin(((x + y) / size) * Math.PI * 6) * 0.3 +
    Math.sin((y / size) * Math.PI * 10 + 1.3) * 0.4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = h(x + 1, y) - h(x - 1, y);
      const dy = h(x, y + 1) - h(x, y - 1);
      const n = new Vector3(-dx * 2, -dy * 2, 1).normalize();
      const i = (y * size + x) * 4;
      img.data[i] = (n.x * 0.5 + 0.5) * 255;
      img.data[i + 1] = (n.y * 0.5 + 0.5) * 255;
      img.data[i + 2] = (n.z * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}
