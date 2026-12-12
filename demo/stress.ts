// Lifecycle stress test (stabilisation programme, phase 4). Run by scripts/stress.mjs in a real browser.
// Every number here is counted, not estimated: graphics card objects are counted as they are made and freed.
import { Game, Scene } from 'roar-engine';
import { Game3D, Scene3D } from 'roar-engine/3d';

// ---- Count WebGL objects that are still alive ----
// Each object is remembered from the moment it is made until it is deleted, or until its whole context is lost
// (destroying a game drops its context, which frees everything in it at once). Contexts still alive are counted too.
const KINDS = ['Buffer', 'Texture', 'VertexArray', 'Framebuffer', 'Renderbuffer', 'Program', 'Shader'];
const objects = new Map<object, { kind: string; ctx: object }>();
const contexts = new Set<object>();
const lost = new WeakSet<object>();
for (const proto of [WebGL2RenderingContext.prototype, WebGLRenderingContext.prototype] as any[]) {
  for (const k of KINDS) {
    const make = proto[`create${k}`], free = proto[`delete${k}`];
    if (!make || !free) continue;
    proto[`create${k}`] = function (...a: unknown[]) { const o = make.apply(this, a); if (o) { objects.set(o, { kind: k, ctx: this }); contexts.add(this); } return o; };
    proto[`delete${k}`] = function (o: object) { if (o) objects.delete(o); return free.call(this, o); };
  }
  const getExt = proto.getExtension;
  proto.getExtension = function (name: string) {
    const ext = getExt.call(this, name);
    if (ext && name === 'WEBGL_lose_context' && !ext.__counted) {
      const ctx = this, lose = ext.loseContext.bind(ext);
      ext.loseContext = () => { lost.add(ctx); lose(); };
      ext.__counted = true;
    }
    return ext;
  };
}
const isLost = (ctx: any) => lost.has(ctx) || (typeof ctx.isContextLost === 'function' && ctx.isContextLost());
const gl = () => {
  const out: Record<string, number> = { contexts: 0 };
  for (const c of contexts) if (!isLost(c)) out.contexts++; else contexts.delete(c);
  for (const [o, v] of objects) { if (isLost(v.ctx)) { objects.delete(o); continue; } out[v.kind] = (out[v.kind] ?? 0) + 1; }
  return out;
};
const total = (s: Record<string, number>) => KINDS.reduce((n, k) => n + (s[k] ?? 0), 0);
const heap = () => {
  (window as unknown as { gc?: () => void }).gc?.();
  const m = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
  return m ? Math.round((m.usedJSHeapSize / 1048576) * 10) / 10 : null;
};
const canGc = () => typeof (window as unknown as { gc?: unknown }).gc === 'function';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const frames = (n = 2) => new Promise<void>((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const stage = document.getElementById('stage')!;
/** The 2D game's drawing app (marked internal in the public types). */
const app = (g: Game) => (g as unknown as { app: { stage: { children: unknown[] } } }).app;
const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAEklEQVR4nGOwe7bhPzJmIF0AAPCHLTGYHN7PAAAAAElFTkSuQmCC';

const BEEP = 'data:audio/wav;base64,UklGRl4RAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YToRAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
type Report = Record<string, unknown>;
const problems: string[] = [];
const expect = (ok: boolean, what: string) => { if (!ok) problems.push(what); };

// ---- 2D ----
let made2 = 0;
class Busy2D extends Scene {
  physicsOn = false;
  async create() {
    made2++;
    const skip = ((window as unknown as { __skip?: Record<string, boolean> }).__skip) ?? {};
    if (skip.all) return;
    if (!skip.circles) for (let i = 0; i < 150; i++) this.circle((i * 37) % 320, (i * 53) % 240, 4, i % 2 ? 0x3ee6b0 : 0xffc428);
    if (!skip.text) this.text(10, 10, `scene ${made2}`);
    if (!skip.sprite) { const s = await this.sprite(160, 120, DOT); this.tween(s, { x: 200 }, 1); this.every(0.1, () => { s.rotation += 0.1; }); }
    if (!skip.sound) { const snd = await this.sound(BEEP, { loop: true }); snd.play(); }
    if (!skip.tilemap) await this.tilemap({ map: ['#....#', '######'], size: 16, colors: { '#': '#556' }, solid: '#' });
    if (this.physicsOn && !skip.physics) { const w = await this.physics({ gravity: 600 }); void w; this.rect(100, 20, 16, 16).physics(); }
  }
}
class Busy2DPhysics extends Busy2D { physicsOn = true; }

async function twoD(r: Report) {
  const game = new Game({ width: 320, height: 240, parent: stage, renderer: 'webgl', fit: false });
  await game.start(Busy2D);
  await frames();
  const glStart = gl(), heapStart = heap();
  const scenes: WeakRef<Scene>[] = [];
  const t0 = performance.now();
  const samples2: Record<number, number | null> = {};
  const glSamples2: Record<number, number> = {};
  for (let i = 1; i <= 100; i++) {
    await game.go(i % 2 ? Busy2DPhysics : Busy2D);
    scenes.push(new WeakRef(game.scene!));
    await frames(1);
    if (i === 10 || i === 50 || i === 100) { await wait(100); samples2[i] = heap(); glSamples2[i] = total(gl()); }
  }
  r['2D: 100 scene changes (ms)'] = Math.round(performance.now() - t0);
  r['2D: heap MB after change 10 / 50 / 100'] = samples2;
  r['2D: live WebGL objects after change 10 / 50 / 100'] = glSamples2;
  expect(!(samples2[100]! - samples2[10]! > 20 && samples2[100]! > samples2[50]! && samples2[50]! > samples2[10]!), `2D: memory kept growing after the first 10 changes (${JSON.stringify(samples2)})`);
  expect(glSamples2[100] - glSamples2[10] <= 10, `2D: WebGL objects kept growing (${JSON.stringify(glSamples2)})`);
  expect(scenes.slice(0, -1).every((s) => s.deref()?.ended ?? true), '2D: every old scene ended');
  heap(); await wait(200); heap();
  r['2D: old scenes freed by the garbage collector'] = canGc() ? `${scenes.slice(0, -1).filter((s) => !s.deref()).length} of ${scenes.length - 1}` : 'not measurable here (this browser cannot be asked to collect garbage)';
  expect(app(game).stage.children.length === 1, `2D: one scene on the stage (found ${app(game).stage.children.length})`);
  await wait(300); await frames(3);
  const glEnd = gl();
  r['2D: WebGL objects before → after 100 changes'] = `${total(glStart)} → ${total(glEnd)} (${JSON.stringify(glEnd)})`;
  r['2D: heap MB before → after'] = `${heapStart} → ${heap()}`;
  expect(total(glEnd) - total(glStart) <= 20, `2D: WebGL objects grew by ${total(glEnd) - total(glStart)}`);

  // Concurrent changes: the newest wins, the others are ended, never shown.
  const a = game.go(Busy2DPhysics), b = game.go(Busy2D), c = game.go(Busy2DPhysics);
  await Promise.allSettled([a, b, c]);
  expect(game.scene instanceof Busy2DPhysics && !game.scene.ended, '2D: the newest of three quick changes wins');
  expect(app(game).stage.children.length === 1, '2D: only the newest scene is on the stage after quick changes');

  // A scene still loading physics when it is left: its late work must stop, not add to a closed scene.
  // The game's go() for the left scene ends quietly (it was replaced); what matters is that its work stopped.
  let stoppedWith = 'still running';
  class Slow extends Scene { reached = false; async create() { try { await wait(50); this.circle(1, 1, 1); await this.physics(); this.reached = true; } catch (e) { stoppedWith = (e as Error).name; throw e; } } }
  const slowScene = new Slow();
  const slow = game.go(slowScene);
  await wait(10);
  await game.go(Busy2D);
  await slow.catch(() => undefined);
  await wait(300);
  r['2D: abandoned slow scene stopped with'] = stoppedWith;
  expect(slowScene.ended && !slowScene.reached && stoppedWith === 'AbortError', '2D: a scene left while loading stops its own work');
  expect(game.scene instanceof Busy2D, '2D: the slow scene never replaced the newer one');
  await game.destroy();
  await game.destroy();   // twice is fine
  expect(!stage.querySelector('canvas'), '2D: canvas removed after destroy');

  // Destroy during start-up, and many games one after another (three at a time).
  const early = new Game({ width: 64, height: 64, parent: stage, renderer: 'webgl', fit: false });
  await early.destroy();
  await early.start(Busy2D).catch(() => undefined);
  expect(!stage.querySelector('canvas'), '2D: a game destroyed while starting leaves nothing behind');
  const glGames = gl();
  for (let i = 0; i < 10; i++) {
    const g = [0, 1, 2].map(() => new Game({ width: 64, height: 64, parent: stage, renderer: 'webgl', fit: false }));
    await Promise.all(g.map((x) => x.start(Busy2D)));
    await frames(1);
    await Promise.all(g.map((x) => x.destroy()));
  }
  await wait(200);
  const after30 = gl();
  r['2D: 30 games made and destroyed: live WebGL objects / contexts, before → after'] = `${total(glGames)} / ${glGames.contexts} → ${total(after30)} / ${after30.contexts}`;
  expect(after30.contexts <= glGames.contexts, `2D: ${after30.contexts - glGames.contexts} WebGL contexts left after 30 games`);
  expect(!stage.querySelector('canvas'), '2D: no canvas left after 30 games');
}

// ---- 3D ----
let made3 = 0;
class Busy3D extends Scene3D {
  withModel = false; withPhysics = false; withSound = true;
  async create() {
    made3++;
    this.sky('#88aaff');
    this.sun(5, 10, 5);
    this.ground(20);
    for (let i = 0; i < 60; i++) this.box((i % 10) - 5, 0.5 + Math.floor(i / 10), 0, 0.5, { color: i % 2 ? '#3ee6b0' : '#ffc428' });
    this.sphere(0, 4, 0, 0.5);
    this.camera.moveTo(0, 4, 10).lookAt(0, 1, 0);
    if (this.withModel) await this.model('./models/tree.glb', 3, 0, 0);
    if (this.withPhysics) { await this.physics(); this.box(0, 6, 0, 0.5).physics(); }
    if (this.withSound) { const snd = await this.sound(BEEP, { loop: true }); snd.play(); }
  }
}
class Busy3DModel extends Busy3D { withModel = true; }
class Busy3DPhysics extends Busy3D { withPhysics = true; }

async function threeD(r: Report) {
  const game = new Game3D({ width: 320, height: 240, parent: stage, renderer: 'webgl' });
  await game.start(Busy3D);
  await frames(3);
  const glStart = gl(), heapStart = heap();
  const kinds = [Busy3D, Busy3DModel, Busy3DPhysics];
  const scenes: WeakRef<Scene3D>[] = [];
  const t0 = performance.now();
  const samples3: Record<number, number | null> = {};
  const glSamples3: Record<number, number> = {};
  for (let i = 1; i <= 100; i++) {
    await game.go(kinds[i % 3]);
    scenes.push(new WeakRef(game.scene!));
    await frames(1);
    if (i === 10 || i === 50 || i === 100) { await wait(100); samples3[i] = heap(); glSamples3[i] = total(gl()); }
  }
  r['3D: 100 scene changes (ms)'] = Math.round(performance.now() - t0);
  r['3D: heap MB after change 10 / 50 / 100'] = samples3;
  r['3D: live WebGL objects after change 10 / 50 / 100'] = glSamples3;
  expect(!(samples3[100]! - samples3[10]! > 20 && samples3[100]! > samples3[50]! && samples3[50]! > samples3[10]!), `3D: memory kept growing after the first 10 changes (${JSON.stringify(samples3)})`);
  expect(glSamples3[100] - glSamples3[10] <= 10, `3D: WebGL objects kept growing (${JSON.stringify(glSamples3)})`);
  expect(scenes.slice(0, -1).every((s) => s.deref()?.ended ?? true), '3D: every old scene ended');
  heap(); await wait(200); heap();
  r['3D: old scenes freed by the garbage collector'] = canGc() ? `${scenes.slice(0, -1).filter((s) => !s.deref()).length} of ${scenes.length - 1}` : 'not measurable here (this browser cannot be asked to collect garbage)';
  await game.go(Busy3D);
  await frames(3); await wait(300);
  const glEnd = gl();
  r['3D: WebGL objects before → after 100 changes'] = `${total(glStart)} → ${total(glEnd)} (${JSON.stringify(glEnd)})`;
  r['3D: heap MB before → after'] = `${heapStart} → ${heap()}`;
  expect(total(glEnd) - total(glStart) <= 30, `3D: WebGL objects grew by ${total(glEnd) - total(glStart)}`);

  // Quick changes and a scene left while its model and physics are loading.
  await Promise.allSettled([game.go(Busy3DModel), game.go(Busy3DPhysics), game.go(Busy3D)]);
  expect(game.scene instanceof Busy3D && !(game.scene instanceof Busy3DModel) && !game.scene.ended, '3D: the newest of three quick changes wins');
  const loading = game.go(Busy3DModel);
  await wait(5);
  await game.go(Busy3D);
  await loading.catch(() => undefined);
  expect(game.scene instanceof Busy3D && !(game.scene instanceof Busy3DModel), '3D: a scene left while loading never comes back');

  // Destroy while a model and physics are loading.
  const mid = game.go(Busy3DPhysics);
  await wait(5);
  await game.destroy();
  await mid.catch(() => undefined);
  await game.destroy();
  expect(!stage.querySelector('canvas'), '3D: canvas removed after destroy during loading');

  // Many renderers made and destroyed.
  const before = gl();
  for (let i = 0; i < 20; i++) {
    const g = new Game3D({ width: 64, height: 64, parent: stage, renderer: 'webgl' });
    await g.start(Busy3D);
    await frames(1);
    await g.destroy();
  }
  await wait(200);
  const after20 = gl();
  r['3D: 20 games made and destroyed: live WebGL objects / contexts, before → after'] = `${total(before)} / ${before.contexts} → ${total(after20)} / ${after20.contexts}`;
  expect(after20.contexts <= before.contexts, `3D: ${after20.contexts - before.contexts} WebGL contexts left after 20 games`);
  expect(total(after20) <= total(before), `3D: ${total(after20) - total(before)} WebGL objects left after 20 games`);
  expect(!stage.querySelector('canvas'), '3D: no canvas left after 20 games');

  // WebGPU asked for: destroy while it is still starting, and after it started (WebGPU drawn by the processor
  // where the browser offers it; otherwise Roar keeps WebGL 2). Either way nothing may be left behind.
  const early = new Game3D({ width: 64, height: 64, parent: stage, renderer: 'webgpu' });
  await early.destroy();
  await early.start(Busy3D).catch(() => undefined);
  expect(!stage.querySelector('canvas'), '3D: destroyed during WebGPU start-up leaves nothing behind');
  const wg = new Game3D({ width: 64, height: 64, parent: stage, renderer: 'webgpu' });
  await wg.start(Busy3D);
  await frames(3);
  r['3D: WebGPU asked for, in use'] = wg.rendererName;
  await wg.destroy();
  expect(!stage.querySelector('canvas'), '3D: a WebGPU game leaves nothing behind');

  // Auto renderer (WebGPU where the browser has a real graphics card): start and destroy cleanly.
  const auto = new Game3D({ width: 64, height: 64, parent: stage });
  await auto.start(Busy3D);
  r['3D: auto renderer chose'] = auto.rendererName;
  await auto.destroy();
  expect(!stage.querySelector('canvas'), '3D: auto renderer leaves nothing behind');
}

async function runStress(): Promise<Report> {
  const r: Report = { browser: navigator.userAgent, 'precise memory': heap() !== null };
  const errors: string[] = [];
  addEventListener('error', (e) => errors.push(String(e.message)));
  addEventListener('unhandledrejection', (e) => { const m = String((e.reason as Error)?.message ?? e.reason); errors.push(`unhandled: ${m}`); });
  await twoD(r);
  await threeD(r);
  await wait(500);
  r['unexpected errors'] = errors;
  r.problems = problems;
  r.passed = problems.length === 0 && errors.length === 0;
  return r;
}

(window as unknown as { runStress: typeof runStress }).runStress = runStress;
document.getElementById('go')!.addEventListener('click', async () => {
  const out = document.getElementById('out')!;
  out.textContent = 'Running…';
  out.textContent = JSON.stringify(await runStress(), null, 2);
});
