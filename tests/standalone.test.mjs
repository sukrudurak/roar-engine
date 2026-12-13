import { test } from 'node:test';
import assert from 'node:assert/strict';

import { mkdtempSync, cpSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const kinds = [
  'sphere',
  'box',
  'teapot',
  'torusKnot',
  'roundedBox',
  'dodecahedron',
  'capsule',
  'plane',
  'ring',
  'circle',
  'tetrahedron',
  'octahedron',
  'icosahedron',
  'cylinder',
  'cone',
  'torus',
];
test('Native runtime operates with only dist present', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'roar-native-'));
  try {
    cpSync('dist', join(tmp, 'dist'), { recursive: true });
    writeFileSync(join(tmp, 'package.json'), '{"type":"module"}');
    const { Scene3D } = await import(pathToFileURL(join(tmp, 'dist/3d.js')));
    const s = new Scene3D();
    for (const kind of kinds) assert.ok(s.solid(kind, 0, 0, 0).radius > 0);
    for (const [kind, args] of [
      ['box', [1, 2, 3, 2, 3, 4]],
      ['sphere', [1, 16, 8, 0, Math.PI]],
      ['capsule', [1, 2, 3, 8, 4]],
      ['torus', [1, 0.25, 12, 24, Math.PI]],
      [
        'lathe',
        [
          [
            [1, 0],
            [1, 2],
          ],
          16,
          0,
          Math.PI,
        ],
      ],
      ['cone', [1, 2, 12, 2, true]],
      ['cylinder', [1, 2, 3, 12, 2, false, 0, Math.PI]],
      ['tetrahedron', [1, 2]],
      ['octahedron', [1, 2]],
      ['icosahedron', [1, 2]],
      ['dodecahedron', [1, 2]],
      ['polyhedron', [[1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 1, 2], 1, 2]],
    ]) {
      const actor = await s.advancedSolid(kind, 1, 2, 3, args, {
        doubleSided: true,
        depthTest: false,
        alphaCutoff: 0.2,
      });
      assert.ok(actor.radius > 0, kind);
      assert.deepEqual([actor.x, actor.y, actor.z], [1, 2, 3]);
      assert.equal(actor.obj.material.depthTest, false);
      assert.equal(actor.obj.material.alphaCutoff, 0.2);
      assert.equal(actor.obj.material.doubleSided, true);
    }
    const url = URL.createObjectURL(await s.exportMesh('vtk', s.solid('box', 2, 0, 0)));
    try {
      const copy = await s.model(url + '#.vtk');
      assert.equal(copy.obj.geometry.index.length, 36);
      assert.equal(copy.obj.geometry.sphereCenter.x, 2);
    } finally {
      URL.revokeObjectURL(url);
    }
    await assert.rejects(s.tool('graphics'), /optional graphics/);
    await assert.rejects(s.experiment(1), /optional atlas/);
    assert.ok(s.knot(0, 0, 0).radius > 0);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
