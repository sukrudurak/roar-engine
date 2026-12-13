import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: [
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--enable-unsafe-webgpu',
    '--enable-features=Vulkan',
    '--use-vulkan=swiftshader',
    '--use-webgpu-adapter=swiftshader',
  ],
});
try {
  const p = await browser.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (e) => {
    if (e.type() === 'error' || /validation error|shader compilation/i.test(e.text())) errors.push(e.text());
  });
  // Load only the engine on the same origin as the studio.
  await p.route('**/studio.html', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }),
  );
  await p.goto(process.env.BASE + '/studio.html');
  const samples = [];
  for (const renderer of ['webgl', 'webgpu'])
    samples.push(
      await p.evaluate(async (renderer) => {
        const { Game3D, Scene3D } = await import('/dist/3d.js');
        const g = new Game3D({ width: 128, height: 128, renderer }),
          s = new Scene3D();
        await g.start(s);
        s.sky('#386aaa');
        const r = g.renderer;
        const sample = async () => {
          const frame = g.rendererName === 'webgpu' ? r.capture() : null;
          r.render(s.world, s.camera.cam);
          if (frame) return [...(await frame).data.slice((63 * 128 + 64) * 4, (63 * 128 + 64) * 4 + 3)];
          const gl = r.getContext(),
            out = new Uint8Array(4);
          gl.readPixels(64, 64, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
          return [...out.slice(0, 3)];
        };
        const result = [g.rendererName];
        s.camera.moveTo(0, 0, 4).lookAt(0, 0, 0);
        s.sun(1, 2, 3, { shadows: false });
        await s.reflections(0.6);
        const m = s.sphere(0, 0, 0, 1, { color: '#a1401d', rough: 0.45 });
        result.push(await sample());
        for (const setting of [
          { clearcoat: 1, coatRoughness: 0.6 },
          { transmission: 0.7, ior: 1.7 },
          { iridescence: 1 },
          { anisotropy: 0.75 },
          { scatter: 0.8 },
        ]) {
          m.finish(setting);
          result.push(await sample());
        }
        const { Texture } = await s.tool('roar');
        const c = document.createElement('canvas');
        c.width = c.height = 4;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#4ad4ec';
        ctx.fillRect(0, 0, 4, 4);
        const map = new Texture(c);
        map.srgb = false;
        m.obj.material.normalMap = map;
        result.push(await sample());
        s.world.skyPicture = map;
        s.world.skyBackground = false;
        result.push(await sample());
        await g.destroy();
        return result;
      }, renderer),
    );

  const [[gl, ...a], [gpu, ...b]] = samples;
  assert.equal(gl, 'webgl');
  const distance = (x, y) => Math.max(...x.map((v, i) => Math.abs(v - y[i])));
  for (const i of [1, 2, 3, 4, 6, 7])
    assert.ok(distance(a[i], a[i - 1]) >= 3, 'Expected a visible change at sample ' + i);
  if (gpu === 'webgpu') {
    const delta = Math.max(...a.map((v, i) => distance(v, b[i])));
    assert.ok(delta <= 12, 'Maximum WebGL/WebGPU channel difference ' + delta);
    console.log('Material samples passed on both renderers. Maximum channel difference', delta);
  } else console.log('Material samples passed on WebGL. WebGPU unavailable, comparison skipped.');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
