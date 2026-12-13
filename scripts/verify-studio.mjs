import { readFile } from 'node:fs/promises';
import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';
const browser = process.env.WEBKIT
  ? await webkit.launch()
  : await chromium.launch({
      executablePath: process.env.CHROME,
      args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
    });
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  const errors = [],
    requests = [];
  page.on('request', (r) => requests.push(r.url()));
  page.on('pageerror', (e) => {
    console.error(e);
    errors.push(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') {
      console.error(m.text());
      errors.push(m.text());
    }
  });
  await page.goto((process.env.BASE || 'http://127.0.0.1:8080') + (process.env.CORE_ONLY ? '/studio.html' : '/studio.html?lab=1'));
  await page.waitForFunction(() => document.querySelector('output').textContent === 'Drag to orbit', null, {
    timeout: 15000,
  });
  for (const ext of ['GLB', 'OBJ', 'PLY', 'STL', 'VTK']) {
    await page.selectOption('#format', ext);
    const download = page.waitForEvent('download', { timeout: 10000 });
    await page.click('#save');
    const file = await download;
    assert.ok(file.suggestedFilename().endsWith('.' + ext.toLowerCase()));
    assert.equal(await file.failure(), null);
  }
  await page.click('#spin');
  await page.click('#wire');
  await page.click('#wire');
  for (let i = 1; i <= (process.env.CORE_ONLY ? 5 : 6); i++) {
    await page.selectOption('select[aria-label=Model]', { index: i });
    await page.waitForTimeout(180);
  }
  if(!process.env.CORE_ONLY)await page.waitForFunction(() => document.querySelector('output').textContent === 'Parabolic flight');
  await page.click('#spin');
  await page.waitForTimeout(400);
  for (const i of [7, 8, 9, 10, 11, 12]) {
    await page.selectOption('select[aria-label=Model]', { index: i });
    await page.waitForFunction(
      (i) => document.querySelector('output').textContent === (i === 9 ? 'Live stage' : 'Drag to orbit'),
      i,
      { timeout: 12000 },
    );
    await page.waitForTimeout(200);
  }
  const exported = page.waitForEvent('download', {timeout:10000});
  await page.selectOption('#format','GLB');
  await page.click('#save');
  const sail = await exported;
  assert.equal(sail.suggestedFilename(),'Roar-NURBS-sail.glb');
  assert.equal(await sail.failure(),null);
  await page.click('#edit');
  await page.waitForFunction(() => document.querySelector('output').textContent === 'Drag to orbit');
  await page.selectOption('#preset', 'Tinted glass');
  await page.selectOption('#lighting', 'room');
  await page.waitForFunction(() => document.querySelector('output').textContent === 'Drag to orbit');
  await page.selectOption('#lighting', 'film');
  await page.waitForFunction(() => document.querySelector('output').textContent === 'Drag to orbit');
  const transmission = page.getByRole('slider', { name: 'Transmission' });
  await transmission.fill('0.3');
  assert.equal(await transmission.inputValue(), '0.3');
  await page.click('#reset');
  assert.equal(await transmission.inputValue(), '0.87');
  const glassDownload = page.waitForEvent('download');
  await page.click('#save');
  const bytes = await readFile(await (await glassDownload).path());
  const glb = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
  const extensions = glb.materials[0].extensions;
  assert.equal(extensions.KHR_materials_transmission.transmissionFactor, 0.87);
  assert.equal(extensions.KHR_materials_ior.ior, 1.52);
  assert.equal(extensions.KHR_materials_volume.thicknessFactor, 1.45);
  assert.equal(glb.meshes.length, 1, 'The preview room must stay out of the model');
  await page.click('#edit');
  assert.equal(await page.locator('#surface').isVisible(), false);
  console.log('Gallery, five formats, swept profiles, NURBS export and stage ready');
  assert.deepEqual(
    requests.filter((s) => s.includes('/graphics/')),
    [],
  );
  assert.deepEqual(errors, []);
  const stageResult = await page.evaluate(async () => {
    const { Game3D, Scene3D, Actor3D } = await import('/dist/3d.js');
    const game = new Game3D({ renderer: 'webgl', width: 240, height: 160 });
    const scene = new Scene3D();
    await game.start(scene);
    const panel = await scene.stage(0, 0, 0, { pixels: 192 });
    const view = panel.stage;
    view.light();
    const box = view.box(0, 0, 0, 2, { color: '#ff6600' });
    const { FilmPass } = await scene.tool('postprocessing/FilmPass');
    await view.effects(new FilmPass(0.15));
    view.everyFrame((dt) => (box.rotation.y += dt));
    for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
    const ok = [
      view.renderer.info.drawCalls > 0,
      view.renderer.post.has('film'),
      panel instanceof Actor3D,
      box.rotation.y > 0,
      view.renderer.getContext().getError(),
    ];
    const gl = view.renderer.getContext();
    const pixels = () => {
      view.renderer.render(view.world,view.camera);
      const data = new Uint8Array(4);
      gl.readPixels(2,2,1,1,gl.RGBA,gl.UNSIGNED_BYTE,data);
      return data[0];
    };
    view.world.background = [0,0,0];
    await view.effects('posterise');
    ok.push(pixels() < 5);
    await view.effects('invert');
    ok.push(pixels() > 250);
    await view.effects();
    ok.push(pixels() < 5, gl.getError());
    panel.destroy();
    await new Promise(requestAnimationFrame);
    await game.destroy();
    return ok;
  });
  console.log(stageResult);
  assert.deepEqual(stageResult, [true, true, true, true, 0, true, true, true, 0]);
  assert.deepEqual(errors, []);
  assert.deepEqual(
    requests.filter((s) => s.includes('/graphics/')),
    [],
  );
  if (!process.argv.includes('--native') && !process.env.NATIVE_ONLY) {
    const result = await page.evaluate(async () => {
      const { Scene3D, Actor3D, AnimationController } = await import('/dist/3d.js');
      const { Group, Mesh, BoxGeometry, MeshStandardMaterial, AnimationClip, VectorKeyframeTrack } = await import(
        '/graphics/index.js'
      );
      const s = new Scene3D(),
        root = new Group();
      const cube = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
      cube.name = 'Block';
      root.add(cube);
      const motion = new AnimationClip('Rise', 1, [
        new VectorKeyframeTrack('Block.position', [0, 1], [0, 0, 0, 0, 1, 0]),
      ]);
      const actor = await s.adopt(root, [motion]);
      actor.play('Rise');
      actor.step(0.25, 0, null);
      if (actor.obj.children[0].children[0].position.y !== 0.25)
        throw Error('Imported clip did not move its target');
      const controller = new AnimationController(actor, {
        rise: { clip: 'Rise', next: 'rest' },
        rest: { clip: 'Rise', loop: false, fade: 0 },
      });
      controller.play('rise').pause().seek(0.75);
      actor.step(0.5, 0, null);
      if (actor.obj.children[0].children[0].position.y !== 0.75)
        throw Error('The controller did not hold the selected pose');
      controller.resume();
      actor.step(0.25, 0, null);
      if (controller.state !== 'rest') throw Error('The controller did not advance to the next state');
      let meshes = 0;
      actor.obj.traverse((n) => {
        if (n.geometry) meshes++;
      });
      return [actor instanceof Actor3D, meshes, actor.clips.length, actor.clips[0]?.name];
    });
    console.log(result);
    assert.deepEqual(result, [true, 1, 1, 'Rise']);
    assert.deepEqual(
      requests.filter((s) => s.includes('GLTFExporter.js') || s.includes('/graphics/bridge.js')),
      [],
    );
    assert.deepEqual(errors, []);
  }
} finally {
  await browser.close();
}
