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
import { PROBES, OUT } from './probes.mjs';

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

// Hostile projects (see probes.mjs). PROBE and LOOP keep their old names for the tests below.
const PROBE = PROBES.breakout;
const LOOP = PROBES.loop;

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
  // Ready when the dialog has closed and the new project's objects are listed.
  await page.waitForFunction(() => !document.querySelector('[data-testid="new-dialog"]') && document.querySelectorAll('[data-testid="object-list"] li').length > 0, null, { timeout: 15000 });
}

/** Open a project file in the editor and wait until it is really open (its name and first object are shown). */
async function openFile(page, project, name = `${project.name}.roar.json`) {
  // A game still closing (Stop gives it up to 400 ms to free its graphics) must be gone first.
  await page.waitForSelector('[data-testid="stop"]', { state: 'detached', timeout: 5000 }).catch(() => undefined);
  await page.setInputFiles('input[type=file][accept*=json]', { name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
  // Ready when the editor shows this project's name (each test project has its own) and its first object.
  const first = project.scenes.find((sc) => sc.id === project.startScene)?.objects?.[0]?.name;
  await page.waitForFunction(([title, n]) => document.querySelector('input.project-name')?.value === title
    && (!n || [...document.querySelectorAll('[data-testid="object-list"] li')].some((li) => li.textContent.includes(n))), [project.name, first], { timeout: 15000 });
}

async function run(name, launcher, contextOpts, base) {
  console.log(`\n${name}`);
  // Test machines have no graphics card: Chromium uses its software graphics; Firefox needs a (virtual) screen for
  // WebGL, so CI runs the tests inside xvfb-run.
  const browser = await launcher.launch(launcher === chromium ? { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', ...(process.env.PRECISE_MEMORY ? ['--enable-precise-memory-info'] : [])] }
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

    if (launcher === chromium) {
      await page.goto(base + '/rig.html?renderer=webgl');
      await page.click('[data-feature="Stride"]');
      await page.waitForFunction(() => window.roarGame.scene.heroes.every(({ controller }) => controller.finished));
      check(await page.evaluate(() => window.roarGame.scene.heroes.every(({ actor, rig }) =>
        Math.abs(actor.z - 1.2) < 0.0001 && Math.abs(rig.position('mixamorig:Hips').z - actor.z) < 0.01)),
        'both characters move 1.2 units without doubling hip travel');
      check(await page.locator('#steps').textContent() === 'Right foot · 2', 'one stride emits both footsteps in order');
      await page.click('[data-feature="Transfer wave"]');
      await page.waitForFunction(() => {
        const [left, right] = window.roarGame.scene.heroes;
        return left.controller.time > 0 && right.controller.time > 0 &&
          left.actor.player.current.clip.name === 'Wave' &&
          right.actor.player.current.clip.name === 'Transferred Wave';
      });
      await page.click('[data-feature="Walk"]');
      await page.click('[data-feature="Arm wave"]');
      await page.click('[data-feature="Reach"]');
      await page.click('[data-feature="Pause"]');
      const stepsBeforeSeek = await page.locator('#steps').textContent();
      await page.locator('#timeline').fill('0.5');
      await page.waitForFunction(() => {
        const heroes = window.roarGame.scene.heroes;
        return heroes.length === 2 && heroes.every(({ controller, marker, rig }) => {
          const p = rig.position('mixamorig:LeftHand');
          return controller.layerTime('arm') !== undefined && controller.state === 'Walk' && controller.paused && marker.visible &&
            Math.abs(controller.time / controller.duration - 0.5) < 0.001 &&
            Math.hypot(p.x - marker.x, p.y - marker.y, p.z - marker.z) < 0.0001;
        });
      });
      check(await page.locator('#steps').textContent() === stepsBeforeSeek, 'scrubbing emits no footsteps');
      const joints = () => page.evaluate(() => window.roarGame.scene.heroes.map(({ rig }) => {
        const { x, y, z } = rig.position('mixamorig:RightHand');
        const foot = rig.position('mixamorig:RightFoot');
        return [x, y, z, foot.x, foot.y, foot.z];
      }));
      const waving = await joints();
      await page.locator('#wave-weight').fill('0');
      const walking = await joints();
      check(walking.every((pose, i) => Math.hypot(...pose.slice(0, 3).map((v, j) => v - waving[i][j])) > 0.01 &&
        pose.slice(3).every((v, j) => v === waving[i][j + 3])), 'arm blend changes both hands and preserves walking feet');
      await page.locator('#speed').fill('0.5');
      await page.locator('#timeline').fill('0.25');
      await page.locator('#speed').fill('0.75');
      check(await page.evaluate(() => window.roarGame.scene.heroes.every(({ controller }) =>
        controller.paused && controller.blendWeights.Walk === 0.75 && controller.blendWeights.Idle === 0.25 &&
        Math.abs(controller.time / controller.duration - 0.25) < 0.001 &&
        controller.layerTime('arm') !== undefined)), 'speed changes preserve both stride phases and arm layers');
      await page.click('[data-feature="Arm wave"]');
      await page.click('[data-feature="Reach"]');
      await page.click('[data-feature="Pause"]');
      check(await page.evaluate(() => window.roarGame.scene.heroes.every(({ marker, controller }) =>
        !marker.visible && !controller.paused)), 'both rigged characters reach, scrub and resume');

      const waitForState = state => page.waitForFunction(expected =>
        window.roarGame.scene.heroes.every(({ controller }) => controller.state === expected), state);
      await page.click('[data-feature="Greet once"]');
      await waitForState('Greeting');
      await page.locator('#speed').fill('0');
      await waitForState('Idle');
      await page.click('[data-feature="Greet once"]');
      await waitForState('Greeting');
      await page.locator('#speed').fill('0.75');
      await waitForState('Locomotion');
      check(await page.evaluate(() => window.roarGame.scene.heroes.every(({ controller }) =>
        controller.blendWeights.Walk === 0.75)), 'both characters return to idle or walking after greeting');

      await page.check('#procedural');
      await page.click('[data-feature="Reach"]');
      await page.waitForFunction(() => window.roarGame.scene.heroes.every(({ actor, marker, rig }) => {
        const hand = rig.position('mixamorig:LeftHand');
        return actor.z > 0.05 && actor.data.contacts.some(Boolean) &&
          Math.abs(actor.y - window.roarGame.scene.groundAt(actor.x,actor.z)) < 0.0001 &&
          Math.hypot(hand.x-marker.x,hand.y-marker.y,hand.z-marker.z) < 0.0001;
      }));
      await page.locator('#pace').fill('2.5');
      await page.waitForFunction(() => document.querySelector('#contact').textContent.includes('2.5 m/s'));
      await page.click('[data-feature="Pause"]');
      const travel = () => page.evaluate(() => window.roarGame.scene.heroes.map(({ actor }) => actor.z));
      const stopped = await travel();
      await page.locator('#strength').fill('0');
      await page.waitForFunction(() => window.roarGame.scene.heroes.every(({actor}) => !actor.data.contacts.some(Boolean)));
      check((await travel()).every((z,i) => z === stopped[i]), 'procedural terrain walk, reach and blend respect pause');
      await page.uncheck('#procedural');
      check(await page.evaluate(() => window.roarGame.scene.heroes.every(({actor,controller}) =>
        controller.paused && actor.z === 0 && actor.y === 0)), 'leaving terrain restores the flat stage without resuming');
      await page.click('[data-feature="Reach"]');
      await page.click('[data-feature="Pause"]');

      await page.click('a[href="./animator.html"]');
      const previewState = (id) => page.waitForFunction((s) => document.querySelector('#active')?.textContent === s, id);
      await previewState('Idle');
      await page.locator('#controls input').fill('1');
      await previewState('Walk');
      await page.getByRole('button', { name: 'Fire Greet' }).click();
      await previewState('Wave');
      await previewState('Walk');
      check(await page.locator('#board .live strong').textContent() === 'Walk', 'graph follows the preview after a one-shot trigger');

      const walk = page.locator('#board .node').filter({ hasText: 'Walk' });
      const box = await walk.boundingBox();
      await page.mouse.move(box.x + 30, box.y + 30);
      await page.mouse.down();
      await page.mouse.move(box.x + 60, box.y + 50, { steps: 5 });
      await page.mouse.up();
      await page.waitForSelector('#undo:enabled');
      await walk.click();
      await page.getByRole('button', { name: 'Set entry' }).click();
      const entry = (id) => page.waitForFunction((s) => [...document.querySelectorAll('.node')].some((n) =>
        n.querySelector('strong').textContent === s && n.querySelector('small').textContent.startsWith('ENTRY')), id);
      await entry('Walk');
      await page.click('#undo');
      await entry('Idle');
      await page.click('#redo');
      await entry('Walk');
      const downloading = page.waitForEvent('download');
      await page.click('#save');
      const savedGraph = await readFile(await (await downloading).path());
      const graph = JSON.parse(savedGraph);
      check(graph.positions.Walk.x === 475 && graph.positions.Walk.y === 76 && graph.entry === 'Walk',
        'graph export keeps dragged positions and redone entry changes');
      await page.click('#undo');
      await entry('Idle');
      const openGraph = (buffer) => page.setInputFiles('#file', { name: 'graph.json', mimeType: 'application/json', buffer });
      await openGraph(savedGraph);
      await entry('Walk');
      graph.states.Walk.clip = 'unknown-clip';
      await openGraph(Buffer.from(JSON.stringify(graph)));
      await page.waitForSelector('#status.error');
      check((await walk.textContent()).includes('ENTRY') && await page.locator('.node').count() === 3,
        'opening an incompatible animation preserves the reloaded graph');

      await page.locator('.node').filter({ hasText: 'Idle' }).click();
      await page.locator('#scrub').fill('0.5');
      await page.locator('#components input').first().fill('0.123');
      await page.click('#putKey');
      await page.waitForSelector('#resetTrack:enabled');
      await page.fill('#eventName', 'Heel');
      await page.click('#putMarker');
      await page.waitForSelector('#ticks .flag');
      const exporting = page.waitForEvent('download');
      await page.click('#save');
      const timelineFile = await readFile(await (await exporting).path());
      const timeline = JSON.parse(timelineFile);
      check(timeline.version === 2 && timeline.tracks[0].times.includes(0.5) &&
        timeline.tracks[0].values.includes(0.123) && timeline.markers[0].name === 'Heel',
        'timeline saves a key and marker at the scrubbed pose');
      await page.click('#dropKey');
      await page.waitForSelector('#dropKey:disabled');
      await page.selectOption('#markers', '0');
      await page.click('#dropMarker');
      await page.waitForSelector('#ticks .flag', { state: 'detached' });
      await page.click('#resetTrack');
      await page.waitForSelector('#resetTrack:disabled');
      await openGraph(timelineFile);
      await page.locator('.node').filter({ hasText: 'Idle' }).click();
      await page.waitForSelector('#ticks .flag');
      await page.selectOption('#markers', '0');
      check(await page.locator('#pause').textContent() === 'Resume' &&
        Math.abs(Number(await page.locator('#components input').first().inputValue()) - 0.123) < 0.00001,
        'reopened marker seeks to the edited pose and pauses playback');

      await page.click('#smooth');
      await page.waitForFunction(() => document.querySelector('#mode').textContent.includes('CUBICSPLINE'));
      await page.selectOption('#snap', '30');
      await page.locator('#curve').scrollIntoViewIfNeeded();
      const chart = await page.locator('#curve').boundingBox();
      const seconds = Number(await page.locator('#scrub').getAttribute('max'));
      const px = (s) => chart.x + 24 + (chart.width - 48) * s / seconds;
      await page.mouse.click(px(0.5), chart.y + 22);
      await page.mouse.move(px(0.5 + (seconds - 0.5) / 3), chart.y + 22);
      await page.mouse.down();
      await page.mouse.move(px(0.5 + (seconds - 0.5) / 3), chart.y + 64, { steps: 4 });
      await page.mouse.up();
      await page.waitForFunction(() => document.querySelector('#selection').textContent === '0 selected');
      await page.mouse.move(px(0.5), chart.y + 22);
      await page.mouse.down();
      await page.mouse.move(px(0.701), chart.y + 22, { steps: 4 });
      await page.mouse.up();
      await page.waitForFunction(() => Math.abs(document.querySelector('#scrub').valueAsNumber - 0.7) < 0.001);
      await page.mouse.click(px(Number(await page.locator('#keys option').nth(1).getAttribute('value'))), chart.y + 188);
      await page.keyboard.down('Shift');
      await page.mouse.click(px(0.7), chart.y + 22);
      await page.keyboard.up('Shift');
      check(await page.locator('#selection').textContent() === '2 selected', 'curve supports multi-selection');
      await page.click('#copyKeys');
      await page.locator('#scrub').fill('1');
      await page.click('#pasteKeys');
      await page.waitForFunction(() => document.querySelector('#keys').options.length === 6);
      await page.fill('#duration', '4');
      await page.click('#retime');
      await page.waitForFunction((length) => Math.abs(document.querySelector('#inspector input[type=number]').valueAsNumber - length / 4) < 0.001, seconds);
      const curveDownload = page.waitForEvent('download');
      await page.click('#save');
      const curveFile = await readFile(await (await curveDownload).path());
      const curves = JSON.parse(curveFile);
      check(curves.version === 3 && curves.tracks[0].interpolation === 'CUBICSPLINE' &&
        curves.tracks[0].values[15] < 0 && curves.tracks[0].times.length === 5,
        'cubic handles, snapped dragging and pasted keys survive export');
      await page.click('#resetTrack');
      await page.waitForSelector('#resetTrack:disabled');
      await openGraph(curveFile);
      await page.locator('.node').filter({ hasText: 'Idle' }).click();
      await page.waitForSelector('#resetTrack:enabled');
      check(await page.locator('#interpolation').inputValue() === 'CUBICSPLINE', 'curve project reopens');
      page.once('dialog', (dialog) => dialog.accept());
      await page.setInputFiles('#modelFile', join(root,'models/rig/a-pose-hero-rigged.glb'));
      await page.waitForFunction(() => document.querySelector('#modelName').textContent === 'a-pose-hero-rigged.glb');
      check(await page.locator('#undo').isDisabled(), 'local GLB starts a fresh graph');

      await page.click('#rigStudio summary');
      await page.waitForSelector('#joints');
      check(await page.locator('#boneTree button').count() > 10, 'Rig Studio lists the character skeleton');
      await page.locator('#scrub').fill('0.5');
      await page.locator('#angles input').first().fill('70');
      await page.fill('#limit', '25');
      await page.click('#applyBone');
      const angle = () => page.locator('#angles input').first().evaluate(input => input.valueAsNumber);
      check(Math.abs(await angle() - 25) < 0.001, 'manual joint changes respect angle limits');
      const savingPose = page.waitForEvent('download');
      await page.click('#savePose');
      const poseBytes = await readFile(await (await savingPose).path());
      await page.click('#mirror');
      await page.locator('#boneTree button[title="mixamorig:RightHand"]').click();
      check(Math.abs(await angle() - 25) < 0.001, 'mirror exchanges the two hands');
      await page.click('#rest');
      await page.locator('#boneTree button[title="mixamorig:LeftHand"]').click();
      await page.setInputFiles('#poseFile', {name:'pose.json',mimeType:'application/json',buffer:poseBytes});
      await page.waitForFunction(() => document.querySelector('#rigNote').textContent === 'Pose loaded.');
      check(Math.abs(await angle() - 25) < 0.001, 'pose file restores a bone after a reset');
      await page.setInputFiles('#poseFile', {name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{"format":"roar-pose-1","bones":{}}')});
      await page.waitForFunction(() => document.querySelector('#rigNote').textContent.includes('skeleton'));
      check(Math.abs(await angle() - 25) < 0.001, 'invalid pose leaves the current joint unchanged');
      const poseTime = await page.locator('#scrub').inputValue();
      await page.click('#recordPose');
      await page.waitForSelector('#undo:enabled');
      const poseProject = page.waitForEvent('download');
      await page.click('#save');
      const recorded = await readFile(await (await poseProject).path());
      const recordedGraph = JSON.parse(recorded);
      check(recordedGraph.tracks.some(t => t.node.endsWith('LeftHand') && t.path === 'rotation'), 'pose recorded as timeline keys');
      await openGraph(recorded);
      await page.waitForFunction(() => document.querySelector('#pause').textContent === 'Pause');
      await page.locator('#scrub').fill(poseTime);
      await page.click('#poseFrame');
      check(Math.abs(await angle() - 25) < 0.001, 'reopened graph reproduces the recorded angle');
      await page.locator('#goal input').first().fill('0.3');
      await page.click('#reach');
      check((await page.locator('#rigNote').textContent()).includes('Target'), 'IK handles a world target');
      await page.getByLabel('Mask mixamorig:LeftArm',{exact:true}).check();
      await page.selectOption('#maskClip','Wave');
      await page.click('#applyMask');
      await page.waitForFunction(() => document.querySelector('#pause').textContent === 'Pause');
      const maskDownload = page.waitForEvent('download');
      await page.click('#save');
      const masked = JSON.parse(await readFile(await (await maskDownload).path()));
      check(masked.layers.Studio.bones[0] === 'mixamorig:LeftArm', 'visual mask is saved with the graph');
      await page.click('#clearMask');
      await page.setInputFiles('#donor', join(root,'models/rig/t-pose-hero-rigged.glb'));
      await page.waitForSelector('#transfer:enabled');
      await page.selectOption('#sourceClip','Wave');
      await page.fill('#transferName','Studio Wave');
      await page.click('#transfer');
      await page.waitForFunction(() => document.querySelector('#active').textContent === 'Studio Wave');
      check(await page.locator('#board .node').filter({hasText:'Studio Wave'}).count() === 1, 'retargeted clip plays on the other rig');

      await page.fill('#move-strideScale', '1.25');
      await page.fill('#move-weight', '0.75');
      await page.click('#applyMovement');
      await page.waitForFunction(() => document.querySelector('#pause').textContent === 'Pause');
      const exportingMovement = page.waitForEvent('download');
      await page.click('#save');
      const presetFile = await readFile(await (await exportingMovement).path());
      check(JSON.parse(presetFile).locomotion.strideScale === 1.25, 'Rig Studio exports movement settings');
      await page.goto(base + '/rig.html?renderer=webgl');
      await page.check('#procedural');
      await page.locator('#pace').fill('0');
      await page.setInputFiles('#movementFile', {name:'settings.json',mimeType:'application/json',buffer:presetFile});
      await page.waitForFunction(() => document.querySelector('#preset').textContent.includes('Loaded'));
      check(await page.locator('#strength').inputValue() === '0.75', 'terrain walk loads the saved pose weight');
      await page.locator('#direction').fill('90');
      await page.waitForFunction(() => window.roarGame.scene.heroes.every(({actor})=>Math.abs(actor.ry-90)<0.01));
      await page.click('#jump');
      const gaitState = state => page.waitForFunction(expected => window.roarGame.scene.heroes.every(({actor})=>actor.data.gait===expected),state);
      await gaitState('jump');
      await gaitState('idle');
      check(await page.evaluate(() => window.roarGame.scene.heroes.every(({actor})=>
        Math.abs(actor.y-window.roarGame.scene.groundAt(actor.x,actor.z))<0.0001)), 'both characters pivot, jump and return to terrain');

      await page.goto(base + '/character.html');
      await page.waitForFunction(() => window.roarGame?.scene?.motor?.grounded);
      await page.keyboard.press('v');
      await page.waitForFunction(() => window.roarGame.scene.shoulder < 0);
      await page.keyboard.press('z');
      await page.waitForFunction(() => window.roarGame.scene.chase.distance < 3.4);
      await page.keyboard.press('l');
      await page.waitForFunction(() => window.roarGame.scene.locked);
      check(await page.locator('#shot').innerText().then(s => s.includes('Platform lock') && s.includes('left')),
        'character camera changes shoulder, zooms and locks onto the platform');
      await page.click('#reset');
      await page.keyboard.down('Shift');
      await page.keyboard.down('w');
      await page.waitForFunction(() => window.roarGame.scene.motor.state === 'sprint');
      await page.keyboard.up('Shift');
      await page.waitForFunction(() => window.roarGame.scene.hero.y > 0.28);
      await page.waitForFunction(() => window.roarGame.scene.hero.z < -2.2 && window.roarGame.scene.motor.wall);
      await page.keyboard.down('c');
      await page.waitForFunction(() => window.roarGame.scene.hero.z < -2.92);
      await page.keyboard.up('w');
      await page.keyboard.up('c');
      await page.waitForFunction(() => {
        const s = window.roarGame.scene;
        return s.chase.blocked && s.chase.distance < 0.55 && !s.hero.visible;
      });
      check(await page.evaluate(() => !window.roarGame.scene.first), 'the beam retracts the camera and hides the model at close range');
      await page.click('#view');
      await page.waitForFunction(() => window.roarGame.scene.first && !window.roarGame.scene.hero.visible);
      check(await page.evaluate(() => window.roarGame.scene.motor.crouched), 'character sprints up steps and stays crouched under the beam');
      await page.keyboard.down('w');
      await page.waitForFunction(() => window.roarGame.scene.hero.z < -4.85 && !window.roarGame.scene.motor.crouched);
      await page.keyboard.up('w');
      await page.click('#view');
      await page.waitForFunction(() => window.roarGame.scene.hero.visible && window.roarGame.scene.motor.grounded);
      await page.keyboard.press('Space');
      await page.waitForFunction(() => window.roarGame.scene.motor.state === 'jump');
      await page.waitForFunction(() => window.roarGame.scene.motor.grounded);
      check(await page.locator('#impact').textContent() !== 'Ready', 'camera switches, jump and landing work in the character course');

      await page.selectOption('#station', '10');
      await page.waitForFunction(() => window.roarGame.scene.hero.x > 9 && window.roarGame.scene.motor.grounded);
      await page.keyboard.down('f');
      await page.keyboard.down('w');
      await page.waitForFunction(() => window.roarGame.scene.motor.state === 'vault');
      await page.waitForFunction(() => window.roarGame.scene.motor.state === 'climb');
      await page.waitForFunction(() => window.roarGame.scene.hero.y > 1.2 && window.roarGame.scene.motor.grounded);
      await page.keyboard.up('w');
      await page.keyboard.up('f');
      check(await page.evaluate(() => window.roarGame.scene.hero.z < -1), 'vault clears the rail and climb reaches the ledge');

      await page.selectOption('#station', '16');
      await page.waitForFunction(() => window.roarGame.scene.hero.x > 15);
      await page.keyboard.down('w');
      await page.keyboard.down('f');
      await page.waitForFunction(() => window.roarGame.scene.motor.state === 'ladder');
      await page.keyboard.up('w');
      await page.waitForFunction(() => window.roarGame.scene.hero.y > 2.4);
      await page.keyboard.down('g');
      await page.waitForFunction(() => window.roarGame.scene.hero.y < 1.5);
      await page.keyboard.up('g');
      await page.keyboard.up('f');
      check(await page.evaluate(() => window.roarGame.scene.hero.x > 15), 'ladder supports ascent and descent');
      await page.selectOption('#station', '22');
      await page.waitForFunction(() => window.roarGame.scene.hero.x > 21);
      await page.keyboard.down('w');
      await page.waitForFunction(() => window.roarGame.scene.motor.state === 'swim');
      await page.keyboard.up('w');
      await page.waitForFunction(() => window.roarGame.scene.hero.y > 0.9);
      await page.keyboard.down('g');
      await page.waitForFunction(() => window.roarGame.scene.hero.y < 0.3 && window.roarGame.scene.motor.state === 'dive');
      await page.keyboard.up('g');
      await page.waitForFunction(() => window.roarGame.scene.hero.y > 0.9);
      await page.waitForFunction(() => {
        const s = window.roarGame.scene;
        return s.motor.state === 'swim' && s.poses.rig.position('mixamorig:Head').y > 2.3;
      });
      check(await page.evaluate(() => {
        const s = window.roarGame.scene;
        return s.poses.rig.position('mixamorig:LeftFoot').y < 2.3;
      }), 'character dives and resurfaces with head above water and feet below');
      const visitProp = async (station, prompt) => {
        await page.selectOption('#station', station);
        await page.waitForFunction(text => {
          const s = window.roarGame.scene;
          return s.motor.grounded && s.motor.state === 'idle' && s.actions.prompt === text;
        }, prompt);
      };
      await visitProp('-10', 'Pick up');
      await page.keyboard.press('h');
      await page.waitForFunction(() => window.roarGame.scene.actions.current?.object.y > 1);
      await page.click('#interact');
      await page.waitForFunction(() => !window.roarGame.scene.actions.current);
      await page.waitForFunction(() => window.roarGame.scene.actions.nearby?.object.y < 0.21);
      check(true, 'parcel lifts and drops under gravity');
      await page.keyboard.press('j');
      await page.waitForFunction(() => window.roarGame.scene.motor.balance < 0.7);
      await page.waitForFunction(() => window.roarGame.scene.motor.balance === 1);
      check(true, 'character recovers balance after a stumble');
      await visitProp('-15', 'Push or pull');
      await page.click('#interact');
      await page.keyboard.down('w');
      await page.waitForFunction(() => window.roarGame.scene.actions.current?.object.z < 3.95);
      await page.keyboard.up('w');
      await page.keyboard.down('s');
      await page.waitForFunction(() => window.roarGame.scene.actions.current?.object.z > 4.15);
      await page.keyboard.up('s');
      await page.click('#interact');
      check(await page.evaluate(() => !window.roarGame.scene.actions.current), 'crate moves both ways and releases');
      await visitProp('-20', 'Sit down');
      const hipY = await page.evaluate(() => window.roarGame.scene.poses.rig.position('mixamorig:Hips').y);
      await page.click('#interact');
      await page.waitForFunction(y => window.roarGame.scene.poses.rig.position('mixamorig:Hips').y < y - 0.35, hipY);
      await page.click('#interact');
      await page.waitForFunction(y => window.roarGame.scene.poses.rig.position('mixamorig:Hips').y > y - 0.08, hipY);
      check(await page.evaluate(() => window.roarGame.scene.hero.z > 4.9), 'character sits down and stands clear of the bench');
      await visitProp('-25', 'Open door');
      await page.click('#interact');
      await page.waitForFunction(() => window.roarGame.scene.actions.prompt === 'Close door');
      await page.click('#interact');
      await page.waitForFunction(() => window.roarGame.scene.actions.prompt === 'Open door');
      check(true, 'door swings open and closes again');
      await page.keyboard.down('w');
      await page.waitForFunction(() => window.roarGame.scene.motor.wall);
      await page.keyboard.up('w');
      check(await page.evaluate(() => window.roarGame.scene.hero.z > 4.7), 'closed panel blocks the character');
      await page.click('#reset');
      await page.waitForFunction(() => {
        const s = window.roarGame.scene;
        return s.hero.z > 4.95 && s.motor.grounded && s.motor.state === 'idle';
      });
      await page.click('#interact');
      await page.waitForFunction(() => window.roarGame.scene.actions.prompt === 'Close door');
      await page.keyboard.down('w');
      await page.waitForFunction(() => window.roarGame.scene.hero.z < 3.3);
      await page.keyboard.up('w');
      check(true, 'open doorway lets the character pass');
      await visitProp('6.5', 'Push or pull');
      await page.keyboard.press('h');
      await page.waitForFunction(() => window.roarGame.scene.actions.current?.kind === 'push');
      await page.keyboard.down('w');
      await page.waitForFunction(() => window.roarGame.scene.gate.pressed);
      await page.keyboard.up('w');
      await page.keyboard.press('h');
      await page.waitForFunction(() => {
        const s = window.roarGame.scene;
        return !s.actions.current && s.gate.pressed && s.gate.progress === 1;
      });
      check(true, 'pushing a crate onto the plate opens the pressure gate');
      await page.selectOption('#station', '-6.5');
      await page.waitForFunction(() => {
        const s = window.roarGame.scene;
        return s.hero.x === -6.5 && s.motor.grounded && s.motor.state === 'idle';
      });
      await page.keyboard.press('k');
      await page.waitForFunction(() => {
        const s = window.roarGame.scene;
        return s.motor.ragdoll?.pose.hips.y < 0.45 && s.poses.rig.position('mixamorig:Head').y < 0.8;
      });
      // Wait for the first bounce to finish even on a slow software renderer.
      await page.evaluate(async () => {
        const motor = window.roarGame.scene.motor;
        let last = motor.ragdoll.pose;
        for (let stable = 0, frames = 0; stable < 5; frames++) {
          if (frames > 480) throw Error('Ragdoll did not settle');
          await new Promise(resolve => requestAnimationFrame(resolve));
          const next = motor.ragdoll.pose;
          if (last === next) continue;
          stable = Math.abs(last.hips.y - next.hips.y) < 0.005 ? stable + 1 : 0;
          last = next;
        }
      });
      await page.click('#fall');
      await page.waitForFunction(() => {
        const s = window.roarGame.scene;
        return !s.motor.ragdoll && s.motor.grounded && s.poses.rig.position('mixamorig:Head').y > 1.1;
      });
      const startZ = await page.evaluate(() => window.roarGame.scene.hero.z);
      await page.keyboard.down('w');
      await page.waitForFunction(z => window.roarGame.scene.hero.z < z - 0.4, startZ);
      await page.keyboard.up('w');
      check(true, 'ragdoll stands and resumes walking');
      const originalSize = page.viewportSize();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.click('#reset');
      await page.waitForFunction(() => window.roarGame.scene.motor.grounded && window.roarGame.scene.hero.z > 4.9);
      const touchSession = await page.context().newCDPSession(page);
      const touchAt = async (selector, id, y = 0.5) => {
        const rect = await page.locator(selector).boundingBox();
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height * y, id };
      };
      const moveTouch = await touchAt('#stick', 1, 0.08);
      const sprintTouch = await touchAt('[data-key="ShiftLeft"]', 2);
      const sendTouch = (type, ...touchPoints) => touchSession.send('Input.dispatchTouchEvent', { type, touchPoints });
      await sendTouch('touchStart', moveTouch);
      await sendTouch('touchStart', moveTouch, sprintTouch);
      await page.waitForFunction(() => window.roarGame.scene.motor.state === 'sprint');
      await sendTouch('touchCancel');
      await page.waitForFunction(() => window.roarGame.scene.motor.state === 'idle');
      check(await page.locator('#controls .held').count() === 0, 'touch movement and sprint release on cancellation');
      await sendTouch('touchStart', moveTouch);
      await page.waitForFunction(() => window.roarGame.scene.motor.state === 'walk');
      await page.evaluate(() => document.querySelector('#reset').click());
      await page.waitForFunction(() => {
        const s = window.roarGame.scene;
        return s.motor.grounded && s.motor.state === 'idle' && s.hero.z > 4.9;
      });
      await sendTouch('touchEnd');
      check(true, 'reset releases the touch stick while a finger is down');
      await page.click('#fall');
      await page.waitForFunction(() => window.roarGame.scene.motor.ragdoll?.state === 'fallen');
      await visitProp('-10', 'Pick up');
      check(await page.evaluate(() => {
        const s = window.roarGame.scene;
        return !s.motor.ragdoll && !s.actions.current && s.hero.x < -9.9;
      }), 'switching station during a fall restores the character');
      await touchSession.detach();
      await page.setViewportSize(originalSize);
      await page.setViewportSize({ width: 640, height: 400 });
      await page.goto(base + '/geometry.html');
      await page.waitForFunction(() => window.roarGame?.scene?.objects?.length === 2);
      const labCounts = () => page.evaluate(() => {
        const s = window.roarGame.scene;
        return [s.actors.length, s.world.children.length, s.owned.size].join('/');
      });
      const originalCounts = await labCounts();
      await page.click('#bounds');
      await page.click('[data-model="sweep"]');
      check(await page.evaluate(() => window.roarGame.scene.objects.length === 3 &&
        document.querySelector('output').textContent.includes('Hollow')), 'hollow sweep with bounds');
      await page.click('#wire');
      await page.click('[data-model="surface"]');
      check(await page.evaluate(() => window.roarGame.scene.objects.length === 6 &&
        window.roarGame.scene.wire), 'weighted patch with points, lines and wireframe');
      await page.click('#wire');
      await page.click('#bounds');
      await page.click('[data-model="plate"]');
      check(await labCounts() === originalCounts, 'Geometry Lab releases previous actors and meshes');

      await page.goto(base + '/landscape.html');
      await page.waitForFunction(() => window.roarGame?.scene?.landscape?.trees > 0, null, { timeout: 60000 });
      await page.selectOption('#detail', 'high');
      const high = await page.evaluate(() => {
        const s = window.roarGame.scene, land = s.landscape;
        land.update(0);
        return { trees: land.trees, grass: land.blades, depth: land.depthAt(3,14),
          error: Math.abs(s.groundAt(1,2) - land.field.heightAt(1,2)) };
      });
      check(high.trees > 0 && high.grass > 0 && high.depth > 0 && high.error < 0.001,
        'landscape terrain and underwater depth agree with the playable world');
      await page.selectOption('#detail', 'low');
      await page.click('[data-weather="storm"]');
      const low = await page.evaluate(() => {
        const land = window.roarGame.scene.landscape;
        land.update(2);
        return { trees: land.trees, grass: land.blades, rain: land.climate.rain, waves: land.water.obj.material.waves };
      });
      check(low.trees < high.trees && low.grass < high.grass && low.rain === 1 && low.waves > 1,
        'low detail reduces vegetation while storm conditions increase waves');
      await page.setViewportSize(originalSize);

      await page.goto(base + '/studio.html');
      await page.waitForFunction(() => document.querySelector('output')?.textContent === 'Drag to orbit');
      await page.click('#edit');
      await page.waitForFunction(() => document.querySelector('output')?.textContent === 'Drag to orbit');
      check(await page.locator('#surface').isVisible(), 'built Shape Studio opens the native material editor');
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
      // Hold the key (holding it for a while is the input being tested), until the player has moved or 3 seconds pass.
      await page.keyboard.down('ArrowRight');
      await frame.waitForFunction((x0) => window.roarGame.scene.named.get('Player').x > x0 + 20, x0, { timeout: 3000, polling: 50 }).catch(() => undefined);
      await page.keyboard.up('ArrowRight');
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
      // A project from someone else asks first; then about 25 ways out are tried and every one must fail.
      const open = async (project) => {
        await openFile(page, project);
        await page.click('[data-testid="play"]');
        const asked = await page.locator('[data-testid="play-ask"]').count() === 1;
        await page.click('[data-testid="play-ok"]');
        return asked;
      };
      const results = new Map();
      const outside = [];
      const onConsole = (m) => { const r = /\[Roar\.js\] P (\w+) (OPEN|blocked)/.exec(m.text()); if (r) results.set(r[1], r[2]); };
      const onResponse = (r) => { if (r.url().startsWith(OUT)) outside.push(r.url()); };
      page.on('console', onConsole);
      ctx.on('response', onResponse);
      const editorUrl = page.url();
      probing = true;
      check(await open(PROBE), 'an opened file with code asks before playing');
      for (let t = 0; t < 20000 && !results.has('done'); t += 250) await page.waitForTimeout(250);
      // A fixed watch window on purpose: this checks that nothing *else* happens afterwards (no late request).
      await page.waitForTimeout(1000);
      results.delete('done');
      const open_ = [...results].filter(([, v]) => v === 'OPEN').map(([k]) => k);
      check(results.size >= 24 && open_.length === 0, `${results.size} break-out attempts all blocked${open_.length ? ` — OPEN: ${open_.join(', ')}` : ''}`);
      check(outside.length === 0, `nothing reached the outside world${outside.length ? `: ${outside.join(', ')}` : ''}`);
      check(page.url() === editorUrl, 'the game could not move the editor to another page');
      check(await page.title() !== 'hacked' && await page.locator('.play-console img').count() === 0, 'fake messages are shown as text, never as HTML');
      await page.click('[data-testid="stop"]');
      page.off('console', onConsole);
      ctx.off('response', onResponse);
      await page.waitForTimeout(300);   // the end of the same watch window
      probing = false;

      // Endless recursion: the error is shown and the game keeps running.
      await open(PROBES.recursion);
      let rec = '';
      for (let t = 0; t < 10000 && !/call stack|too much recursion|recursion/i.test(rec); t += 250) { await page.waitForTimeout(250); rec = (await page.locator('.play-console').allInnerTexts()).join(' '); }
      check(/call stack|too much recursion|recursion/i.test(rec) && !!(await playing(page, 3000)), 'endless recursion is reported and the game keeps running');
      await page.click('[data-testid="stop"]');

      // Objects made for ever: the scene's object limit stops them with a clear message.
      await open(PROBES.objects);
      let objs = '';
      for (let t = 0; t < 30000 && !/already has/.test(objs); t += 500) { await page.waitForTimeout(500); objs = (await page.locator('.play-console').allInnerTexts()).join(' '); }
      check(/already has 200,000 objects/.test(objs), 'making objects for ever stops at the object limit with a clear message');
      await page.click('[data-testid="stop"]');

      // A flood of messages to the editor: the editor stops the game.
      probing = true;
      await open(PROBES.flood);
      await page.waitForSelector('[data-testid="play-stopped"]', { timeout: 15000 }).catch(() => undefined);
      check(/too many messages/.test(await page.locator('[data-testid="play-stopped"]').innerText().catch(() => '')), 'a flood of messages is stopped');
      await page.click('[data-testid="stop"]');

      // The game navigates its own frame away: the editor stops it.
      await open(PROBES.navigate);
      await page.waitForSelector('[data-testid="play-stopped"]', { timeout: 15000 }).catch(() => undefined);
      check(/open another page/.test(await page.locator('[data-testid="play-stopped"]').innerText().catch(() => '')), 'a game that leaves its page is stopped');
      await page.click('[data-testid="stop"]');
      probing = false;

      // Too much memory: stopped by the editor. Only Chromium tells pages their memory use, and only accurately with
      // --enable-precise-memory-info (PRECISE_MEMORY=1); normal Chrome reports it too coarsely to catch a fast leak.
      if (launcher === chromium && process.env.PRECISE_MEMORY) {
        await page.evaluate(() => { window.__roarHeapLimitMB = 300; });
        await open(PROBES.memory);
        await page.waitForSelector('[data-testid="play-stopped"]', { timeout: 40000 }).catch(() => undefined);
        check(/more than 300 MB/.test(await page.locator('[data-testid="play-stopped"]').innerText().catch(() => '')), 'a game that fills the memory is stopped');
        await page.click('[data-testid="stop"]');
        await page.evaluate(() => { delete window.__roarHeapLimitMB; });
      } else console.log('  – memory limit: skipped (needs Chromium with precise memory reporting: PRECISE_MEMORY=1)');

      // A script with a loop that never ends: the loop is stopped, the game keeps going and Stop still works.
      const LOOP = { ...PROBE, name: 'Loop', scenes: [{ ...PROBE.scenes[0], script: 'let n = 0; function update(dt) { n++; if (n === 30) { while (true) {} } }' }] };
      await openFile(page, LOOP, 'loop.roar.json');
      await page.click('[data-testid="play"]');
      await page.click('[data-testid="play-ok"]');
      let said = '';
      for (let t = 0; t < 15000 && !/loop ran/.test(said); t += 500) { await page.waitForTimeout(500); said = (await page.locator('.play-console').allInnerTexts()).join(' '); }
      check(/loop ran for more than/.test(said) && /switched off/.test(said), 'a loop that never ends is stopped and explained');
      const lf = await playing(page, 5000);
      const ticking = lf ? await lf.evaluate(() => new Promise((r) => { let k = 0; const f = () => (++k < 10 ? requestAnimationFrame(f) : r(true)); requestAnimationFrame(f); })) : false;
      check(ticking === true, 'the game keeps running after the loop was stopped');
      await page.click('[data-testid="stop"]');
      // Stop first lets the game free its graphics (at most 400 ms), then closes the frame.
      await page.waitForSelector('[data-testid="play-area"]', { state: 'detached', timeout: 2000 }).catch(() => undefined);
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
      await openFile(page, LOOP, 'loop.roar.json');
      await page.click('text=Export');
      await page.click('[data-testid="kind-zip"]');
      await page.waitForSelector('[data-testid="export-download"]:not([disabled])', { timeout: 15000 });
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

      // The AI key: kept only in the page's memory unless "Remember" is ticked, never in exports, gone after Forget.
      const FAKE = 'sk-ant-test-0000-not-a-real-key-0000';
      await newGame(page, 'catcher');
      await page.click('[data-testid="tab-events"]');
      await page.click('[data-testid="ai-open"]');
      await page.fill('[data-testid="ai-key"]', FAKE);
      await page.fill('[data-testid="ai-request"]', 'x');
      const stored = () => page.evaluate((k) => JSON.stringify({ ...localStorage }).includes(k) || JSON.stringify({ ...sessionStorage }).includes(k), FAKE);
      check(!(await stored()), 'an AI key that is not remembered is not in the browser storage');
      await page.click('[data-testid="tab-scene"]');
      await page.click('text=Export');
      await page.click('[data-testid="kind-zip"]');
      const kd = await Promise.all([page.waitForEvent('download'), page.click('[data-testid="export-download"]')]).then(([d]) => d);
      const kz = await readFile(await kd.path());
      const kfiles = unzipSync(new Uint8Array(kz));
      check(!Object.values(kfiles).some((v) => strFromU8(v).includes(FAKE)), 'the AI key is never in an exported game');
      await page.click('[data-testid="export-dialog"] .modal-head button');
      await page.click('[data-testid="tab-events"]');
      if (!(await page.locator('[data-testid="ai-panel"]').count())) await page.click('[data-testid="ai-open"]');
      await page.check('[data-testid="ai-remember"]');
      await page.fill('[data-testid="ai-request"]', 'x');
      await page.click('[data-testid="ai-go"]');           // remembering is saved when the helper is used
      await page.waitForFunction((k) => localStorage.getItem('roar-ai-key') === k, FAKE, { timeout: 5000 }).catch(() => undefined);
      check(await page.evaluate((k) => localStorage.getItem('roar-ai-key') === k, FAKE), 'a remembered key is kept (with the warning shown)');
      await page.click('[data-testid="ai-forget"]');
      check(!(await stored()), 'Forget key removes it');
      await page.click('[data-testid="tab-scene"]');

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
    check(false, `${name} stopped: ${e.message.split('\n').slice(0, 3).join(' / ')}`);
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
