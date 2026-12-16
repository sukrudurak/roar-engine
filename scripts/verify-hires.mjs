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
  await page.goto('http://127.0.0.1:' + server.address().port + '/shader.html');
  for (const [width, height, count] of [
    [1920, 1080, 180],
    [3840, 2160, 30],
  ]) {
    const result = await page.evaluate(
      async ([width, height, count]) => {
        const { exportWebM } = await import('/dist/studio.js');
        const c = Object.assign(document.createElement('canvas'), { width, height }),
          ctx = c.getContext('2d');
        let frames = 0;
        const blob = await exportWebM(c, count, 30, (i) => {
          ctx.fillStyle = i < count / 2 ? 'red' : 'blue';
          ctx.fillRect(0, 0, width, height);
          ctx.fillStyle = 'white';
          ctx.fillRect((i * width) / count, 0, 12, height);
          frames++;
        });
        const v = document.createElement('video');
        v.muted = true;
        v.src = URL.createObjectURL(blob);
        try {
          await new Promise((resolve, reject) => {
            v.onloadeddata = resolve;
            v.onerror = () => reject(Error(v.error.message));
            setTimeout(() => reject(Error('decode timeout')), 60000);
          });
          function sample() {
            const out = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
            out.drawImage(v, 100, 100, 1, 1, 0, 0, 1, 1);
            return [...out.getImageData(0, 0, 1, 1).data];
          }
          await new Promise((resolve, reject) => {
            v.onseeked = resolve;
            v.currentTime = 0.005;
            setTimeout(() => reject(Error('initial seek timeout')), 30000);
          });
          const first = sample();
          await new Promise((resolve, reject) => {
            v.onseeked = resolve;
            v.currentTime = (count - 1) / 30;
            setTimeout(() => reject(Error('seek timeout')), 30000);
          });
          return [v.videoWidth, v.videoHeight, frames, Math.round(v.duration * 30), first, sample()];
        } finally {
          URL.revokeObjectURL(v.src);
        }
      },
      [width, height, count],
    );
    console.log(result);
    assert.deepEqual(result.slice(0, 4), [width, height, count, count]);
    assert.ok(result[4][0] > 200 && result[5][2] > 200);
  }
} finally {
  await browser.close();
  server.close();
}
