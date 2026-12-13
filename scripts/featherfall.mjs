// Featherfall: plays the built game in a real browser and checks flight, every way of steering, the settings and pausing.
// Needs `npm run demo:build` first. PICTURES=folder saves screenshots.
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { chromium } from 'playwright';

const root = new URL('../demo-dist/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const server = createServer(async (q, r) => {
  let u = decodeURIComponent(q.url.split('?')[0]); if (u.endsWith('/')) u += 'index.html';
  try { const d = await readFile(join(root, u)); r.writeHead(200, { 'content-type': TYPES[extname(u)] ?? 'application/octet-stream' }); r.end(d); } catch { r.writeHead(404); r.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/featherfall.html`;
let failed = 0;
const check = (ok, what) => { console.log(`  ${ok ? '✓' : '✗'} ${what}`); if (!ok) failed++; };
const pics = process.env.PICTURES; if (pics) await mkdir(pics, { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
// A stand-in controller the test can move.
await page.addInitScript(() => {
  const pad = { connected: true, mapping: 'standard', axes: [0, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false })) };
  window.testPad = pad;
  Object.defineProperty(navigator, 'getGamepads', { value: () => [null, pad] });
});
const state = (v, ms = 45000) => page.waitForFunction((x) => document.getElementById('state').textContent === x, v, { timeout: ms }).then(() => true).catch(() => false);
const pressed = (id) => page.getAttribute(`#${id}`, 'aria-pressed');
const load = async () => { await page.goto(url); await page.waitForSelector('#title:not([hidden])', { timeout: 120000 }); };
const dragDown = async (expect) => {
  await page.mouse.move(640, 300); await page.mouse.down(); await page.mouse.move(640, 420, { steps: 4 });
  const ok = await state(expect); await page.mouse.up();
  return ok && await state('Glide');
};
const cdp = await ctx.newCDPSession(page);
// SLOW=6 makes the browser six times slower, to check the game on a weak computer (as CI machines are).
if (process.env.SLOW) await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.SLOW) });
const touch = (kind, y) => cdp.send('Input.dispatchTouchEvent', { type: kind, touchPoints: y ? [{ x: 640, y }] : [] });

console.log('Featherfall');
await load();
check(true, 'the game loads and shows its title');
check((await page.textContent('.credit')).includes('gokayfem'), 'the title credits Aerie by gokayfem');
if (pics) await page.screenshot({ path: join(pics, 'title.png') });
await page.click('#begin');
check(await state('Glide'), 'the flight starts in a glide');

// Keyboard (each check starts from level flight, well above the ground)
await page.keyboard.down('s'); check(await state('Dive'), 'S dives'); await page.keyboard.up('s');
await page.keyboard.down('w'); check(await state('Climb'), 'W climbs'); await page.keyboard.up('w');
await page.keyboard.down('Shift'); check(await state('Boost'), 'Shift is fast flight'); await page.keyboard.up('Shift');
await page.keyboard.down('Space'); check(await state('Flap'), 'Space flaps'); await page.keyboard.up('Space');
check(await state('Glide'), 'letting go returns to a glide');
if (pics) await page.screenshot({ path: join(pics, 'flight.png') });

// Mouse drag, and the invert setting
check(await dragDown('Dive'), 'dragging the mouse down dives');
await page.keyboard.press('Escape');
check(await page.isVisible('#pause'), 'Esc pauses');
const before = await page.textContent('#distance');
await page.waitForTimeout(700);
check(before === await page.textContent('#distance'), 'nothing moves while paused');
check(await pressed('invert-mouse') === 'false', 'invert mouse starts off');
await page.focus('#invert-mouse'); await page.keyboard.press('Space');
check(await pressed('invert-mouse') === 'true', 'the invert switch works from the keyboard');
await page.click('#resume');
check(await dragDown('Climb'), 'with invert on, dragging down climbs');

// Touch is not changed by the mouse setting
await touch('touchStart', 300); await touch('touchMove', 420);
check(await state('Dive'), 'a finger dragging down still dives'); await touch('touchEnd');

// Settings are remembered, each on its own
await page.keyboard.press('Escape'); await page.click('#invert-stick');
await load(); await page.click('#controls');
check(await pressed('invert-mouse') === 'true' && await pressed('invert-stick') === 'true', 'both settings are remembered after a reload');
await page.click('#invert-mouse');
await page.click('#resume');
await touch('touchStart', 300); await touch('touchMove', 420);
check(await state('Climb'), 'with touch invert on, a finger dragging down climbs'); await touch('touchEnd');
check(await dragDown('Dive'), 'and the mouse is back to normal');

// Controller
const axis = (y) => page.evaluate((v) => { window.testPad.axes[1] = v; }, y);
const button = (i, on) => page.evaluate(([n, v]) => { window.testPad.buttons[n].pressed = v; }, [i, on]);
await axis(1); check(await state('Climb'), 'controller: stick back climbs when inverted'); await axis(0);
await button(9, true); check(await page.waitForSelector('#pause:not([hidden])', { timeout: 10000 }).then(() => true).catch(() => false), 'controller: Start pauses'); await button(9, false);
await page.click('#invert-stick'); await page.click('#resume');
await axis(1); check(await state('Dive'), 'controller: stick back dives when not inverted'); await axis(0);
await button(7, true); check(await state('Boost'), 'controller: right trigger is fast flight'); await button(7, false);
await button(0, true); check(await state('Flap'), 'controller: A flaps'); await button(0, false);

// The flight goes somewhere: start again and glide straight down the valley.
await page.keyboard.press('Escape'); await page.click('#restart');
const km = () => page.textContent('#distance').then((t) => parseFloat(t));
const far = await page.waitForFunction(() => parseFloat(document.getElementById('distance').textContent) >= 0.06, null, { timeout: 240000 }).then(() => true).catch(() => false);
check(far, `the bird travels down the valley (${(await km()).toFixed(2)} km so far)`);
if (pics) await page.screenshot({ path: join(pics, 'valley.png') });
check(errors.length === 0, `no page errors${errors.length ? `: ${errors[0]}` : ''}`);

await browser.close(); server.close();
console.log(failed ? `\n${failed} check(s) failed.` : '\nFeatherfall plays as it should.');
process.exit(failed ? 1 : 0);
