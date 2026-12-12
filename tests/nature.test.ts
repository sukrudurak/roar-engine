// Cloth hangs from its pins without stretching, blows out in the wind and lies on the ground; grass and leaves stay on the ground.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeCloth, makeGrass, makeLeaves } from '../src/world3d/nature';
import type { Actor3D } from '../src/world3d/Actor3D';

const fake = (ground: number | null) => ({ add: (a: Actor3D) => a, groundAt: () => ground }) as never;
const run = (a: Actor3D, s: number) => { for (let i = 0; i < s * 60; i++) a.onUpdate!(1 / 60, a); };
const pt = (a: Actor3D, i: number) => { const p = (a.obj as any).geometry.position; return [p[i * 3] + a.x, p[i * 3 + 1] + a.y, p[i * 3 + 2] + a.z]; };

test('a flag on a pole hangs down when still and blows out in the wind', () => {
  const { actor, cloth } = makeCloth(fake(null), 0, 10, 0, { width: 3, height: 2, detail: 16, pin: 'left', wind: 0 }, () => {});
  const cols = 16, rows = 11;
  const pin0 = pt(actor, 0);
  run(actor, 4);
  assert.deepEqual(pt(actor, 0).map((v) => +v.toFixed(3)), pin0.map((v) => +v.toFixed(3)), 'pinned point stays');
  const far = pt(actor, cols - 1);
  assert.ok(far[1] < 9 && Math.hypot(far[0], far[2]) < 1.5, `free edge hangs down (${far.map((v) => v.toFixed(2))})`);
  // Length along the top edge is kept (no rubber cloth).
  let len = 0; for (let c = 0; c < cols - 1; c++) { const a = pt(actor, c), b = pt(actor, c + 1); len += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }
  assert.ok(len < 3 * 1.06, `top edge stretches < 6% (${len.toFixed(2)} m for 3 m)`);
  cloth.wind = 2;
  run(actor, 3);
  let sx = 0;
  for (let i = 0; i < 120; i++) { actor.onUpdate!(1 / 60, actor); sx += pt(actor, 5 * cols + cols - 1)[0]; }
  assert.ok(sx / 120 > 1.2, `wind blows it out along +x (average x ${(sx / 120).toFixed(2)})`);
  void rows;
});

test('a cloth dropped on the floor lies on it', () => {
  // The cloth adds a tiny random wobble; a fixed sequence makes this test give the same answer every time.
  const random = Math.random;
  let seed = 12345;
  Math.random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  let actor;
  try {
    actor = makeCloth(fake(0), -1, 1.5, -1, { width: 2, height: 2, detail: 10, pin: 'none', wind: 0 }, () => {}).actor;
    run(actor, 4);
  } finally {
    Math.random = random;
  }
  const ys = Array.from({ length: 100 }, (_, i) => pt(actor, i)[1]);
  assert.ok(Math.min(...ys) >= 0, 'never through the floor');
  const avg = ys.reduce((a, b) => a + b, 0) / ys.length;
  // Dropped from 1.5 m it usually lies flat (about 0.02 m) but may land folded (up to about 0.5 m in 40 runs).
  assert.ok(avg < 0.75, `falls and settles low (average height ${avg.toFixed(2)})`);
});

test('grass blades stand on the ground and leaves land on it', () => {
  const g = makeGrass(fake(2), { count: 500, area: 10 }, () => {});
  const m = (g.obj as any).instanceMatrix as Float32Array;
  for (let i = 0; i < 500; i++) assert.ok(Math.abs(m[i * 16 + 13] - 1.98) < 1e-4, 'blade root on the ground');
  const l = makeLeaves(fake(0), { count: 40, centre: { x: 0, y: 3, z: 0 }, area: { x: 4, y: 2, z: 4 } }, () => {});
  run(l, 8);
  const lm = (l.obj as any).instanceMatrix as Float32Array;
  let landed = 0;
  for (let i = 0; i < 40; i++) { assert.ok(lm[i * 16 + 13] >= 0.01, 'never below ground'); if (lm[i * 16 + 13] < 0.05) landed++; }
  assert.ok(landed > 5, `some leaves rest on the ground (${landed})`);
});
