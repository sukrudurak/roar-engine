// Renderer reliability and visual checks (stabilisation programme, phase 5). Run by scripts/renderers.mjs.
// Pictures are made with fixed time steps and a seeded random, so the same browser draws the same picture each run.
import { Game, Scene } from 'roar-engine';
import { Game3D, Scene3D } from 'roar-engine/3d';

// ---- Count WebGL contexts made (to prove WebGPU does not make one it throws away) ----
let webglMade = 0;
const getContext = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, id: string, o?: unknown) => unknown;
(HTMLCanvasElement.prototype as any).getContext = function (this: HTMLCanvasElement, id: string, o?: unknown) {
  const c = getContext.call(this, id, o);
  if (c && (id === 'webgl2' || id === 'webgl') && !(this as any).__counted) { (this as any).__counted = true; webglMade++; }
  return c;
};
const stage = document.getElementById('stage')!;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errors: string[] = [];
addEventListener('error', (e) => errors.push(String(e.message)));
addEventListener('unhandledrejection', (e) => errors.push(`unhandled: ${String((e.reason as Error)?.message ?? e.reason)}`));

// A seeded random, so particles and other random looks are the same each run.
const realRandom = Math.random;
function seed(n: number) { let s = n; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); }
function unseed() { Math.random = realRandom; }

// ---- Stand-ins for navigator.gpu, to test what happens when WebGPU fails in different ways ----
const realGpu = Object.getOwnPropertyDescriptor(Navigator.prototype, 'gpu');
function fakeGpu(gpu: unknown) { Object.defineProperty(navigator, 'gpu', { configurable: true, get: () => gpu }); }
function restoreGpu() { delete (navigator as any).gpu; if (realGpu) Object.defineProperty(Navigator.prototype, 'gpu', realGpu); }

class Basic3D extends Scene3D {
  create() { this.sun(5, 10, 5); this.ground(20, { color: '#556' }); this.box(0, 1, 0, 1, { color: '#3ee6b0' }); this.camera.moveTo(0, 3, 6).lookAt(0, 1, 0); }
}

/** Does the canvas show more than the background? (pixels read from a rendered frame) */
async function draws(game: Game3D): Promise<boolean> {
  const [blob] = await game.renderFrames({ fps: 10, seconds: 0.1 });
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas'); c.width = 32; c.height = 32;
  const g = c.getContext('2d')!; g.drawImage(bmp, 0, 0, 32, 32);
  const d = g.getImageData(0, 0, 32, 32).data;
  const colours = new Set<number>();
  for (let i = 0; i < d.length; i += 4) colours.add((d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | (d[i + 2] >> 4));
  return colours.size > 3;
}

async function failureModes(r: Record<string, unknown>, problems: string[]) {
  const cases: [string, unknown][] = [
    ['WebGPU unavailable', undefined],
    ['adapter request rejected', { requestAdapter: () => Promise.reject(new Error('test: adapter refused')) }],
    ['no adapter', { requestAdapter: () => Promise.resolve(null) }],
    ['device request rejected', { requestAdapter: () => Promise.resolve({ info: {}, requestDevice: () => Promise.reject(new Error('test: device refused')), features: new Set(), limits: {} }) }],
    ['adapter request throws', { requestAdapter: () => { throw new Error('test: thrown'); } }],
  ];
  for (const [name, gpu] of cases) {
    fakeGpu(gpu);
    const before = webglMade;
    const game = new Game3D({ width: 160, height: 120, parent: stage, renderer: 'webgpu' });
    try {
      await game.start(Basic3D);
      const ok = game.rendererName === 'webgl' && (await draws(game));
      r[`fallback: ${name}`] = ok ? `WebGL 2 draws (${webglMade - before} WebGL context made)` : `FAILED (${game.rendererName})`;
      if (!ok) problems.push(`fallback: ${name}`);
      if (webglMade - before !== 1) problems.push(`fallback: ${name} made ${webglMade - before} WebGL contexts`);
    } catch (e) {
      r[`fallback: ${name}`] = `FAILED: ${(e as Error).message}`;
      problems.push(`fallback: ${name}`);
    }
    await game.destroy();
    restoreGpu();
  }
  // Destroy while WebGPU is still starting (a slow adapter).
  fakeGpu({ requestAdapter: () => wait(300).then(() => null) });
  const slow = new Game3D({ width: 64, height: 64, parent: stage, renderer: 'webgpu' });
  const started = slow.start(Basic3D);
  await wait(50);
  await slow.destroy();
  await started.catch(() => undefined);
  await wait(400);
  restoreGpu();
  const clean = !stage.querySelector('canvas');
  r['destroy while WebGPU is starting'] = clean ? 'nothing left' : 'FAILED: canvas left';
  if (!clean) problems.push('destroy while WebGPU is starting');
}

async function realGpuChecks(r: Record<string, unknown>, problems: string[]) {
  const has = !!(navigator as any).gpu && !!(await (navigator as any).gpu.requestAdapter().catch(() => null));
  r['WebGPU in this browser'] = has ? 'yes' : 'no';
  if (!has) return;
  const before = webglMade;
  const game = new Game3D({ width: 160, height: 120, parent: stage, renderer: 'webgpu' });
  await game.start(Basic3D);
  r['WebGPU: WebGL contexts made on the way'] = webglMade - before;
  if (game.rendererName === 'webgpu' && webglMade - before !== 0) problems.push('WebGPU start made a WebGL context it did not need');
  const okGpu = game.rendererName === 'webgpu' && (await draws(game));
  r['WebGPU: draws'] = okGpu;
  // Renderer switching (what happens on device loss or entering VR): WebGPU → WebGL 2, the scene carries on.
  const actors = (game.scene as any).actors.length;
  await (game as any).useWebGl();
  const okSwitch = game.rendererName === 'webgl' && (game.scene as any).actors.length === actors && (await draws(game));
  r['switch WebGPU → WebGL 2 (device lost, VR)'] = okSwitch ? 'scene carries on and draws' : 'FAILED';
  if (!okGpu || !okSwitch) problems.push('WebGPU draw or switch');
  await game.destroy();
}

async function contextLoss(r: Record<string, unknown>, problems: string[]) {
  const game = new Game3D({ width: 160, height: 120, parent: stage, renderer: 'webgl' });
  await game.start(Basic3D);
  const actors = (game.scene as any).actors.length;
  const ext = (game.canvas.getContext('webgl2') as WebGL2RenderingContext).getExtension('WEBGL_lose_context')!;
  ext.loseContext();
  await wait(200);
  const waiting = (game as any).contextLost === true;
  ext.restoreContext();
  for (let t = 0; t < 40 && game.restored === 0; t++) await wait(100);
  const ok = waiting && game.restored === 1 && (game.scene as any).actors.length === actors && (await draws(game));
  r['WebGL context lost, then given back'] = ok ? 'waits, then draws the same scene again' : `FAILED (waiting ${waiting}, restored ${game.restored})`;
  if (!ok) problems.push('WebGL context restore');
  // Lost and never given back: after 3 seconds Roar starts fresh graphics itself.
  const ext2 = (game.canvas.getContext('webgl2') as WebGL2RenderingContext).getExtension('WEBGL_lose_context')!;
  ext2.loseContext();
  for (let t = 0; t < 60 && game.restored < 2; t++) await wait(100);
  const ok2 = game.restored === 2 && (await draws(game));
  r['WebGL context lost for good'] = ok2 ? 'new graphics after 3 seconds, the scene draws' : `FAILED (restored ${game.restored})`;
  if (!ok2) problems.push('WebGL context lost for good');
  await game.destroy();
}

// ---- Feature pictures ----
const checker = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? '#ffc428' : '#1d2b53'; g.fillRect(x * 8, y * 8, 8, 8); }
  return c.toDataURL();
})();

type Build = (s: Scene3D) => Promise<void> | void;
const base = (s: Scene3D) => { s.sky('#88aaff'); s.ambient('#ffffff', 0.3); s.camera.moveTo(0, 3, 7).lookAt(0, 1, 0); };
export const FEATURES: Record<string, Build> = {
  lighting: (s) => { base(s); s.ground(20, { color: '#777' }); s.box(-1.5, 0.5, 0, 1); s.sphere(1.5, 0.7, 0, 0.7); s.bulb(0, 2, 1, { color: '#ff8844', strength: 3 }); s.spotlight(2, 4, 2, { x: 1.5, y: 0, z: 0 }, { color: '#44aaff' }); },
  shadows: (s) => { base(s); s.sun(4, 8, 3, { shadows: true }); s.ground(20, { color: '#ddd' }); s.box(0, 1, 0, 1, { color: '#3ee6b0' }); s.sphere(-1.8, 0.6, 0.5, 0.6); },
  materials: (s) => { base(s); s.sun(4, 8, 3); for (let i = 0; i < 5; i++) s.sphere(-2.4 + i * 1.2, 1, 0, 0.5, { color: '#c0c8d0', metal: i / 4, rough: 1 - i / 4 }); s.box(0, 0, 0, { x: 8, y: 0.2, z: 3 }, { color: '#333', rust: 0.6, wear: 0.5 }); },
  transparency: (s) => { base(s); s.sun(4, 8, 3); s.box(-0.5, 1, -1, 1.4, { color: '#ff4466' }); s.box(0.3, 1, 0, 1.4, { color: '#44aaff', opacity: 0.5 }); s.sphere(1, 1.2, 1, 0.6, { color: '#ffffff', opacity: 0.3 }); },
  textures: (s) => { base(s); s.sun(4, 8, 3); s.ground(30, { texture: checker, repeat: 12 }); s.box(0, 1, 0, 1.5, { texture: checker }); },
  'skeletal animation': async (s) => { base(s); s.sun(4, 8, 3); s.ground(10, { color: '#556' }); const h = await s.model('./models/rig/t-pose-hero-rigged.glb', 0, 0, 0); if (h.animations[0]) h.play(h.animations[0]); s.camera.moveTo(0, 1.5, 4).lookAt(0, 1, 0); },
  'morph targets (ignored)': async (s) => { base(s); s.sun(4, 8, 3); await s.model('./models/morph.glb', 0, 0.5, 0); },
  models: async (s) => { base(s); s.sun(4, 8, 3); await s.model('./models/blender-scene.glb', 0, 0, 0); await s.model('./models/shapes-draco.glb', 2, 0, 0); await s.model('./models/shapes-meshopt.glb', -2, 0, 0); s.camera.moveTo(0, 4, 9).lookAt(0, 0.5, 0); },
  instancing: (s) => { base(s); s.sun(4, 8, 3); s.many('box', 400, (i) => ({ x: (i % 20) - 10, y: 0.2, z: -Math.floor(i / 20), scale: 0.4, ry: i * 0.3, color: i % 3 ? '#3ee6b0' : '#ffc428' })); },
  particles: (s) => { base(s); s.ground(20, { color: '#334' }); s.particles({ count: 600, color: '#ffffff', size: 0.08, area: { x: 8, y: 4, z: 4 }, centre: { x: 0, y: 2, z: 0 }, speed: { x: 0, y: -1, z: 0 } }); s.particles({ count: 300, color: '#ff8844', size: 0.15, glow: true, area: { x: 1, y: 1, z: 1 }, centre: { x: 0, y: 1, z: 0 }, speed: { x: 0, y: 1, z: 0 } }); },
  'post-processing': async (s) => { base(s); s.sun(4, 8, 3); s.ground(20, { color: '#777' }); s.box(0, 1, 0, 1); await s.effect('outline' as any); await s.effect('film' as any); },
  'bloom and glow': (s) => { base(s); s.sky('#050510'); s.ground(20, { color: '#111' }); s.sphere(0, 1, 0, 0.6, { glow: '#ff66cc', glowStrength: 3 }); s.box(1.8, 0.5, 0, 0.8, { glow: '#44ffcc' }); s.bloom(1.2, 0.5, 0.6); },
  'camera effects': async (s) => { base(s); s.sun(4, 8, 3); s.ground(20, { color: '#777' }); for (let i = 0; i < 6; i++) s.box(-3 + i * 1.2, 0.5, -i * 1.5, 0.8); await s.effect('focus' as any, { focus: 4 } as any); },
  cinematic: async (s) => { base(s); s.sun(4, 8, 3); s.ground(20, { color: '#777' }); s.box(0, 1, 0, 1); await s.cinematic(); },
  sky: async (s) => { s.camera.moveTo(0, 2, 7).lookAt(0, 3, 0); await s.realSky({ time: 'sunset' as any, clouds: 0.5 }); s.ground(40, { color: '#354' }); },
  water: async (s) => { base(s); s.sun(4, 8, 3); await s.water(40, { color: '#2a6f97' }); s.box(0, 0.5, 0, 1); },
  shoreline: async (s) => { base(s); s.sun(4, 8, 3); const beach = (x: number) => (x - 1) * 0.3; s.terrain(40, (x) => beach(x), { color: '#c8b48a' }); await s.water(40, { color: '#2a6f97', depth: (x) => -beach(x) }); s.box(-2, 0.5, 0, 1); },
  gizmos: async (s) => { base(s); s.sun(4, 8, 3); const b = s.box(0, 1, 0, 1); await s.gizmo(b, 'move'); },
  'debug drawing': async (s) => { base(s); s.sun(4, 8, 3); s.box(0, 1, 0, 1); await s.debug({ grid: true, axes: true }); },
};

/** One feature drawn with one renderer, as a small PNG (data URL), after a fixed number of exact steps. */
async function picture(feature: string, renderer: 'webgl' | 'webgpu'): Promise<{ url: string; used: string; error?: string }> {
  seed(42);
  const build = FEATURES[feature];
  class F extends Scene3D { async create() { await build(this); } }
  const game = new Game3D({ width: 240, height: 160, parent: stage, renderer, background: '#14141f' });
  try {
    await game.start(F);
    const frames = await game.renderFrames({ fps: 10, seconds: 0.5 });
    const bmp = await createImageBitmap(frames[frames.length - 1]);
    const c = document.createElement('canvas'); c.width = 240; c.height = 160;
    c.getContext('2d')!.drawImage(bmp, 0, 0, 240, 160);
    return { url: c.toDataURL('image/png'), used: game.rendererName };
  } catch (e) {
    return { url: '', used: game.rendererName, error: (e as Error).message };
  } finally {
    unseed();
    await game.destroy();
  }
}

/** A 2D picture: shapes and a tile map (no text: fonts differ between machines), with the game paused at a fixed moment. */
async function picture2D(): Promise<string> {
  seed(7);
  class P extends Scene {
    async create() {
      this.rect(80, 60, 100, 50, '#3ee6b0', 8);
      this.circle(200, 90, 30, '#ffc428');
      // No text here: text is drawn with the fonts installed on the machine, so it differs between computers
      // (2.5% of pixels between this machine and GitHub's) and cannot be compared with a stored picture.
      this.rect(120, 20, 140, 14, '#ffc428', 4);
      await this.tilemap({ map: ['#..##..#', '########'], size: 16, colors: { '#': '#556' }, y: 128 } as any);
    }
  }
  const game = new Game({ width: 240, height: 160, parent: stage, renderer: 'webgl', fit: false, background: '#14141f' });
  await game.start(P);
  game.paused = true;
  const app = (game as any).app;
  app.renderer.render(app.stage);
  const url = (game.canvas as HTMLCanvasElement).toDataURL('image/png');
  unseed();
  await game.destroy();
  return url;
}

/** Compare two pictures: the share of pixels whose colour differs by more than 32 (of 255) in any channel. */
async function compare(a: string, b: string): Promise<number> {
  const load = async (u: string) => { const img = new Image(); img.src = u; await img.decode(); const c = document.createElement('canvas'); c.width = 240; c.height = 160; const g = c.getContext('2d')!; g.drawImage(img, 0, 0, 240, 160); return g.getImageData(0, 0, 240, 160).data; };
  const [x, y] = await Promise.all([load(a), load(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i += 4) if (Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2])) > 32) diff++;
  return Math.round((diff / (x.length / 4)) * 10000) / 100;
}

async function picking(r: Record<string, unknown>, problems: string[]) {
  class Pk extends Scene3D { create() { this.sun(4, 8, 3); this.box(0, 1, 0, 1).tag('target'); this.camera.moveTo(0, 1, 6).lookAt(0, 1, 0); } }
  const game = new Game3D({ width: 160, height: 120, parent: stage, renderer: 'webgl' });
  await game.start(Pk);
  const p = (game.input as any).pointer;
  p.nx = 0; p.ny = 0;
  const hit = game.scene!.pick('target');
  p.nx = 0.95; p.ny = 0.95;
  const miss = game.scene!.pick('target');
  r['picking (works out of the graphics, same for both renderers)'] = hit && !miss ? 'hits the box in the middle, misses at the edge' : 'FAILED';
  if (!(hit && !miss)) problems.push('picking');
  await game.destroy();
}

(window as any).roarRenderers = {
  features: Object.keys(FEATURES),
  async reliability() {
    const r: Record<string, unknown> = {}, problems: string[] = [];
    await failureModes(r, problems);
    await realGpuChecks(r, problems);
    await contextLoss(r, problems);
    await picking(r, problems);
    await wait(300);
    return { r, problems, errors: [...errors] };
  },
  picture, picture2D, compare,
  gpuAvailable: async () => !!(navigator as any).gpu && !!(await (navigator as any).gpu.requestAdapter().catch(() => null)),
  errors: () => [...errors],
};
