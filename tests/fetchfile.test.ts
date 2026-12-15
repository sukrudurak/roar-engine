// Model downloads: standard path joining, a size limit and stopping when asked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchBytes, resolveUrl } from '../src/engine3d/fetchfile';

test('paths inside a model are joined like a browser does', () => {
  assert.equal(resolveUrl('tex.png', 'https://a.com/models/car.gltf'), 'https://a.com/models/tex.png');
  assert.equal(resolveUrl('../tex/t.png', 'https://a.com/models/car.gltf'), 'https://a.com/tex/t.png');
  assert.equal(resolveUrl('/abs.png', 'https://a.com/models/car.gltf'), 'https://a.com/abs.png');
  assert.equal(resolveUrl('t%20x.png', 'https://a.com/m/car.gltf?v=2'), 'https://a.com/m/t%20x.png');
  assert.equal(resolveUrl('data:image/png;base64,AA', 'https://a.com/m/c.gltf'), 'data:image/png;base64,AA');
  assert.equal(resolveUrl('car.bin', 'models/car.gltf'), 'models/car.bin');
  assert.equal(resolveUrl('car.bin', ''), 'car.bin');
});

test('downloads bigger than the limit are refused, and can be stopped', async () => {
  const big = `data:application/octet-stream;base64,${Buffer.alloc(3000).toString('base64')}`;
  assert.equal((await fetchBytes(big)).byteLength, 3000);
  await assert.rejects(fetchBytes(big, { maxBytes: 1000 }), /bigger than/);
  const stop = new AbortController();
  stop.abort();
  await assert.rejects(fetchBytes(big, { signal: stop.signal }));
});

test('a base address the URL parser refuses still joins by its folder', () => {
  assert.equal(resolveUrl('tex.png', 'http://[broken/models/car.gltf'), 'http://[broken/models/tex.png');
});

test('a download without a readable stream is still size-checked', async () => {
  const real = globalThis.fetch;
  const bytes = new Uint8Array(3000).buffer;
  globalThis.fetch = (async () => ({ ok: true, status: 200, headers: new Headers(), body: null, arrayBuffer: async () => bytes })) as unknown as typeof fetch;
  try {
    assert.equal((await fetchBytes('https://a.com/m.glb')).byteLength, 3000);
    await assert.rejects(fetchBytes('https://a.com/m.glb', { maxBytes: 1000 }), /bigger than/);
  } finally {
    globalThis.fetch = real;
  }
});
