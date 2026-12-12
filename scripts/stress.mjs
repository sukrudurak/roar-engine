// Lifecycle stress tests (stabilisation programme, phase 4), in real browsers, on the built site (demo-dist).
//   npm run demo:build && node scripts/stress.mjs            (Chromium; BROWSERS=chromium,firefox,webkit for more)
// Each run is saved in its own folder: stress-results/<date-time>/report.json.
// Memory is measured only where the browser reports it (Chromium with --enable-precise-memory-info, after a
// forced garbage collection); other browsers report the counts but not memory.
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium, firefox, webkit } from 'playwright';

const root = new URL('../demo-dist/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.fbx': 'application/octet-stream' };
const server = createServer(async (req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  if (path.endsWith('/')) path += 'index.html';
  try { const body = await readFile(join(root, path)); res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }); res.end(body); }
  catch { res.writeHead(404); res.end('not found'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const CYCLES = Number(process.env.CYCLES ?? 100);

async function editorCycles(page, report, shotDir) {
  await page.goto(`${base}/editor/`);
  await page.waitForSelector('[data-testid="welcome"]', { timeout: 30000 });
  await page.click('[data-testid="welcome-close"]');
  await page.click('[data-testid="new"]');
  await page.click('[data-template="platformer"]');
  await page.waitForTimeout(1200);
  await page.evaluate(() => { window.__warn = console.warn; window.__error = console.error; window.__info = console.info; });
  const heap = () => page.evaluate(() => { window.gc?.(); return performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576 * 10) / 10 : null; });
  const marks = {};
  const t0 = Date.now();
  let started = 0;
  for (let i = 1; i <= CYCLES; i++) {
    try { await page.click('[data-testid="play"]', { timeout: 15000 }); }
    catch (e) {
      await page.screenshot({ path: join(shotDir, `stuck-cycle-${i}.png`) });
      report['editor: stuck at cycle'] = i;
      return [`editor: the Play button could not be pressed at cycle ${i} (screenshot saved)`];
    }
    for (let t = 0; t < 20000; t += 100) {
      const f = page.frames().find((x) => x.url().includes('play-frame.html'));
      if (f && await f.evaluate(() => !!(window.roarGame && window.roarGame.scene)).catch(() => false)) { started++; break; }
      await page.waitForTimeout(100);
    }
    await page.click('[data-testid="stop"]');
    await page.waitForTimeout(50);
    if (i === 1 || i === Math.round(CYCLES / 2) || i === CYCLES) marks[i] = await heap();
  }
  if (process.env.IDLE) await page.waitForTimeout(Number(process.env.IDLE) * 1000);   // let a browser that collects garbage late catch up
  report[`editor: ${CYCLES} Play and Stop cycles (s)`] = Math.round((Date.now() - t0) / 100) / 10;
  report['editor: games that started'] = `${started} of ${CYCLES}`;
  report['editor: heap MB after cycle (1 / half / last)'] = marks;
  const left = await page.evaluate(() => ({
    frames: document.querySelectorAll('iframe').length,
    playingFrames: [...document.querySelectorAll('iframe')].filter((f) => f.src && !f.src.startsWith('about:')).length,
    consoleUntouched: console.warn === window.__warn && console.error === window.__error && console.info === window.__info,
  }));
  report['editor: frames left after Stop'] = left;
  const problems = [];
  if (started !== CYCLES) problems.push(`editor: only ${started} of ${CYCLES} games started`);
  if (left.playingFrames !== 0) problems.push('editor: a game frame is still loaded after Stop');
  if (!left.consoleUntouched) problems.push("editor: the editor's own console was changed");
  const h = Object.values(marks);
  // Growth is investigated, not judged by an arbitrary limit: report it, and flag only steady growth across the run.
  if (h[0] !== null && h.length === 3 && h[2] - h[0] > 30 && h[2] > h[1] && h[1] > h[0]) problems.push(`editor: memory kept growing (${h.join(' → ')} MB)`);
  return problems;
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outDir = new URL(`../stress-results/${stamp}/`, import.meta.url).pathname;
await mkdir(outDir, { recursive: true });
const wanted = (process.env.BROWSERS ?? 'chromium').split(',');
const all = { chromium, firefox, webkit };
const results = {};
let ok = true;
for (const name of wanted) {
  const launcher = all[name];
  const browser = await launcher.launch(name === 'chromium'
    ? { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info', '--js-flags=--expose-gc', ...(process.env.WEBGPU ? ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-webgpu-adapter=swiftshader'] : [])] }
    : name === 'firefox' ? { headless: !process.env.DISPLAY } : {});
  const page = await (await browser.newContext({ viewport: { width: 1300, height: 820 } })).newPage();
  page.setDefaultTimeout(60000);
  const consoleErrors = [];
  page.on('pageerror', (e) => consoleErrors.push(String(e.message)));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`console: ${m.text().slice(0, 300)}`); });
  await page.goto(`${base}/stress.html`);
  console.log(`\n${name}: engine stress test…`);
  const report = await page.evaluate(() => window.runStress());
  for (const [k, v] of Object.entries(report)) if (k !== 'browser') console.log(`  ${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`);
  console.log(`${name}: editor Play and Stop ×${CYCLES}…`);
  const editorProblems = await editorCycles(page, report, outDir);
  report.problems = [...report.problems, ...editorProblems];
  // WebKit's own messages when a page has made more WebGL contexts than it keeps (this page makes over 50 games):
  // it drops its oldest context, which Roar had already given back. Reported as notes; every check must still pass.
  const BROWSER_NOTE = /^console: (There are too many active WebGL contexts on this page|WebGL: INVALID_OPERATION: loseContext: context already lost)/;
  const notes = consoleErrors.filter((e) => name === 'webkit' && BROWSER_NOTE.test(e));
  report['page errors'] = consoleErrors.filter((e) => !notes.includes(e));
  report['browser notes'] = notes.length ? `${notes.length} WebKit messages about its WebGL context limit (see docs/RENDERERS.md)` : 'none';
  report.passed = report.problems.length === 0 && report['unexpected errors'].length === 0 && report['page errors'].length === 0;
  results[name] = report;
  ok &&= report.passed;
  for (const [k, v] of Object.entries(report)) if (k.startsWith('editor') || k === 'passed' || k === 'problems' || k === 'page errors' || k === 'browser notes') console.log(`  ${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`);
  await browser.close();
}
await writeFile(join(outDir, 'report.json'), JSON.stringify({ date: new Date().toISOString(), cycles: CYCLES, results }, null, 2));
console.log(`\nSaved stress-results/${stamp}/report.json`);
console.log(ok ? 'All stress checks passed.' : 'Some stress checks failed.');
server.close();
process.exit(ok ? 0 : 1);
