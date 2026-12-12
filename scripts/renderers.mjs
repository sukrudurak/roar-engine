// Renderer checks (stabilisation programme, phase 5), in real browsers, on the built site (demo-dist):
//   - WebGPU failure modes fall back to WebGL 2 without a wasted context; lost WebGL graphics come back
//   - one picture per feature, compared with reference pictures in tests/visual/<browser>/ (visual regression)
//   - the same feature drawn by WebGL 2 and WebGPU, compared (renderer parity, measured not assumed)
// npm run demo:build && node scripts/renderers.mjs          (WEBGPU=1 for software WebGPU in Chromium,
//   BROWSERS=chromium,firefox,webkit, UPDATE_REFS=1 to write new reference pictures after a deliberate change)
// Each run is saved in its own folder: renderer-results/<date-time>/.
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { chromium, firefox, webkit } from 'playwright';

const root = new URL('../demo-dist/', import.meta.url).pathname;
const refs = new URL('../tests/visual/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.fbx': 'application/octet-stream', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  if (path.endsWith('/')) path += 'index.html';
  try { const body = await readFile(join(root, path)); res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }); res.end(body); }
  catch { res.writeHead(404); res.end('not found'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
/** A picture may differ from its reference in at most this share of pixels (colour off by more than 32 of 255). */
const TOLERANCE = Number(process.env.TOLERANCE ?? 2);

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const out = new URL(`../renderer-results/${stamp}/`, import.meta.url).pathname;
const toPng = (url) => Buffer.from(url.split(',')[1], 'base64');
const asUrl = (buf) => `data:image/png;base64,${buf.toString('base64')}`;
const all = { chromium, firefox, webkit };
const results = {};
let ok = true;
for (const name of (process.env.BROWSERS ?? 'chromium').split(',')) {
  const browser = await all[name].launch(name === 'chromium'
    ? { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', ...(process.env.WEBGPU ? ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-webgpu-adapter=swiftshader'] : [])] }
    : name === 'firefox' ? { headless: !process.env.DISPLAY } : {});
  const page = await (await browser.newContext({ viewport: { width: 900, height: 700 } })).newPage();
  page.setDefaultTimeout(120000);
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)); });
  await page.goto(`${base}/renderers.html`);
  await page.waitForFunction(() => window.roarRenderers);
  console.log(`\n${name}: reliability`);
  const rel = await page.evaluate(() => window.roarRenderers.reliability());
  for (const [k, v] of Object.entries(rel.r)) console.log(`  ${k}: ${v}`);
  const problems = [...rel.problems];
  const gpu = await page.evaluate(() => window.roarRenderers.gpuAvailable());
  const features = await page.evaluate(() => window.roarRenderers.features);
  const dir = join(out, name), refDir = join(refs, name);
  await mkdir(dir, { recursive: true });
  if (process.env.UPDATE_REFS && (process.env.REF_BROWSERS ?? 'chromium').split(',').includes(name)) await mkdir(refDir, { recursive: true });
  const matrix = {};
  console.log(`${name}: pictures (WebGPU ${gpu ? 'available' : 'not available'})`);
  // Software drawing differs between machines (Firefox uses the system's Mesa), so reference pictures are kept for
  // Chromium, whose SwiftShader comes with Playwright and draws the same everywhere. REF_BROWSERS changes this.
  const refBrowsers = (process.env.REF_BROWSERS ?? 'chromium').split(',');
  const check = async (file, url) => {
    await writeFile(join(dir, file), toPng(url));
    if (!refBrowsers.includes(name)) return 'drawn (references are kept for Chromium)';
    const ref = join(refDir, file);
    if (process.env.UPDATE_REFS) { await writeFile(ref, toPng(url)); return 'reference written'; }
    if (!existsSync(ref)) return 'no reference yet';
    const d = await page.evaluate(([a, b]) => window.roarRenderers.compare(a, b), [asUrl(await readFile(ref)), url]);
    if (d > TOLERANCE) problems.push(`${file}: ${d}% of pixels differ from the reference`);
    return `${d}% differs from reference`;
  };
  const p2 = await page.evaluate(() => window.roarRenderers.picture2D());
  matrix['2D scene (shapes, text, tile map)'] = { webgl: await check('2d-webgl.png', p2) };
  for (const f of features) {
    const row = {};
    const gl = await page.evaluate((f) => window.roarRenderers.picture(f, 'webgl'), f);
    if (gl.error) { row.webgl = `ERROR: ${gl.error}`; problems.push(`${f} (WebGL): ${gl.error}`); }
    else {
      row.webgl = await check(`webgl-${f}.png`, gl.url);
      const again = await page.evaluate((f) => window.roarRenderers.picture(f, 'webgl'), f);
      row['same picture twice'] = again.url ? `${await page.evaluate(([a, b]) => window.roarRenderers.compare(a, b), [gl.url, again.url])}% differs` : 'no second picture';
    }
    if (gpu) {
      const wg = await page.evaluate((f) => window.roarRenderers.picture(f, 'webgpu'), f);
      if (wg.error) { row.webgpu = `ERROR: ${wg.error}`; problems.push(`${f} (WebGPU): ${wg.error}`); }
      else if (wg.used !== 'webgpu') row.webgpu = `fell back to ${wg.used}`;
      else {
        row.webgpu = await check(`webgpu-${f}.png`, wg.url);
        if (!gl.error) row['WebGL vs WebGPU'] = `${await page.evaluate(([a, b]) => window.roarRenderers.compare(a, b), [gl.url, wg.url])}% of pixels differ`;
      }
    }
    matrix[f] = row;
    console.log(`  ${f}: ${JSON.stringify(row)}`);
  }
  // WebKit's own messages when a page has made more WebGL contexts than it keeps (this page makes over 40 games):
  // it drops its oldest context, which Roar had already given back, and says so. Reported as notes, not as Roar
  // errors; every check above still has to pass. Anything else on the console is an error.
  const BROWSER_NOTE = /^(There are too many active WebGL contexts on this page|WebGL: INVALID_OPERATION: loseContext: context already lost)/;
  const notes = consoleErrors.filter((e) => name === 'webkit' && BROWSER_NOTE.test(e));
  const errors = [...await page.evaluate(() => window.roarRenderers.errors()), ...consoleErrors.filter((e) => !notes.includes(e)).map((e) => `console: ${e}`)];
  // Expected warnings from the deliberate WebGPU failures are console warnings, not page errors.
  results[name] = { reliability: rel.r, webgpu: gpu, matrix, problems, errors, 'browser notes': notes.length ? `${notes.length} WebKit messages about its WebGL context limit (see docs/RENDERERS.md)` : 'none' };
  if (problems.length || errors.length) ok = false;
  console.log(`  problems: ${JSON.stringify(problems)}\n  errors: ${JSON.stringify(errors)}\n  browser notes: ${results[name]['browser notes']}`);
  await browser.close();
}
await writeFile(join(out, 'report.json'), JSON.stringify({ date: new Date().toISOString(), tolerance: `${TOLERANCE}% of pixels may differ by more than 32/255`, results }, null, 2));
console.log(`\nSaved renderer-results/${stamp}/ (pictures and report.json)`);
console.log(ok ? 'All renderer checks passed.' : 'Some renderer checks failed.');
server.close();
process.exit(ok ? 0 : 1);
