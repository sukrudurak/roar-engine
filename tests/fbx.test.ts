// .fbx files (made by Blender) open in the same place, size and shape as the same scene saved as .glb.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFBX } from '../src/engine3d/fbx';
import { parseGLTF } from '../src/engine3d/gltf';
import { Mesh, StandardMaterial, type Node3D } from '../src/engine3d/scene';

const file = (n: string) => { const b = readFileSync('tests/fixtures/' + n); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

/** Per named object: triangle count, world box and colours. */
function measure(root: Node3D) {
  root.updateWorldFromRoot();
  const out = new Map<string, { tris: number; min: number[]; max: number[]; colours: string[] }>();
  const owner = (n: Node3D): string => { let p: Node3D | null = n; while (p) { if (['Ball', 'Crate', 'Child', 'Floor'].includes(p.name)) return p.name; p = p.parent; } return '?'; };
  root.traverse((n) => {
    if (!(n instanceof Mesh)) return;
    const key = owner(n);
    const e = out.get(key) ?? out.set(key, { tris: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], colours: [] }).get(key)!;
    const p = n.geometry.position, m = n.worldMatrix;
    e.tris += (n.geometry.index ? n.geometry.index.length : p.length / 3) / 3;
    for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) {
      const v = m[k] * p[i] + m[4 + k] * p[i + 1] + m[8 + k] * p[i + 2] + m[12 + k];
      e.min[k] = Math.min(e.min[k], v); e.max[k] = Math.max(e.max[k], v);
    }
    e.colours.push((n.material as StandardMaterial).color.map((c) => c.toFixed(2)).join(','));
  });
  return out;
}

test('a Blender .fbx matches the same scene as .glb', async () => {
  const fbx = measure((await parseFBX(file('scene.fbx'))).scene);
  const glb = measure((await parseGLTF(file('scene-ref.glb'))).scene);
  for (const name of ['Ball', 'Crate', 'Child', 'Floor']) {
    const a = fbx.get(name)!, b = glb.get(name)!;
    assert.ok(a, `${name} is there`);
    assert.equal(a.tris, b.tris, `${name}: same number of triangles`);
    for (let k = 0; k < 3; k++) {
      assert.ok(Math.abs(a.min[k] - b.min[k]) < 0.01 && Math.abs(a.max[k] - b.max[k]) < 0.01,
        `${name}: same place and size on axis ${k} (fbx ${a.min[k].toFixed(3)}..${a.max[k].toFixed(3)}, glb ${b.min[k].toFixed(3)}..${b.max[k].toFixed(3)})`);
    }
  }
  assert.ok(fbx.get('Crate')!.colours.length === 2, 'the crate keeps its two materials');
  assert.ok(fbx.get('Ball')!.colours[0].startsWith('0.80'), `the ball is red (${fbx.get('Ball')!.colours[0]})`);
});
