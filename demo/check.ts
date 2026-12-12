/**
 * Device check: what graphics this device has, and whether Roar draws correctly with each of them
 * (2D, 3D with WebGL 2 and 3D with WebGPU). Each scene draws a known colour and the page reads it back.
 */
import { Game, Scene, VERSION } from 'roar-engine';
import { Game3D, Scene3D } from 'roar-engine/3d';

type Row = [string, string, 'ok' | 'no' | 'maybe' | ''];
const rows: Row[] = [];
const results: Record<string, unknown> = { roar: VERSION, date: new Date().toISOString().slice(0, 10) };
const stage = document.getElementById('stage')!;
let softGpu = false;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function box(label: string): HTMLDivElement {
  const d = document.createElement('div');
  d.innerHTML = `<span>${label}</span>`;
  stage.appendChild(d);
  return d;
}

/** Read the colour in the middle of a canvas (copied right after it was drawn). */
function middle(canvas: HTMLCanvasElement): [number, number, number] {
  const c = document.createElement('canvas');
  c.width = c.height = 8;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(canvas, canvas.width / 2 - 4, canvas.height / 2 - 4, 8, 8, 0, 0, 8, 8);
  const p = g.getImageData(4, 4, 1, 1).data;
  return [p[0], p[1], p[2]];
}
const isRed = (c: [number, number, number]) => c[0] > 180 && c[1] < 90 && c[2] < 90;

function show(): void {
  document.getElementById('results')!.innerHTML = rows.map(([k, v, s]) => `<tr><th>${k}</th><td class="${s}">${v}</td></tr>`).join('');
}
const add = (k: string, v: string, s: Row[2] = '') => { rows.push([k, v, s]); results[k] = v; show(); };

async function graphicsInfo(): Promise<void> {
  add('Browser', navigator.userAgent.replace(/Mozilla\/5\.0 /, ''));
  add('Screen', `${screen.width}×${screen.height}, pixel ratio ${devicePixelRatio}`);
  const gl = document.createElement('canvas').getContext('webgl2');
  if (gl) {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const name = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    add('WebGL 2', `yes — ${name}; biggest picture ${gl.getParameter(gl.MAX_TEXTURE_SIZE)} px`, 'ok');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  } else add('WebGL 2', 'no — 3D games cannot run here', 'no');
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(o?: object): Promise<any> } }).gpu;
  if (!gpu) { add('WebGPU', 'not in this browser (Roar uses WebGL 2 instead)', 'maybe'); return; }
  try {
    const a = await gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!a) { add('WebGPU', 'in the browser, but no graphics card offered (Roar uses WebGL 2)', 'maybe'); return; }
    const info = a.info ?? {};
    const soft = info.isFallbackAdapter || a.isFallbackAdapter;
    softGpu = !!soft;
    add('WebGPU', `yes — ${[info.vendor, info.architecture, info.description].filter(Boolean).join(' ') || 'graphics card'}${soft ? ' (software only: Roar uses WebGL 2)' : ''}`, soft ? 'maybe' : 'ok');
  } catch (e) {
    add('WebGPU', `failed to start (${(e as Error).message}); Roar uses WebGL 2`, 'maybe');
  }
}

async function test2D(): Promise<void> {
  const el = box('2D');
  const red = { c: [0, 0, 0] as [number, number, number] };
  class S extends Scene { create() { this.rect(this.width / 2, this.height / 2, this.width, this.height, '#ff2020'); } }
  let g: Game;
  try {
    g = new Game({ width: 240, height: 135, parent: el, background: '#000000' });
  } catch (e) {
    add('2D drawing', `cannot run here: ${(e as Error).message}`, 'no');
    return;
  }
  try {
    await g.start(S);
    await wait(300);
    // Ask the 2D renderer for the picture it drew (the first frames can still be getting ready).
    const app = (g as any).app;
    for (let i = 0; i < 30 && !isRed(red.c); i++) {
      await wait(100);
      const { pixels, width, height } = app.renderer.extract.pixels(app.stage) as { pixels: Uint8ClampedArray; width: number; height: number };
      const k = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;
      red.c = [pixels[k], pixels[k + 1], pixels[k + 2]];
    }
    add('2D drawing', isRed(red.c) ? `works (${g.rendererName})` : `wrong colour ${red.c.join(',')}`, isRed(red.c) ? 'ok' : 'no');
  } catch (e) {
    add('2D drawing', `failed: ${(e as Error).message}`, 'no');
  }
}

async function test3D(renderer: 'webgl' | 'webgpu'): Promise<void> {
  const label = renderer === 'webgl' ? '3D with WebGL 2' : '3D with WebGPU';
  const el = box(label);
  class S extends Scene3D {
    create() {
      this.sky('#000000');
      this.camera.moveTo(0, 0, 3).lookAt(0, 0, 0);
      this.box(0, 0, 0, { x: 4, y: 3, z: 0.1 }, { color: '#ff2020', unlit: true });
    }
  }
  let g: Game3D;
  try {
    g = new Game3D({ width: 240, height: 135, parent: el, renderer });
  } catch (e) {
    add(label, `cannot run here: ${(e as Error).message.replace('[Roar.js] ', '')}`, 'no');
    return;
  }
  try {
    const t0 = performance.now();
    await g.start(S);
    if (renderer === 'webgpu' && g.rendererName !== 'webgpu') { add(label, 'not available here (games use WebGL 2)', 'maybe'); await g.destroy(); el.remove(); return; }
    // Copy the picture straight after a frame is drawn.
    const colour = await new Promise<[number, number, number]>((res) => {
      let n = 0;
      // Look at up to 120 frames (slow or software graphics can take a moment to show the first picture).
      const grab = () => {
        if (++n < 3) return;
        const c = middle(g.canvas);
        if (isRed(c) || n > 120) { g.afterRender.delete(grab); res(c); }
      };
      g.afterRender.add(grab);
    });
    let frames = 0;
    const tick = () => { frames++; };
    g.afterRender.add(tick);
    await wait(1000);
    g.afterRender.delete(tick);
    const ok = isRed(colour);
    if (!ok && renderer === 'webgpu' && softGpu) { add(label, 'software only and unreliable here — games use WebGL 2 on this device', 'maybe'); await g.destroy(); return; }
    add(label, ok ? `works — about ${frames} frames a second, ready in ${Math.round(performance.now() - t0 - 1000)} ms` : `wrong colour ${colour.join(',')}`, ok ? 'ok' : 'no');
  } catch (e) {
    add(label, `failed: ${(e as Error).message}`, 'no');
  }
}

(async () => {
  rows.length = 0;
  window.addEventListener('error', (e) => add('Unexpected error', e.message, 'no'));
  await graphicsInfo();
  await test2D();
  await test3D('webgl');
  await test3D('webgpu');
  const bad = rows.filter((r) => r[2] === 'no').length;
  add('Result', bad ? `${bad} problem(s) — please send these results in a GitHub issue` : 'Roar games should run well here', bad ? 'no' : 'ok');
  (window as any).roarCheck = results;
  const copy = document.getElementById('copy') as HTMLButtonElement;
  copy.disabled = false;
  copy.onclick = () => void navigator.clipboard.writeText(rows.map(([k, v]) => `${k}: ${v}`).join('\n')).then(() => { copy.textContent = 'Copied ✓'; });
})();
