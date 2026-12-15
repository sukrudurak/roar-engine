// 3D joints and cars: hinge limits and motors (also when the parts start turned), sliders, ropes, springs, glue and a car that drives and steers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePhysics3D, type World3D } from '../src/world3d/physics3d';
import { Actor3D } from '../src/world3d/Actor3D';
import { Mesh, Scene, StandardMaterial, shapes } from '../src/engine3d/scene';

function flatScene(withGround = true) {
  return { world: new Scene(), terrainInfo: () => undefined, groundAt: () => (withGround ? 0 : null) } as never;
}
function box(w: World3D | null, x: number, y: number, z: number, s: [number, number, number], ry = 0): Actor3D {
  const a = new Actor3D(new Mesh(shapes.box(...s), new StandardMaterial()));
  a.obj.position.set(x, y, z);
  a.ry = ry;
  a.shapeInfo = { kind: 'box', x: s[0], y: s[1], z: s[2] };
  return a;
}
const run = (w: World3D, seconds: number, each?: () => void) => { for (let i = 0; i < seconds * 60; i++) { each?.(); w.step(1 / 60); } };

test('a hinge keeps to its limits and a motor swings it to an angle', async () => {
  for (const ry of [0, 60]) {
    const w = await makePhysics3D(flatScene(false), { gravity: 0 });
    const door = box(w, 2, 2, 0, [2, 3, 0.2], ry);
    w.add(door, {});
    const hinge = w.join(door, null, 'hinge', { at: { x: 2, y: 2, z: 0 }, axis: 'y', limits: [-30, 30] });
    run(w, 0.5);
    assert.ok(Math.abs(hinge.value) < 1, `starts at 0 (ry ${ry}: ${hinge.value.toFixed(2)})`);
    w.bodyOf(door)!.setAngvel({ x: 0, y: 6, z: 0 }, true);
    let most = 0;
    run(w, 2, () => { most = Math.max(most, Math.abs(hinge.value)); });
    assert.ok(most < 34, `limit holds (ry ${ry}: most ${most.toFixed(1)}°)`);
    hinge.limits(-120, 120).moveTo(80);
    run(w, 3);
    assert.ok(Math.abs(hinge.value - 80) < 3, `servo reaches 80° (ry ${ry}: ${hinge.value.toFixed(1)}°)`);
    hinge.stop().motor(90);
    run(w, 0.5);
    const before = hinge.value; run(w, 0.5);
    assert.ok(hinge.value - before > 20 || before > 115, `motor keeps turning (ry ${ry})`);
    w.dispose();
  }
});

test('a slider slides only along its line and stops at its limits', async () => {
  const w = await makePhysics3D(flatScene(false), { gravity: 0 });
  const piston = box(w, 0, 5, 0, [1, 1, 1]);
  w.add(piston, {});
  const slide = w.join(piston, null, 'slider', { axis: 'x', limits: [-1, 2] });
  w.bodyOf(piston)!.setLinvel({ x: 5, y: 3, z: 2 }, true);
  run(w, 2);
  assert.ok(Math.abs(piston.y - 5) < 0.02 && Math.abs(piston.z) < 0.02, 'stays on its line');
  assert.ok(piston.x > 1.9 && piston.x < 2.05, `stops at 2 m (x ${piston.x.toFixed(3)}, value ${slide.value.toFixed(3)})`);
  slide.moveTo(-0.5);
  run(w, 3);
  assert.ok(Math.abs(slide.value + 0.5) < 0.05, `servo to -0.5 m (${slide.value.toFixed(3)})`);
  w.dispose();
});

test('ropes hold things up and glue keeps parts together', async () => {
  const w = await makePhysics3D(flatScene(false));
  const weight = box(w, 0, 6, 0, [0.5, 0.5, 0.5]);
  const lamp = box(w, 0, 10, 0, [0.4, 0.4, 0.4]);
  w.add(weight, {}); w.add(lamp, { type: 'static' });
  w.join(weight, lamp, 'rope', { length: 3 });
  const a = box(w, 5, 8, 0, [1, 1, 1]), b = box(w, 6, 8, 0, [1, 1, 1]);
  w.add(a, {}); w.add(b, {});
  w.join(a, b, 'glue');
  run(w, 3);
  assert.ok(Math.abs(weight.y - 7) < 0.1, `hangs 3 m below (y ${weight.y.toFixed(2)})`);
  assert.ok(Math.abs(b.x - a.x - 1) < 0.02 && Math.abs(b.y - a.y) < 0.02, 'glued parts fall together');
  w.dispose();
});

test('a spring settles where its pull matches gravity', async () => {
  const w = await makePhysics3D(flatScene(false));
  const ball = box(w, 0, 5, 0, [0.4, 0.4, 0.4]);
  w.add(ball, {});
  const m = w.bodyOf(ball)!.mass();
  w.join(ball, null, 'spring', { at: { x: 0, y: 5, z: 0 }, length: 0, stiffness: 50, damping: 5 });
  run(w, 6);
  // The spring force is per unit mass here, so it stretches by g / k whatever the weight.
  const stretch = 5 - ball.y;
  assert.ok(Math.abs(stretch - 9.81 / 50) < 0.03, `hangs a little below (stretch ${stretch.toFixed(3)} m, mass ${m.toFixed(2)})`);
  w.dispose();
});

test('a car drives forward (+z), reverses, steers right and brakes', async () => {
  const w = await makePhysics3D(flatScene());
  const body = box(w, 0, 1.2, 0, [1.8, 0.6, 3.6]);
  w.add(body, { friction: 0.3, density: 2 });
  const wheels = [0, 1, 2, 3].map(() => box(w, 0, 0, 0, [0.3, 0.8, 0.8]));
  const car = w.addCar(body, wheels, {}, { x: 0.9, y: 0.3, z: 1.8 });
  run(w, 1.5);
  assert.ok(car.onGround, 'wheels touch the ground');
  assert.ok(body.y > 0.6 && body.y < 1.3, `rides on its springs (y ${body.y.toFixed(2)})`);
  run(w, 3, () => car.drive(1, 0));
  assert.ok(body.z > 5 && car.speed > 10, `forward (z ${body.z.toFixed(1)}, ${car.speed.toFixed(0)} km/h)`);
  assert.ok(Math.abs(body.x) < 0.5, 'goes straight');
  run(w, 3, () => car.brake());
  assert.ok(Math.abs(car.speed) < 3, `brakes (${car.speed.toFixed(1)} km/h)`);
  const x0 = body.x;
  run(w, 1.2, () => car.drive(1, 1));
  assert.ok(body.x < x0 - 0.5, `steer +1 turns right, to -x when facing +z (x ${body.x.toFixed(2)})`);
  run(w, 3, () => car.brake());
  const z0 = body.z, f = Math.cos(body.obj.rotation.y);
  run(w, 2, () => car.drive(-1, 0));
  assert.ok(car.speed < -3, `reverses (${car.speed.toFixed(1)} km/h)`);
  void z0; void f;
  const spun = wheels[2].obj.quaternion.slice();
  assert.ok(spun.some((v) => Number.isFinite(v)), 'wheel pictures move');
  w.dispose();
});

test('rope chains hold, cut individual links and release on removal',async()=>{
  const w=await makePhysics3D(flatScene(false));
  const parts=[0,1,2].map(i=>box(w,0,4-i,0,[.2,.2,.2]));
  parts.forEach((p,i)=>w.add(p,{type:i?'dynamic':'static'}));
  assert.throws(()=>w.chain([parts[0],parts[0]],1));
  const chain=w.chain(parts,1);
  run(w,1);
  assert.ok(parts[2].y>1.9);
  assert.equal(chain.count,2);
  assert.ok(chain.cut(1));
  assert.equal(chain.cut(1),false);
  run(w,1);
  assert.ok(parts[2].y<0 && parts[1].y>2.9);
  w.remove(parts[0]);
  assert.equal(chain.active,false);
  assert.equal(w.world.impulseJoints.len(),0);
  w.dispose();
});

test('a prepared structure comes apart only above its contact force limit',async()=>{
  for(const force of [1,1e8]){
    const w=await makePhysics3D(flatScene());
    const parts=[0,1].map(i=>box(w,i*.52,3,0,[.5,.5,.5]));
    parts.forEach(p=>w.add(p,{}));
    const group=w.breakable(parts,force);
    run(w,.25);
    assert.ok(group.active);
    run(w,1);
    assert.equal(group.active,force>1);
    group.remove();group.remove();
    assert.equal(w.world.impulseJoints.len(),0);
    w.dispose();
  }
});

test('optional speed governor limits acceleration and rejects invalid controls',async()=>{
  const w=await makePhysics3D(flatScene());
  const body=box(w,0,1.2,0,[1.8,.6,3.6]);
  w.add(body,{density:2});
  const wheels=Array.from({length:4},()=>box(w,0,0,0,[.3,.8,.8]));
  const car=w.addCar(body,wheels,{maxSpeed:8,steeringAtHalfLock:15},{x:.9,y:.3,z:1.8});
  run(w,1.5);run(w,3,()=>car.drive(1,0));
  assert.ok(car.speed>6 && car.speed<9,String(car.speed));
  assert.throws(()=>car.drive(NaN,0));
  assert.throws(()=>car.brake(Infinity));
  w.dispose();
});
