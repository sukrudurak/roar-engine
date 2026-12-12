// Damaged, cut-short, oversized and odd model files: every loader must either open the file or stop with a clear
// [Roar.js] message — never hang, never throw a raw error, never leave a rejected promise behind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseGLTF } from '../src/engine3d/gltf';
import { parseFBX } from '../src/engine3d/fbx';
import { parseOBJ, parseSTL, parsePLY } from '../src/engine3d/loaders';
import { fetchBytes, resolveUrl, pictureSize, budgetFor } from '../src/engine3d/fetchfile';

const here = new URL('tests/fixtures/', 'file://' + process.cwd() + '/');
const fixture = (n: string) => { const b = readFileSync(new URL(n, here)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const unhandled: unknown[] = [];
process.on('unhandledRejection', (e) => unhandled.push(e));
const quietWarn = console.warn;

/** Open a file; it must load or fail with a clear message, within 3 seconds. */
async function opens(what: string, run: () => unknown): Promise<'loaded' | 'refused'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([Promise.resolve().then(run), new Promise((_, no) => { timer = setTimeout(() => no(new Error(`HANG ${what}`)), 3000); })]);
    return 'loaded';
  } catch (e) {
    assert.ok(e instanceof Error, `${what}: threw ${typeof e}, not an Error`);
    assert.ok(!e.message.startsWith('HANG'), `${what}: took longer than 3 seconds`);
    assert.ok(e.message.startsWith('[Roar.js]'), `${what}: unclear error "${e.message.slice(0, 100)}"`);
    return 'refused';
  } finally {
    clearTimeout(timer);
  }
}

let seed = 9;
const rnd = (n: number) => { seed = (seed * 16807) % 2147483647; return seed % n; };
function damage(buf: ArrayBuffer, flips: number): ArrayBuffer[] {
  const out: ArrayBuffer[] = [];
  const n = buf.byteLength;
  for (const cut of [0, 3, 4, 11, 12, 19, 20, 27, 0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.99]) out.push(buf.slice(0, cut < 1 ? Math.floor(n * cut) : cut));
  for (let i = 0; i < flips; i++) { const c = new Uint8Array(buf.slice(0)); for (let k = 0; k < 1 + rnd(12); k++) c[rnd(n)] = rnd(256); out.push(c.buffer); }
  return out;
}

test('fuzz: damaged glTF/GLB files (plain, Draco, meshopt, skinned, morph) load or fail clearly', async () => {
  console.warn = () => undefined;
  const tally = { loaded: 0, refused: 0 };
  for (const f of ['shapes.glb', 'tree.glb', 'scene-ref.glb', 'shapes-draco.glb', 'tree-draco.glb', 'shapes-meshopt.glb', 'tree-meshopt.glb', 'morph.glb']) {
    for (const m of damage(fixture(f), 150)) tally[await opens(f, () => parseGLTF(m))]++;
  }
  console.warn = quietWarn;
  assert.ok(tally.refused > 300 && tally.loaded > 0, JSON.stringify(tally));
});

test('fuzz: damaged FBX, OBJ, STL and PLY files load or fail clearly', async () => {
  console.warn = () => undefined;
  for (const m of damage(fixture('scene.fbx'), 200)) await opens('fbx', () => parseFBX(m));
  const obj = new TextEncoder().encode('v 0 0 0\nv 1 0 0\nv 0 1 0\nvn 0 0 1\nvt 0 0\nf 1/1/1 2/1/1 3/1/1\n').buffer;
  for (const m of damage(obj, 200)) await opens('obj', () => parseOBJ(new TextDecoder().decode(m)));
  const stl = new ArrayBuffer(84 + 50); new DataView(stl).setUint32(80, 1, true);
  for (const m of damage(stl, 100)) await opens('stl', () => parseSTL(m));
  const ply = new TextEncoder().encode('ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0\n1 0 0\n0 1 0\n3 0 1 2\n').buffer;
  for (const m of damage(ply, 200)) await opens('ply', () => parsePLY(m));
  console.warn = quietWarn;
});

/** A GLB built from JSON and a binary part, for targeted damage. */
function glb(json: object, bin: Uint8Array): ArrayBuffer {
  let j = new TextEncoder().encode(JSON.stringify(json));
  const pad = (4 - (j.length % 4)) % 4;
  j = Uint8Array.from([...j, ...new Array(pad).fill(32)]);
  const binPad = new Uint8Array(Math.ceil(bin.length / 4) * 4); binPad.set(bin);
  const out = new Uint8Array(12 + 8 + j.length + 8 + binPad.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, j.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(j, 20);
  dv.setUint32(20 + j.length, binPad.length, true); dv.setUint32(24 + j.length, 0x004e4942, true); out.set(binPad, 28 + j.length);
  return out.buffer;
}
const tri = () => {
  const pos = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const idx = new Uint16Array([0, 1, 2]);
  const bin = new Uint8Array(36 + 6); bin.set(new Uint8Array(pos.buffer)); bin.set(new Uint8Array(idx.buffer), 36);
  const json: any = {
    asset: { version: '2.0' }, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], buffers: [{ byteLength: 44 }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
  };
  return { json, bin };
};
const refusedWith = async (make: (j: any, b: Uint8Array) => void, re: RegExp, budget?: object) => {
  const { json, bin } = tri();
  make(json, bin);
  await assert.rejects(parseGLTF(glb(json, bin), '', { budget }), (e: Error) => { assert.match(e.message, re); return true; });
};

test('targeted: invalid offsets, counts, indices, references and extensions', async () => {
  const ok = tri();
  const m = await parseGLTF(glb(ok.json, ok.bin));
  assert.ok(m.scene, 'the good triangle opens');
  await refusedWith((j) => { j.accessors[0].byteOffset = 40; }, /data part 0 reaches outside its buffer/);
  await refusedWith((j) => { j.accessors[0].count = 1_000_000; }, /reaches outside its buffer/);
  await refusedWith((j) => { j.accessors[0].count = -1; }, /wrong count/);
  await refusedWith((j) => { j.bufferViews[0].byteLength = 4000; }, /reaches outside its buffer/);
  await refusedWith((j) => { j.accessors[0].componentType = 1234; }, /unknown type/);
  await refusedWith((_j, b) => { new DataView(b.buffer).setUint16(36 + 4, 7, true); }, /points to corner 7, but the mesh has only 3/);
  await refusedWith((j) => { j.meshes[0].primitives[0].attributes.POSITION = 9; }, /data part 9 is missing/);
  await refusedWith((j) => { j.bufferViews[0].buffer = 4; }, /missing buffer/);
  await refusedWith((j) => { j.buffers = [{ byteLength: 10 }, { byteLength: 10 }]; j.bufferViews[0].buffer = 1; }, /buffer is missing/);
  await refusedWith((j) => { j.extensionsRequired = ['KHR_made_up']; }, /KHR_made_up/);
  await refusedWith((j) => { j.accessors = 'nope'; }, /"accessors" is not a list/);
  await refusedWith((j) => { j.animations = [{ channels: [{ sampler: 3, target: { node: 0, path: 'translation' } }], samplers: [] }]; }, /animation 0 points to a missing part/);
});

test('budgets: what a model unpacks into is limited, not only its download size', async () => {
  await refusedWith(() => undefined, /more than 2 corners \(vertices\).*budget: \{ vertices/, { vertices: 2 });
  await refusedWith(() => undefined, /more than 2 triangle corners \(indices\)/, { indices: 2 });
  const b = budgetFor({ vertices: 10 });
  b.spend('vertices', 6);
  assert.throws(() => b.spend('vertices', 6), /more than 10 corners/);
  assert.throws(() => budgetFor().spend('indices', NaN), /damaged/);
});

test('pictures: their size is read from the header, and a picture too big to open is left out (the model still loads)', async () => {
  const png = (w: number, h: number) => { const b = new Uint8Array(33); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]); const dv = new DataView(b.buffer); dv.setUint32(16, w); dv.setUint32(20, h); return b; };
  assert.deepEqual(pictureSize(png(100000, 100000)), { width: 100000, height: 100000 });
  assert.deepEqual(pictureSize(Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x20, 0, 0x10, 0])), { width: 32, height: 16 });
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0x01, 0x00, 0x02, 0x00, 3]);
  assert.deepEqual(pictureSize(jpeg), { width: 512, height: 256 });
  assert.equal(pictureSize(Uint8Array.from([1, 2, 3])), null);
  // A model whose picture claims 100,000 × 100,000 pixels: the picture is left out, the model opens.
  const { json, bin } = tri();
  const pic = png(100000, 100000);
  const all = new Uint8Array(44 + pic.length); all.set(bin); all.set(pic, 44);
  json.buffers[0].byteLength = all.length;
  json.bufferViews.push({ buffer: 0, byteOffset: 44, byteLength: pic.length });
  json.images = [{ bufferView: 2, mimeType: 'image/png' }];
  json.textures = [{ source: 0 }];
  json.materials = [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }];
  json.meshes[0].primitives[0].material = 0;
  const warned: string[] = [];
  console.warn = (...a: unknown[]) => { warned.push(a.join(' ')); };
  const m = await parseGLTF(glb(json, all));
  console.warn = quietWarn;
  assert.ok(m.scene);
  assert.ok(warned.some((w) => /100000 × 100000, too big to open safely, so it was left out/.test(w)), warned.join('\n'));
});

test('OBJ and PLY: missing corners, non-numbers and promised counts are checked', async () => {
  assert.throws(() => parseOBJ('v 0 0 0\nv 1 0 0\nf 1 2 99\n'), /line 3 uses corner 99, but the file has 2 corners/);
  assert.throws(() => parseOBJ('v 0 zero 0\n'), /line 1 has "zero" where a number should be/);
  assert.throws(() => parsePLY(new TextEncoder().encode('ply\nformat binary_little_endian 1.0\nelement vertex 4000000000\nproperty float x\nend_header\n').buffer), /cut short: its header promises 4,000,000,000 vertex items/);
  assert.throws(() => parsePLY(new TextEncoder().encode('ply\nformat ascii 1.0\nelement vertex -3\nend_header\n').buffer), /wrong count/);
  const geo = parseOBJ('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\nf -3 -2 -1\n');
  assert.equal(geo.position.length, 18, 'negative (relative) corners still work');
  assert.deepEqual([...geo.position.slice(9)], [0, 0, 0, 1, 0, 0, 0, 1, 0], 'and point at the same corners');
});

test('downloads: wrong addresses, network failures and stopped downloads', async () => {
  await assert.rejects(fetchBytes('http://127.0.0.1:9/model.glb'), /Could not download "http:\/\/127\.0\.0\.1:9\/model\.glb": the address is wrong or the network is not working/);
  await assert.rejects(fetchBytes('not a url at all'), /\[Roar\.js\] Could not download/);
  const stop = new AbortController();
  stop.abort();
  await assert.rejects(fetchBytes('data:application/octet-stream;base64,AAAA', { signal: stop.signal }), (e: Error) => e.name === 'AbortError');
  await assert.rejects(fetchBytes('data:application/octet-stream;base64,AAAAAAAA', { maxBytes: 3 }), /bigger than the 0 MB limit/);
  assert.equal(resolveUrl('textures/wood.png', 'models/house/house.gltf'), 'models/house/textures/wood.png');
  assert.equal(resolveUrl('../shared/a.bin', 'https://example.com/models/x/y.gltf'), 'https://example.com/models/shared/a.bin');
  assert.equal(resolveUrl('a b.png', 'm/model.gltf'), 'm/a%20b.png');
  assert.equal(resolveUrl('data:image/png;base64,AA', 'm/x.gltf'), 'data:image/png;base64,AA');
});

test('repeated loading of the same model gives separate, complete models', async () => {
  const data = fixture('shapes.glb');
  const models = [];
  for (let i = 0; i < 50; i++) models.push(await parseGLTF(data.slice(0)));
  assert.equal(new Set(models.map((m) => m.scene)).size, 50);
});

test('no loader left a rejected promise behind', async () => {
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(unhandled.map((e) => String((e as Error)?.message ?? e).slice(0, 100)), []);
});
