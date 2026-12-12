// End-to-end tests: the built site (demo-dist) in real browsers, the way a learner uses it.
//   npm run e2e                       every browser: Chromium, Firefox, WebKit (Safari's engine) and a phone
//   BROWSERS=chromium npm run e2e     just one
//   npm run smoke                     the quick set that gates every deploy
// Each test prints ✓ or ✗; any ✗ (or page error) fails the run.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium, firefox, webkit, devices } from 'playwright';
import { unzipSync, strFromU8 } from 'fflate';

const QUICK = process.argv.includes('--quick');
const root = new URL('../demo-dist/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.ico': 'image/x-icon', '.glb': 'model/gltf-binary' };

/** A tiny web server for a folder, or for files kept in memory (an unzipped export). */
function serve(files) {
  const server = createServer(async (req, res) => {
    let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    if (path.endsWith('/')) path += 'index.html';
    try {
      const body = files ? files[path.replace(/^\//, '')] : await readFile(join(root, path));
      if (!body) throw new Error('missing');
      res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end('not found');
    }
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, base: `http://127.0.0.1:${server.address().port}` })));
}

const PROBE = {
  format: 'roar-project', version: 1, name: 'Probe', game: { width: 640, height: 360, background: '#223' }, assets: [], startScene: 's', variables: {},
  scenes: [{ id: 's', name: 'Main', objects: [{ id: 't', name: 'T', kind: 'text', x: 320, y: 180, text: 'probe', fontSize: 30, color: '#fff' }],
    script: "function create(){ const r=[]; try{ localStorage.getItem('roar-ai-key'); r.push('storage OPEN'); }catch(e){ r.push('storage blocked'); } try{ parent.document.title; r.push('editor OPEN'); }catch(e){ r.push('editor blocked'); } fetch('https://example.com/x').then(()=>console.warn('[Roar.js] PROBE network OPEN'),()=>console.warn('[Roar.js] PROBE network blocked')); console.warn('[Roar.js] PROBE '+r.join(' ')); }" }],
};

const failures = [];
function check(ok, what) {
  console.log(`  ${ok ? '✓' : '✗'} ${what}`);
  if (!ok) failures.push(what);
}

async function playing(page, ms = 20000) {
  for (let t = 0; t < ms; t += 400) {
    const frame = page.frames().find((f) => f.url().includes('play-frame.html'));
    if (frame && (await frame.evaluate(() => !!(window.roarGame && window.roarGame.scene)).catch(() => false))) return frame;
    await page.waitForTimeout(400);
  }
  return null;
}

async function newGame(page, template) {
  await page.click('[data-testid="new"]');
  await page.click(`[data-template="${template}"]`);
  await page.waitForTimeout(1200);
}

async function run(name, launcher, contextOpts, base) {
  console.log(`\n${name}`);
  // Test machines have no graphics card: Chromium uses its software graphics; Firefox needs a (virtual) screen for
  // WebGL, so CI runs the tests inside xvfb-run.
  const browser = await launcher.launch(launcher === chromium ? { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }
    : launcher === firefox ? { headless: !process.env.DISPLAY } : {});
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 820 }, acceptDownloads: true, ...contextOpts });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Anything a page's security policy blocks is a mistake too.
  // (Except during the probe test, whose game tries to break out on purpose.)
  let probing = false;
  page.on('console', (m) => { if (!probing && /Content.Security.Policy|Refused to/i.test(m.text())) errors.push(`blocked: ${m.text().slice(0, 160)}`); });
  try {
    for (const [path, title] of [['/', /Roar/], ['/api/', /Roar/], ['/privacy.html', /Privacy/], ['/check.html', /Device check/]]) {
      const r = await page.goto(base + path);
      check(r.ok() && title.test(await page.title()), `page ${path} opens`);
    }

    // The device check: 2D and 3D with WebGL 2 must draw correctly in every browser.
    await page.goto(`${base}/check.html`);
    const dc = await page.waitForFunction(() => window.roarCheck, null, { timeout: 60000 }).then((h) => h.jsonValue()).catch(() => null);
    check(!!dc && /^works/.test(dc['2D drawing']), `device check: 2D draws (${dc?.['2D drawing']})`);
    check(!!dc && /^works/.test(dc['3D with WebGL 2']), `device check: 3D with WebGL 2 draws (${dc?.['3D with WebGL 2']?.slice(0, 40)})`);

    await page.goto(`${base}/editor/`);
    await page.waitForSelector('[data-testid="welcome"]', { timeout: 30000 });
    check(true, 'editor opens with the welcome card');
    await page.click('[data-testid="welcome-close"]');

    // 2D: play the platformer, hold right, the player moves.
    await newGame(page, 'platformer');
    await page.click('[data-testid="play"]');
    let frame = await playing(page);
    check(!!frame, '2D platformer plays in the locked frame');
    if (frame && !contextOpts.isMobile) {
      const x0 = await frame.evaluate(() => window.roarGame.scene.named.get('Player').x);
      await page.locator('[data-testid="play-area"]').click();
      await page.keyboard.down('ArrowRight'); await page.waitForTimeout(700); await page.keyboard.up('ArrowRight');
      const x1 = await frame.evaluate(() => window.roarGame.scene.named.get('Player').x);
      check(x1 > x0 + 20, `the player moves with the arrow keys (${Math.round(x0)} → ${Math.round(x1)})`);
    }
    await page.click('[data-testid="stop"]');

    // 3D: Ball Catch, made with events only, scores on its own as balls fall into the basket.
    await newGame(page, 'ballcatch3d');
    await page.click('[data-testid="play"]');
    frame = await playing(page, 40000);
    check(!!frame, '3D Ball Catch plays in the locked frame');
    if (frame) {
      let vars = null;
      for (let t = 0; t < 15000 && !(vars?.score > 0); t += 1000) { await page.waitForTimeout(1000); vars = await frame.evaluate(() => window.roarGame.roarVars); }
      check(vars?.score > 0, `3D event sheet scores (score ${vars?.score})`);
    }
    const msgs = await page.locator('.play-console .error').allInnerTexts();
    check(msgs.length === 0, `no game errors${msgs.length ? `: ${msgs.join(' | ')}` : ''}`);
    await page.click('[data-testid="stop"]');

    if (!QUICK) {
      // A project from someone else asks first, and its code cannot reach storage, the editor or the network.
      await page.setInputFiles('input[type=file][accept*=json]', { name: 'probe.roar.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(PROBE)) });
      await page.waitForTimeout(800);
      await page.click('[data-testid="play"]');
      check(await page.locator('[data-testid="play-ask"]').count() === 1, 'an opened file with code asks before playing');
      probing = true;
      await page.click('[data-testid="play-ok"]');
      let text = '';
      for (let t = 0; t < 15000 && !/network/.test(text); t += 500) { await page.waitForTimeout(500); text = (await page.locator('.play-console').allInnerTexts()).join(' '); }
      check(/storage blocked/.test(text) && /editor blocked/.test(text) && /network blocked/.test(text) && !/OPEN/.test(text), `game code is locked in (${text.replace(/\s+/g, ' ').slice(0, 80)})`);
      await page.click('[data-testid="stop"]');
      await page.waitForTimeout(300);
      probing = false;

      // A script with a loop that never ends: the loop is stopped, the game keeps going and Stop still works.
      const LOOP = { ...PROBE, name: 'Loop', scenes: [{ ...PROBE.scenes[0], script: 'let n = 0; function update(dt) { n++; if (n === 30) { while (true) {} } }' }] };
      await page.setInputFiles('input[type=file][accept*=json]', { name: 'loop.roar.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(LOOP)) });
      await page.waitForTimeout(800);
      await page.click('[data-testid="play"]');
      await page.click('[data-testid="play-ok"]');
      let said = '';
      for (let t = 0; t < 15000 && !/loop ran/.test(said); t += 500) { await page.waitForTimeout(500); said = (await page.locator('.play-console').allInnerTexts()).join(' '); }
      check(/loop ran for more than/.test(said) && /switched off/.test(said), 'a loop that never ends is stopped and explained');
      const lf = await playing(page, 5000);
      const ticking = lf ? await lf.evaluate(() => new Promise((r) => { let k = 0; const f = () => (++k < 10 ? requestAnimationFrame(f) : r(true)); requestAnimationFrame(f); })) : false;
      check(ticking === true, 'the game keeps running after the loop was stopped');
      await page.click('[data-testid="stop"]');
      check(await page.locator('[data-testid="play-area"]').count() === 0, 'Stop works after a stuck loop');

      // Closed while playing (a frozen tab): next time the editor says so and asks before playing.
      await page.evaluate(() => localStorage.setItem('roar-editor-playing', '1'));
      await page.reload();
      await page.waitForSelector('[data-testid="froze-note"]', { timeout: 20000 }).catch(() => undefined);
      check(await page.locator('[data-testid="froze-note"]').count() === 1, 'after a frozen game the editor explains and keeps the project');
      await page.click('[data-testid="froze-note"] button');
      await page.click('[data-testid="play"]');
      check(await page.locator('[data-testid="play-ask"]').count() === 1, 'and asks before playing it again');
      await page.click('[data-testid="stop"]');

      // Export a web game, unzip it, serve it and play it.
      await newGame(page, 'catcher');
      await page.click('text=Export');
      await page.click('[data-testid="kind-zip"]');
      const dl = await Promise.all([page.waitForEvent('download'), page.click('[data-testid="export-download"]')]).then(([d]) => d);
      const zip = unzipSync(new Uint8Array(await readFile(await dl.path())));
      const files = Object.fromEntries(Object.entries(zip).map(([k, v]) => [k.replace(/^[^/]+\//, ''), Buffer.from(v)]));
      check(!!files['index.html'] && !!files['project.js'], `the web game zip has index.html and project.js (${Object.keys(files).length} files)`);
      const game = await serve(files);
      const gp = await ctx.newPage();
      const gameErrors = [];
      gp.on('pageerror', (e) => gameErrors.push(e.message));
      await gp.goto(`${game.base}/`);
      const ran = await gp.waitForFunction(() => window.roarGame && window.roarGame.scene, null, { timeout: 20000 }).then(() => true, () => false);
      check(ran && gameErrors.length === 0, `the exported game plays on its own${gameErrors.length ? `: ${gameErrors[0]}` : ''}`);
      await gp.close();
      game.server.close();
      await page.bringToFront();
      await page.click('[data-testid="export-dialog"] .modal-head button');

      // An exported game with a stuck loop is protected too (the loop guard ships with games that have scripts).
      await page.setInputFiles('input[type=file][accept*=json]', { name: 'loop.roar.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(LOOP)) });
      await page.waitForTimeout(800);
      await page.click('text=Export');
      await page.click('[data-testid="kind-zip"]');
      await page.waitForTimeout(500);
      const ld = await Promise.all([page.waitForEvent('download'), page.click('[data-testid="export-download"]')]).then(([d]) => d);
      const lz = unzipSync(new Uint8Array(await readFile(await ld.path())));
      const lgame = await serve(Object.fromEntries(Object.entries(lz).map(([k, v]) => [k.replace(/^[^/]+\//, ''), Buffer.from(v)])));
      const lp = await ctx.newPage();
      const lsaid = [];
      lp.on('console', (m) => lsaid.push(m.text()));
      await lp.goto(`${lgame.base}/`);
      for (let t = 0; t < 15000 && !lsaid.some((x) => /loop ran/.test(x)); t += 500) await lp.waitForTimeout(500);
      const alive = await Promise.race([lp.evaluate(() => 1), new Promise((r) => setTimeout(() => r(0), 3000))]);
      check(lsaid.some((x) => /loop ran for more than/.test(x)) && alive === 1, 'an exported game stops a loop that never ends and keeps running');
      await lp.close();
      lgame.server.close();
      await page.click('[data-testid="export-dialog"] .modal-head button');

      // Unity starter for a 3D game.
      await newGame(page, 'coinrun3d');
      await page.click('text=Export');
      await page.click('[data-testid="kind-unity"]');
      const ud = await Promise.all([page.waitForEvent('download'), page.click('[data-testid="unity-download"]')]).then(([d]) => d);
      const uz = unzipSync(new Uint8Array(await readFile(await ud.path())));
      const build = Object.entries(uz).find(([k]) => k.endsWith('Editor/RoarBuild.cs'));
      check(!!build && /MenuItem\("Roar\/Build scenes"\)/.test(strFromU8(build[1])), 'the Unity 3D starter has the Build scenes menu');
      await page.click('[data-testid="export-dialog"] .modal-head button');
    }
    check(errors.length === 0, `no page errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
  } catch (e) {
    check(false, `${name} stopped: ${e.message.split('\n')[0]}`);
  } finally {
    await browser.close();
  }
}

const site = await serve();
const all = {
  chromium: [chromium, {}],
  firefox: [firefox, {}],
  webkit: [webkit, {}],
  phone: [webkit, { ...devices['iPhone 13'] }],
};
const wanted = (process.env.BROWSERS ?? (QUICK ? 'chromium' : Object.keys(all).join(','))).split(',');
for (const n of wanted) if (all[n]) await run(n === 'phone' ? 'phone (iPhone 13, WebKit, touch)' : n, all[n][0], all[n][1], site.base);
site.server.close();
if (failures.length) { console.error(`\n${failures.length} check(s) failed.`); process.exit(1); }
console.log('\nAll end-to-end checks passed.');
