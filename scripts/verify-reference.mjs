import {compareLines} from './reference-lines.mjs';
import {compareGenerators} from './reference-generators.mjs';
import {compareModifiers} from './reference-modifiers.mjs';
import { compareGeometry } from './reference-geometry.mjs';
// Run against an external, trusted checkout. No reference code ships in the player.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'acorn';
import * as geo from '../dist/geometry.js';
import { cascadeSplits } from '../dist/studio.js';
const root = resolve(process.argv[2]);
assert.equal(JSON.parse(readFileSync(resolve(root, 'package.json'))).version, '0.187.0');
const file = (name) => resolve(root, 'examples/jsm', name + '.js');
const names = readFileSync(new URL('./reference-modules.txt', import.meta.url), 'utf8')
  .trim()
  .split('\n');
assert.equal(new Set(names).size, 506);
const report = new Map();
for (const name of names) {
  const ast = parse(readFileSync(file(name), 'utf8'), { sourceType: 'module', ecmaVersion: 'latest' });
  report.set(name, {
    exportStatements: ast.body.filter((n) => n.type.startsWith('Export')).length,
    checks: 0,
  });
}
async function check(name, fn) {
  const mod = await import(pathToFileURL(file(name)));
  const record = report.get(name);
  await fn(mod, (ok) => {
    assert.ok(ok, name + ' case ' + record.checks);
    record.checks++;
  });
}
const T = await import(pathToFileURL(resolve(root, 'build/three.module.js')));
const axis = { degree: 2, knots: [0, 0, 0, 0.35, 1, 1, 1] },
  v = { degree: 1, knots: [0, 0, 1, 1] };
const grid = [0, 1, 2, 3].map((x) =>
  [0, 1].map((y) =>
    [0, 1].map((z) => new T.Vector4(x, y + x * x * 0.2, z - 0.3 * x, 1 + 0.2 * x + 0.5 * y + 0.1 * z)),
  ),
);
const patch = grid.map((row) => row.map((col) => col[1])),
  points = patch.map((row) => row[0]);
const range = Array.from({ length: 21 }, (_, i) => i / 20),
  target = new T.Vector3();
const curve = geo.nurbsCurve(axis, points);
await check('curves/NURBSCurve', ({ NURBSCurve }, ok) => {
  const ref = new NURBSCurve(2, axis.knots, points);
  for (const t of range) ok(curve.getPoint(t).distanceTo(ref.getPoint(t)) < 1e-9);
});
await check('curves/NURBSUtils', ({ calcBSplinePoint }, ok) => {
  for (const t of range) {
    const p = calcBSplinePoint(2, axis.knots, points, t);
    ok(curve.getPoint(t).distanceTo(p.divideScalar(p.w)) < 1e-9);
  }
});
await check('curves/NURBSSurface', ({ NURBSSurface }, ok) => {
  const ref = new NURBSSurface(2, 1, axis.knots, v.knots, patch),
    native = geo.nurbsSurface(axis, v, patch);
  for (const t of range)
    for (const q of range) {
      ref.getPoint(t, q, target);
      ok(native(t, q).distanceTo(target) < 1e-9);
    }
});
await check('curves/NURBSVolume', ({ NURBSVolume }, ok) => {
  const ref = new NURBSVolume(2, 1, 1, axis.knots, v.knots, v.knots, grid),
    native = geo.nurbsVolume(axis, v, v, grid);
  for (const t of range)
    for (const q of range)
      for (const r of [0, 0.2, 0.7, 1]) {
        ref.getPoint(t, q, r, target);
        ok(native(t, q, r).distanceTo(target) < 1e-9);
      }
});
await check('math/OBB', ({ OBB }, ok) => {
  const a = new OBB(new T.Vector3(), new T.Vector3(1, 1, 1));
  const box = (b) => ({
    centre: b.center.toArray(),
    half: b.halfSize.toArray(),
    axes: [0, 3, 6].map((i) => b.rotation.elements.slice(i, i + 3)),
  });
  for (const t of range)
    for (const q of range) {
      const b = new OBB(
        new T.Vector3(q * 4, 0.7, 0),
        new T.Vector3(0.6, 1.3, 0.5),
        new T.Matrix3().setFromMatrix4(new T.Matrix4().makeRotationZ(t * 3)),
      );
      ok(geo.overlaps(box(a), box(b)) === a.intersectsOBB(b));
    }
});
await check('csm/CSM', ({ CSM }, ok) => {
  for (const mode of ['uniform', 'logarithmic', 'practical'])
    for (const count of [1, 2, 3, 4, 8]) {
      const cfg = { camera: { near: 0.1, far: 200 }, maxFar: 85, cascades: count, breaks: [], mode };
      CSM.prototype._getBreaks.call(cfg);
      const splits = cascadeSplits(0.1, 85, count, { uniform: 0, logarithmic: 1, practical: 0.5 }[mode]);
      cfg.breaks.forEach((v, i) => ok(Math.abs(v * 85 - splits[i]) < 1e-8));
    }
});
const pos = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
const index = [0, 1, 2, 0, 3, 1];
const ref = new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(pos, 3)).setIndex(index);
const native = new geo.Geometry(pos.slice(), { index: new Uint16Array(index) });
const corners = (p, idx) =>
  Array.from(idx ?? Array.from({ length: p.length / 3 }, (_, i) => i), (i) =>
    p.slice(i * 3, i * 3 + 3).join(','),
  ).join('|');
await check('modifiers/EdgeSplitModifier', ({ EdgeSplitModifier }, ok) => {
  for (const deg of [30, 55, 120]) {
    const r = new EdgeSplitModifier().modify(ref.clone(), (deg * Math.PI) / 180),
      n = geo.splitEdges(native, deg);
    ok(corners(r.attributes.position.array, r.index.array) === corners(n.position, n.index));
    ok(new Set(r.index.array).size === new Set(n.index).size);
  }
});
await check('utils/BufferGeometryUtils', ({ mergeVertices }, ok) => {
  const r = mergeVertices(ref.toNonIndexed(), 0.0001),
    n = geo.weld(native, 0.0001);
  ok(r.attributes.position.count === n.vertexCount);
  ok(corners(r.attributes.position.array, r.index.array) === corners(n.position, n.index));
});
await check('math/MeshSurfaceSampler', ({ MeshSurfaceSampler }, ok) => {
  // Compare distributions, since the two samplers use different barycentric transformations.
  function random() {
    let s = 819;
    return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  }
  const a = new MeshSurfaceSampler(new T.Mesh(ref)).setRandomGenerator(random()).build(),
    b = geo.surfaceSampler(native),
    rng = random();
  const meanA = new T.Vector3(),
    meanB = new T.Vector3();
  for (let i = 0; i < 10000; i++) {
    a.sample(target);
    meanA.add(target);
    meanB.add(new T.Vector3(...b(rng)));
  }
  ok(meanA.multiplyScalar(0.0001).distanceTo(meanB.multiplyScalar(0.0001)) < 0.015);
});
await check('modifiers/TessellateModifier', ({ TessellateModifier }, ok) => {
  function metrics(p, idx) {
    const vertices = Array.from(idx ?? Array.from({ length: p.length / 3 }, (_, i) => i), (i) =>
      new T.Vector3().fromArray(p, i * 3),
    );
    let area = 0,
      longest = 0;
    for (let i = 0; i < vertices.length; i += 3) {
      const [a, b, c] = vertices.slice(i, i + 3);
      area += new T.Triangle(a, b, c).getArea();
      longest = Math.max(longest, a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
    }
    return { area, longest };
  }
  for (const edge of [0.25, 0.6, 1, 2]) {
    const a = new TessellateModifier(edge, 12).modify(ref.clone()),
      b = geo.tessellate(native, edge);
    const x = metrics(a.attributes.position.array, a.index?.array),
      y = metrics(b.position, b.index);
    ok(Math.abs(x.area - y.area) < 1e-6);
    ok(x.longest <= edge && y.longest <= edge);
  }
});
const { readHDR } = await import('../dist/studio.js');
for (const loader of ['HDRLoader', 'RGBELoader']) {
  await check('loaders/' + loader, (mod, ok) => {
    const bytes = Buffer.concat([
      Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X 8\n'),
      Buffer.from([2, 2, 0, 8, 136, 128, 136, 64, 136, 0, 136, 130]),
    ]);
    const a = new mod[loader]().setDataType(T.FloatType).parse(Uint8Array.from(bytes).buffer),
      b = readHDR(bytes);
    ok(a.width === b.width && a.height === b.height);
    // RGBE reference uses 255 as the divisor. Roar uses 256.
    for (let i = 0; i < b.rgb.length; i++) {
      const x = a.data[Math.floor(i / 3) * 4 + (i % 3)],
        y = b.rgb[i];
      ok(Math.abs(x - y) <= 0.004 * Math.abs(x));
    }
    console.log(loader, 'first red sample', a.data[0], b.rgb[0]);
  });
}
await compareGeometry(T, check, file);
await compareModifiers(T,check);
await compareGenerators(T,check);
await compareLines(T,check);
// Keep the work queue tied to actual test executions. A sampled module can still differ.
const order = ['curves', 'geometries', 'math', 'modifiers', 'generators', 'lines', 'objects'];
const pending = [];
for (const group of order) {
  const entries = names.filter((name) => name.startsWith(group + '/'));
  const missing = entries.filter((name) => !report.get(name).checks);
  if (['curves', 'geometries', 'math', 'modifiers', 'generators', 'lines'].includes(group)) {
    assert.deepEqual(missing, [], 'Missing geometry or maths reference checks');
  }
  console.log(group, entries.length - missing.length, 'sampled of', entries.length);
  pending.push(...missing);
}
console.log('Next unsampled Phase 5 modules', pending.slice(0, 3));
for (const [name, data] of report) console.log(name, data.exportStatements, data.checks || 'untested');
const tested = [...report.values()].filter((x) => x.checks);
console.log(
  tested.length,
  'modules sampled,',
  tested.reduce((a, b) => a + b.checks, 0),
  'checks,',
  report.size - tested.length,
  'untested',
);
