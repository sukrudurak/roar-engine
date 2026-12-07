/**
 * Automatic checks for Roar Motion.  Run with:  npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Motion } from '../src/motion/Motion';
import { getEase } from '../src/motion/eases';
import { getEase as ease2 } from '../src/motion/eases';

const near = (a: number, b: number, msg?: string) => assert.ok(Math.abs(a - b) < 1e-6, `${msg ?? ''} expected ${b}, got ${a}`);
const run = (m: Motion, seconds: number, step = 1 / 60) => { for (let t = 0; t < seconds - 1e-9; t += step) m.tick(Math.min(step, seconds - t)); };

test('eases start at 0 and end at 1', () => {
  const names = ['linear', 'power1', 'power2.in', 'power3.inOut', 'power4.out', 'sine.inOut', 'expo.in', 'circ.out', 'back.out', 'elastic.out', 'bounce.out', 'quad.in', 'steps(4)'];
  for (const n of names) {
    const f = ease2(n);
    near(f(0), 0, n + ' at 0');
    near(f(1), 1, n + ' at 1');
  }
  near(ease2('steps(4)')(0.3), 0.25, 'steps');
  near(ease2('power1.inOut')(0.5), 0.5, 'inOut midpoint');
  assert.equal(typeof getEase, 'function');
});

test('to() reaches the end value and fires callbacks once', () => {
  const m = new Motion();
  const box = { x: 0 };
  let starts = 0, completes = 0;
  m.to(box, { x: 100, duration: 1, ease: 'linear', onStart: () => starts++, onComplete: () => completes++ });
  run(m, 0.5);
  near(box.x, 50, 'half way');
  run(m, 1);
  near(box.x, 100, 'end');
  assert.equal(starts, 1);
  assert.equal(completes, 1);
});

test('relative values and delay', () => {
  const m = new Motion();
  const o = { x: 10, y: 50 };
  m.to(o, { x: '+=5', y: '-=20', duration: 1, delay: 0.5, ease: 'linear' });
  run(m, 0.5);
  near(o.x, 10, 'still waiting');
  run(m, 1);
  near(o.x, 15);
  near(o.y, 30);
});

test('from() jumps to the start straight away and ends where it was', () => {
  const m = new Motion();
  const o = { alpha: 1, y: 200 };
  m.from(o, { alpha: 0, y: 0, duration: 1, ease: 'linear' });
  near(o.alpha, 0, 'jumped to start');
  run(m, 1);
  near(o.alpha, 1);
  near(o.y, 200);
});

test('fromTo() and set()', () => {
  const m = new Motion();
  const o = { x: 999 };
  m.fromTo(o, { x: 0 }, { x: 10, duration: 1, ease: 'linear' });
  near(o.x, 0);
  run(m, 1);
  near(o.x, 10);
  m.set(o, { x: -3 });
  near(o.x, -3);
});

test('repeat + yoyo goes back and forth', () => {
  const m = new Motion();
  const o = { x: 0 };
  let repeats = 0;
  m.to(o, { x: 10, duration: 1, repeat: 1, yoyo: true, ease: 'linear', onRepeat: () => repeats++ });
  run(m, 1.5);
  near(o.x, 5, 'coming back');
  run(m, 0.5);
  near(o.x, 0, 'back home');
  assert.equal(repeats, 1);
});

test('timeline places things in order, with < > += -= and labels', () => {
  const m = new Motion();
  const a = { x: 0 }, b = { x: 0 }, c = { x: 0 }, d = { x: 0 };
  const tl = m.timeline({ defaults: { duration: 1, ease: 'linear' } });
  tl.to(a, { x: 1 })            // 0 → 1
    .to(b, { x: 1 }, '<')       // starts with a: 0 → 1
    .to(c, { x: 1 }, '+=0.5')   // 1.5 → 2.5
    .label('boom')              // 2.5
    .to(d, { x: 1 }, 'boom-=1'); // 1.5 → 2.5
  near(tl.duration, 2.5, 'duration');
  run(m, 1);
  near(a.x, 1); near(b.x, 1); near(c.x, 0);
  run(m, 1);
  near(c.x, 0.5, 'c half way at 2.0');
  near(d.x, 0.5, 'd half way at 2.0');
  assert.equal(tl.labelTime('boom'), 2.5);
});

test('sequential animations of the same property chain correctly', () => {
  const m = new Motion();
  const o = { x: 0 };
  const tl = m.timeline({ defaults: { duration: 1, ease: 'linear' } });
  tl.to(o, { x: 10 }).to(o, { x: 30 });
  run(m, 1.5);
  near(o.x, 20);
  run(m, 0.5);
  near(o.x, 30);
});

test('seek, progress, reverse and timeScale', () => {
  const m = new Motion();
  const o = { x: 0 };
  const tl = m.timeline({ defaults: { ease: 'linear' } });
  tl.to(o, { x: 10, duration: 1 }).to(o, { x: 20, duration: 1 });
  tl.pause();
  tl.progress(0.75);
  near(o.x, 15, 'progress 0.75');
  tl.seek(0.5);
  near(o.x, 5, 'seek back');
  tl.seek(2);
  tl.reverse();
  run(m, 1);
  near(o.x, 10, 'reversed one second');
  tl.timeScale(2);
  run(m, 0.25);
  near(o.x, 5, 'double speed');
});

test('stagger spreads start times', () => {
  const m = new Motion();
  const dots = [{ y: 0 }, { y: 0 }, { y: 0 }];
  m.to(dots, { y: 10, duration: 1, ease: 'linear', stagger: 0.5 });
  run(m, 1);
  near(dots[0].y, 10); near(dots[1].y, 5); near(dots[2].y, 0);
  const m2 = new Motion();
  const row = [{ y: 0 }, { y: 0 }, { y: 0 }];
  m2.to(row, { y: 10, duration: 1, ease: 'linear', stagger: { each: 0.5, from: 'end' } });
  run(m2, 1);
  near(row[2].y, 10); near(row[0].y, 0);
  const m3 = new Motion();
  const mid = [{ y: 0 }, { y: 0 }, { y: 0 }];
  m3.to(mid, { y: 10, duration: 1, ease: 'linear', stagger: { amount: 1, from: 'center' } });
  run(m3, 1);
  near(mid[1].y, 10, 'centre first'); near(mid[0].y, 0); near(mid[2].y, 0);
});

test('keyframes play one after another', () => {
  const m = new Motion();
  const o = { x: 0, y: 0 };
  m.to(o, { keyframes: [{ x: 10 }, { y: 10 }, { x: 0 }], duration: 3, ease: 'linear' });
  run(m, 1); near(o.x, 10); near(o.y, 0);
  run(m, 1); near(o.y, 10);
  run(m, 1); near(o.x, 0);
});

test('path goes through every point', () => {
  const m = new Motion();
  const o = { x: 0, y: 0, rotation: 0 };
  m.to(o, { path: [{ x: 10, y: 0 }, { x: 10, y: 10 }], duration: 2, ease: 'linear', autoRotate: true });
  run(m, 1);
  near(o.x, 10, 'first point'); near(o.y, 0);
  run(m, 1);
  near(o.x, 10); near(o.y, 10, 'last point');
  assert.ok(Math.abs(o.rotation - Math.PI / 2) < 0.2, 'faces down the path');
});

test('call() runs at the right time and await works', async () => {
  const m = new Motion();
  const log: string[] = [];
  const tl = m.timeline();
  tl.call(() => log.push('start')).to({ v: 0 }, { v: 1, duration: 1 }).call(() => log.push('end'));
  run(m, 0.5);
  assert.deepEqual(log, ['start']);
  run(m, 1);
  assert.deepEqual(log, ['start', 'end']);
  await tl; // already finished: resolves straight away
});

test('kill() stops one target', () => {
  const m = new Motion();
  const a = { x: 0 }, b = { x: 0 };
  m.to(a, { x: 10, duration: 1, ease: 'linear' });
  m.to(b, { x: 10, duration: 1, ease: 'linear' });
  run(m, 0.5);
  m.kill(a);
  run(m, 1);
  near(a.x, 5, 'a stopped'); near(b.x, 10);
});

test('function values give each target its own value', () => {
  const m = new Motion();
  const items = [{ x: 0 }, { x: 0 }, { x: 0 }];
  m.to(items, { x: (i: number) => (i + 1) * 10, duration: 1, ease: 'linear' });
  run(m, 1);
  near(items[0].x, 10); near(items[1].x, 20); near(items[2].x, 30);
});

// ---------- Lazy loading (the scene helper) ----------
import { SceneMotion } from '../src/motion/SceneMotion';

test('scene animations work before the Motion file has arrived', async () => {
  const sm = new SceneMotion();
  assert.equal(sm.loaded, false, 'nothing downloaded at first');
  const o = { x: 0, alpha: 1 };
  const t = sm.to(o, { x: 10, duration: 1, ease: 'linear' });
  assert.equal(typeof t.pause, 'function', 'stand-in has controls');
  await sm.load();
  assert.equal(sm.loaded, true);
  for (let i = 0; i < 60; i++) sm.tick(1 / 60);
  near(o.x, 10);
});

test('from() jumps to the start straight away, even while downloading', async () => {
  const sm = new SceneMotion();
  const items = [{ y: 100 }, { y: 200 }];
  sm.from(items, { y: '-=50', duration: 1, ease: 'linear', stagger: 0 });
  near(items[0].y, 50, 'no flash'); near(items[1].y, 150);
  await sm.load();
  for (let i = 0; i < 61; i++) sm.tick(1 / 60);
  near(items[0].y, 100); near(items[1].y, 200);
});

test('timeline calls are remembered and replayed in order', async () => {
  const sm = new SceneMotion();
  const o = { x: 0 };
  const log: string[] = [];
  const tl = sm.timeline({ defaults: { duration: 1, ease: 'linear' } });
  tl.to(o, { x: 10 }).label('half').call(() => log.push('label')).to(o, { x: 20 });
  const done = (async () => { await tl; log.push('done'); })();
  await sm.load();
  for (let i = 0; i < 125; i++) sm.tick(1 / 60);
  await done;
  near(o.x, 20);
  assert.deepEqual(log, ['label', 'done']);
  assert.equal(tl.labelTime('half'), 1);
});
