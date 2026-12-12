// 3D physics: balls and boxes land on sloped terrain at the right height; sensors and kinematic bodies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePhysics3D } from '../src/world3d/physics3d';
import { Actor3D } from '../src/world3d/Actor3D';
import { Mesh, Scene, StandardMaterial, shapes } from '../src/engine3d/scene';

const slope = (x: number, z: number) => x * 0.2 + Math.sin(z * 0.3);
function fakeScene() {
  const world = new Scene();
  return {
    world,
    terrainInfo: () => ({ size: 60, height: slope, detail: 120 }),
    groundAt: (x: number, z: number) => slope(x, z),
  } as never;
}
function ball(r: number, x: number, y: number, z: number): Actor3D {
  const a = new Actor3D(new Mesh(shapes.sphere(r, 16, 8), new StandardMaterial()));
  a.obj.position.set(x, y, z);
  a.shapeInfo = { kind: 'ball', r };
  return a;
}

test('things come to rest on the terrain surface (heightfield the right way round)', async () => {
  const w = await makePhysics3D(fakeScene());
  const balls = [[10, 4], [-8, -6], [3, 12]].map(([x, z]) => ball(0.5, x, slope(x, z) + 4, z));
  for (const b of balls) w.add(b, { friction: 1, damping: 2 });
  for (let i = 0; i < 300; i++) w.step(1 / 60);
  for (const b of balls) {
    const gap = b.y - slope(b.x, b.z);
    assert.ok(gap > 0.4 && gap < 0.65, `ball rests on the ground (gap ${gap.toFixed(3)} at ${b.x.toFixed(1)}, ${b.z.toFixed(1)})`);
  }
  w.dispose();
});

test('static bodies hold things up; sensors report hits but let things through', async () => {
  const w = await makePhysics3D(fakeScene());
  const shelf = new Actor3D(new Mesh(shapes.box(4, 0.2, 4), new StandardMaterial()));
  shelf.obj.position.set(0, 10, 0);
  shelf.shapeInfo = { kind: 'box', x: 4, y: 0.2, z: 4 };
  w.add(shelf, { type: 'static' });
  const zone = new Actor3D(new Mesh(shapes.box(2, 2, 2), new StandardMaterial()));
  zone.obj.position.set(0, 13, 0);
  zone.shapeInfo = { kind: 'box', x: 2, y: 2, z: 2 };
  let hits = 0;
  zone.onHit = () => { hits++; };
  w.add(zone, { type: 'static', sensor: true });
  const b = ball(0.3, 0, 16, 0);
  w.add(b, {});
  for (let i = 0; i < 240; i++) w.step(1 / 60);
  assert.ok(Math.abs(b.y - (10.1 + 0.3)) < 0.05, `ball sits on the shelf (y ${b.y.toFixed(3)})`);
  assert.ok(hits >= 1, 'the sensor felt the ball pass through');
  w.dispose();
});

test('the game can still move a body itself, and kinematic bodies follow the actor', async () => {
  const w = await makePhysics3D(fakeScene());
  const b = ball(0.5, 0, 20, 0);
  const body = w.add(b, { gravityScale: 0 });
  w.step(1 / 60);
  b.x = 5;                                   // teleport in code
  w.step(1 / 60);
  assert.ok(Math.abs(b.x - 5) < 0.01, 'teleport kept');
  body.setVelocity(2, 0, 0);
  for (let i = 0; i < 60; i++) w.step(1 / 60);
  assert.ok(Math.abs(b.x - 7) < 0.1, `moved 2 m in 1 s (x ${b.x.toFixed(2)})`);
  const lift = ball(0.5, 0, 30, 0);
  w.add(lift, { type: 'kinematic' });
  lift.y = 31;
  w.step(1 / 60);
  assert.equal(lift.y, 31, 'kinematic actor stays where the code puts it');
  w.dispose();
});
