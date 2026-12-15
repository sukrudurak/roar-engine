import { finish } from './finish';
import type { Stage, StageOptions } from '../world3d/extensions';
import type { Scene3D, Look } from '../world3d/Scene3D';
import { Renderer } from './Renderer';
import { Camera, DirectionalLight, Geometry, Mesh, Node3D, Scene, StandardMaterial, Texture, shapes } from './scene';
import { colorToLinear } from './math';
import { copyTriangles, type TriangleBuffer } from './buffer';
import { ORDER, validateReflection, type PostName, type PostOptions } from './postinfo';

export class FilmPass {
  readonly name = 'film';
  constructor(
    public strength = 0.35,
    public grey = false,
  ) {}
}

function material(look: Look) {
  const m = new StandardMaterial().setColor(look.color ?? 0xffffff);
  m.finish = finish(look);
  m.depthTest = look.depthTest ?? true;
  m.depthWrite = look.depthWrite ?? true;
  m.doubleSided = look.doubleSided ?? false;
  m.alphaCutoff = look.alphaCutoff ?? 0;
  m.opacity = look.opacity ?? 1;
  m.transparent = m.opacity < 1;
  m.wear = look.wear ?? 0;
  m.rust = look.rust ?? 0;
  m.metalness = look.metal ?? 0;
  m.roughness = look.rough ?? 0.5;
  m.wireframe = !!look.wireframe;
  m.unlit = !!look.unlit;
  if (look.glow !== undefined) m.setEmissive(look.glow);
  m.emissiveIntensity = look.glowStrength ?? 1;
  return m;
}

/** Render a second Roar scene to a canvas owned by a screen actor. */
export async function stage(owner: Scene3D, x: number, y: number, z: number, opts: StageOptions) {
  const { width = 6, height = 3.375, pixels = 640, background = '#152033' } = opts;
  const rows = Math.round((pixels * height) / width);
  if (
    ![width, height].every((n) => Number.isFinite(n) && n > 0) ||
    ![pixels, rows].every((n) => Number.isInteger(n) && n >= 1 && n <= 4096)
  )
    throw RangeError('Invalid screen dimensions');
  owner.signal.throwIfAborted();
  const gpu = opts.gpu ? await (await import('./gpu/GpuRenderer')).makeGpuRenderer().catch(() => null) : null;
  const renderer = gpu ?? new Renderer();
  const world = new Scene(),
    camera = new Camera(width / height);
  const resources = new Set<{ dispose?: () => void }>(),
    timers = new Set<(dt: number) => void>();
  let disposed = false,
    effectRequest = 0;
  const stageEnded = () => disposed;
  function dispose() {
    if (disposed) return;
    disposed = true;
    effectRequest++;
    timers.clear();
    for (const resource of resources)
      try {
        resource.dispose?.();
      } catch {
        /* Continue releasing the remaining resources. */
      }
    resources.clear();
    if (renderer instanceof Renderer) renderer.postChain?.dispose();
    if (renderer instanceof Renderer) renderer.gl.getExtension('WEBGL_lose_context')?.loseContext();
    else renderer.destroy();
  }
  try {
    owner.signal.throwIfAborted();
    renderer.setPixelRatio(1);
    renderer.setSize(pixels, rows, false);
    world.background = colorToLinear(background);
    camera.fov = 45;
    camera.near = 0.05;
    camera.position.z = 6;
    const api: Stage = {
      world,
      camera,
      renderer,
      add<T>(object: T, px = 0, py = 0, pz = 0) {
        if (!(object instanceof Node3D)) throw TypeError('Expected a Roar node');
        object.position.set(px, py, pz);
        world.add(object);
        return object;
      },
      own<T>(object: T) {
        resources.add(object as { dispose?: () => void });
        return object;
      },
      everyFrame(fn) {
        timers.add(fn);
        return () => timers.delete(fn);
      },
      light(px = 4, py = 6, pz = 3, color = 0xffffff, strength = 3) {
        const light = new DirectionalLight(color === 'white' ? 0xffffff : color, strength);
        world.add(light.target);
        return this.add(light, px, py, pz);
      },
      mesh(data, px = 0, py = 0, pz = 0, look = {}) {
        const geo = data instanceof Geometry ? data : copyTriangles(data as TriangleBuffer);
        const mat = look instanceof StandardMaterial ? look : material(look as Look);
        if (!(look instanceof StandardMaterial) && (look as Look).normalMap) {
          const map = Texture.fromUrl((look as Look).normalMap!);
          map.srgb = false;
          map.repeat = [(look as Look).repeat ?? 1, (look as Look).repeat ?? 1];
          mat.normalMap = map;
          resources.add({ dispose: () => renderer.disposeTexture(map) });
        }
        if (geo.color) mat.vertexColors = true;
        const mesh = new Mesh(geo, mat);
        mesh.castShadow = mesh.receiveShadow = !!(look as Look).shadows;
        return this.add(mesh, px, py, pz);
      },
      box(px = 0, py = 0, pz = 0, size = 1, look = {}) {
        return this.mesh(shapes.box(size, size, size), px, py, pz, look);
      },
      sphere(px = 0, py = 0, pz = 0, radius = 1, look = {}) {
        return this.mesh(shapes.sphere(radius, 48, 24), px, py, pz, look);
      },
      async effects(...passes) {
        const next = new Map<string, PostOptions>();
        let glow = null;
        for (const pass of passes) {
          const spec =
            typeof pass === 'string'
              ? { name: pass }
              : (pass as PostOptions & { name: string; threshold?: number });
          if (spec?.name === 'bloom') {
            glow = {
              strength: spec.strength ?? 0.5,
              radius: spec.radius ?? 0.4,
              threshold: spec.threshold ?? 0.8,
            };
            continue;
          }
          if (!spec || !ORDER.includes(spec.name as PostName))
            throw RangeError('Unknown native stage effect');
          const { name, ...options } = spec;
          if (name === 'ssr') {
            validateReflection(options);
            options.strength ??= 0.35;
          }
          next.set(name, options);
        }
        if (disposed) throw Error('The stage has ended');
        const request = ++effectRequest;
        if (!(renderer instanceof Renderer) && next.size) {
          await renderer.prepareEffects();
          if (disposed) throw Error('The stage has ended');
          if (request !== effectRequest) return api;
        }
        if (renderer instanceof Renderer && next.size && !renderer.postChain) {
          const { PostChain } = await import('./post');
          if (request !== effectRequest) {
            if (owner.signal.aborted || stageEnded()) throw Error('The stage has ended');
            return api;
          }
          renderer.postChain ??= new PostChain(renderer.postHost());
        }
        renderer.glow = glow;
        renderer.post.clear();
        next.forEach((value, key) => renderer.post.set(key, value));
        return api;
      },
    };
    const paint = (dt: number) => {
      for (const tick of timers) tick(dt);
      if (api.draw) api.draw(dt);
      else renderer.render(world, camera);
    };
    return Object.assign(owner.screen(renderer.canvas, x, y, z, width, height, paint, dispose), {
      stage: api,
    });
  } catch (e) {
    dispose();
    throw e;
  }
}
