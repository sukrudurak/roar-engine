// Clean-consumer test: pack Roar exactly as npm would, install the file into a brand-new project, and use it the
// way a learner would. Checks: what is in the package, that it has no dependencies of its own, ES-module and
// CommonJS imports of all three entry points, TypeScript types (bundler, node16 ES module and node16 CommonJS
// settings), a Vite build of a small 2D + 3D game, and that game running in a real browser.
//   npm run build && node scripts/consumer.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { chromium } from 'playwright';

const root = new URL('..', import.meta.url).pathname;
let failed = 0;
const check = (ok, what) => { console.log(`  ${ok ? '✓' : '✗'} ${what}`); if (!ok) failed++; };
const run = (cmd, args, cwd, quiet = true) => execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit' });
const tryRun = (cmd, args, cwd) => { try { return { ok: true, out: run(cmd, args, cwd) }; } catch (e) { return { ok: false, out: `${e.stdout ?? ''}${e.stderr ?? ''}` }; } };

console.log('Packing');
const work = mkdtempSync(join(tmpdir(), 'roar-consumer-'));
const packed = JSON.parse(run('npm', ['pack', '--json', '--pack-destination', work], root))[0];
const tarball = join(work, packed.filename);
const files = packed.files.map((f) => f.path);
check(files.includes('dist/index.js') && files.includes('dist/3d.js') && files.includes('dist/motion.js'), 'the package has the three entry points');
check(['README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'sbom.cdx.json'].every((f) => files.includes(f)), 'README, LICENSE, THIRD_PARTY_NOTICES.md and the SBOM are included');
check(!files.some((f) => /^(src|tests|demo|editor|scripts|rig|docs)\//.test(f) || f.endsWith('.test.ts')), 'no source, tests, demo, editor or scripts are included');
console.log(`  (${files.length} files, ${(packed.size / 1048576).toFixed(1)} MB packed, ${(packed.unpackedSize / 1048576).toFixed(1)} MB unpacked)`);

console.log('Installing into a new project');
const app = join(work, 'app');
mkdirSync(app);
writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'learner-game', version: '1.0.0', private: true, type: 'module' }, null, 2));
const tools = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).devDependencies;
run('npm', ['install', '--no-audit', '--no-fund', tarball, `typescript@${tools.typescript}`, `vite@${tools.vite}`], app);
const installed = JSON.parse(readFileSync(join(app, 'node_modules/roar-engine/package.json'), 'utf8'));
check(installed.name === 'roar-engine', `roar-engine ${installed.version} installs from the packed file`);
check(!installed.dependencies || Object.keys(installed.dependencies).length === 0, 'it has no dependencies of its own (one package)');
check(!existsSync(join(app, 'node_modules/pixi.js')) && !existsSync(join(app, 'node_modules/@dimforge')), 'no third-party engines are installed beside it (they are built in)');

console.log('Importing in Node (as tools such as test runners and server rendering do)');
const esm = tryRun('node', ['--input-type=module', '-e', "const a = await import('roar-engine'); const b = await import('roar-engine/3d'); const c = await import('roar-engine/motion'); console.log(typeof a.Game, typeof b.Game3D, Object.keys(c).length > 0, a.VERSION)"], app);
check(esm.ok && /^function function true \d+\.\d+\.\d+/.test(esm.out.trim()), `ES modules: roar-engine, /3d and /motion import without a browser (${esm.out.trim().slice(0, 60)})`);
const cjs = tryRun('node', ['-e', "const a = require('roar-engine'); const b = require('roar-engine/3d'); require('roar-engine/motion'); console.log(typeof a.Game, typeof b.Game3D)"], app);
check(cjs.ok && cjs.out.trim() === 'function function', `CommonJS: require() works for all three (${cjs.out.trim().slice(0, 60) || cjs.out.slice(0, 120)})`);
const v = tryRun('node', ['-e', "const a = require('roar-engine'); const p = require('roar-engine/package.json'); console.log(a.VERSION === p.version ? 'same' : `VERSION ${a.VERSION} but package ${p.version}`)"], app);
check(v.out.trim() === 'same', `VERSION matches the package version (${v.out.trim()})`);

console.log('TypeScript');
const code = `import { Game, Scene, validateProject, explainExpr, type Issue } from 'roar-engine';
import { Game3D, Scene3D, type LoadBudget } from 'roar-engine/3d';
class Play extends Scene { create() { this.circle(100, 100, 20, '#3ee6b0'); } update(dt: number) { this.input.axisX() * dt; } }
class World extends Scene3D { create() { this.box(0, 1, 0, 1); } }
const issues: Issue[] = validateProject({});
const r = explainExpr('1 / 0', {});
const budget: Partial<LoadBudget> = { vertices: 10 };
export { Play, World, issues, r, budget, Game, Game3D };
`;
writeFileSync(join(app, 'game.ts'), code);
writeFileSync(join(app, 'game.cts'), code.replace(/^import \{ (.+) \} from '(.+)';$/gm, (_m, names, from) => `import { ${names} } from '${from}';`));
for (const [label, opts, file] of [
  ['bundler (Vite, esbuild)', ['--module', 'esnext', '--moduleResolution', 'bundler'], 'game.ts'],
  ['node16, ES module', ['--module', 'node16', '--moduleResolution', 'node16'], 'game.ts'],
  ['node16, CommonJS', ['--module', 'node16', '--moduleResolution', 'node16'], 'game.cts'],
]) {
  const t = tryRun('npx', ['tsc', '--noEmit', '--strict', '--skipLibCheck', 'false', '--target', 'es2020', '--lib', 'es2020,dom', ...opts, file], app);
  check(t.ok, `types work with ${label}${t.ok ? '' : `: ${t.out.split('\n').filter(Boolean).slice(0, 2).join(' / ').slice(0, 200)}`}`);
}

console.log('Building and playing a game with Vite');
writeFileSync(join(app, 'index.html'), '<!doctype html><html><body><div id="two"></div><div id="three"></div><script type="module" src="./main.ts"></script></body></html>');
writeFileSync(join(app, 'main.ts'), `import { Game, Scene } from 'roar-engine';
import { Game3D, Scene3D } from 'roar-engine/3d';
class Play extends Scene { create() { this.rect(160, 120, 80, 80, '#3ee6b0'); } }
class World extends Scene3D { create() { this.sun(5, 10, 5); this.box(0, 1, 0, 1); this.camera.moveTo(0, 2, 5).lookAt(0, 1, 0); } }
const two = new Game({ width: 320, height: 240, parent: '#two', renderer: 'webgl' });
const three = new Game3D({ width: 320, height: 240, parent: '#three', renderer: 'webgl' });
Promise.all([two.start(Play), three.start(World)]).then(() => { (window as any).ready = { two: two.rendererName, three: three.rendererName, canvases: document.querySelectorAll('canvas').length }; });
`);
const build = tryRun('npx', ['vite', 'build', '--logLevel', 'error'], app);
const dist = join(app, 'dist');
check(build.ok && existsSync(join(dist, 'index.html')), `vite build works${build.ok ? '' : `: ${build.out.slice(0, 200)}`}`);
if (build.ok) {
  const assets = readdirSync(join(dist, 'assets'));
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.css': 'text/css' };
  const server = createServer((req, res) => {
    const p = join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    try { const ext = p.slice(p.lastIndexOf('.')); res.writeHead(200, { 'content-type': TYPES[ext] ?? 'application/octet-stream' }); res.end(readFileSync(p)); }
    catch { res.writeHead(404); res.end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const ready = await page.waitForFunction(() => window.ready, null, { timeout: 30000 }).then((h) => h.jsonValue()).catch(() => null);
  check(!!ready && ready.two === 'webgl' && ready.three === 'webgl' && ready.canvases === 2, `the built 2D and 3D game runs in a browser (${JSON.stringify(ready)})`);
  check(errors.length === 0, `no errors in the built game${errors.length ? `: ${errors[0]}` : ''}`);
  console.log(`  (${assets.length} files in the built game)`);
  await browser.close();
  server.close();
}
console.log(failed ? `\n${failed} check(s) failed.` : '\nThe packed package works in a clean project.');
process.exit(failed ? 1 : 0);
