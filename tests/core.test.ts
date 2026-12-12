// The engine's core logic, without a browser: maths, tweens, model animation, picking and script helpers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clamp, lerp, rand, randInt, pick } from '../src/util';
import { Ease, Tween } from '../src/Tween';
import { Vec3, Euler, mat4, quat, colorToLinear } from '../src/engine3d/math';
import { Clip, AnimationPlayer } from '../src/engine3d/animation';
import { Node3D, Mesh, Geometry, StandardMaterial, Camera } from '../src/engine3d/scene';
import { cameraRay, raycast } from '../src/engine3d/pick';
import { compile, safe, hex, gameVars, lmsHelper, portalHelper } from '../src/scripting';

const near = (a: number, b: number, e = 1e-4) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);

test('small helpers: clamp, lerp, random numbers stay in range', () => {
  assert.equal(clamp(5, 0, 3), 3); assert.equal(clamp(-1, 0, 3), 0); assert.equal(lerp(0, 10, 0.25), 2.5);
  for (let i = 0; i < 200; i++) {
    const r = rand(2, 4); assert.ok(r >= 2 && r < 4);
    const n = randInt(1, 6); assert.ok(Number.isInteger(n) && n >= 1 && n <= 6);
    assert.ok(['a', 'b'].includes(pick(['a', 'b'])));
  }
});

test('tweens move to the target over time, wait for a delay and call onDone once', () => {
  const box = { x: 0, alpha: 1 };
  let done = 0;
  const tw = new Tween(box, { x: 100, alpha: 0 }, 1, { ease: Ease.linear, delay: 0.5, onDone: () => done++ });
  tw.step(0.4); assert.equal(box.x, 0);                 // still waiting
  tw.step(0.6); near(box.x, 50); near(box.alpha, 0.5);  // half way
  tw.step(1); assert.equal(box.x, 100); assert.ok(tw.done);
  tw.step(1); assert.equal(done, 1);
  for (const [name, f] of Object.entries(Ease)) { near(f(0), 0, 1e-6); near(f(1), 1, 1e-6); assert.ok(Number.isFinite(f(0.5)), name); }
});

test('3D maths: matrices invert, compose and come apart again; rotations round-trip', () => {
  const p = new Vec3(1, 2, 3), s = new Vec3(2, 2, 2);
  const q = quat.fromEuler(quat.create(), 0.3, -0.7, 1.1);
  const m = mat4.compose(mat4.create(), p, q, s);
  const inv = mat4.invert(mat4.create(), m)!;
  const id = mat4.multiply(mat4.create(), m, inv);
  for (let i = 0; i < 16; i++) near(id[i], i % 5 === 0 ? 1 : 0);
  const p2 = new Vec3(), q2 = quat.create(), s2 = new Vec3();
  mat4.decompose(m, p2, q2, s2);
  near(p2.x, 1); near(p2.y, 2); near(p2.z, 3); near(s2.x, 2);
  const e = quat.toEuler(q, new Euler());
  near(e.x, 0.3); near(e.y, -0.7); near(e.z, 1.1);
  const half = quat.slerp(quat.create(), quat.create(), quat.fromAxisAngle(quat.create(), new Vec3(0, 1, 0), Math.PI / 2), 0.5);
  near(half[1], Math.sin(Math.PI / 8)); near(half[3], Math.cos(Math.PI / 8));
  assert.deepEqual(colorToLinear('#000000'), [0, 0, 0]);
  near(colorToLinear('#ffffff')[0], 1);
  near(new Vec3(3, 4, 0).length(), 5);
  assert.equal(mat4.invert(mat4.create(), new Float32Array(16)), null);   // a flat matrix has no inverse
});

test('model animation: keys are blended and loop', () => {
  const node = new Node3D();
  const clip = new Clip('Walk', [{ node, path: 'translation', times: new Float32Array([0, 1]), values: new Float32Array([0, 0, 0, 10, 0, 0]), interpolation: 'LINEAR' }]);
  assert.equal(clip.duration, 1);
  const player = new AnimationPlayer();
  player.play(clip, { fade: 0 });
  player.update(0.5); near(node.position.x, 5);
  player.update(0.75); near(node.position.x, 2.5);     // looped round
  const once = new Clip('Jump', [{ node, path: 'translation', times: new Float32Array([0, 1]), values: new Float32Array([0, 0, 0, 0, 4, 0]), interpolation: 'STEP' }]);
  player.play(once, { fade: 0, loop: false });
  player.update(3); near(node.position.y, 4);           // stays on the last key
});

test('picking: a ray from the camera finds the nearest box', () => {
  const box = (z: number) => {
    // A 1 m cube made of 12 triangles.
    const v = [-0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, -0.5, -0.5, 0.5, -0.5, -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5];
    const idx = [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 3, 2, 6, 3, 6, 7, 0, 3, 7, 0, 7, 4, 1, 5, 6, 1, 6, 2];
    const m = new Mesh(new Geometry(new Float32Array(v), { index: new Uint16Array(idx) }), new StandardMaterial());
    m.position.set(0, 0, z);
    return m;
  };
  const world = new Node3D();
  const far = box(-10), nearBox = box(-4), aside = box(-4);
  aside.position.x = 5;
  world.add(far); world.add(nearBox); world.add(aside);
  world.updateWorld();
  const cam = new Camera();
  cam.position.set(0, 0, 0);
  cam.updateWorld();
  const hits = raycast(world, cameraRay(cam, 0, 0));
  assert.equal(hits[0].node, nearBox);
  near(hits[0].distance, 3.5 - cam.near, 0.01);   // the ray starts at the camera's near plane
  assert.ok(!hits.some((h) => h.node === aside));
});

test('script helpers: scripts get create/update hooks, mistakes are reported once, colours and helpers are safe', () => {
  const hooks = compile('let n = 0; function create() { n = 5; } function update(dt) { self.x += n * dt; }', 'test', { self: { x: 1 } });
  const self = { x: 1 };
  const h2 = compile('function update(dt) { self.x += 10 * dt; }', 'test', { self });
  h2.update?.(0.5); assert.equal(self.x, 6);
  assert.equal(typeof hooks.create, 'function');
  const told = new Set<string>();
  const warn = console.error; let reported = 0; console.error = () => { reported++; };
  try { safe('obj', () => { throw new Error('oops'); }, told); safe('obj', () => { throw new Error('oops'); }, told); } finally { console.error = warn; }
  assert.ok(reported <= 1);
  assert.equal(hex('#123456', '#fff'), '#123456');
  assert.equal(hex(undefined, '#fff'), '#fff');
  const game = {};
  const v = gameVars(game, { variables: { score: 2 } }); v.score = 3;
  assert.equal(gameVars(game, {}).score, 3);              // one set of variables per game
  assert.doesNotThrow(() => { lmsHelper().complete(); lmsHelper().score(1, 2); portalHelper().happy?.(); });
});

test('an old API name warns once with what to use instead', async () => {
  const { deprecated } = await import('../src/deprecate');
  const warn = console.warn; const said: string[] = []; console.warn = (m: string) => { said.push(m); };
  try { deprecated('scene.oldThing()', 'scene.newThing()', '0.5'); deprecated('scene.oldThing()', 'scene.newThing()', '0.5'); } finally { console.warn = warn; }
  assert.equal(said.length, 1);
  assert.match(said[0], /newThing/);
});
