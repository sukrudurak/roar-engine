/**
 * Performance benchmark: for each test, objects are added in steps and the time between frames is measured.
 * The result is the most objects that still ran at 60 frames a second (frames under 18.5 ms on average).
 * Browsers cap frames at the screen's rate, so "60 fps" means "smooth"; faster screens report higher.
 */
import { Game, Scene, VERSION, type Actor } from 'roar-engine';
import { Game3D, Scene3D, type Actor3D } from 'roar-engine/3d';

const stage = document.getElementById('stage')!;
const table = document.getElementById('results')!;
const results: Record<string, unknown> = { roar: VERSION, date: new Date().toISOString().slice(0, 10), browser: navigator.userAgent };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const BUDGET = 18.5;

function row(name: string, value: string): void {
  results[name] = value;
  const tr = document.createElement('tr');
  tr.innerHTML = `<td>${name}</td><td>${value}</td>`;
  table.appendChild(tr);
}

/** Average time between frames over the next n frames. */
function frameTime(n = 40): Promise<number> {
  return new Promise((res) => {
    let last = 0, sum = 0, k = 0;
    const f = (t: number) => {
      if (last) { sum += t - last; k++; }
      last = t;
      if (k < n) requestAnimationFrame(f); else res(sum / k);
    };
    requestAnimationFrame(f);
  });
}

/** Add objects step by step until frames get slow; the answer is the last count that stayed smooth. */
async function ramp(add: (n: number) => Promise<void> | void, step: number, max: number): Promise<{ count: number; ms: number }> {
  // Small steps first, bigger while frames stay fast.
  let count = 0, good = 0, goodMs = 0;
  const empty = await frameTime(30);
  if (empty > BUDGET) return { count: 0, ms: empty };
  while (count < max) {
    await add(step);
    count += step;
    await wait(150);
    const ms = await frameTime();
    if (ms > BUDGET) break;
    good = count; goodMs = ms;
    if (ms < 17.2 && step < max / 8) step *= 2; // bigger steps while frames stay at the screen's rate
  }
  return { count: good, ms: goodMs };
}

const result = (r: { count: number; ms: number }) => r.count
  ? `${r.count.toLocaleString('en-GB')} at 60 fps (${r.ms.toFixed(1)} ms a frame)`
  : `below 60 fps even with nothing moving (${(1000 / r.ms).toFixed(0)} fps): slow or software graphics`;

async function bench2D(physics: boolean): Promise<void> {
  const name = physics ? '2D physics: falling boxes' : '2D: moving sprites';
  let scene!: Scene;
  const movers: { a: Actor; vx: number; vy: number }[] = [];
  class S extends Scene {
    async create() {
      scene = this;
      if (physics) {
        await this.physics({ gravity: 900 });
        const floor = this.rect(320, 350, 640, 20, '#555');
        await floor.physics({ type: 'static' });
      }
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
  const g = new Game({ width: 640, height: 360, parent: stage, background: '#000000' });
  const t0 = performance.now();
  await g.start(S);
  await new Promise((r) => requestAnimationFrame(r));
  row('2D: time to first picture', `${Math.round(performance.now() - t0)} ms (${g.rendererName})`);
  const r = await ramp(async (n) => {
    for (let i = 0; i < n; i++) {
      const a = scene.rect(Math.random() * 600 + 20, physics ? Math.random() * 200 : Math.random() * 360, 8, 8, `hsl(${Math.random() * 360} 80% 60%)`);
      if (physics) await a.physics({ bounce: 0.2 });
      else movers.push({ a, vx: Math.random() * 200 - 100, vy: Math.random() * 200 - 100 });
    }
  }, physics ? 25 : 100, physics ? 6000 : 100000);
  row(name, result(r));
  await g.destroy();
}

async function bench3D(renderer: 'webgl' | 'webgpu', physics: boolean): Promise<void> {
  const label = `3D ${renderer === 'webgl' ? 'WebGL 2' : 'WebGPU'}${physics ? ' physics: falling boxes' : ': moving boxes'}`;
  let scene!: Scene3D;
  const movers: { a: Actor3D; s: number }[] = [];
  class S extends Scene3D {
    async create() {
      scene = this;
      this.sky('#101020');
      this.camera.moveTo(0, 18, 30).lookAt(0, 0, 0);
      this.sun(10, 20, 10);
      const ground = this.ground(60);
      if (physics) { await this.physics(); await ground.physics({ type: 'static' }); }
    }
    update(dt: number) {
      if (physics) return;
      for (const m of movers) { m.a.ry += 90 * dt; m.a.y = 1 + Math.sin(performance.now() / 500 + m.s); }
    }
  }
  let g: Game3D;
  try { g = new Game3D({ width: 640, height: 360, parent: stage, renderer }); } catch (e) { row(label, `cannot run: ${(e as Error).message}`); return; }
  const t0 = performance.now();
  await g.start(S);
  if (renderer === 'webgpu' && g.rendererName !== 'webgpu') { row(label, 'WebGPU not available here'); await g.destroy(); return; }
  await new Promise<void>((res) => { const once = () => { g.afterRender.delete(once); res(); }; g.afterRender.add(once); });
  if (!physics) row(`3D ${renderer === 'webgl' ? 'WebGL 2' : 'WebGPU'}: time to first picture`, `${Math.round(performance.now() - t0)} ms`);
  const r = await ramp(async (n) => {
    for (let i = 0; i < n; i++) {
      const a = scene.box(Math.random() * 50 - 25, physics ? 5 + Math.random() * 20 : 1, Math.random() * 50 - 25, 0.6, { color: `hsl(${Math.random() * 360} 70% 55%)` });
      if (physics) await a.physics();
      else movers.push({ a, s: Math.random() * 6 });
    }
  }, physics ? 10 : 25, physics ? 4000 : 40000);
  row(label, result(r));
  await g.destroy();
}

async function runAll(): Promise<void> {
  const go = document.getElementById('go') as HTMLButtonElement;
  go.disabled = true;
  go.textContent = 'Running…';
  for (const [n, f] of [
    ['2D', () => bench2D(false)], ['2D physics', () => bench2D(true)],
    ['3D WebGL', () => bench3D('webgl', false)], ['3D WebGPU', () => bench3D('webgpu', false)], ['3D physics', () => bench3D('webgl', true)],
  ] as const) {
    try { await f(); } catch (e) { row(n, `failed: ${(e as Error).message}`); }
    stage.innerHTML = '';
  }
  go.textContent = 'Done';
  (window as any).roarBench = results;
  const copy = document.getElementById('copy') as HTMLButtonElement;
  copy.disabled = false;
  copy.onclick = () => void navigator.clipboard.writeText(Object.entries(results).map(([k, v]) => `${k}: ${v}`).join('\n')).then(() => { copy.textContent = 'Copied ✓'; });
}

document.getElementById('go')!.onclick = () => void runAll();
if (location.hash === '#run') void runAll();
