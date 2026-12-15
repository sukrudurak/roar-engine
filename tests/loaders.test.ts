// 3D model files: .obj, .stl (binary and text) and .ply (text and binary).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOBJ, parsePLY, parseSTL } from '../src/engine3d/loaders';

test('OBJ: polygons become triangles; texture coordinates and negative indices work', () => {
  const g = parseOBJ(`v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\nf 1/1 2/2 3/3 4/4\nf -4 -2 -1\n`);
  assert.equal(g.index!.length / 3, 3);
  assert.ok(g.uv);
  assert.ok(g.normal, 'normals are worked out when the file has none');
  assert.deepEqual([g.max.x, g.max.y], [1, 1]);
});

test('STL: binary and text files', () => {
  const tri = [[0, 0, 0], [1, 0, 0], [0, 1, 0]];
  const buf = new ArrayBuffer(84 + 50);
  const dv = new DataView(buf);
  dv.setUint32(80, 1, true);
  tri.flat().forEach((v, i) => dv.setFloat32(84 + 12 + i * 4, v, true));
  const bin = parseSTL(buf);
  assert.equal(bin.vertexCount, 3);
  assert.deepEqual(Array.from(bin.normal!.slice(0, 3)), [0, 0, 1], 'normal worked out from the triangle');
  const txt = new TextEncoder().encode(`solid t\nfacet normal 0 0 0\nouter loop\n${tri.map((p) => `vertex ${p.join(' ')}`).join('\n')}\nendloop\nendfacet\nendsolid t\n`);
  assert.equal(parseSTL(txt.buffer as ArrayBuffer).vertexCount, 3);
});

test('PLY: text with colours, binary with normals', () => {
  const ascii = `ply\nformat ascii 1.0\nelement vertex 4\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0 255 0 0\n1 0 0 0 255 0\n1 1 0 0 0 255\n0 1 0 255 255 255\n4 0 1 2 3\n`;
  const a = parsePLY(new TextEncoder().encode(ascii).buffer as ArrayBuffer);
  assert.equal(a.index!.length / 3, 2, 'a square becomes two triangles');
  assert.deepEqual(Array.from(a.color!.slice(0, 3)), [1, 0, 0], 'colours from 0–255 become 0–1');

  const head = new TextEncoder().encode('ply\nformat binary_little_endian 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nproperty float nx\nproperty float ny\nproperty float nz\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n');
  const body = new ArrayBuffer(3 * 24 + 13);
  const dv = new DataView(body);
  [[0, 0, 0], [2, 0, 0], [0, 2, 0]].forEach((p, i) => { p.forEach((v, k) => dv.setFloat32(i * 24 + k * 4, v, true)); dv.setFloat32(i * 24 + 20, 1, true); });
  dv.setUint8(72, 3); [0, 1, 2].forEach((v, k) => dv.setInt32(73 + k * 4, v, true));
  const all = new Uint8Array(head.length + body.byteLength);
  all.set(head); all.set(new Uint8Array(body), head.length);
  const b = parsePLY(all.buffer);
  assert.equal(b.vertexCount, 3);
  assert.equal(b.max.x, 2);
  assert.equal(b.normal![2], 1);
});

import { Geometry, Mesh, StandardMaterial } from '../src/engine3d/scene';
import { finish } from '../src/engine3d/finish';
import { exportGLB } from '../src/engine3d/exportglb';
import { parseGLTF } from '../src/engine3d/gltf';

test('normal UV coordinates stay separate from the base texture', () => {
  const g = new Geometry(new Float32Array(9), { uv: new Float32Array([0,0,1,0,0,1]) });
  assert.equal(g.textureCoordinates(), g.uv);
  g.normalUv = new Float32Array([1,1,0,1,1,0]);
  assert.deepEqual([...g.textureCoordinates()!], [0,0,1,1,1,0,0,1,0,1,1,0]);
});

test('glass absorption survives a GLB round trip and respects optical distance', async () => {
  const m = new StandardMaterial();
  m.finish = finish({ thickness: 4, transmission: 1 });
  m.attenuationColor = [1, 0.5, 0.25];
  assert.deepEqual(m.transmissionTint(), [1,1,1]);
  m.attenuationDistance = 2;
  const blob = await exportGLB(new Mesh(new Geometry(new Float32Array([0,0,0,1,0,0,0,1,0])), m));
  const { scene } = await parseGLTF(await blob.arrayBuffer());
  const results: number[][] = [];
  scene.traverse(n => { if (n instanceof Mesh) results.push(n.material.transmissionTint()); });
  assert.deepEqual(results, [[1,0.25,0.0625]]);
});

test('required material extensions accept scalar values and reject unsupported textures', async () => {
  const load = (name: string, values: object) => parseGLTF(new TextEncoder().encode(JSON.stringify({
    asset: { version: '2.0' }, scenes: [{ nodes: [] }], nodes: [],
    extensionsUsed: [name], extensionsRequired: [name],
    materials: [{}, { extensions: { [name]: values } }],
  })).buffer);
  await load('KHR_materials_volume', { thicknessFactor: 0.3 });
  await load('KHR_materials_transmission', { transmissionFactor: 0.6 });
  await load('KHR_materials_ior', { ior: 1.45 });
  await load('KHR_materials_anisotropy', { anisotropyStrength: 0.5 });
  await load('KHR_materials_clearcoat', { clearcoatFactor: 1 });
  await assert.rejects(load('KHR_materials_transmission', { transmissionTexture: {index: 0} }), /transmissionTexture/);
  await assert.rejects(load('KHR_materials_clearcoat', { clearcoatNormalTexture: {index: 0} }), /clearcoatNormalTexture/);
  await assert.rejects(load('KHR_materials_ior', {ior: 11}), /limits/);
  await assert.rejects(load('KHR_materials_unknown', {}), /cannot open/);
});
