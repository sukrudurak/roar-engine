import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';
const browser = process.env.WEBKIT
  ? await webkit.launch()
  : await chromium.launch({ executablePath: process.env.CHROME });
try {
  const page = await browser.newPage();
  const imports = [];
  page.on('request', (r) => {
    if (r.url().includes('/graphics/')) imports.push(r.url());
  });
  await page.goto((process.env.BASE || 'http://127.0.0.1:8080') + '/studio.html');
  const results = await page.evaluate(
    async (files) => {
      const { Scene3D } = await import('/dist/3d.js');
      const s = new Scene3D(),
        report = [];
      for (const file of files) {
        try {
          const a = await s.artwork('/fixtures/' + file);
          const g = a.obj.geometry;
          report.push([
            file,
            g.vertexCount,
            g.index.length / 3,
            g.position.every(Number.isFinite) && g.normal.every(Number.isFinite) && g.sphereRadius > 0,
          ]);
        } catch (e) {
          report.push([file, e.message, e.stack?.slice(0, 225), false]);
        }
      }
      return report;
    },
    ['ogro.md2', 'creaseAngle.wrl', 'saeukkang.usdz', 'polygons.dae', 'Box.kmz', 'vertexcolors.3mf', 'rook.amf'],
  );
  console.log(results);
  assert.deepEqual(imports, []);
  assert.ok(results.every((r) => r[3]));
} finally {
  await browser.close();
}
