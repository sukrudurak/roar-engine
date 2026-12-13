// Editor and gameplay checks with real input, in real browsers (stabilisation programme, phase 9).
// pointer selection, dragging an object, undo and redo with the keyboard, editing in the inspector, autosave and
// recovery after a reload, importing a picture, and in the game: a real mouse click, real key presses, a scene
// change, and a real touch tap on the phone profile. Every wait is for something the page shows, not a fixed time.
//   npm run demo:build && node scripts/e2e-editor.mjs          (BROWSERS=chromium,firefox,webkit,phone,touch)
// Gamepads cannot be simulated by Playwright: they need a real controller (see docs/TESTING.md).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium, firefox, webkit, devices } from 'playwright';

const root = new URL('../demo-dist/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary' };
const server = createServer(async (req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  if (path.endsWith('/')) path += 'index.html';
  try { const body = await readFile(join(root, path)); res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }); res.end(body); }
  catch { res.writeHead(404); res.end('not found'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

/** An 800 × 600 game with known positions, a click counter, a key counter and a second scene. */
const PROJECT = {
  format: 'roar-project', version: 1, name: 'Input test', startScene: 's1',
  game: { width: 800, height: 600, background: '#202030' },
  variables: { taps: 0, keys: 0, arrived: 0 },
  assets: [],
  scenes: [
    {
      id: 's1', name: 'Main', objects: [
        { id: 'box', name: 'Box', kind: 'rect', x: 200, y: 300, width: 80, height: 80, color: '#3ee6b0' },
        { id: 'label', name: 'Label', kind: 'text', x: 600, y: 80, text: 'Input test' },
      ],
      events: [
        { id: 'e1', conditions: [{ type: 'pointerPressed' }], actions: [{ type: 'addVar', name: 'taps', value: 1 }] },
        { id: 'e2', conditions: [{ type: 'keyPressed', key: 'Space' }], actions: [{ type: 'addVar', name: 'keys', value: 1 }] },
        { id: 'e3', conditions: [{ type: 'keyPressed', key: 'KeyN' }], actions: [{ type: 'goTo', scene: 'Second' }] },
      ],
    },
    { id: 's2', name: 'Second', objects: [], events: [{ id: 'e4', conditions: [{ type: 'start' }], actions: [{ type: 'setVar', name: 'arrived', value: 1 }] }] },
  ],
};
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAFklEQVR4nGP4z8DwnwEJMBDgAwDyWwP9U8ZmBQAAAABJRU5ErkJggg==', 'base64');

let failed = 0;
const check = (ok, what) => { console.log(`  ${ok ? '✓' : '✗'} ${what}`); if (!ok) failed++; };
/** Wait until fn() (run in the page or a frame) gives something truthy; return it, or null after ms. */
const until = (where, fn, arg, ms = 15000) => where.waitForFunction(fn, arg, { timeout: ms, polling: 100 }).then((h) => h.jsonValue()).catch(() => null);
const inspectorX = (page) => page.evaluate(() => Number(document.querySelector('[data-testid="inspector"] input[data-key="x"]')?.value));

async function frameOf(page) {
  for (let t = 0; t < 200; t++) {
    const f = page.frames().find((x) => x.url().includes('play-frame.html'));
    if (f && await f.evaluate(() => !!(window.roarGame && window.roarGame.scene)).catch(() => false)) return f;
    await page.waitForTimeout(100);
  }
  return null;
}

async function openProject(page) {
  await page.goto(`${base}/editor/`);
  await page.waitForSelector('[data-testid="welcome"]', { timeout: 30000 }).catch(() => undefined);
  if (await page.locator('[data-testid="welcome-close"]').count()) await page.click('[data-testid="welcome-close"]');
  await page.setInputFiles('input[type=file][accept*=json]', { name: 'input.roar.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(PROJECT)) });
  return until(page, () => [...document.querySelectorAll('[data-testid="object-list"] li')].some((li) => li.textContent.includes('Box')));
}

/** The Box's x in the project the editor saved in the browser (IndexedDB), or null. */
function storedBoxX() {
  return new Promise((res) => {
    const r = indexedDB.open('roar-engine-editor');
    r.onerror = () => res(null);
    r.onsuccess = () => {
      try {
        const q = r.result.transaction('projects').objectStore('projects').get('current');
        q.onsuccess = () => { const o = q.result?.scenes?.[0]?.objects?.find((x) => x.name === 'Box'); res(o ? o.x : null); r.result.close(); };
        q.onerror = () => res(null);
      } catch { res(null); }
    };
  });
}

/** Where a world point appears on the scene canvas (the view fits the game with an 80 px margin). */
async function onScreen(page, wx, wy) {
  return page.evaluate(([wx, wy]) => {
    const c = document.querySelector('[data-testid="scene-canvas"]');
    const wrap = c.parentElement, r = c.getBoundingClientRect();
    const z = Math.min((wrap.clientWidth - 80) / 800, (wrap.clientHeight - 80) / 600, 1);
    return { x: r.left + (wrap.clientWidth - 800 * z) / 2 + wx * z, y: r.top + (wrap.clientHeight - 600 * z) / 2 + wy * z, z };
  }, [wx, wy]);
}

async function desktop(name, launcher) {
  console.log(`\n${name}`);
  const browser = await launcher.launch(launcher === chromium ? { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } : launcher === firefox ? { headless: !process.env.DISPLAY } : {});
  const page = await (await browser.newContext({ viewport: { width: 1300, height: 820 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  check(!!(await openProject(page)), 'a project file opens in the editor');

  // Select with the pointer: click on the box in the scene.
  await page.click('[data-testid="object-list"] li:has-text("Label")');
  const p = await onScreen(page, 200, 300);
  await page.mouse.click(p.x, p.y);
  const picked = await until(page, () => document.querySelector('[data-testid="inspector"] input[data-key="x"]')?.value === '200' && document.querySelector('[data-testid="inspector"] .field.wide input')?.value === 'Box');
  check(!!picked, 'clicking the box in the scene selects it');

  // Drag it 100 screen pixels to the right.
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(p.x + i * 10, p.y);
  await page.mouse.up();
  const want = 200 + 100 / p.z;   // positions snap to 8 px, so within 5 is right
  const moved = await until(page, (w) => Math.abs(Number(document.querySelector('[data-testid="inspector"] input[data-key="x"]')?.value) - w) <= 5, want);
  check(!!moved, `dragging moves it (x 200 → ${Math.round(await inspectorX(page))}, expected about ${Math.round(want)})`);

  // Undo and redo with the keyboard.
  await page.locator('[data-testid="scene-canvas"]').focus().catch(() => undefined);
  await page.keyboard.press('Control+z');
  check(!!(await until(page, () => document.querySelector('[data-testid="inspector"] input[data-key="x"]')?.value === '200')), 'Ctrl+Z puts it back (x 200)');
  await page.keyboard.press('Control+y');
  check(!!(await until(page, (w) => Math.abs(Number(document.querySelector('[data-testid="inspector"] input[data-key="x"]')?.value) - w) <= 5, want)), 'Ctrl+Y moves it again');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+Shift+z');
  check(!!(await until(page, (w) => Math.abs(Number(document.querySelector('[data-testid="inspector"] input[data-key="x"]')?.value) - w) <= 5, want)), 'Ctrl+Shift+Z redoes too');

  // Type in the inspector: the project itself must change (not only what the box shows), so read the scene list.
  await page.fill('[data-testid="inspector"] input[data-key="x"]', '321');
  await page.click('[data-testid="object-list"] li:has-text("Label")');
  await page.click('[data-testid="object-list"] li:has-text("Box")');
  check(!!(await until(page, () => document.querySelector('[data-testid="inspector"] input[data-key="x"]')?.value === '321')), 'typing a position in the inspector changes the project (still 321 after selecting another object and back)');

  // Autosave, then reload: the work is still there.
  let stored = null;
  for (let t = 0; t < 100 && stored !== 321; t++) {
    stored = await page.evaluate(storedBoxX);
    if (stored !== 321) await page.waitForTimeout(200);
  }
  check(stored === 321, `the change is saved in the browser (autosave: stored x ${stored})`);
  await page.reload();
  await page.waitForSelector('[data-testid="object-list"]', { timeout: 30000 }).catch(() => undefined);
  if (await page.locator('[data-testid="welcome-close"]').count()) await page.click('[data-testid="welcome-close"]');
  await until(page, () => [...document.querySelectorAll('[data-testid="object-list"] li')].some((li) => li.textContent.includes('Box')));
  await page.click('[data-testid="object-list"] li:has-text("Box")').catch(() => undefined);
  check(!!(await until(page, () => document.querySelector('[data-testid="inspector"] input[data-key="x"]')?.value === '321')), 'after reloading the page the project comes back with the change');

  // Import a picture.
  const before = await page.locator('.asset-row > *').count();
  await page.setInputFiles('input[type=file][accept*="image/*"]', { name: 'dot.png', mimeType: 'image/png', buffer: PNG });
  check(!!(await until(page, (n) => document.querySelectorAll('.asset-row > *').length > n, before)), 'a picture can be imported');

  // Play: a real mouse click, real key presses and a scene change.
  await page.click('[data-testid="play"]');
  const frame = await frameOf(page);
  check(!!frame, 'the game plays');
  if (frame) {
    await page.locator('[data-testid="play-area"]').click();
    check(!!(await until(frame, () => window.roarGame.roarVars?.taps >= 1)), 'a mouse click reaches the game (taps ≥ 1)');
    await page.keyboard.press('Space');
    check(!!(await until(frame, () => window.roarGame.roarVars?.keys >= 1)), 'a key press reaches the game (Space)');
    await page.keyboard.press('KeyN');
    check(!!(await until(frame, () => window.roarGame.scene?.sceneName === 'Second' && window.roarGame.roarVars?.arrived === 1)), 'a key changes the scene, and the new scene starts');
    await page.click('[data-testid="stop"]');
    check(!!(await until(page, () => !document.querySelector('[data-testid="play-area"]'))), 'Stop closes the game');
  }
  check(errors.length === 0, `no page errors${errors.length ? `: ${errors[0]}` : ''}`);
  await browser.close();
}

async function phone() {
  console.log('\nphone (iPhone 13 profile, WebKit)');
  const browser = await webkit.launch();
  const page = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
  check(!!(await openProject(page)), 'the project opens on a phone screen');
  await page.click('[data-testid="play"]');
  check(!!(await frameOf(page)), 'the game plays in the editor on a phone screen');
  await browser.close();
}

/**
 * Touch, on an Android phone profile (Chromium). Playwright's simulated taps never reach a sandboxed frame, in any
 * browser (checked: a bare sandboxed frame receives nothing, the page around it does), while real phones deliver
 * them; so this plays the same game in Roar's game page opened on its own (the same player code, without the frame).
 * Playwright's WebKit touch simulation did not reach the game's canvas even then, so iPhone touch needs a real
 * iPhone (docs/TESTING.md).
 */
async function touch() {
  console.log('\ntouch (Pixel 7 profile, Chromium, real touch events)');
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage();
  await page.goto(`${base}/editor/play-frame.html`);
  await page.evaluate((project) => postMessage({ roarPreview: true, type: 'play', project }, '*'), PROJECT);
  check(!!(await until(page, () => !!(window.roarGame && window.roarGame.scene))), 'the game page plays on its own');
  const box = await page.locator('canvas').first().boundingBox();
  await page.evaluate(() => { window.kinds = []; document.querySelector('canvas').addEventListener('pointerdown', (e) => window.kinds.push(e.pointerType)); });
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  check((await page.evaluate(() => window.kinds))[0] === 'touch', 'the tap arrives as a touch (pointerType "touch")');
  check(!!(await until(page, () => window.roarGame.roarVars?.taps >= 1)), 'a real touch tap reaches the game (taps ≥ 1)');
  await page.touchscreen.tap(box.x + box.width / 3, box.y + box.height / 3);
  check(!!(await until(page, () => window.roarGame.roarVars?.taps >= 2)), 'a second tap counts again');
  await browser.close();
}

/** ROAR-039: when the browser refuses to store the project (storage full), the editor says "Not saved" instead of an old "Saved". */
async function storageFull() {
  console.log('\nStorage full (Chromium)');
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await (await browser.newContext({ viewport: { width: 1300, height: 820 } })).newPage();
  // Every write transaction aborts with QuotaExceededError, as browsers do when storage is full.
  await page.addInitScript(() => {
    const real = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (names, mode, ...rest) {
      const tx = real.call(this, names, mode, ...rest);
      if (mode === 'readwrite') queueMicrotask(() => { try { tx.abort(); } catch { /* already finished */ } });
      return tx;
    };
  });
  check(!!(await openProject(page)), 'the project opens');
  check(!!(await until(page, () => !!document.querySelector('[data-testid="not-saved"]'))), 'the editor warns that the project is not saved');
  check((await page.locator('text=Saved in this browser ✓').count()) === 0, 'no "Saved" label is shown');
  await browser.close();
}

/** Windows behave: Esc closes them and gives focus back; on a phone the welcome card fits and can be closed. */
async function dialogs() {
  console.log('\nWindows and focus (Chromium)');
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await (await browser.newContext({ viewport: { width: 1300, height: 820 } })).newPage();
  await page.goto(`${base}/editor/`);
  await page.waitForSelector('[data-testid="welcome"]', { timeout: 30000 });
  check(await page.evaluate(() => document.querySelector('[data-testid="welcome"]').contains(document.activeElement)), 'focus moves into the welcome card');
  await page.keyboard.press('Escape');
  check(!!(await until(page, () => !document.querySelector('[data-testid="welcome"]'))), 'Esc closes the welcome card');
  for (const [button, dialog, name] of [['export', 'export-dialog', 'Export'], ['new', 'new-dialog', 'New'], ['help-btn', 'help', 'Help']]) {
    await page.click(`[data-testid="${button}"]`);
    await page.waitForSelector(`[data-testid="${dialog}"]`);
    for (let i = 0; i < 40; i++) await page.keyboard.press('Tab');
    const inside = await page.evaluate((d) => document.querySelector(`[data-testid="${d}"]`).contains(document.activeElement), dialog);
    await page.keyboard.press('Escape');
    const closed = await until(page, (d) => !document.querySelector(`[data-testid="${d}"]`), dialog);
    const back = await page.evaluate((b) => document.activeElement === document.querySelector(`[data-testid="${b}"]`), button);
    check(inside && !!closed && back, `${name}: Tab stays inside, Esc closes it, focus returns to its button`);
  }
  await browser.close();

  const b2 = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const phonePage = await (await b2.newContext({ ...devices['Pixel 7'] })).newPage();
  await phonePage.goto(`${base}/editor/`);
  await phonePage.waitForSelector('[data-testid="welcome"]', { timeout: 30000 });
  const fits = await phonePage.evaluate(() => { const r = document.querySelector('[data-testid="welcome"]').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1; });
  check(fits, 'phone: the welcome card fits the screen');
  const tapped = await phonePage.tap('[data-testid="welcome-close"]', { timeout: 5000 }).then(() => true).catch(() => false);
  check(tapped && !!(await until(phonePage, () => !document.querySelector('[data-testid="welcome"]'))), 'phone: the welcome card can be closed with a tap');
  await b2.close();
}

const wanted = (process.env.BROWSERS ?? 'chromium,firefox,webkit,phone,touch,storage,dialogs').split(',');
for (const n of wanted) {
  try {
    if (n === 'phone') await phone();
    else if (n === 'touch') await touch();
    else if (n === 'storage') await storageFull();
    else if (n === 'dialogs') await dialogs();
    else await desktop(n, { chromium, firefox, webkit }[n]);
  } catch (e) { check(false, `${n} stopped: ${e.message.split('\n')[0]}`); }
}
server.close();
console.log(failed ? `\n${failed} check(s) failed.` : '\nAll editor and input checks passed.');
process.exit(failed ? 1 : 0);
