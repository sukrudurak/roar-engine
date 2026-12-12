// Runs the performance benchmark (demo/bench.html) in a real browser and saves the results.
//   npm run demo:build && node scripts/bench.mjs        (REPEATS=3 by default; WEBGPU=1 for software WebGPU;
//   ONLY=2d,3dwebgl to run some tests; BROWSERS=chromium,firefox)
// Each run is saved in its own folder: bench-results/<date-time>/results.json, with the device it ran on.
// On a test machine the graphics are software (named in the results): numbers are for that machine only.
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium, firefox, webkit } from 'playwright';

const root = new URL('../demo-dist/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  if (path.endsWith('/')) path += 'index.html';
  try { const body = await readFile(join(root, path)); res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }); res.end(body); }
  catch { res.writeHead(404); res.end('not found'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const out = new URL(`../bench-results/${stamp}/`, import.meta.url).pathname;
await mkdir(out, { recursive: true });
const all = { chromium, firefox, webkit };
const results = {};
for (const name of (process.env.BROWSERS ?? 'chromium').split(',')) {
  const browser = await all[name].launch(name === 'chromium'
    ? { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info', ...(process.env.WEBGPU ? ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-webgpu-adapter=swiftshader'] : [])] }
    : name === 'firefox' ? { headless: !process.env.DISPLAY } : {});
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  const hash = `run&repeats=${process.env.REPEATS ?? 3}${process.env.ONLY ? `&only=${process.env.ONLY}` : ''}`;
  console.log(`${name}: running bench.html#${hash} …`);
  await page.goto(`${base}/bench.html#${hash}`);
  const r = await page.waitForFunction(() => window.roarBench, null, { timeout: 0, polling: 2000 }).then((h) => h.jsonValue());
  results[name] = r;
  console.log(`  graphics: ${r.device.graphics} (${r.device.software ? 'software' : 'hardware'})`);
  // The median of the repeated runs, with the spread.
  const tests = [...new Set(r.runs.flat().map((x) => x.test))];
  for (const t of tests) {
    const xs = r.runs.map((run) => run.find((x) => x.test === t)).filter(Boolean);
    const objs = xs.map((x) => x.objects).filter((v) => v !== undefined).sort((a, b) => a - b);
    const ms = xs.map((x) => x.ms).filter((v) => v !== undefined).sort((a, b) => a - b);
    const fps = xs.map((x) => x.stats?.avgFps).filter((v) => v !== undefined).sort((a, b) => a - b);
    const mid = (a) => a[Math.floor(a.length / 2)];
    const parts = [];
    if (objs.length) parts.push(`objects ${mid(objs)} (runs ${objs.join(', ')})`);
    if (fps.length) parts.push(`avg fps ${mid(fps).toFixed(1)}`);
    if (ms.length) parts.push(`${Math.round(mid(ms))} ms (runs ${ms.map(Math.round).join(', ')})`);
    const note = xs[0]?.note ? ` — ${xs[0].note}` : '';
    console.log(`  ${t}: ${parts.join('; ')}${note}`);
  }
  await browser.close();
}
await writeFile(join(out, 'results.json'), JSON.stringify(results, null, 2));
console.log(`\nSaved bench-results/${stamp}/results.json`);
server.close();
