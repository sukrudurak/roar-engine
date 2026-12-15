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
  const samples = {
    wrl:'#VRML V2.0 utf8\nShape { geometry IndexedFaceSet { coord Coordinate { point [0 0 0,1 0 0,0 1 0] } coordIndex [0,1,2,-1] } }',
    dae:'<COLLADA><library_geometries><geometry><mesh><source id="positions"><float_array count="9">0 0 0 1 0 0 0 1 0</float_array></source><vertices id="verts"><input semantic="POSITION" source="#positions"/></vertices><triangles count="1"><input semantic="VERTEX" source="#verts" offset="0"/><p>0 1 2</p></triangles></mesh></geometry></library_geometries></COLLADA>',
    amf:'<amf><object id="1"><mesh><vertices>'+[[0,0],[1,0],[0,1]].map(([x,y])=>'<vertex><coordinates><x>'+x+'</x><y>'+y+'</y><z>0</z></coordinates></vertex>').join('')+'</vertices><volume><triangle><v1>0</v1><v2>1</v2><v3>2</v3></triangle></volume></mesh></object></amf>',
    usda:'#usda 1.0\ndef Mesh "A" {\n point3f[] points = [(0,0,0),(1,0,0),(0,1,0)]\n int[] faceVertexCounts = [3]\n int[] faceVertexIndices = [0,1,2]\n}',
    vtk:'# vtk DataFile Version 3.0\nRoar\nASCII\nDATASET POLYDATA\nPOINTS 3 float\n0 0 0 1 0 0 0 1 0\nPOLYGONS 1 4\n3 0 1 2'
  };
  await page.route('**/fixtures/triangle.*', route=>route.fulfill({body:samples[route.request().url().split('.').pop()]}));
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
    ['triangle.wrl','triangle.dae','triangle.amf','triangle.usda','triangle.vtk'],
  );
  console.log(results);
  assert.deepEqual(imports, []);
  assert.ok(results.every((r) => r[3]));
} finally {
  await browser.close();
}
