// The WebGPU shader variants keep exactly the parts a mesh needs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STANDARD, DEPTH, SKY_BG, variant } from '../src/engine3d/gpu/wgsl';

test('variant() keeps and drops #if blocks, also nested ones', () => {
  const src = 'a\n#if X\nb\n#if Y\nc\n#endif\n#endif\nd';
  assert.equal(variant(src, new Set()), 'a\nd');
  assert.equal(variant(src, new Set(['X'])), 'a\nb\nd');
  assert.equal(variant(src, new Set(['X', 'Y'])), 'a\nb\nc\nd');
  assert.equal(variant(src, new Set(['Y'])), 'a\nd');
});

test('every standard shader variant is balanced and has no left-over markers', () => {
  const names = ['SKINNED', 'INSTANCED', 'USE_MAP', 'VERTEX_COLORS', 'UNLIT', 'SWAY', 'WEATHER', 'CLOUD_SHADOW'];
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

test('the sky has a 3D cloud variant, and cloud shadows only appear when asked for', () => {
  for (const defs of [[], ['VOLUME'], ['HDR'], ['VOLUME', 'HDR']]) {
    const out = variant(SKY_BG, new Set(defs));
    assert.equal((out.match(/\{/g) ?? []).length, (out.match(/\}/g) ?? []).length, `sky braces balance for ${defs}`);
    assert.equal(out.includes('volumeClouds('), defs.includes('VOLUME'));
    assert.equal(out.includes('let at = d.xz'), !defs.includes('VOLUME'), 'flat clouds only without VOLUME');
  }
  assert.ok(!variant(STANDARD, new Set()).includes('cloudShade'));
  assert.ok(variant(STANDARD, new Set(['CLOUD_SHADOW'])).includes('rad *= cloudShade('));
  assert.ok(!/sin\(/.test(variant(STANDARD, new Set(['CLOUD_SHADOW'])).split('fn cloudShade')[0].split('fn csHash')[1] ?? ''), 'cloud shadow noise has no sin()');
});

test('Standard shading respects shadow receivers and selects normal sampling on demand', () => {
  const plain = variant(STANDARD, new Set());
  assert.equal(plain.match(/D\.pbr\.w > 0\.5/g)?.length, 2);
  assert.doesNotMatch(plain, /textureSample\(normalMap/);
  const mapped = variant(STANDARD, new Set(['PHYSICAL', 'NORMAL_MAP', 'ENV_MAP']));
  assert.match(mapped, /textureSample\(normalMap/);
  assert.doesNotMatch(mapped, /^\s*#(if|endif|else)/m);
});

test('Screen refraction replaces the fallback only for opt-in transmissive materials', () => {
  const glass = variant(STANDARD, new Set(['PHYSICAL', 'REFRACT', 'ENV_MAP', 'HDR']));
  const plain = variant(STANDARD, new Set(['PHYSICAL', 'ENV_MAP']));
  assert.match(glass, /textureSampleLevel\(backdrop/);
  assert.doesNotMatch(glass, /base.a \*= 1.0-0.85/);
  assert.doesNotMatch(plain, /textureSampleLevel\(backdrop/);
  assert.match(plain, /base.a \*= 1.0-0.85/);
});

test('glass samples thickness only for mapped refractive surfaces', () => {
  const defs = new Set(['PHYSICAL', 'REFRACT']);
  assert.doesNotMatch(variant(STANDARD, defs), /textureSample\(thicknessMap/);
  defs.add('THICKNESS_MAP');
  const glass = variant(STANDARD, defs);
  assert.match(glass, /textureSample\(thicknessMap,mapSampler,o.uv.xy\).g/);
  assert.match(glass, /bent\*D.surface.w\*fraction/);
  assert.match(glass, /pow\(D.tintTurns.rgb,vec3f\(fraction\)\)/);
});
