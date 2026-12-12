// The WebGPU shader variants keep exactly the parts a mesh needs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STANDARD, DEPTH, variant } from '../src/engine3d/gpu/wgsl';

test('variant() keeps and drops #if blocks, also nested ones', () => {
  const src = 'a\n#if X\nb\n#if Y\nc\n#endif\n#endif\nd';
  assert.equal(variant(src, new Set()), 'a\nd');
  assert.equal(variant(src, new Set(['X'])), 'a\nb\nd');
  assert.equal(variant(src, new Set(['X', 'Y'])), 'a\nb\nc\nd');
  assert.equal(variant(src, new Set(['Y'])), 'a\nd');
});

test('every standard shader variant is balanced and has no left-over markers', () => {
  const names = ['SKINNED', 'INSTANCED', 'USE_MAP', 'VERTEX_COLORS', 'UNLIT', 'SWAY', 'WEATHER'];
  for (let mask = 0; mask < 1 << names.length; mask++) {
    const defs = new Set(names.filter((_, i) => mask & (1 << i)));
    for (const src of [STANDARD, DEPTH]) {
      const out = variant(src, defs);
      assert.ok(!/^\s*#(if|endif|else)/m.test(out), 'no markers left');
      const open = (out.match(/\{/g) ?? []).length, close = (out.match(/\}/g) ?? []).length;
      assert.equal(open, close, `braces balance for ${[...defs]}`);
      assert.equal(out.includes('v.joints'), defs.has('SKINNED'), 'bones only when skinned');
    }
  }
});

test('every screen effect has a WebGPU shader, and the outline mask variant draws white', async () => {
  const { EFFECTS } = await import('../src/engine3d/gpu/effects');
  const { ORDER } = await import('../src/engine3d/postinfo');
  for (const n of [...ORDER, 'copy']) {
    const src = EFFECTS[n];
    assert.ok(src, `${n} has a shader`);
    assert.ok(src.includes('@fragment fn fs'), `${n} has a fragment entry`);
    assert.equal((src.match(/\{/g) ?? []).length, (src.match(/\}/g) ?? []).length, `${n} braces balance`);
  }
  const mask = variant(DEPTH, new Set(['MASK']));
  assert.ok(mask.includes('F.proj * F.view') && mask.includes('vec4f(1.0)'));
  assert.ok(!variant(DEPTH, new Set()).includes('@fragment'), 'shadow depth stays vertex-only');
});
