// UI audit: screenshots of the main screens (desktop and phone) plus axe, target-size, tiny-text and focus checks.
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium, devices } from 'playwright';
const out = process.env.OUT ?? 'ui-audit-results'; await mkdir(out, { recursive: true });
const axe = readFileSync(process.env.AXE ?? 'node_modules/axe-core/axe.min.js', 'utf8');
const T = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary' };
const server = createServer(async (q, r) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u.endsWith('/')) u += 'index.html'; try { const d = await readFile(join('demo-dist', u)); r.writeHead(200, { 'content-type': T[extname(u)] ?? 'application/octet-stream' }); r.end(d); } catch { r.writeHead(404); r.end(); } });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const report = {};
async function measure(page, name) {
  await page.addScriptTag({ content: axe });
  const res = await page.evaluate(async () => {
    const a = await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'] });
    const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const targets = [...document.querySelectorAll('button, a[href], input, select, textarea, [role=button], summary')].filter(vis);
    const small = targets.map((e) => { const r = e.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), t: (e.getAttribute('aria-label') || e.title || e.textContent || e.tagName).trim().slice(0, 30) }; }).filter((x) => x.w < 24 || x.h < 24);
    const tiny = new Map();
    for (const e of document.querySelectorAll('body *')) { if (!vis(e) || ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue; const fs = parseFloat(getComputedStyle(e).fontSize); if (fs < 12) tiny.set(`${fs}px .${e.className || e.tagName}`.slice(0, 50), (tiny.get(`${fs}px .${e.className || e.tagName}`.slice(0, 50)) ?? 0) + 1); }
    const unnamed = targets.filter((e) => e.tagName === 'BUTTON' && !(e.getAttribute('aria-label') || e.textContent.trim())).length;
    return { violations: a.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, ex: v.nodes[0].target.join(' ').slice(0, 70), sum: (v.nodes[0].any[0]?.message ?? v.help).slice(0, 110) })), small, tiny: [...tiny], unnamed, overflowX: document.documentElement.scrollWidth > innerWidth + 1, scrollW: document.documentElement.scrollWidth, w: innerWidth };
  });
  report[name] = res;
}
async function shot(page, name) {
  try { await page.screenshot({ path: join(out, `${name}.png`), timeout: 15000 }); } catch { console.log(`(no picture of ${name}: the page was busy drawing)`); }
  try { await measure(page, name); } catch (e) { report[name] = { skipped: e.message.split('\n')[0].slice(0, 80) }; }
}
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
for (const [label, ctxOpts] of [['desktop', { viewport: { width: 1366, height: 768 } }], ['phone', { ...devices['Pixel 7'] }]]) {
  const ctx = await browser.newContext({ ...ctxOpts, bypassCSP: true }); const page = await ctx.newPage(); // bypassCSP is for the audit only: it lets axe run inside the page const page = await ctx.newPage();
  await page.goto(`${base}/`); await page.waitForTimeout(800); await shot(page, `${label}-home`);
  await page.screenshot({ path: join(out, `${label}-home-full.png`), fullPage: true });
  for (const p of ['privacy', 'check', 'create', 'toolbox']) { await page.goto(`${base}/${p}.html`); await page.waitForTimeout(1200); await shot(page, `${label}-${p}`); }
  await page.goto(`${base}/editor/`); await page.waitForSelector('[data-testid="welcome"]', { timeout: 20000 }).catch(() => 0); await page.waitForTimeout(600);
  await shot(page, `${label}-editor-welcome`);
  if (await page.locator('[data-testid="welcome-close"]').count()) {
    try { await page.click('[data-testid="welcome-close"]', { timeout: 4000 }); }
    catch { report[`${label}-editor-welcome`].closeUnreachable = true; console.log(`!! ${label}: the welcome card's close button cannot be clicked`); await page.evaluate(() => document.querySelector('[data-testid="welcome-close"]').click()); }
  }
  await page.waitForTimeout(500); await shot(page, `${label}-editor`);
  const li = page.locator('[data-testid="object-list"] li').first(); if (await li.count()) { await li.click({ timeout: 4000 }).catch(() => 0); await page.waitForTimeout(300); await shot(page, `${label}-editor-selected`); }
  for (const [id, n] of [['new', 'new'], ['export', 'export'], ['help-btn', 'help']]) {
    const b = page.locator(`[data-testid="${id}"]`); if (!(await b.count()) || !(await b.isVisible())) { report[`${label}-editor-${n}`] = { skipped: 'button not visible' }; continue; }
    try { await b.click({ timeout: 4000 }); } catch { report[`${label}-editor-${n}`] = { skipped: 'button could not be clicked' }; continue; } await page.waitForTimeout(600); await shot(page, `${label}-editor-${n}`); await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    const open = await page.locator('.modal').count(); if (open) { report[`${label}-editor-${n}`].escCloses = false; await page.mouse.click(5, 5); await page.waitForTimeout(200); } else report[`${label}-editor-${n}`].escCloses = true;
  }
  if (label === 'desktop') {
    // Keyboard: where does focus go, and is it visible?
    await page.keyboard.press('Tab'); const stops = [];
    for (let i = 0; i < 14; i++) { stops.push(await page.evaluate(() => { const e = document.activeElement; const s = getComputedStyle(e); return { el: (e.getAttribute('aria-label') || e.title || e.textContent || e.tagName).trim().slice(0, 24), ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 ? `${s.outlineWidth} ${s.outlineColor}` : (s.boxShadow !== 'none' ? 'shadow' : 'NONE') }; })); await page.keyboard.press('Tab'); }
    report.keyboard = stops;
    await page.locator('[data-testid="play"]').click({ timeout: 4000 }).catch(() => 0); await page.waitForTimeout(2500); await page.screenshot({ path: join(out, `${label}-editor-play.png`) });
  }
  await ctx.close();
}
await browser.close(); server.close();
await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 1));
for (const [k, v] of Object.entries(report)) {
  if (k === 'keyboard') { console.log('KEYBOARD', v.map((s) => `${s.el}[${s.ring}]`).join(' | ')); continue; }
  if (v.skipped) { console.log(k, 'SKIPPED', v.skipped); continue; }
  console.log(`\n${k}: axe ${v.violations.length} | small targets ${v.small.length} | tiny text ${v.tiny.length} | unnamed buttons ${v.unnamed} | overflowX ${v.overflowX}${v.overflowX ? ` (${v.scrollW}>${v.w})` : ''}${v.escCloses === false ? ' | ESC DOES NOT CLOSE' : ''}`);
  for (const x of v.violations) console.log(`   [${x.impact}] ${x.id} ×${x.n}: ${x.sum} (${x.ex})`);
  if (v.small.length) console.log('   small:', v.small.slice(0, 8).map((s) => `${s.t}(${s.w}×${s.h})`).join(', '));
  if (v.tiny.length) console.log('   tiny:', v.tiny.slice(0, 8).map(([a, n]) => `${a}×${n}`).join(', '));
}
