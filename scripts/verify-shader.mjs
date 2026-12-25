import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: [
    '--enable-unsafe-webgpu',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-features=Vulkan',
    '--use-vulkan=swiftshader',
  ],
});
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (!/^\/((shader|shots)\.html|favicon\.png|(?:assets|dist)\/[\w.-]+\.js)$/.test(path)) throw Error();
    const data = await readFile((path.startsWith('/dist/') ? '.' : 'demo-dist') + path);
    res.setHeader(
      'Content-Type',
      path.endsWith('js') ? 'text/javascript' : path.endsWith('png') ? 'image/png' : 'text/html',
    );
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('http://127.0.0.1:' + server.address().port + '/shader.html');
  await page.waitForSelector('article', { timeout: 6000 });
  await page.click('#pause');
  const pixels = () =>
    page.evaluate(() => {
      const g = document.querySelector('canvas').getContext('webgl2'),
        data = new Uint8Array(4);
      g.readPixels(256, 256, 1, 1, g.RGBA, g.UNSIGNED_BYTE, data);
      return [...data];
    });
  await page.selectOption('#output', 'base');
  await page.waitForTimeout(150);
  const before = await pixels();
  assert.ok(before[2] > 230 && before[0] < 50, String(before));
  await page.click('summary');
  await page.fill('#fragment', 'invalid source');
  await page.click('#compile');
  assert.match(await page.textContent('#status'), /Fragment/);
  assert.deepEqual(await pixels(), before);
  await page.click('#reset');
  await page.selectOption('#kind', 'image');
  await page.click('#add');
  assert.equal(await page.locator('article').count(), 9);
  const result = await page.evaluate(async () => {
    const m = await import('/dist/studio.js');
    const adapter = await navigator.gpu?.requestAdapter();
    if (adapter) {
      const device = await adapter.requestDevice();
      try {
        const graph = m.starterGraph();
        for (const kind of [
          'subtract',
          'minimum',
          'maximum',
          'invert',
          'saturate',
          'absolute',
          'fraction',
          'luminance',
          'sampleUV',
        ]) {
          graph.nodes.push({ id: kind, kind, inputs: Array(m.sockets[kind]).fill('coord') });
        }
        const module = device.createShaderModule({ code: m.shaderWGSL(graph) });
        const errors = (await module.getCompilationInfo()).messages.filter((e) => e.type === 'error');
        if (errors.length) throw Error(errors.map((e) => e.message).join(' '));
        const pipeline = await device.createRenderPipelineAsync({
          layout: 'auto',
          vertex: { module, entryPoint: 'vs' },
          fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] },
        });
        const params = device.createBuffer({
          size: 8,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(params, 0, new Float32Array([0, 1]));
        const target = device.createTexture({
          size: [64, 64],
          format: 'rgba8unorm',
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
        });
        const read = device.createBuffer({
          size: 16384,
          usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
        });
        const enc = device.createCommandEncoder(),
          pass = enc.beginRenderPass({
            colorAttachments: [{ view: target.createView(), loadOp: 'clear', storeOp: 'store' }],
          });
        pass.setPipeline(pipeline);
        pass.setBindGroup(
          0,
          device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [
              { binding: 0, resource: { buffer: params } },
              {
                binding: 1,
                resource: device
                  .createTexture({
                    size: [1, 1],
                    format: 'rgba8unorm',
                    usage: GPUTextureUsage.TEXTURE_BINDING,
                  })
                  .createView(),
              },
              { binding: 2, resource: device.createSampler() },
            ],
          }),
        );
        pass.draw(3);
        pass.end();
        enc.copyTextureToBuffer({ texture: target }, { buffer: read, bytesPerRow: 256 }, [64, 64]);
        device.queue.submit([enc.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        const rgba = new Uint8Array(read.getMappedRange());
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 64;
        const renderer = m.shaderCanvas(canvas);
        renderer.set(m.shaderSource(graph));
        renderer.draw(0);
        const gl = canvas.getContext('webgl2'),
          data = new Uint8Array(16384);
        gl.readPixels(0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, data);
        let max = 0;
        for (let i = 0; i < data.length; i++)
          max = Math.max(max, Math.abs(data[i] - rgba[(63 - Math.floor(i / 256)) * 256 + (i % 256)]));
        if (max > 2 || !data.some((v, i) => i % 4 === 2 && v > 50)) throw Error('Renderer difference ' + max);
        renderer.dispose();
        read.unmap();
      } finally {
        device.destroy();
      }
    }
    const sorted = await m.sortKeys(new Float32Array([4, -2, 8, 5, -2]));
    if (sorted.join() !== '-2,-2,4,5,8') throw Error('GPU sorting failed ' + sorted);
    const k = await m.computeKernel(m.motionKernel(-2));
    try {
      const state = k.simulation(new Float32Array([0, 0, 1, 3]));
      const first = state.current?.buffer;
      state.advance(1);
      if (adapter && (!first || state.current.buffer === first)) throw Error('Expected GPU ping pong');
      state.advance(0.5);
      if ((await state.snapshot()).join() !== '1.5,1,1,0') throw Error('Simulation mismatch');
      state.dispose();
      return { backend: k.backend, data: [...(await k.step(new Float32Array([0, 0, 1, 3]), 1))] };
    } finally {
      k.dispose();
    }
  });
  console.log(result);
  assert.deepEqual(result.data, [1, 1, 1, 1]);
  assert.deepEqual(errors, []);
  await page.goto('http://127.0.0.1:' + server.address().port + '/shots.html');
  await page.waitForSelector('#stage canvas', { timeout: 5000 });
  await page.click('#next');
  await page.fill('#lens', '60');
  await page.click('#key');
  assert.equal(await page.locator('#keys button').count(), 4);
  await page.check('#motion');
  await page.selectOption('#overlay', 'snow');
  await page.click('#keep');
  await page.waitForSelector('#reference:not([hidden])', { timeout: 30000 });
  await page.selectOption('#volume', 'cloud');
  await page.check('#contacts');
  await page.fill('#toFrame', '2');
  await page.selectOption('#movieWidth', '640');
  const [encoded] = await Promise.all([
    page.waitForEvent('download', { timeout: 60000 }),
    page.click('#exportMovie', { timeout: 60000 }),
  ]);
  assert.equal(encoded.suggestedFilename(), 'roar-effects.webm');
  const bytes = await (await import('node:fs/promises')).readFile(await encoded.path());
  const info = await page.evaluate(async (data) => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(
      new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'video/webm' }),
    );
    try {
      await new Promise((ok, fail) => {
        video.onloadeddata = ok;
        video.onerror = () => fail(Error('Decode failed'));
        video.src = url;
      });
      return [video.videoWidth, video.videoHeight, Math.round(video.duration * 30)];
    } finally {
      URL.revokeObjectURL(url);
    }
  }, bytes.toString('base64'));
  assert.deepEqual(info, [640, 360, 3]);
  console.log('Decoded processed WebM', info);
  await page.click('#record');
  await page.waitForTimeout(850);
  const downloaded = page.waitForEvent('download', { timeout: 12000 });
  await page.click('#record');
  const movie = await downloaded;
  assert.ok((await import('node:fs')).statSync(await movie.path()).size > 100);
  console.log('Camera key, reference and video export passed', movie.suggestedFilename());
  assert.deepEqual(errors, []);
} finally {
  server.close();
  await browser.close();
}
