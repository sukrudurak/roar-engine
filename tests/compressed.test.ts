// Compressed models (meshopt and Draco) open with the same shapes as the uncompressed file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseGLTF } from '../src/engine3d/gltf';
import { Mesh, type Node3D } from '../src/engine3d/scene';

const here = new URL('tests/fixtures/', 'file://' + process.cwd() + '/');
const load = (name: string) => { const b = readFileSync(new URL(name, here)); return parseGLTF(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };

function measure(root: Node3D) {
  let verts = 0, tris = 0;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  root.updateWorldFromRoot?.();
  root.traverse((n) => {
    if (!(n instanceof Mesh)) return;
    const p = n.geometry.position, m = n.worldMatrix;
    verts += p.length / 3;
    tris += (n.geometry.index ? n.geometry.index.length : p.length / 3) / 3;
    for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) {
      const v = m[k] * p[i] + m[4 + k] * p[i + 1] + m[8 + k] * p[i + 2] + m[12 + k];
      min[k] = Math.min(min[k], v); max[k] = Math.max(max[k], v);
    }
    assert.ok(n.geometry.normal && [...n.geometry.normal].every(Number.isFinite), 'normals are fine');
  });
  return { verts, tris, min, max };
}

for (const base of ['tree', 'shapes']) {
  test(`${base}: meshopt and Draco copies match the original`, async () => {
    const plain = measure((await load(`${base}.glb`)).scene);
    for (const kind of ['meshopt', 'draco']) {
      const c = measure((await load(`${base}-${kind}.glb`)).scene);
      assert.equal(c.tris, plain.tris, `${kind}: same number of triangles`);
      for (let k = 0; k < 3; k++) {
        assert.ok(Math.abs(c.min[k] - plain.min[k]) < 0.01 && Math.abs(c.max[k] - plain.max[k]) < 0.01, `${kind}: same size (${c.min[k].toFixed(3)} vs ${plain.min[k].toFixed(3)})`);
      }
    }
  });
}
