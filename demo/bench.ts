/**
 * Performance benchmark (stabilisation programme, phase 8).
 *
 * What "holds 60 fps" means here: over a fixed measuring window, after warm-up frames,
 *   - the average frame rate is at least 59 fps (frames average 16.95 ms or less), and
 *   - at most 1% of frames took longer than 25 ms (that is, missed a refresh of a 60 Hz screen).
 * The old page used "frames under 18.5 ms on average", which is about 54 fps and lets stutter through.
 *
 * Every result also records: average, median and 1% low frame rate; 95th and 99th percentile frame times;
 * dropped frames; CPU time per frame (time spent inside the engine's frame); draw calls and triangles per frame
 * (counted by wrapping the graphics calls); live textures; memory where the browser reports it; the number of objects.
 * Random numbers are seeded, so each run builds the same scenes. Run with #run&repeats=3 to repeat everything.
 * Browsers cap frames at the screen's rate: a faster screen reports higher frame rates; the 60 fps test is absolute.
 */
import { Game, Scene, VERSION, type Actor } from 'roar-engine';
import { Game3D, Scene3D, type Actor3D } from 'roar-engine/3d';

const stage = document.getElementById('stage')!;
const table = document.getElementById('results')!;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const params = new URLSearchParams(location.hash.slice(1));
const REPEATS = Math.max(1, Math.min(5, Number(params.get('repeats') ?? 1)));
const ONLY = params.get('only');
const WARM_FRAMES = 30;
const WINDOW_MS = 1500;
const TARGET_MS = 1000 / 60;

// ---------- Counting what reaches the graphics card ----------
const count = { draws: 0, triangles: 0 };
const liveTextures = new Set<object>();
const triangles = (mode: number, n: number) => (mode === 4 ? n / 3 : mode === 5 || mode === 6 ? Math.max(0, n - 2) : 0);
for (const proto of [WebGL2RenderingContext.prototype, WebGLRenderingContext.prototype] as any[]) {
  const wrap = (name: string, tri: (a: any[]) => number) => {
    const f = proto[name];
    if (!f) return;
    proto[name] = function (...a: any[]) { count.draws++; count.triangles += tri(a); return f.apply(this, a); };
  };
  wrap('drawArrays', (a) => triangles(a[0], a[2]));
  wrap('drawElements', (a) => triangles(a[0], a[1]));
  wrap('drawArraysInstanced', (a) => triangles(a[0], a[2]) * a[3]);
  wrap('drawElementsInstanced', (a) => triangles(a[0], a[1]) * a[4]);
  const mk = proto.createTexture, rm = proto.deleteTexture;
  proto.createTexture = function () { const t = mk.call(this); if (t) liveTextures.add(t); return t; };
  proto.deleteTexture = function (t: object) { liveTextures.delete(t); return rm.call(this, t); };
}
const gpuPass = (globalThis as any).GPURenderPassEncoder?.prototype;
if (gpuPass) {
  const d = gpuPass.draw, di = gpuPass.drawIndexed;
  gpuPass.draw = function (v: number, inst = 1, ...r: any[]) { count.draws++; count.triangles += (v / 3) * inst; return d.call(this, v, inst, ...r); };
  gpuPass.drawIndexed = function (n: number, inst = 1, ...r: any[]) { count.draws++; count.triangles += (n / 3) * inst; return di.call(this, n, inst, ...r); };
  const dev = (globalThis as any).GPUDevice?.prototype;
  if (dev?.createTexture) {
    const ct = dev.createTexture;
    dev.createTexture = function (...a: any[]) { const t = ct.apply(this, a); liveTextures.add(t); const kill = t.destroy.bind(t); t.destroy = () => { liveTextures.delete(t); kill(); }; return t; };
  }
}

// ---------- Seeded random, so every run builds the same scene ----------
let seedState = 1;
const realRandom = Math.random;
function seed(n: number) { seedState = n; Math.random = () => ((seedState = (seedState * 16807) % 2147483647) / 2147483647); }

// ---------- Measuring a window of frames ----------
interface Stats {
  frames: number; avgFps: number; medianFps: number; low1Fps: number; p95Ms: number; p99Ms: number;
  droppedPct: number; cpuMs: number | null; drawsPerFrame: number; trianglesPerFrame: number; textures: number;
  heapMB: number | null; holds60: boolean;
}
type CpuProbe = { start(): void; stop(): void; take(): number | null };

/** CPU time spent inside each engine frame (game logic and drawing commands; the graphics card works later). */
function cpuProbe3D(g: Game3D): CpuProbe {
  let t0 = 0, sum = 0, n = 0;
  const a = () => { t0 = performance.now(); }, b = () => { if (t0) { sum += performance.now() - t0; n++; } };
  return { start() { sum = n = 0; g.onFrame.add(a); g.afterRender.add(b); }, stop() { g.onFrame.delete(a); g.afterRender.delete(b); }, take: () => (n ? sum / n : null) };
}
function cpuProbe2D(g: Game): CpuProbe {
  const ticker = (g as any).app.ticker;
  let t0 = 0, sum = 0, n = 0;
  const a = () => { t0 = performance.now(); }, b = () => { if (t0) { sum += performance.now() - t0; n++; } };
  return { start() { sum = n = 0; ticker.add(a, null, 50); ticker.add(b, null, -100); }, stop() { ticker.remove(a); ticker.remove(b); }, take: () => (n ? sum / n : null) };
}

const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))];
async function measure(cpu?: CpuProbe): Promise<Stats> {
  // Warm-up: let new objects settle (pictures sent to the graphics card, code compiled).
  await new Promise<void>((r) => { let k = 0; const f = () => (++k >= WARM_FRAMES ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
  cpu?.start();
  const gaps: number[] = [], draws: number[] = [], tris: number[] = [];
  await new Promise<void>((done) => {
    let last = 0, t0 = 0;
    const f = (t: number) => {
      if (last) { gaps.push(t - last); draws.push(count.draws); tris.push(count.triangles); }
      count.draws = count.triangles = 0;
      last = t; t0 ||= t;
      if (t - t0 < WINDOW_MS || gaps.length < 30) requestAnimationFrame(f); else done();
    };
    requestAnimationFrame(f);
  });
  cpu?.stop();
  const sorted = [...gaps].sort((a, b) => a - b);
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  const worst = sorted.slice(Math.floor(sorted.length * 0.99));
  const missed = gaps.filter((g) => g > 25).length;
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const mem = (performance as any).memory;
  const s: Stats = {
    frames: gaps.length,
    avgFps: 1000 / mean,
    medianFps: 1000 / pct(sorted, 0.5),
    low1Fps: 1000 / avg(worst),
    p95Ms: pct(sorted, 0.95),
    p99Ms: pct(sorted, 0.99),
    droppedPct: (missed / gaps.length) * 100,
    cpuMs: cpu?.take() ?? null,
    drawsPerFrame: Math.round(avg(draws)),
    trianglesPerFrame: Math.round(avg(tris)),
    textures: liveTextures.size,
    heapMB: mem ? Math.round(mem.usedJSHeapSize / 1048576) : null,
    holds60: false,
  };
  s.holds60 = mean <= 1000 / 59 && s.droppedPct <= 1;
  return s;
}

// ---------- Results ----------
type Result = { test: string; kind: 'ramp' | 'fixed' | 'time'; objects?: number; stats?: Stats; ms?: number; note?: string };
const runs: Result[][] = [];
let current: Result[] = [];
const fmt = (n: number | null | undefined, d = 1) => (n === null || n === undefined || !Number.isFinite(n) ? '–' : n.toLocaleString('en-GB', { maximumFractionDigits: d }));
function show(r: Result) {
  current.push(r);
  const tr = document.createElement('tr');
  const s = r.stats;
  tr.innerHTML = `<td>${r.test}</td><td>${r.objects !== undefined ? fmt(r.objects, 0) : '–'}</td>`
    + (s ? `<td>${s.holds60 ? 'yes' : 'no'}</td><td>${fmt(s.avgFps)}</td><td>${fmt(s.medianFps)}</td><td>${fmt(s.low1Fps)}</td><td>${fmt(s.p95Ms)}</td><td>${fmt(s.p99Ms)}</td><td>${fmt(s.droppedPct)}%</td><td>${fmt(s.cpuMs, 2)}</td><td>${fmt(s.drawsPerFrame, 0)}</td><td>${fmt(s.trianglesPerFrame, 0)}</td><td>${s.textures}</td><td>${fmt(s.heapMB, 0)}</td>`
      : `<td colspan="12">${r.ms !== undefined ? `${fmt(r.ms, 0)} ms` : ''} ${r.note ?? ''}</td>`);
  table.appendChild(tr);
}

/**
 * Add objects in steps (doubling while there is plenty of room) until the scene no longer holds 60 fps.
 * The result is the most objects that held 60 fps, and the first count that did not.
 */
async function ramp(test: string, add: (n: number) => Promise<void> | void, cpu: CpuProbe, step: number, max: number, remove?: (n: number) => void): Promise<void> {
  const empty = await measure(cpu);
  if (!empty.holds60) { show({ test, kind: 'ramp', objects: 0, stats: empty, note: 'not 60 fps even when empty' }); return; }
  let n = 0, good = 0, goodStats = empty, bad = 0;
  while (n < max) {
    await add(step); n += step;
    const s = await measure(cpu);
    if (!s.holds60) { bad = n; break; }
    good = n; goodStats = s;
    if (s.avgFps > 59.5 && s.p99Ms < 20 && step < max / 8) step *= 2;
  }
  // Narrow the gap: three halving steps between the last count that held and the first that did not.
  if (bad && remove) {
    for (let k = 0; k < 3 && bad - good > step / 8; k++) {
      const mid = Math.round((good + bad) / 2);
      if (mid < n) remove(n - mid); else await add(mid - n);
      n = mid;
      const s = await measure(cpu);
      if (s.holds60) { good = mid; goodStats = s; } else bad = mid;
    }
  }
  // The true limit lies between the last count that held and the first that did not: both are reported.
  show({ test, kind: 'ramp', objects: good, stats: goodStats, note: bad ? `held 60 fps; ${fmt(bad, 0)} did not` : 'reached the test limit' });
}

// ---------- 2D ----------
async function bench2D(physics: boolean) {
  const test = physics ? '2D physics: falling boxes' : '2D: moving sprites';
  let scene!: Scene;
  const movers: { a: Actor; vx: number; vy: number }[] = [];
  class S extends Scene {
    async create() {
      scene = this;
      if (physics) { await this.physics({ gravity: 900 }); await this.rect(320, 350, 640, 20, '#555').physics({ type: 'static' }); }
    }
    update(dt: number) {
      if (physics) return;
      for (const m of movers) {
        m.a.x += m.vx * dt; m.a.y += m.vy * dt;
        if (m.a.x < 0 || m.a.x > 640) m.vx = -m.vx;
        if (m.a.y < 0 || m.a.y > 360) m.vy = -m.vy;
      }
    }
  }
  const g = new Game({ width: 640, height: 360, parent: stage, background: '#000000', fit: false });
  const t0 = performance.now();
  await g.start(S);
  await new Promise((r) => requestAnimationFrame(r));
  if (!physics) show({ test: '2D: time to first picture', kind: 'time', ms: performance.now() - t0, note: `(${g.rendererName})` });
  await ramp(test, async (n) => {
    for (let i = 0; i < n; i++) {
      const a = scene.rect(Math.random() * 600 + 20, physics ? Math.random() * 200 : Math.random() * 360, 8, 8, `hsl(${Math.random() * 360} 80% 60%)`).tag('bench');
      if (physics) await a.physics({ bounce: 0.2 });
      else movers.push({ a, vx: Math.random() * 200 - 100, vy: Math.random() * 200 - 100 });
    }
  }, cpuProbe2D(g), physics ? 25 : 100, physics ? 6000 : 100000, (n) => {
    if (physics) { for (const a of scene.withTag('bench').slice(-n)) a.destroy(); return; }
    for (const m of movers.splice(-n)) m.a.destroy();
  });
  await g.destroy();
}

// ---------- 3D ----------
async function game3D(renderer: 'webgl' | 'webgpu', build: (s: Scene3D) => Promise<void> | void, shadows = true): Promise<{ g: Game3D; scene: Scene3D; ms: number } | null> {
  let scene!: Scene3D;
  class S extends Scene3D { async create() { scene = this; this.sky('#101020'); this.camera.moveTo(0, 18, 30).lookAt(0, 0, 0); this.sun(10, 20, 10, { shadows }); await build(this); } }
  const g = new Game3D({ width: 640, height: 360, parent: stage, renderer });
  const t0 = performance.now();
  await g.start(S);
  if (g.rendererName !== renderer) { await g.destroy(); return null; }
  await new Promise<void>((res) => { const once = () => { g.afterRender.delete(once); res(); }; g.afterRender.add(once); });
  return { g, scene, ms: performance.now() - t0 };
}

async function boxes3D(renderer: 'webgl' | 'webgpu', physics: boolean) {
  const name = renderer === 'webgl' ? 'WebGL 2' : 'WebGPU';
  const test = `3D ${name}${physics ? ' physics: falling boxes' : ': moving, turning boxes (each its own object)'}`;
  const movers: { a: Actor3D; s: number }[] = [];
  const all: Actor3D[] = [];
  const r = await game3D(renderer, async (s) => {
    const ground = s.ground(60);
    if (physics) { await s.physics(); await ground.physics({ type: 'static' }); }
    else (s as any).update = (dt: number) => { for (const m of movers) { m.a.ry += 90 * dt; m.a.y = 1 + Math.sin(performance.now() / 500 + m.s); } };
  });
  if (!r) { show({ test, kind: 'ramp', note: `${name} not available here` }); return; }
  if (!physics) show({ test: `3D ${name}: time to first picture`, kind: 'time', ms: r.ms });
  await ramp(test, async (n) => {
    for (let i = 0; i < n; i++) {
      const a = r.scene.box(Math.random() * 50 - 25, physics ? 5 + Math.random() * 20 : 1, Math.random() * 50 - 25, 0.6, { color: `hsl(${Math.random() * 360} 70% 55%)` });
      all.push(a);
      if (physics) await a.physics(); else movers.push({ a, s: Math.random() * 6 });
    }
  }, cpuProbe3D(r.g), physics ? 10 : 25, physics ? 4000 : 40000, (n) => {
    for (const a of all.splice(-n)) a.destroy();
    movers.length = Math.min(movers.length, all.length);
  });
  await r.g.destroy();
}

async function instancing() {
  const r = await game3D('webgl', (s) => { s.ground(60); });
  if (!r) return;
  await ramp('3D instancing: boxes drawn together (scene.many)', (n) => {
    r.scene.many('box', n, () => ({ x: Math.random() * 50 - 25, y: 0.5, z: Math.random() * 50 - 25, scale: 0.5, ry: Math.random() * 6 }));
  }, cpuProbe3D(r.g), 1000, 400000);
  await r.g.destroy();
}

async function particles() {
  const r = await game3D('webgl', (s) => { s.ground(60); });
  if (!r) return;
  await ramp('3D particles', (n) => {
    r.scene.particles({ count: n, color: '#ffffff', size: 0.08, area: { x: 40, y: 10, z: 40 }, centre: { x: 0, y: 5, z: 0 }, speed: { x: 0, y: -1, z: 0 } });
  }, cpuProbe3D(r.g), 2000, 400000);
  await r.g.destroy();
}

/** A fixed scene measured once: for features whose cost is not about the number of objects. */
async function fixed(test: string, objects: number, build: (s: Scene3D) => Promise<void> | void, renderer: 'webgl' | 'webgpu' = 'webgl', shadows = true) {
  const r = await game3D(renderer, build, shadows);
  if (!r) { show({ test, kind: 'fixed', note: 'not available here' }); return; }
  show({ test, kind: 'fixed', objects, stats: await measure(cpuProbe3D(r.g)) });
  await r.g.destroy();
}
const field = (s: Scene3D, n: number) => { s.ground(60); for (let i = 0; i < n; i++) s.box(Math.random() * 50 - 25, 0.5, Math.random() * 50 - 25, 0.8, { color: `hsl(${Math.random() * 360} 60% 55%)` }); };
const bigTexture = (() => {
  let url = '';
  return async () => {
    if (url) return url;
    const c = new OffscreenCanvas(4096, 4096);
    const g = c.getContext('2d')!;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { g.fillStyle = `hsl(${(x * 7 + y * 13) % 360} 60% 50%)`; g.fillRect(x * 64, y * 64, 64, 64); }
    url = URL.createObjectURL(await c.convertToBlob({ type: 'image/png' }));
    return url;
  };
})();

async function features() {
  await fixed('3D: 300 boxes, shadows off', 300, (s) => field(s, 300), 'webgl', false);
  await fixed('3D: 300 boxes, shadows on', 300, (s) => field(s, 300));
  await fixed('3D: 300 boxes and 8 coloured lights', 300, (s) => { field(s, 300); for (let i = 0; i < 8; i++) s.bulb(Math.cos(i) * 15, 3, Math.sin(i) * 15, { color: `hsl(${i * 45} 90% 60%)`, strength: 3 }); });
  await fixed('3D: 300 boxes with screen effects (bloom, outline, film)', 300, async (s) => { field(s, 300); s.bloom(); await s.effect('outline' as any); await s.effect('film' as any); });
  await fixed('3D: 4 boxes with a 4096 × 4096 picture', 4, async (s) => { s.ground(60); const t = await bigTexture(); for (let i = 0; i < 4; i++) s.box(i * 3 - 4.5, 1.5, 0, 2.5, { texture: t }); });
  await fixed('3D: 20 animated characters (skeletal animation)', 20, async (s) => {
    s.ground(60);
    for (let i = 0; i < 20; i++) { const h = await s.model('./models/rig/t-pose-hero-rigged.glb', (i % 5) * 3 - 6, 0, Math.floor(i / 5) * 3 - 4.5); if (h.animations[0]) h.play(h.animations[0]); }
  });
  await fixed('3D: large scene, 5,000 still objects', 5000, (s) => field(s, 5000));
  const gpu = await game3D('webgpu', () => undefined);
  if (gpu) { await gpu.g.destroy(); await fixed('3D WebGPU: 300 boxes, shadows on', 300, (s) => field(s, 300), 'webgpu'); }
}

async function loading() {
  // Scene loading: from go() to the first drawn frame, for a scene with 2,000 objects (median of 5).
  const g = new Game3D({ width: 640, height: 360, parent: stage, renderer: 'webgl' });
  await g.start(class extends Scene3D { create() { this.ground(10); } });
  const times: number[] = [];
  for (let i = 0; i < 5; i++) {
    seed(7 + i);
    const t0 = performance.now();
    await g.go(class extends Scene3D { create() { field(this, 2000); } });
    await new Promise<void>((res) => { const once = () => { g.afterRender.delete(once); res(); }; g.afterRender.add(once); });
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  show({ test: '3D: scene loading, 2,000 objects (go() to first picture, median of 5)', kind: 'time', ms: times[2] });
  // Asset loading: each model loaded 5 times, median.
  for (const [label, url] of [['Blender scene .glb (31 KB)', './models/blender-scene.glb'], ['Draco .glb (9 KB)', './models/shapes-draco.glb'], ['meshopt .glb (21 KB)', './models/shapes-meshopt.glb'], ['rigged character .glb (319 KB)', './models/rig/t-pose-hero-rigged.glb']] as const) {
    const t: number[] = [];
    for (let i = 0; i < 5; i++) { const t0 = performance.now(); const m = await g.scene!.model(url, 0, 0, 0); t.push(performance.now() - t0); m.destroy(); }
    t.sort((a, b) => a - b);
    show({ test: `Asset loading: ${label} (median of 5)`, kind: 'time', ms: t[2] });
  }
  await g.destroy();
}

// ---------- The device ----------
function device(): Record<string, unknown> {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl2');
  const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
  const gpuName = dbg ? String(gl!.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : gl ? String(gl.getParameter(gl.RENDERER)) : 'no WebGL 2';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  const software = /swiftshader|llvmpipe|softpipe|basic render|software|lavapipe/i.test(gpuName);
  return {
    roar: VERSION, date: new Date().toISOString(), browser: navigator.userAgent,
    screen: `${screen.width} × ${screen.height}`, devicePixelRatio: devicePixelRatio, canvas: '640 × 360 CSS pixels',
    graphics: gpuName, software, cpuThreads: navigator.hardwareConcurrency, memoryGB: (navigator as any).deviceMemory ?? 'not reported',
    gpuTiming: 'not measured (timer queries are rarely available; CPU time per frame is measured instead)',
    method: `warm-up ${WARM_FRAMES} frames, measuring window ${WINDOW_MS} ms, seeded random, holds 60 fps = average ≥ 59 fps and ≤ 1% of frames over 25 ms`,
    repeats: REPEATS,
  };
}

const TESTS: [string, () => Promise<void>][] = [
  ['2d', () => bench2D(false)], ['2dphysics', () => bench2D(true)],
  ['3dwebgl', () => boxes3D('webgl', false)], ['3dwebgpu', () => boxes3D('webgpu', false)], ['3dphysics', () => boxes3D('webgl', true)],
  ['instancing', instancing], ['particles', particles], ['features', features], ['loading', loading],
];

async function runAll(): Promise<void> {
  const go = document.getElementById('go') as HTMLButtonElement;
  go.disabled = true;
  const info = device();
  for (let rep = 0; rep < REPEATS; rep++) {
    go.textContent = `Running… (run ${rep + 1} of ${REPEATS})`;
    current = [];
    seed(42);
    for (const [key, f] of TESTS) {
      if (ONLY && !ONLY.split(',').includes(key)) continue;
      try { await f(); } catch (e) { show({ test: key, kind: 'fixed', note: `failed: ${(e as Error).message}` }); }
      stage.innerHTML = '';
      await wait(200);
    }
    runs.push(current);
  }
  Math.random = realRandom;
  go.textContent = 'Done';
  (window as any).roarBench = { device: info, runs };
  const copy = document.getElementById('copy') as HTMLButtonElement;
  copy.disabled = false;
  copy.onclick = () => void navigator.clipboard.writeText(JSON.stringify({ device: info, runs }, null, 2)).then(() => { copy.textContent = 'Copied ✓'; });
}

// For profiling with the browser's tools: build the same scenes by hand.
(window as any).roarBenchApi = { Game3D, Scene3D, field, seed };
document.getElementById('go')!.onclick = () => void runAll();
if (params.has('run')) void runAll();
