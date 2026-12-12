// The site's smoke test: runs before every deploy (and with `npm run smoke`, after `npm run demo:build`).
// It opens the built site in a real browser: the front page, the API reference and the editor, and plays a 2D
// and a 3D template in the locked Play frame. Any page error, broken page or game that does not start fails it.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const root = new URL('../demo-dist/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.ico': 'image/x-icon' };
const server = createServer(async (req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  if (path.endsWith('/')) path += 'index.html';
  try {
    const body = await readFile(join(root, path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end('not found');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const failures = [];
const check = (ok, what) => { console.log(`${ok ? '✓' : '✗'} ${what}`); if (!ok) failures.push(what); };
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 820 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('roar-editor-welcomed', '1'); } catch { /* the locked frame has no storage */ } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  for (const [path, title] of [['/', /Roar/], ['/api/', /Roar/], ['/privacy.html', /Privacy/]]) {
    const r = await page.goto(base + path);
    check(r.ok() && title.test(await page.title()), `page ${path} opens`);
  }

  await page.goto(`${base}/editor/`);
  await page.waitForSelector('[data-testid="new"]', { timeout: 30000 });
  for (const tpl of ['platformer', 'ballcatch3d']) {
    await page.click('[data-testid="new"]');
    await page.click(`[data-template="${tpl}"]`);
    await page.waitForTimeout(1500);
    await page.click('[data-testid="play"]');
    let running = false;
    for (let i = 0; i < 40 && !running; i++) {
      await page.waitForTimeout(500);
      const frame = page.frames().find((f) => f.url().includes('play-frame.html'));
      running = !!frame && (await frame.evaluate(() => !!window.roarGame).catch(() => false));
    }
    check(running, `${tpl} plays in the locked frame`);
    const messages = await page.locator('.play-console .error').allInnerTexts();
    check(messages.length === 0, `${tpl} shows no errors${messages.length ? `: ${messages.join(' | ')}` : ''}`);
    await page.click('[data-testid="stop"]');
  }
  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
} finally {
  await browser.close();
  server.close();
}
if (failures.length) { console.error(`Smoke test failed: ${failures.length} problem(s).`); process.exit(1); }
console.log('Smoke test passed.');
