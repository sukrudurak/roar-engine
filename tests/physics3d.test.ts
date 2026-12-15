// 3D physics: balls and boxes land on sloped terrain at the right height; sensors and kinematic bodies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePhysics3D } from '../src/world3d/physics3d';
import { Actor3D } from '../src/world3d/Actor3D';
import { Camera3D } from '../src/world3d/Camera3D';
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

async function course(floor=true) {
  const w=await makePhysics3D({world:new Scene(),terrainInfo:()=>undefined,groundAt:()=>floor?0:null} as never);
  function box(x:number,y:number,z:number,sx:number,sy:number,sz:number,moving=false){
    const a=new Actor3D(new Mesh(shapes.box(sx,sy,sz),new StandardMaterial()));
    a.moveTo(x,y,z);a.shapeInfo={kind:'box',x:sx,y:sy,z:sz};
    w.add(a,{type:moving?'kinematic':'static'});
    return a;
  }
  const actor=ball(0.1,0,0.02,0);
  const step=(n=1)=>{for(let i=0;i<n;i++)w.step(1/60)};
  return {w,actor,box,step};
}

test('Capsule slides along walls and can only stand when there is headroom',async()=>{
  const {w,actor,box,step}=await course();
  box(1,1,0,0.2,2,12);
  const c=w.character(actor);
  step(5);
  assert.ok(c.grounded);
  c.move({x:1,z:1});step(40);
  assert.ok(c.wall && actor.x<0.62 && actor.z>1.25,JSON.stringify([c.wall,actor.x,actor.z]));
  c.move({crouch:true});step();
  const roof=box(actor.x,1.45,actor.z,2,0.2,2);
  step(2);c.move({});step(2);
  assert.ok(c.crouched);
  w.remove(roof);step(3);
  assert.ok(!c.crouched);
  c.remove();c.remove();
  assert.equal(actor.physicsDriven,false);
  assert.throws(()=>c.move({}));
  w.dispose();
});

test('Capsule stops at a ceiling, lands once and recovers sprint stamina',async()=>{
  const {w,actor,box,step}=await course();
  const impacts:number[]=[];
  const c=w.character(actor,{stamina:0.2,onLand:v=>impacts.push(v)});
  box(0,2.25,0,6,0.2,6);step(6);
  c.move({jump:true});
  let bumped=false;
  for(let i=0;i<60;i++){step();bumped ||=c.ceiling;assert.ok(actor.y<0.37)}
  assert.ok(bumped&&c.grounded);
  assert.equal(impacts.length,1);
  assert.ok(impacts[0]>1);
  c.move({z:1,sprint:true});step(6);
  assert.equal(c.state,'sprint');
  step(9);assert.equal(c.state,'walk');
  c.move({});step(30);assert.equal(c.stamina,0.2);
  w.dispose();
});

test('Capsule climbs a small step, rejects a tall one and snaps down',async()=>{
  const {w,actor,box,step}=await course();
  box(0,0.08,1.5,3,0.16,1.5);
  box(0,0.6,4,3,1.2,0.4);
  const c=w.character(actor,{snap:0.22});step(5);
  c.move({z:1});step(30);
  assert.ok(actor.y>0.15&&actor.z>1,JSON.stringify([actor.y,actor.z]));
  step(32);
  assert.ok(c.grounded&&actor.y<0.05);
  step(30);assert.ok(actor.z<3.55&&actor.z>3.3);
  w.dispose();
});

test('Moving platforms rotate the foot anchor and impart take-off velocity',async()=>{
  const {w,actor,box,step}=await course(false);
  const lift=box(0,-0.1,0,5,0.2,5,true);
  actor.x=1;
  const c=w.character(actor);step(6);
  for(let i=0;i<30;i++){lift.ry+=3;step()}
  assert.ok(Math.abs(actor.x)<0.08&&Math.abs(actor.z+1)<0.08,JSON.stringify([actor.x,actor.y,actor.z]));
  lift.x+=0.04;step();
  const start=actor.x;
  lift.x+=0.04;c.move({jump:true});step(5);
  assert.ok(actor.x>start+0.14&&!c.grounded,JSON.stringify([actor.x,actor.y,c.state]));
  w.dispose();
});

import { Camera3D } from '../src/world3d/Camera3D';

test('Coyote time allows one late jump and input buffered before landing launches once',async()=>{
  const {w,actor,box,step}=await course(false);
  const ledge=box(0,-0.1,0,3,0.2,3);
  const c=w.character(actor);
  step(4);w.remove(ledge);step(3);
  assert.equal(c.state,'fall');
  c.move({jump:true});step();assert.equal(c.state,'jump');
  c.move({});step(5);
  actor.moveTo(0,0.16,0);
  box(0,-0.1,0,3,0.2,3);step(7);
  c.move({jump:true});step(8);
  assert.ok(c.state==='jump'&&actor.y>0.05,JSON.stringify([c.state,actor.y]));
  step(75);assert.ok(c.grounded);
  w.dispose();
});

test('Lift carries a capsule vertically, camera modes respect crouching and removal is safe',async()=>{
  const {w,actor,box,step}=await course(false);
  const lift=box(0,-0.1,0,4,0.2,4,true);
  assert.throws(()=>w.character(actor,{radius:-1}));
  const c=w.character(actor);
  const camera=new Camera3D(1);
  step(6);
  for(let i=0;i<30;i++){lift.y+=0.02;step()}
  assert.ok(Math.abs(actor.y-0.61)<0.025, String(actor.y));
  c.view(camera,'third',0);assert.equal(camera.z,-4);
  c.move({crouch:true});step();c.view(camera,'first',0);
  assert.equal(camera.z,0);assert.ok(Math.abs(camera.y-actor.y-0.968)<1e-5);
  w.remove(lift);step();actor.alive=false;step();
  assert.throws(()=>c.move({}));
  w.dispose();
});

test('Character remains still at rest, ignores sensors and releases its body with the world',async()=>{
  const {w,actor,step}=await course();
  const zone=ball(1,0,1,1);
  w.add(zone,{type:'static',sensor:true});
  const c=w.character(actor);
  step(120);
  assert.ok(Math.hypot(actor.x,actor.z)<0.002);
  assert.throws(()=>w.character(actor));
  c.move({z:1});step(50);
  assert.ok(actor.z>2.2);
  w.paused=true;
  const z=actor.z;step(5);
  assert.equal(actor.z,z);
  w.dispose();
  assert.equal(actor.physicsDriven,false);
  assert.throws(()=>c.move({}));
});

test('Camera probe catches an off-axis edge, ignores sensors and eases back', async () => {
  const { w, actor, box, step } = await course();
  const motor = w.character(actor);
  const camera = new Camera3D(1);
  const rig = motor.camera(camera, { lift: 0 });
  w.add(ball(0.4, 0, 1.5, 0.8), { type: 'static', sensor: true });
  const wall = box(0.18, 1.5, 2, 0.16, 3, 0.1);
  step(5);
  rig.update(0, 180);
  assert.ok(rig.blocked && camera.z > 1.6 && camera.z < 1.95, String(camera.z));
  const z = camera.z;
  w.remove(wall);
  step();
  rig.update(1 / 60, 180);
  assert.ok(!rig.blocked && camera.z > z && camera.z < 3);
  rig.update(2, 180);
  assert.ok(Math.abs(camera.z - 4) < 1e-5);
  w.dispose();
  assert.throws(() => rig.update(0, 0), /removed/);
});

test('Camera casting includes shake and shoulder offset even after a cut', async () => {
  const { w, actor, box, step } = await course();
  const motor = w.character(actor);
  const camera = new Camera3D(1);
  const rig = motor.camera(camera, { lift: 0, shoulder: 2 });
  box(1, 2, 0, 0.1, 5, 20);
  step(3);
  rig.cut();
  rig.shake(0.5, 1);
  for (let i = 0; i < 70; i++) {
    rig.update(1 / 60, 180);
    assert.ok(rig.blocked && camera.x > 0.6 && camera.x < 0.8);
  }
  w.dispose();
});

test('Camera follows moving targets, takes the short turn and releases lost targets', async () => {
  const { w, actor, step } = await course();
  const motor = w.character(actor);
  const rig = motor.camera(new Camera3D(1));
  step(2);
  rig.update(0, 179);
  rig.update(0.06, -179);
  assert.ok(rig.yaw > 179 && rig.yaw < 181);
  const marker = ball(0.1, 3, 1, 0);
  rig.lock(marker, 0.5);
  rig.update(2, 0);
  assert.ok(Math.abs(rig.yaw - 90) < 0.001);
  marker.moveTo(0, 1, 3);
  rig.update(2, 180);
  assert.ok(Math.abs(rig.yaw) < 0.001);
  marker.alive = false;
  rig.update(2, -90);
  assert.ok(Math.abs(rig.yaw + 90) < 0.001);
  w.dispose();
});

test('Shot blending can be interrupted and cuts reset follow lag and shake', async () => {
  const { w, actor, step } = await course();
  const motor = w.character(actor);
  const camera = new Camera3D(1);
  const rig = motor.camera(camera, { lift: 0 });
  step(2);
  rig.transition({ distance: 2, shoulder: 1 }, 1);
  rig.update(0.5, 180);
  assert.ok(Math.abs(camera.x - 0.5) < 1e-5 && Math.abs(camera.z - 3) < 1e-5);
  rig.transition({ shoulder: -1 }, 1);
  rig.update(0, 180);
  assert.ok(Math.abs(camera.x - 0.5) < 1e-5);
  actor.x = 10;
  rig.shake();
  rig.cut();
  rig.update(0, 180);
  assert.ok(Math.abs(camera.x - 9) < 1e-5 && Math.abs(camera.z - 2) < 1e-5);
  assert.throws(() => rig.transition({ distance: -1 }));
  assert.throws(() => rig.update(NaN, 180));
  assert.throws(() => motor.camera(camera, { radius: 0 }));
  w.dispose();
});

test('Traversal climbs onto a ledge and vaults past a thin rail', async () => {
  for (const vault of [false, true]) {
    const { w, actor, box, step } = await course();
    box(0, vault ? 0.36 : 0.62, vault ? 0.6 : 1.5, 3, vault ? 0.72 : 1.24, vault ? 0.2 : 2);
    const c = w.character(actor, { traversal: {} });
    step(4);
    c.move({ z: 1, climb: true });
    step();
    assert.equal(c.state, vault ? 'vault' : 'climb');
    assert.ok(c.grip && Math.abs(c.grip.y - (vault ? 0.72 : 1.24)) < 0.001);
    assert.ok(Math.abs(c.grip.z - 0.56) < 0.001);
    c.move({});
    step(75);
    assert.equal(c.grip,undefined);
    assert.ok(c.grounded && actor.z > (vault ? 1.4 : 0.8), JSON.stringify([actor.z,actor.y,c.state]));
    assert.ok(Math.abs(actor.y - (vault ? 0 : 1.24)) < 0.05);
    w.dispose();
  }
});

test('A low ceiling, excessive climb or missing landing prevents traversal', async () => {
  for (const mode of ['ceiling', 'limit', 'gap']) {
    const { w, actor, box, step } = await course(mode !== 'gap');
    if (mode === 'gap') box(0,-0.2,-1,3,0.4,2.8);
    box(0, 0.35, 0.6, 3, 0.7, 0.2);
    if (mode === 'ceiling') box(0, 2.1, 1, 4, 0.2, 4);
    const c = w.character(actor, { traversal: { maxClimb: mode === 'limit' ? 0.5 : 1.5 } });
    step(3);
    c.move({ z: 1, climb: true });
    step(45);
    assert.ok(c.wall && actor.y < 0.05 && actor.z < 0.25, mode);
    w.dispose();
  }
});

const zone = { x: 0, z: 0, width: 2, depth: 2, bottom: 0, top: 3 };
test('Swim to surface, dive, return and restore gravity outside the water', async () => {
  const { w, actor, step } = await course();
  const c = w.character(actor, { traversal: { water: [zone] } });
  step(110);
  assert.equal(c.state, 'swim');
  assert.ok(actor.y > 1.65 && actor.y < 1.72);
  c.move({ descend: true }); step(75);
  assert.equal(c.state, 'dive');
  assert.ok(actor.y < 0.1 && actor.y >= 0);
  c.move({}); step(110);
  c.move({ x: 1 }); step(42);
  assert.equal(c.state, 'fall');
  step(60);
  assert.ok(c.grounded);
  w.dispose();
});

test('floatDepth lets a big-headed character float higher, and bad values are refused', async () => {
  const { w, actor, step } = await course();
  for (const floatDepth of [-0.1, 1.5, NaN])
    assert.throws(() => w.character(actor, { traversal: { water: [zone], floatDepth } }), /float depth/);
  const c = w.character(actor, { traversal: { water: [zone], floatDepth: 0.5 } });
  step(110);
  assert.equal(c.state, 'swim');
  assert.ok(actor.y > 2.05 && actor.y < 2.12, String(actor.y));
  w.dispose();
});

test('Ladders stop at the top, descend and release', async () => {
  const { w, actor, step } = await course();
  const c = w.character(actor, { traversal: { ladders: [zone] } });
  c.move({ climb: true }); step(105);
  assert.ok(Math.abs(actor.y - 3) < 0.02);
  assert.equal(c.state, 'ladder');
  c.move({ descend: true }); step(30);
  assert.ok(Math.abs(actor.y - 2) < 0.02);
  c.move({}); step(50);
  assert.ok(c.grounded);
  w.dispose();
});

test('Slides and rolls are edge-triggered, respect walls and play mapped states', async () => {
  for (const key of ['slide','roll'] as const) {
    const { w, actor, step, box } = await course();
    box(0,1,1.6,4,2,0.2);
    const c = w.character(actor, { traversal: {} });
    const clips: string[] = [];
    c.animate({ play: (id:string) => clips.push(id) } as never, { [key]: 'Action', idle: 'Stop' });
    step(4);
    c.move({ z:1, [key]: true }); step(3);
    assert.ok(c.crouched && c.state===key && clips.includes('Action'));
    if (key==='roll') assert.ok(c.rollPhase>0 && c.rollPhase<0.2);
    step(55);
    assert.equal(c.rollPhase,0);
    assert.ok(!c.crouched && c.wall && actor.z < 1.22 && actor.z > 1);
    w.dispose();
  }
});

test('Wall slide limits descent while pushing against a tall wall', async () => {
  const { w, actor, step, box } = await course();
  actor.y=4;
  box(0,3,0.5,4,6,0.2);
  const c=w.character(actor,{traversal:{}});
  c.move({z:1,climb:true});step(45);
  assert.equal(c.state,'wallSlide');
  assert.ok(actor.y>2.8);
  c.move({});step(60);
  assert.ok(c.grounded);
  w.dispose();
});

test('Slides follow a heightfield and travel further downhill', async () => {
  const distances: number[] = [];
  for (const x of [-1, 1]) {
    const w = await makePhysics3D(fakeScene());
    const actor = ball(0.1,0,0.08,0);
    const c = w.character(actor,{traversal:{}});
    for(let i=0;i<20;i++) w.step(1/60);
    c.move({x,slide:true});
    for(let i=0;i<24;i++) w.step(1/60);
    assert.equal(c.state,'slide');
    assert.ok(Math.abs(actor.y-slope(actor.x,actor.z))<0.1);
    distances.push(Math.abs(actor.x));
    w.dispose();
  }
  assert.ok(distances[0] > distances[1]*1.1, JSON.stringify(distances));
});

test('Traversal is optional and invalid zones are rejected before claiming the actor', async () => {
  const { w, actor, step } = await course();
  assert.throws(() => w.character(actor,{traversal:{water:[{...zone,depth:0}]}}),RangeError);
  const c = w.character(actor);
  step(3);
  c.move({x:1,roll:true,climb:true});
  step(3);
  assert.equal(c.state, 'walk');
  w.dispose();
});

test('physical grips lift by force, slow movement, drop under gravity and clean up', async () => {
  const { w, actor, step } = await course();
  const c = w.character(actor);
  const parcel = ball(0.18, 0, 0.19, 0.62);
  const body = w.add(parcel, { density: 300, fixedRotation: true, bounce: 0 });
  step(8);
  assert.equal(w.grab(actor, parcel, { capacity: 1 }), undefined);
  const hold = w.grab(actor, parcel)!;
  assert.ok(hold.mass > 7 && hold.speedScale < 0.7 && hold.active);
  assert.equal(w.grab(actor, parcel), undefined);
  step(60);
  assert.ok(Math.abs(parcel.y - 1.06) < 0.06, String(parcel.y));
  c.move({ z: 1 });
  step(30);
  assert.ok(actor.z > 0.7 && actor.z < 1.1, String(actor.z));
  c.move({});
  step(25);
  hold.release();
  hold.release();
  assert.ok(!hold.active && parcel.y > 1);
  step(60);
  assert.ok(parcel.y < 0.2 && parcel.y > 0.15);
  const again = w.grab(actor, parcel)!;
  body.remove();
  assert.ok(!again.active);
  w.dispose();
});

test('dragging a solid box meets a wall and reverses without teleporting', async () => {
  const { w, actor, box, step } = await course();
  const c = w.character(actor);
  box(0, 1, 2, 5, 2, 0.2);
  const crate = new Actor3D(new Mesh(shapes.box(1,1,0.7),new StandardMaterial()));
  crate.shapeInfo={kind:'box',x:1,y:1,z:0.7};
  crate.moveTo(0,0.51,0.8);
  w.add(crate, { fixedRotation:true, density:60, bounce:0 });
  step(10);
  const hold = w.grab(actor, crate, {mode:'drag'})!;
  c.move({ z: 1 });
  step(100);
  assert.ok(hold.active && crate.z > 1.45 && crate.z < 1.57, String(crate.z));
  assert.ok(actor.z < 1);
  c.move({ z: -1 });
  step(55);
  assert.ok(crate.z < 0.6 && Math.abs(crate.y - 0.5) < 0.03);
  actor.moveTo(12,0.02,5);
  step();
  assert.ok(!hold.active);
  assert.ok(crate.x < 0.1);
  w.dispose();
});

test('stumbles respect walls, reduce movement and recover on the floor', async () => {
  const { w, actor, box, step } = await course();
  box(0, 1, 0.75, 4, 2, 0.2);
  const c = w.character(actor);
  step(10);
  assert.throws(() => c.stagger(NaN,0));
  c.stagger(0,5);
  assert.equal(c.balance, 0);
  c.move({jump:true});
  step(12);
  assert.ok(c.grounded && actor.z > 0.2 && actor.z < 0.36);
  assert.ok(c.balance > 0 && c.balance < 0.5);
  step(60);
  assert.equal(c.balance, 1);
  w.dispose();
});

test('physical grips cannot pick up a solid through a wall', async () => {
  const { w, actor, box, step } = await course();
  w.character(actor);
  box(0, 1, 0.6, 3, 2, 0.1);
  const p = ball(0.16, 0, 0.17, 1);
  w.add(p, {});
  step(5);
  assert.equal(w.grab(actor, p), undefined);
  assert.equal(w.bodyOf(p)?.isCcdEnabled(), false);
  w.dispose();
});

function standingPose() {
  const pair = (x: number, y: number, length: number) =>
    [-1, 1].map(sign => [0, 1, 2].map(i => ({ x: x * sign, y: y - i * length, z: 0 })));
  return { hips: { x: 0, y: 0.92, z: 0 }, limbs: [...pair(0.22, 1.42, 0.31), ...pair(0.12, 0.9, 0.41)] };
}

test('ragdoll falls against the floor, blends to standing and returns control', async () => {
  const { w, actor, step } = await course();
  const c = w.character(actor);
  step(5);
  const initial = w.world.bodies.len();
  const down = w.knockDown(actor, standingPose(), { x: 1, y: 0, z: 2.4 });
  assert.equal(c.ragdoll, down);
  assert.equal(w.world.bodies.len(), initial + 9);
  assert.throws(() => w.knockDown(actor, standingPose(), {x:0,y:0,z:0}));
  c.move({x:-1});
  step(150);
  assert.ok(actor.x > 0 && actor.z > 0.1);
  assert.ok(down.pose.hips.y > 0 && down.pose.hips.y < 0.5, String(down.pose.hips.y));
  for (const chain of down.pose.limbs) for (const p of chain) assert.ok(p.y > -0.12 && Number.isFinite(p.x+p.y+p.z));
  assert.ok(down.recover(0.6));
  assert.equal(down.recover(), false);
  step(18);
  assert.ok(Math.abs(down.pose.weight - 0.5) < 0.01);
  step(30);
  assert.equal(w.world.bodies.len(), initial);
  assert.equal(c.ragdoll, undefined);
  assert.ok(c.grounded);
  const z = actor.z;
  c.move({z:1});
  step(30);
  assert.ok(actor.z > z + 1);
  w.dispose();
});

test('ragdoll rejects a blocked recovery and frees all joints when removed', async () => {
  const {w,actor,box,step}=await course();
  const c=w.character(actor);
  step(5);
  const down=w.knockDown(actor,standingPose(),{x:1,y:0,z:3});
  step(150);
  const p=down.pose.hips;
  box(p.x,1.25,p.z,3,0.12,3);
  step(3);
  assert.equal(down.recover(),false);
  assert.equal(down.state,'fallen');
  c.remove();
  assert.equal(down.state,'finished');
  assert.equal(w.world.impulseJoints.len(),0);
  assert.equal(w.world.bodies.len(),2);
  down.cancel();
  w.dispose();
});

test('invalid ragdoll input leaves capsule, grip and body count untouched',async()=>{
  const {w,actor,step}=await course();
  const c=w.character(actor);
  const parcel=ball(0.15,0,0.17,0.7);
  w.add(parcel,{});
  step(5);
  const grip=w.grab(actor,parcel)!;
  const count=w.world.bodies.len();
  const pose=standingPose();
  pose.limbs[0][1].y=Infinity;
  assert.throws(()=>w.knockDown(actor,pose,{x:0,y:0,z:0}));
  assert.ok(grip.active && c.grounded);
  assert.equal(w.world.bodies.len(),count);
  const down=w.knockDown(actor,standingPose(),{x:0,y:0,z:0});
  assert.equal(grip.active,false);
  assert.equal(w.grab(actor,parcel),undefined);
  w.dispose();
  assert.equal(down.state,'finished');
});

const gateSettings = { plate: { x: 0, y: 0, z: 0 }, width: 1, depth: 1, lift: 2.4, speed: 4, delay: 0.25 };

test('pressure gate holds for a character and closes only after the passage clears', async () => {
  const { w, actor, box, step } = await course();
  const panel = box(0, 1, -3, 3, 2, 0.2, true);
  const gate = w.pressureGate(panel, gateSettings);
  w.character(actor);
  step(50);
  assert.ok(gate.pressed && gate.progress === 1);
  actor.moveTo(0, 0.02, -3);
  step(40);
  assert.ok(!gate.pressed && gate.blocked && gate.progress === 1);
  actor.moveTo(0, 0.02, -5);
  step(50);
  assert.equal(gate.progress, 0);
  assert.equal(panel.y, 1);
  w.dispose();
});

test('pressure gate ignores sensors and fixed scenery, reverses for a crate and respects pause', async () => {
  const { w, box, step } = await course();
  const panel = box(0, 1, -3, 3, 2, 0.2, true);
  const gate = w.pressureGate(panel, gateSettings);
  box(0, 0.01, 0, 1, 0.02, 1);
  const trigger = ball(0.1, 0, 0.05, 0);
  w.add(trigger, { sensor: true, gravityScale: 0 });
  step(5);
  assert.equal(gate.pressed, false);
  const load = box(0, 0.32, 0, 0.6, 0.6, 0.6);
  w.add(load, { bounce: 0 });
  step(50);
  assert.ok(gate.pressed && gate.progress === 1);
  load.moveTo(2, 0.3, 0);
  step(8);
  assert.equal(gate.progress, 1);
  step(16);
  const partial = gate.progress;
  assert.ok(partial > 0 && partial < 1);
  w.paused = true;
  step(80);
  assert.equal(gate.progress, partial);
  w.paused = false;
  load.moveTo(0, 0.3, -3);
  step(20);
  assert.ok(gate.blocked && gate.progress === 1);
  w.remove(load);
  step(45);
  assert.equal(gate.progress, 0);
  w.dispose();
});

test('pressure gate rejects invalid panels and releases control on removal', async () => {
  const { w, box, step } = await course();
  const panel = box(0, 1, -3, 3, 2, 0.2, true);
  assert.throws(() => w.pressureGate(box(0, 1, 3, 1, 2, 1), gateSettings));
  for (const speed of [NaN, 0, -1, Infinity])
    assert.throws(() => w.pressureGate(panel, { ...gateSettings, speed }), RangeError);
  const gate = w.pressureGate(panel, gateSettings);
  assert.throws(() => w.pressureGate(panel, gateSettings));
  gate.remove();
  const other = w.pressureGate(panel, gateSettings);
  gate.remove();
  w.remove(panel);
  step(5);
  other.remove();
  w.dispose();
});

test('sphere sweep catches a grazing wall and skips sensors and excluded actors',async()=>{
  const {w,step,box}=await course(false);
  const wall=box(0,1,4,2,2,.2);
  w.add(ball(.3,1.15,1,1),{type:'static',sensor:true});
  step();
  const a={x:1.15,y:1,z:0},b={...a,z:8};
  assert.equal(w.sweep(a,b,.1),null);
  const hit=w.sweep(a,b,.25)!;
  assert.equal(hit.actor,wall);
  assert.ok(hit.distance>3.6 && hit.distance<4 && hit.centre.z===hit.distance);
  assert.equal(w.sweep(a,b,.25,wall),null);
  assert.throws(()=>w.sweep(a,a,.1));
  w.dispose();
});

test('short jumps retain less height and terminal speed caps falls',async()=>{
  async function trial(held:boolean){
    const {w,actor,step}=await course();
    const c=w.character(actor,{jumpRelease:.25,maxFallSpeed:2});
    step(6); c.move({jump:true}); step();
    c.move({jump:held});
    let apex=0;
    for(let i=0;i<100;i++){
      const y=actor.y; step(); apex=Math.max(apex,actor.y);
      assert.ok(y-actor.y<.035);
    }
    w.dispose();
    return apex;
  }
  assert.ok(await trial(true)>await trial(false)+.5);
});

test('ragdoll limb response and automatic recovery after settling',async()=>{
  const {w,actor,step}=await course();
  w.character(actor);step(6);
  const down=w.knockDown(actor,standingPose(),{x:0,y:0,z:1});
  assert.throws(()=>down.nudge({x:1,y:0,z:0},4));
  assert.ok(down.nudge({x:0,y:1,z:0},1));
  down.autoRecover(.25,.3);
  step(600);
  assert.equal(down.state,'finished');
  assert.equal(down.nudge({x:1,y:0,z:0}),false);
  w.dispose();
});

test('water currents carry swimmers and floating solids with independent cancellation',async()=>{
  const {w,actor,step}=await course();
  const water={...zone,width:20,current:{x:.5,z:0}};
  const c=w.character(actor,{traversal:{water:[water]}});
  const buoy=ball(.16,-2,2,0);
  w.add(buoy,{});
  const old=w.float(buoy,water);
  const stop=w.float(buoy,water,{draft:.5,drag:7});
  old();step(240);
  assert.equal(c.state,'swim');
  assert.ok(actor.x>1.8 && buoy.x>-.5);
  assert.ok(Math.abs(buoy.y-3)<.04,String(buoy.y));
  stop();step(90);
  assert.ok(buoy.y<.4);
  assert.throws(()=>w.float(buoy,water,{draft:0}));
  w.dispose();
});

test('release velocity detaches exactly once and resets the grip',async()=>{
  const {w,actor,step}=await course();
  w.character(actor);
  const obj=ball(.18,0,.3,.62);
  w.add(obj,{density:100});
  step(5);
  const grip=w.grab(actor,obj)!;
  assert.throws(()=>grip.toss({x:NaN,y:0,z:0}));
  assert.ok(grip.active && grip.toss({x:0,y:2,z:3}));
  assert.equal(grip.toss({x:0,y:0,z:0}),false);
  step(15);
  assert.ok(obj.z>1.2);
  w.dispose();
});

test('fixed step accounting, sleeping and invalid time handling',async()=>{
  const {w,step}=await course();
  const a=ball(.25,0,1,0);w.add(a,{bounce:0});
  assert.throws(()=>w.step(NaN));
  w.step(.5);
  assert.equal(w.stats.steps,5);
  assert.ok(w.stats.droppedSeconds>.41);
  step(300);
  assert.equal(w.stats.sleeping,1);
  a.moveTo(2,3,0); a.vx=2; step(5);
  assert.equal(w.stats.sleeping,0);
  assert.ok(a.x>2 && a.y<3);
  w.remove(a);
  assert.equal(w.stats.bodies,0);
  w.dispose();
});
