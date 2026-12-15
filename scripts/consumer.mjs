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
import { chromium, firefox, webkit } from 'playwright';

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

console.log('Files the package refers to');
const pkgDir = join(app, 'node_modules/roar-engine');
const exportsMap = installed.exports;
const targets = [];
function checkExport(v) {
  if (typeof v === 'string') targets.push(v.split('*')[0]);
  else for (const nested of Object.values(v)) checkExport(nested);
}
for (const v of Object.values(exportsMap)) {
  checkExport(v);

}
check(targets.every((t) => existsSync(join(pkgDir, t))), `every file named in "exports" exists (${targets.length})`);
const jsFiles = readdirSync(join(pkgDir, 'dist')).filter((f) => /\.(c?js)$/.test(f));
const missing = [];
for (const f of jsFiles) {
  const text = readFileSync(join(pkgDir, 'dist', f), 'utf8');
  for (const m of text.matchAll(/(?:import\(|from\s*|require\()\s*["'](\.\/[^"']+)["']/g)) if (!existsSync(join(pkgDir, 'dist', m[1]))) missing.push(`${f} → ${m[1]}`);
}
check(missing.length === 0, `every chunk a file loads is in the package (${jsFiles.length} files checked)${missing.length ? `: missing ${missing.slice(0, 3).join(', ')}` : ''}`);
const maps = ['index.js', '3d.js', 'motion.js'].map((f) => join(pkgDir, 'dist', `${f}.map`));
check(maps.every((m) => existsSync(m)), 'source maps are shipped for the three entry points');
// Roar's own files come with their code; third-party files are named but their code is left out (smaller package).
const mapped = maps.filter(existsSync).flatMap((m) => { const j = JSON.parse(readFileSync(m, 'utf8')); return j.sources.map((src, i) => ({ src, has: !!j.sourcesContent?.[i] })); });
const own = mapped.filter((x) => /(^|\/)src\//.test(x.src) && !/node_modules/.test(x.src));
const third = mapped.filter((x) => /node_modules/.test(x.src));
check(own.length > 0 && own.every((x) => x.has) && third.every((x) => !x.has), `source maps: Roar's own code is included (${own.length} files), third-party code is left out (${third.length} files named only)`);

console.log('Importing in Node (as tools such as test runners and server rendering do)');
const esm = tryRun('node', ['--input-type=module', '-e', "const a = await import('roar-engine'); const b = await import('roar-engine/3d'); const c = await import('roar-engine/motion'); console.log(typeof a.Game, typeof b.Game3D, Object.keys(c).length > 0, a.VERSION)"], app);
check(esm.ok && /^function function true \d+\.\d+\.\d+/.test(esm.out.trim()), `ES modules: roar-engine, /3d and /motion import without a browser (${esm.out.trim().slice(0, 60)})`);
const cjs = tryRun('node', ['-e', "const a = require('roar-engine'); const b = require('roar-engine/3d'); require('roar-engine/motion'); console.log(typeof a.Game, typeof b.Game3D)"], app);
check(cjs.ok && cjs.out.trim() === 'function function', `CommonJS: require() works for all three (${cjs.out.trim().slice(0, 60) || cjs.out.slice(0, 120)})`);
const v = tryRun('node', ['-e', "const a = require('roar-engine'); const p = require('roar-engine/package.json'); console.log(a.VERSION === p.version ? 'same' : `VERSION ${a.VERSION} but package ${p.version}`)"], app);
check(v.out.trim() === 'same', `VERSION matches the package version (${v.out.trim()})`);
for (const format of ['module', 'commonjs']) {
  const loadModule = format === 'module' ? 'await import' : 'require';
  const modelling = tryRun('node', ['--input-type=' + format, '-e', `
    const { Scene3D } = ${loadModule}('roar-engine/3d');
    const { extrude, bounds, setInstance } = ${loadModule}('roar-engine/geometry');
    const { shaderSource, starterGraph } = ${loadModule}('roar-engine/studio');
    if (!shaderSource(starterGraph()).fragment.includes('previewLight')) throw Error('Studio entry failed');
    const scene = new Scene3D();
    const plate = scene.shape(extrude({ outer: [[0,0],[2,0],[2,2],[0,2]] }, 1), 3);
    const batch = scene.many('box', 1, () => ({ x: 0, y: 0, z: 0 }));
    setInstance(batch, 0, { x: 10, y: 0, z: 0 });
    if (bounds(plate).min.x !== 3 || bounds(batch).max.x < 10) throw Error('Incorrect world bounds');
  `], app);
  check(modelling.ok, `${format} geometry works with Scene3D ${modelling.out.slice(-450)}`);
}

console.log('TypeScript');
const code = `import { Game, Scene, validateProject, explainExpr, type Issue } from 'roar-engine';
import { extrude, bounds, type Profile } from 'roar-engine/geometry';
import { computeKernel, motionKernel } from 'roar-engine/studio';
export const initialiseKernel = () => computeKernel(motionKernel());
import { createLandscape, TerrainField, type LandscapeQuality } from 'roar-engine/landscape';
import { CharacterControls, TraversalAnimator, type TraversalRig, readAnimationProject, saveAnimationProject, prepareAnimationProject } from 'roar-engine/animation';
import { useRoarExtras, AnimationController, type Ragdoll, type GripOptions, type PhysicalGrip, type AnimationMarker, type PhysicsCharacter, type CharacterCamera, CharacterRig, Game3D, Scene3D, type Finish, type LoadBudget } from 'roar-engine/3d';
class Play extends Scene { create() { this.circle(100, 100, 20, '#3ee6b0'); } update(dt: number) { this.input.axisX() * dt; } }
class World extends Scene3D {
  async create() {
    useRoarExtras(null);
    const profile: Profile = { outer: [[0,0],[1,0],[1,1],[0,1]] };
    const panel = this.shape(extrude(profile, 0.5, 0.05));
    void bounds(panel);
    const quality: LandscapeQuality = 'auto';
    const landscape = await createLandscape(this, { quality, seed: 10 });
    const field: TerrainField = landscape.field;
    landscape.climate.set('mist', 1);
    landscape.update(0.016);
    void field.heightAt(0, 0);
    const { FilmPass } = await this.tool('postprocessing/FilmPass');
    const advanced = await this.advanced();
    const node = new advanced.engine.Node3D();
    advanced.add(node);
    const native = await this.stage();
    native.stage.box().position.x = 1;
    await native.stage.effects(new FilmPass());
    const finish: Finish = { clearcoat: 1 };
    const actor = this.box(0, 1, 0, 1).finish(finish);
    const rig = new CharacterRig(actor);
    if (rig.bones.length) rig.position(rig.bones[0]);
    if (rig.bones.length && actor.animations.length) rig.retargetFrom(rig, actor.animations[0], { name: "Copy" });
    if (rig.bones.length && actor.animations.length) new AnimationController(actor, { run: { clip: actor.animations[0] } }, { bone: rig.bones[0], axes: "xz", apply: d => actor.x += d.x });
    if (actor.animations.length) new AnimationController(actor, { idle: { clip: actor.animations[0] } }).play('idle').pause().seek(0).resume();
    if (rig.bones.length && actor.animations.length) {
      const clip = actor.animations[0];
      const data = readAnimationProject(saveAnimationProject({ version: 1, entry: "idle", states: { idle: { clip } } }));
      (await prepareAnimationProject(actor, data)).start();
      const movement = new AnimationController(actor, { walk: { clip } }).play('walk');
      const motor: PhysicsCharacter = (await this.physics()).character(actor, { traversal: { maxClimb: 1.4 }, onLand: speed => console.log(speed.toFixed(2)) });
      const gripOptions: GripOptions = { mode: 'carry', capacity: 12 };
      const grip: PhysicalGrip | undefined = (await this.physics()).grab(actor, this.box(0, 1, 1, 0.3), gripOptions);
      grip?.release();
      motor.animate(movement, { walk: 'walk', climb: 'walk', swim: 'walk' });
      const poseFor = (bones: TraversalRig) => new TraversalAnimator(actor, bones).update(1 / 60, motor);
      void poseFor;
      const world = await this.physics();
      const connect = () => world.pressureGate(actor, { plate: { x: 1, y: 0, z: 0 }, width: 1, depth: 1, lift: 2 });
      void connect;
      const controls = new CharacterControls();
      const axes = controls.sample(this.input, null);
      motor.move({ x: axes.x, z: axes.y });
      controls.dispose();
      const knockDown = (poses: TraversalAnimator): Ragdoll => world.knockDown(actor, poses.snapshot(), { x: 0, y: 0, z: 2 });
      void knockDown;
      motor.move({ x: 1, jump: true });
      motor.view(this.camera, 'third', 180);
      const chase: CharacterCamera = motor.camera(this.camera, { radius: 0.16 });
      chase.transition({ shoulder: -0.5 }, 0.2);
      chase.lock({ x: 1, y: 2, z: 3 });
      chase.update(1 / 60, 180);
      motor.remove();
      movement.playLayer('arm', { clip, bones: [rig.bones[0]] }).setLayerWeight('arm', 0.5);
      const elapsed: number | undefined = movement.layerTime('arm');
      movement.stopLayer('arm');
      movement.defineBlend('move', [{ clip, speed: 0 }, { clip, speed: 2, direction: 90, rate: 1.5 }]);
      const weights: Readonly<Record<string, number>> = movement.blend('move', 1, 45).blendWeights;
      await movement.configureMachine({
        parameters: { speed: 0 },
        blends: { move: { speed: 'speed' } },
        transitions: [{ from: 'move', to: 'walk', trigger: 'walk' }]
      });
      movement.setParameter('speed', 1).trigger('walk');
      const unsubscribe = movement.onMarker('move', 'step', 0.5, (event: AnimationMarker) => {
        const seconds: number = event.time;
        void seconds;
      });
      unsubscribe();
      void weights;
      void elapsed;
    }
    await this.effect('ssr', { radius: 8, strength: 0.4 });
    await this.cinematic({ ssr: 0.4, ao: 0.6 });
    this.cinematicOff();
    const { bezier } = await this.curves();
    const path = bezier([{x:0,y:0},{x:1,y:1}]);
    await this.sweep([[0,0],[1,0],[0,1]], path);
  }
}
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
  const flags = ['--noEmit', '--strict', '--skipLibCheck', 'false', '--target', 'es2020', '--lib', 'es2020,dom', ...opts, file];
  for (const [version, compiler] of [
    ['7', join(app, 'node_modules/typescript/bin/tsc')],
    ['5.9', join(root, 'scripts/compiler/node_modules/typescript/bin/tsc')],
  ]) {
    const t = tryRun(process.execPath, [compiler, ...flags], app);
    check(t.ok, `TypeScript ${version} works with ${label}${t.ok ? '' : `: ${t.out.split('\n').filter(Boolean).slice(0, 2).join(' / ').slice(0, 200)}`}`);
  }
}

console.log('Building and playing a game with Vite');
writeFileSync(join(app, 'index.html'), '<!doctype html><html><body><div id="two"></div><div id="three"></div><script type="module" src="./main.ts"></script></body></html>');
// A 2D game that loads the 3D part only when it is needed (a dynamic import), as a learner's menu might.
writeFileSync(join(app, 'main.ts'), `import { Game, Scene } from 'roar-engine';
class Play extends Scene { create() { this.rect(160, 120, 80, 80, '#3ee6b0'); } }
const two = new Game({ width: 320, height: 240, parent: '#two', renderer: 'webgl' });
two.start(Play).then(async () => {
  (window as any).twoReady = two.rendererName;
  const { Game3D, Scene3D } = await import('roar-engine/3d');
  class World extends Scene3D { create() { this.sun(5, 10, 5); this.box(0, 1, 0, 1); this.camera.moveTo(0, 2, 5).lookAt(0, 1, 0); } }
  const three = new Game3D({ width: 320, height: 240, parent: '#three', renderer: 'webgl' });
  await three.start(World);
  const canvases = document.querySelectorAll('canvas').length;
  // ROAR-036: both games say when they have been destroyed.
  const before = [two.isDestroyed, three.isDestroyed];
  (window as any).ready = { two: two.rendererName, three: three.rendererName, canvases };
  await three.destroy();
  await two.destroy();
  (window as any).destroyed = { before, after: [two.isDestroyed, three.isDestroyed] };
});
`);
const build = tryRun('npx', ['vite', 'build', '--logLevel', 'error'], app);
const dist = join(app, 'dist');
check(build.ok && existsSync(join(dist, 'index.html')), `vite build works${build.ok ? '' : `: ${build.out.slice(0, 200)}`}`);
if (build.ok) {
  const assets = readdirSync(join(dist, 'assets'));
  // Tree shaking: the first page load (the entry file and what it imports straight away) has no 3D renderer and no
  // physics engine; they arrive only when asked for.
  const indexHtml = readFileSync(join(dist, 'index.html'), 'utf8');
  const entry = /src="\/?(assets\/[^"]+\.js)"/.exec(indexHtml)?.[1];
  const first = new Set([entry]);
  for (const m of indexHtml.matchAll(/href="\/?(assets\/[^"]+\.js)"/g)) first.add(m[1]);
  const firstText = [...first].filter(Boolean).map((f) => readFileSync(join(dist, f), 'utf8')).join('\n');
  const allText = assets.filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(dist, 'assets', f), 'utf8')).join('\n');
  const THREE_D = 'This browser cannot run 3D (WebGL 2 is not available)';
  check(!firstText.includes(THREE_D) && allText.includes(THREE_D), 'tree shaking: the 3D renderer is not in the first load, only in a chunk loaded on demand');
  check(!/AGFzbQ/.test(firstText) && !firstText.includes('rapier'), 'tree shaking: no physics engine in the first load (the game uses none)');
  console.log(`  (first load ${Math.round(firstText.length / 1024)} KB of JavaScript, all chunks ${Math.round(allText.length / 1024)} KB)`);
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.css': 'text/css' };
  const server = createServer((req, res) => {
    const p = join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    try { const body = readFileSync(p); const ext = p.slice(p.lastIndexOf('.')); res.writeHead(200, { 'content-type': TYPES[ext] ?? 'application/octet-stream' }); res.end(body); }
    catch { res.writeHead(404); res.end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  for (const [name, launcher] of [['Chromium', chromium], ['Firefox', firefox], ['WebKit', webkit]]) {
    const browser = await launcher.launch(launcher === chromium ? { executablePath: process.env.CHROME, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } : launcher === firefox ? { headless: !process.env.DISPLAY } : {});
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const ready = await page.waitForFunction(() => window.ready, null, { timeout: 45000 }).then((h) => h.jsonValue()).catch(() => null);
    check(!!ready && ready.two === 'webgl' && ready.three === 'webgl' && ready.canvases === 2, `${name}: the built 2D game runs and loads its 3D part on demand (${JSON.stringify(ready)})`);
    const destroyed = await page.waitForFunction(() => window.destroyed, null, { timeout: 20000 }).then((h) => h.jsonValue()).catch(() => null);
    check(JSON.stringify(destroyed) === JSON.stringify({ before: [false, false], after: [true, true] }), `${name}: Game and Game3D both report isDestroyed (${JSON.stringify(destroyed)})`);
    check(errors.length === 0, `${name}: no errors in the built game${errors.length ? `: ${errors[0]}` : ''}`);
    await browser.close();
  }
  console.log(`  (${assets.length} files in the built game)`);
  server.close();
}
console.log(failed ? `\n${failed} check(s) failed.` : '\nThe packed package works in a clean project.');
process.exit(failed ? 1 : 0);
