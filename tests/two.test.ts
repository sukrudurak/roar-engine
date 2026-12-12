/**
 * Automatic checks for the 2D extras (frames, collisions, behaviours, camera).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFrames } from '../src/two/frames';
import { moveAxis, makeBehaviour } from '../src/two/behaviours';
import { Camera2D } from '../src/Camera2D';

test('sprite sheet frames from text', () => {
  assert.deepEqual(parseFrames('0-3'), [0, 1, 2, 3]);
  assert.deepEqual(parseFrames('5-3'), [5, 4, 3]);
  assert.deepEqual(parseFrames('0,2, 4'), [0, 2, 4]);
  assert.deepEqual(parseFrames('1-2,7'), [1, 2, 7]);
  assert.deepEqual(parseFrames([3, 1]), [3, 1]);
});

/** A tiny world: 32px tiles, a floor on row 5 and a wall at column 6. */
function world(keys: Record<string, boolean> = {}, pressed: Record<string, boolean> = {}) {
  const rows = ['........', '........', '......#.', '......#.', '......#.', '########'];
  const map = {
    size: 32, x: 0, y: 0,
    isSolidAt: (x: number, y: number) => rows[Math.floor(y / 32)]?.[Math.floor(x / 32)] === '#',
  };
  const input = {
    isDown: (n: string) => !!keys[n],
    wasPressed: (n: string) => !!pressed[n],
    axisX: () => (keys.right ? 1 : 0) - (keys.left ? 1 : 0),
    axisY: () => (keys.down ? 1 : 0) - (keys.up ? 1 : 0),
  };
  const scene: any = { maps: [map], withTag: () => [], input, width: 800, height: 600, camera: new Camera2D(800, 600) };
  const actor: any = {
    x: 48, y: 100, vx: 0, vy: 0, width: 20, height: 30, rotation: 0, alpha: 1, flipX: false, onGround: false,
    alive: true, behaviours: [], scene, destroy() { this.alive = false; },
  };
  const step = (dt: number) => { for (const b of actor.behaviours) b.update(dt); };
  return { scene, actor, step, keys, pressed };
}

test('moving into a wall stops at its edge', () => {
  const { scene, actor } = world();
  actor.y = 100;
  const hit = moveAxis(scene, actor, 500, 'x');
  assert.equal(hit, true);
  assert.equal(actor.x, 6 * 32 - 10);
});

test('platformer falls, lands on the floor and can jump', () => {
  const w = world();
  makeBehaviour(w.actor, 'platformer', {});
  for (let i = 0; i < 120; i++) w.step(1 / 60);
  assert.equal(w.actor.onGround, true);
  assert.equal(w.actor.y, 5 * 32 - 15);
  w.pressed.jump = true; w.keys.jump = true;
  w.step(1 / 60);
  w.pressed.jump = false;
  assert.ok(w.actor.vy < 0, 'jumps up');
  for (let i = 0; i < 10; i++) w.step(1 / 60);
  assert.ok(w.actor.y < 5 * 32 - 15 - 20, 'is in the air');
});

test('platformer runs right and stops at the wall', () => {
  const w = world({ right: true });
  makeBehaviour(w.actor, 'platformer', {});
  for (let i = 0; i < 180; i++) w.step(1 / 60);
  assert.equal(w.actor.x, 6 * 32 - 10);
  assert.equal(w.actor.flipX, false);
});

test('eightDirection moves diagonally at the same speed', () => {
  const w = world({ right: true, up: true });
  w.actor.x = 100; w.actor.y = 60;
  makeBehaviour(w.actor, 'eightDirection', { speed: 100 });
  w.step(0.1);
  assert.ok(Math.abs(Math.hypot(w.actor.x - 100, w.actor.y - 60) - 10) < 1e-6);
});

test('bullet is removed when it hits a wall', () => {
  const w = world();
  w.actor.x = 100; w.actor.y = 100;
  makeBehaviour(w.actor, 'bullet', { speed: 600, angle: 0 });
  for (let i = 0; i < 30 && w.actor.alive; i++) w.step(1 / 60);
  assert.equal(w.actor.alive, false);
});

test('fade removes the actor at the end', () => {
  const w = world();
  makeBehaviour(w.actor, 'fade', { duration: 0.5 });
  w.step(0.25);
  assert.ok(Math.abs(w.actor.alpha - 0.5) < 1e-6);
  w.step(0.3);
  assert.equal(w.actor.alive, false);
});

test('camera follows and stays inside its bounds', () => {
  const cam = new Camera2D(800, 600);
  cam.bounds(0, 0, 2000, 600);
  cam.follow({ x: 1900, y: 300, alive: true } as any, { smooth: 1 });
  cam.update(1 / 60);
  assert.equal(cam.x, 2000 - 400);
  assert.equal(cam.y, 300);
  const p = cam.toWorld(0, 0);
  assert.deepEqual(p, { x: 1200, y: 0 });
});
