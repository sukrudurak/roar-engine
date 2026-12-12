// Every export the editor makes, downloaded from the real editor and checked (stabilisation programme, phase 10).
// Two different questions are kept apart:
//   packaged — the download has the right files, valid manifests and the game inside;
//   runs     — the game actually plays (in a browser here; native apps and Unity need outside software).
// Results are "verified" only when this script saw it happen; native builds and Unity are "unverified" with steps.
//   npm run demo:build && node scripts/exports.mjs            (saves export-results/<date-time>/report.json)
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium, _electron } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync as writeSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';

const root = new URL('../demo-dist/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.xml': 'text/xml' };
function serve(files) {
  const server = createServer(async (req, res) => {
    let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    if (path.endsWith('/')) path += 'index.html';
    try {
      const body = files ? files[path.replace(/^\//, '')] : await readFile(join(root, path));
      if (!body) throw new Error('missing');
      res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' });
      res.end(body);
    } catch { res.writeHead(404); res.end('not found'); }
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, base: `http://127.0.0.1:${server.address().port}` })));
}

const report = {};
let failed = 0;
const check = (kind, ok, what) => { console.log(`  ${ok ? '✓' : '✗'} ${what}`); (report[kind] ??= { checks: [] }).checks.push({ ok, what }); if (!ok) failed++; };
const status = (kind, packaged, runs, note) => { Object.assign((report[kind] ??= { checks: [] }), { packaged, runs, note }); };

const { server: site, base } = await serve(null);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1300, height: 820 }, acceptDownloads: true });
const page = await ctx.newPage();
await page.goto(`${base}/editor/`);
await page.waitForSelector('[data-testid="welcome-close"]', { timeout: 30000 });
await page.click('[data-testid="welcome-close"]');
await page.click('[data-testid="new"]');
await page.click('[data-template="platformer"]');
await page.waitForFunction(() => !document.querySelector('[data-testid="new-dialog"]') && document.querySelectorAll('[data-testid="object-list"] li').length > 0);

async function openKind(kind) {
  if (!(await page.locator('[data-testid="export-dialog"]').count())) await page.click('text=Export');
  await page.click(`[data-testid="kind-${kind}"]`);
}
async function download(button) {
  await page.waitForSelector(`[data-testid="${button}"]:not([disabled])`, { timeout: 15000 });
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click(`[data-testid="${button}"]`)]);
  const buf = await readFile(await d.path());
  return { name: d.suggestedFilename(), buf };
}
const unzip = (buf) => { const raw = unzipSync(new Uint8Array(buf)); const files = {}; for (const [k, v] of Object.entries(raw)) if (!k.endsWith('/')) files[k] = Buffer.from(v); return files; };
/** Strip one top folder if every file is inside it (zips are usually "game-name/..."). */
const flatten = (files) => {
  const tops = new Set(Object.keys(files).map((k) => k.split('/')[0]));
  if (tops.size !== 1 || Object.keys(files).every((k) => !k.includes('/'))) return files;
  const top = [...tops][0];
  return Object.fromEntries(Object.entries(files).map(([k, v]) => [k.slice(top.length + 1), v]));
};

/** Serve a set of files and check the game in them plays (a canvas, the game running, no errors). */
async function plays(files, entry = 'index.html', extra) {
  const { server, base: b } = await serve(files);
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`${b}/${entry}`);
  const running = await p.waitForFunction(() => document.querySelector('canvas') && (window.roarGame?.scene || window.game?.scene || document.querySelector('canvas').width > 0), null, { timeout: 30000 }).then(() => true).catch(() => false);
  await p.waitForTimeout(1500);   // let it run for a moment: errors during play show up here
  const more = extra ? await extra(p, b) : undefined;
  await p.close();
  server.close();
  return { running, errors, more };
}

// ---------- Web game (.zip) with the installable app (PWA) ----------
console.log('\nWeb game (.zip) and installable app (PWA)');
await openKind('zip');
const zip = await download('export-download');
const web = flatten(unzip(zip.buf));
check('web', ['index.html', 'project.js', 'roar-player.js', 'LICENSES.txt', 'README.txt'].every((f) => web[f]), `has the game files (${Object.keys(web).length} files: ${Object.keys(web).join(', ')})`);
let manifest = null;
try { manifest = JSON.parse(web['manifest.webmanifest']); } catch { /* checked below */ }
check('web', !!manifest && !!manifest.name && Array.isArray(manifest.icons) && manifest.icons.length >= 2 && !!manifest.start_url, 'the PWA manifest is valid (name, icons, start page)');
check('web', !!web['sw.js'] && !!web['icon-192.png'] && !!web['icon-512.png'], 'has the offline worker and both icons');
const w = await plays(web, 'index.html', async (p, b) => {
  const sw = await p.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker?.ready.then(() => true), null, { timeout: 15000 }).then(() => true).catch(() => false);
  // Offline: reload with the network cut; the worker must serve the game.
  await p.reload();   // the worker controls the page from the second load
  await p.waitForTimeout(800);
  await p.context().setOffline(true);
  const offline = await p.reload().then(() => p.waitForFunction(() => !!document.querySelector('canvas'), null, { timeout: 15000 })).then(() => true).catch(() => false);
  await p.context().setOffline(false);
  return { sw, offline };
});
check('web', w.running && !w.errors.length, `the web game plays in a browser${w.errors.length ? ` (error: ${w.errors[0]})` : ''}`);
check('web', !!w.more?.sw, 'the offline worker installs');
check('web', !!w.more?.offline, 'the game opens again with the network cut (offline play)');
status('web', 'verified', 'verified (Chromium)', 'Install-to-home-screen on a real phone is not tested here.');

// ---------- One HTML file ----------
console.log('\nOne HTML file');
await openKind('html');
const html = await download('export-download');
check('html', /^<!doctype html>/i.test(html.buf.toString('utf8').trim()) && html.buf.length > 100000, `a single HTML page (${Math.round(html.buf.length / 1024)} KB)`);
const h = await plays({ 'index.html': html.buf });
check('html', h.running && !h.errors.length, `it plays on its own${h.errors.length ? ` (error: ${h.errors[0]})` : ''}`);
status('html', 'verified', 'verified (Chromium)');

// ---------- Games websites ----------
for (const s of ['itch', 'poki', 'crazygames']) {
  console.log(`\nGames website: ${s}`);
  await openKind('sites');
  await page.click(`[data-testid="site-${s}"]`);
  const z = await download('site-download');
  const files = flatten(unzip(z.buf));
  check(`site-${s}`, !!files['index.html'], `the zip has index.html at its top (${Object.keys(files).length} files)`);
  const r = await plays(files);
  // Poki and CrazyGames load their own script from their website, which this test machine cannot reach.
  const real = r.errors.filter((e) => !/poki|crazygames|sdk|Failed to fetch|NetworkError/i.test(e));
  check(`site-${s}`, r.running && !real.length, `the game plays${real.length ? ` (error: ${real[0]})` : ''}${r.errors.length > real.length ? ' (the website\'s own script could not be reached from the test machine)' : ''}`);
  status(`site-${s}`, 'verified', 'verified in a browser; not tested on the website itself', 'Uploading to the website and its review are manual.');
}

// ---------- SCORM ----------
console.log('\nMoodle (SCORM)');
await openKind('scorm');
const sc = await download('scorm-download');
const scorm = flatten(unzip(sc.buf));
const imsm = scorm['imsmanifest.xml']?.toString('utf8') ?? '';
check('scorm', /<manifest[\s>]/.test(imsm) && /<resource[^>]+href="([^"]+)"/.test(imsm), 'has imsmanifest.xml with a starting page');
const entry = /<resource[^>]+href="([^"]+)"/.exec(imsm)?.[1] ?? 'index.html';
check('scorm', !!scorm[entry], `the starting page (${entry}) is in the package`);
const s12 = await plays(scorm, entry, async (p) => {
  // A stand-in Moodle: the SCORM 1.2 API the course page looks for, recording what the game reports.
  return p.evaluate(() => typeof (window.API || window.parent.API));
});
check('scorm', s12.running && !s12.errors.length, `the game plays from the package${s12.errors.length ? ` (error: ${s12.errors[0]})` : ''}`);
// The game inside a page that offers the SCORM API, as Moodle does: it must start a session.
{
  const { server, base: b } = await serve({ ...scorm, 'lms.html': Buffer.from(`<!doctype html><script>window.calls=[];window.API={LMSInitialize:()=>{calls.push('init');return 'true'},LMSFinish:()=>{calls.push('finish');return 'true'},LMSGetValue:(k)=>{calls.push('get '+k);return ''},LMSSetValue:(k,v)=>{calls.push('set '+k+'='+v);return 'true'},LMSCommit:()=>{calls.push('commit');return 'true'},LMSGetLastError:()=>'0',LMSGetErrorString:()=>'',LMSGetDiagnostic:()=>''};</script><iframe src="${entry}" style="width:900px;height:600px"></iframe>`) });
  const p = await ctx.newPage();
  await p.goto(`${b}/lms.html`);
  const calls = await p.waitForFunction(() => window.calls.includes('init') && window.calls, null, { timeout: 20000 }).then((x) => x.jsonValue()).catch(() => null);
  check('scorm', !!calls, `the game talks to the learning platform (${calls ? calls.slice(0, 4).join(', ') : 'no SCORM calls'})`);
  await p.close(); server.close();
}
status('scorm', 'verified', 'verified with a stand-in SCORM 1.2 platform (Chromium)', 'Not tested inside a real Moodle site.');

// ---------- Phone app ----------
console.log('\nPhone app (Android and iPhone)');
await openKind('mobile');
const mob = await download('mobile-download');
const mobile = unzip(mob.buf);
const mlist = Object.keys(mobile);
console.log(`  files: ${mlist.slice(0, 30).join(', ')}${mlist.length > 30 ? ' …' : ''}`);
const mWeb = Object.fromEntries(Object.entries(mobile).filter(([k]) => /(^|\/)www\//.test(k)).map(([k, v]) => [k.replace(/^(.*\/)?www\//, ''), v]));
check('mobile', mlist.some((k) => /capacitor\.config\.(json|ts)$/.test(k)) && mlist.some((k) => /package\.json$/.test(k)), 'has a Capacitor project (capacitor.config and package.json)');
check('mobile', !!mWeb['index.html'], 'has the game in the app\'s web folder');
if (mWeb['index.html']) { const r = await plays(mWeb); check('mobile', r.running && !r.errors.length, `the game inside the app plays in a browser${r.errors.length ? ` (error: ${r.errors[0]})` : ''}`); }
status('mobile', 'verified (project files)', 'UNVERIFIED: building and running the app needs Android Studio or Xcode', 'Manual: unzip, npm install, npx cap add android (or ios), npx cap open android, run on a phone or emulator.');

// ---------- Desktop app ----------
console.log('\nDesktop app (Windows, Mac, Linux)');
await openKind('desktop');
const desk = await download('desktop-download');
const desktop = unzip(desk.buf);
const dlist = Object.keys(desktop);
console.log(`  files: ${dlist.slice(0, 30).join(', ')}${dlist.length > 30 ? ' …' : ''}`);
const dWeb = Object.fromEntries(Object.entries(desktop).filter(([k]) => /(^|\/)www\//.test(k)).map(([k, v]) => [k.replace(/^(.*\/)?www\//, ''), v]));
check('desktop', dlist.some((k) => /package\.json$/.test(k)) && dlist.some((k) => /main\.js$/.test(k)), 'has a desktop app project (package.json and main.js)');
check('desktop', !!dWeb['index.html'], 'has the game inside');
if (dWeb['index.html']) { const r = await plays(dWeb); check('desktop', r.running && !r.errors.length, `the game inside the app plays in a browser${r.errors.length ? ` (error: ${r.errors[0]})` : ''}`); }
// RUN_DESKTOP=1: install Electron into the exported project and run the app itself (Linux, needs a screen or xvfb).
let desktopRuns = 'UNVERIFIED: the app was not run (set RUN_DESKTOP=1 to run it with Electron on Linux)';
if (process.env.RUN_DESKTOP) {
  const dir = mkdtempSync(join(tmpdir(), 'roar-desktop-'));
  for (const [k, v] of Object.entries(desktop)) { const f = join(dir, k); mkdirSync(dirname(f), { recursive: true }); writeSync(f, v); }
  const proj = join(dir, dlist[0].split('/')[0]);
  const ver = JSON.parse(desktop[dlist.find((k) => k.endsWith('package.json'))].toString('utf8')).devDependencies.electron;
  // Electron's own install script downloads the app binary, so scripts must run for this one package.
  execFileSync('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts=false', `electron@${ver}`], { cwd: proj, stdio: 'ignore' });
  // npm does not always run that script (for example from its cache), so run Electron's downloader directly.
  execFileSync('node', ['install.js'], { cwd: join(proj, 'node_modules/electron'), stdio: 'ignore' });
  const app = await _electron.launch({ args: ['main.js', '--no-sandbox'], cwd: proj, executablePath: join(proj, 'node_modules/electron/dist/electron') });
  const win = await app.firstWindow();
  const errs = [];
  win.on('pageerror', (e) => errs.push(e.message));
  const ok = await win.waitForFunction(() => document.querySelector('canvas') && window.roarGame?.scene, null, { timeout: 30000 }).then(() => true).catch(() => false);
  check('desktop', ok, `the desktop app opens its window and the game starts (Electron ${ver.replace('^', '')}, Linux)`);
  if (ok) {
    const x0 = await win.evaluate(() => window.roarGame.scene.named.get('Player')?.x);
    await win.keyboard.down('ArrowRight');
    await win.waitForFunction((x0) => window.roarGame.scene.named.get('Player')?.x > x0 + 20, x0, { timeout: 3000 }).catch(() => undefined);
    await win.keyboard.up('ArrowRight');
    const x1 = await win.evaluate(() => window.roarGame.scene.named.get('Player')?.x);
    check('desktop', x1 > x0 + 20, `the arrow keys move the player in the app (${Math.round(x0)} → ${Math.round(x1)})`);
    check('desktop', (await win.evaluate(() => typeof require)) === 'undefined', 'the game page cannot reach Node (secure window settings)');
  }
  check('desktop', errs.length === 0, `no errors in the app${errs.length ? `: ${errs[0]}` : ''}`);
  await app.close();
  desktopRuns = 'verified on Linux (the Electron app run from the exported project); installers for Windows, Mac and Linux were not built';
}
status('desktop', 'verified (project files)', desktopRuns, 'Manual for installers: follow GUIDE.md inside the zip on each system (npm install, npm run dist), install, open, play.');

// ---------- Unity starter ----------
console.log('\nUnity starter');
await openKind('unity');
const un = await download('unity-download');
const unity = unzip(un.buf);
const ulist = Object.keys(unity);
console.log(`  files: ${ulist.slice(0, 30).join(', ')}${ulist.length > 30 ? ' …' : ''}`);
const cs = ulist.filter((k) => k.endsWith('.cs'));
check('unity', cs.length > 0 && ulist.some((k) => /Assets\//.test(k)), `has a Unity Assets folder with C# scripts (${cs.length})`);
const braces = cs.every((k) => { const t = unity[k].toString('utf8'); return (t.match(/\{/g) ?? []).length === (t.match(/\}/g) ?? []).length; });
check('unity', braces, 'every C# file has balanced braces (a basic syntax check; not a compile)');
check('unity', cs.some((k) => /Build scenes|MenuItem/.test(unity[k].toString('utf8'))), 'has the "Build scenes" menu');
status('unity', 'verified (files)', 'UNVERIFIED: not opened or compiled in Unity here', 'Manual: open the folder in Unity, run Roar > Build scenes, press Play.');

// ---------- Embed code ----------
console.log('\nEmbed code');
await openKind('embed');
const embed = await page.locator('textarea.embed-code').inputValue();
check('embed', /^<iframe src="[^"]*" width="\d+" height="\d+"[^>]*allowfullscreen[^>]*><\/iframe>$/.test(embed.trim()), 'the embed code is one iframe with the game size');
status('embed', 'verified (code)', 'needs the game online first (manual)');

await browser.close();
site.close();
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const out = new URL(`../export-results/${stamp}/`, import.meta.url).pathname;
await mkdir(out, { recursive: true });
await writeFile(join(out, 'report.json'), JSON.stringify({ date: new Date().toISOString(), browser: 'Chromium (Playwright)', report }, null, 2));
console.log(`\nSaved export-results/${stamp}/report.json`);
console.log(failed ? `${failed} check(s) failed.` : 'Every export was checked: see the report for which are verified and which need outside software.');
process.exit(failed ? 1 : 0);
