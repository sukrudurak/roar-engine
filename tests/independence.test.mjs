import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Actor3D, Scene3D } from 'roar-engine/3d';
function attribute(values, itemSize = 3) {
  return {
    count: values.length / itemSize,
    itemSize,
    getX: (i) => values[itemSize * i],
    getY: (i) => values[itemSize * i + 1],
    getZ: (i) => values[itemSize * i + 2],
    getW: (i) => values[itemSize * i + 3],
  };
}
const triangle = () => ({
  name: 'panel',
  geometry: { attributes: { position: attribute([0, 0, 0, 1, 0, 0, 0, 1, 0]) } },
});
test('Animation playback survives direct import with no exporter', async () => {
  const s = new Scene3D();
  const source = triangle();
  const actor = await s.adopt({ children: [source] }, [
    { name: 'Lift', tracks: [{ name: 'panel.position', times: [0, 1], values: [0, 0, 0, 0, 2, 0] }] },
  ]);
  actor.play('Lift');
  actor.step(0.25, 0, null);
  assert.equal(actor.obj.children[0].children[0].position.y, 0.5);
  assert.ok(actor instanceof Actor3D);
});
test('Direct bone links and weights are attached to converted nodes', async () => {
  const child = triangle(),
    bone = { name: 'root' };
  child.skeleton = {
    bones: [bone],
    boneInverses: [{ elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }],
  };
  child.geometry.attributes.skinIndex = attribute(Array(12).fill(0), 4);
  child.geometry.attributes.skinWeight = attribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4);
  const a = await new Scene3D().adopt({ children: [bone, child] });
  const [joint, mesh] = a.obj.children[0].children;
  assert.equal(mesh.skeleton.bones[0], joint);
  assert.equal(mesh.geometry.weights[4], 1);
});
test('Bad clips and cyclic trees fail before scene attachment', async () => {
  const s = new Scene3D(),
    group = {};
  group.children = [group];
  await assert.rejects(s.adopt(group), /hierarchy/);
  await assert.rejects(
    s.adopt(triangle(), [{ name: 'broken', tracks: [{ name: 'panel.position', times: [0], values: [1] }] }]),
    /dimensions/,
  );
});
test('Native loft, tube and surface generation', async () => {
  const s = new Scene3D();
  const rows = [0, 1].map((y) => [
    { x: 0, y, z: 0 },
    { x: 1, y, z: 0 },
    { x: 0, y, z: 1 },
  ]);
  assert.equal(s.loft(rows).obj.geometry.index.length, 18);
  assert.ok(s.tube((t) => ({ x: t, y: t * t, z: t })).radius > 0);
  const patch = await s.advancedSolid('parametric', 0, 0, 0, [(u, v, out) => out.set(u, v, 2), 2, 2]);
  assert.equal(patch.obj.geometry.vertexCount, 9);
  assert.ok((await s.advancedSolid('roundedBox', 0, 0, 0, [2, 2, 2, 4, 0.1])).radius > 0);
});
test('Native screen passes are independent', async () => {
  const { FilmPass } = await new Scene3D().tool('postprocessing/FilmPass');
  assert.equal(new FilmPass(0.12).strength, 0.12);
});
for (const format of ['obj', 'stl', 'ply', 'glb'])
  test('Reopen ' + format + ' from the native exporter', async () => {
    const s = new Scene3D();
    const actor = s.box(3, 2, 1, 2);
    const data = await s.exportMesh(format, actor);
    if (format === 'glb') {
      const model = await s.adopt(await data.arrayBuffer());
      assert.ok(model instanceof Actor3D);
      return;
    }
    const url = URL.createObjectURL(data);
    try {
      const model = await s.model(url + '#.' + format);
      assert.equal(model.obj.geometry.index.length, 36);
      assert.equal(model.obj.geometry.min.x, 2);
    } finally {
      URL.revokeObjectURL(url);
    }
  });
test('VTK POLYDATA and USDA triangle import', async () => {
  const s = new Scene3D();
  for (const [ext, text] of [
    [
      'vtk',
      '# vtk DataFile Version 3.0\nExample\nASCII\nDATASET POLYDATA\nPOINTS 3 float\n0 0 0 1 0 0 0 1 0\nPOLYGONS 1 4\n3 0 1 2',
    ],
    [
      'usda',
      '#usda 1.0\ndef Mesh "A" { point3f[] points = [(0,0,0),(1,0,0),(0,1,0)] int[] faceVertexCounts = [3] int[] faceVertexIndices = [0,1,2] }',
    ],
  ]) {
    const old = globalThis.fetch;
    try {
      globalThis.fetch = async () => new Response(text);
      assert.equal((await s.artwork('mesh.' + ext)).obj.geometry.index.length, 3);
    } finally {
      globalThis.fetch = old;
    }
  }
});
test('3DS chunk parser accepts a single face and rejects a truncated chunk', async () => {
  const chunk = (id, body) => {
    const h = Buffer.alloc(6);
    h.writeUInt16LE(id);
    h.writeUInt32LE(6 + body.length, 2);
    return Buffer.concat([h, body]);
  };
  const v = Buffer.alloc(38);
  v.writeUInt16LE(3);
  v.writeFloatLE(1, 14);
  v.writeFloatLE(1, 30);
  const f = Buffer.from([1, 0, 0, 0, 1, 0, 2, 0, 0, 0]);
  const bytes = chunk(0x4d4d, chunk(0x4100, Buffer.concat([chunk(0x4110, v), chunk(0x4120, f)])));
  const s = new Scene3D(),
    old = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(bytes);
    assert.equal((await s.artwork('file.3ds')).obj.geometry.vertexCount, 3);
    globalThis.fetch = async () => new Response(bytes.subarray(0, 16));
    await assert.rejects(s.artwork('bad.3ds'));
  } finally {
    globalThis.fetch = old;
  }
});
