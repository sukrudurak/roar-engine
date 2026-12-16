// The 3D camera: placing, aiming, following, shaking, lenses and focus (pure maths, no graphics needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Camera3D } from '../src/world3d/Camera3D';
import { Node3D } from '../src/engine3d/scene';

const near = (a: number, b: number, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);
/** A stand-in actor: what the camera reads from one. */
function actor(x: number, y: number, z: number, ry = 0) {
  const obj = new Node3D();
  obj.position.set(x, y, z);
  obj.rotation.y = ry;
  obj.updateWorld();
  return { obj, alive: true, get x() { return obj.position.x; }, get y() { return obj.position.y; }, get z() { return obj.position.z; } } as any;
}
/** The way the camera faces, from its view matrix. */
const facing = (c: Camera3D) => { c.cam.updateWorld(); const m = c.cam.worldMatrix; return [-m[8], -m[9], -m[10]]; };

test('moveTo and lookAt: the camera is where it was put and faces what it was told', () => {
  const c = new Camera3D(16 / 9);
  c.moveTo(0, 0, 10).lookAt(0, 0, 0);
  assert.deepEqual([c.x, c.y, c.z], [0, 0, 10]);
  const f = facing(c);
  near(f[0], 0); near(f[1], 0); near(f[2], -1);
  c.lookAt({ x: 10, y: 0, z: 10 });
  const g = facing(c);
  near(g[0], 1); near(g[2], 0);
  c.lookAt(actor(0, 10, 10));
  near(facing(c)[1], 1);
  c.x = 3; c.y = 4; c.z = 5;
  assert.deepEqual([c.x, c.y, c.z], [3, 4, 5]);
});

test('lens: millimetres become the field of view of a full-frame camera', () => {
  const c = new Camera3D(1);
  c.lens(50);
  near(c.fov, (2 * Math.atan(12 / 50) * 180) / Math.PI);
  c.lens(18);
  assert.ok(c.fov > 60, 'wide');
  c.lens(200);
  assert.ok(c.fov < 8, 'long zoom');
  c.lens(0);
  assert.ok(Number.isFinite(c.fov) && c.fov < 180, 'a zero lens is treated as 1 mm, never Infinity');
  c.fov = 45;
  assert.equal(c.fov, 45);
});

test('follow: the camera glides behind the actor and keeps looking at it; unfollow stops it', () => {
  const c = new Camera3D(1);
  const hero = actor(0, 0, 0);
  c.follow(hero, { distance: 8, height: 3, smooth: 1 });
  c.update(1 / 60);
  near(c.x, 0); near(c.y, 3); near(c.z, -8);
  hero.obj.position.set(20, 0, 0);
  for (let i = 0; i < 300; i++) c.update(1 / 60);
  near(c.x, 20, 1e-3);
  c.follow(hero, { smooth: 0.1 });
  hero.obj.position.set(40, 0, 0);
  c.update(1 / 60);
  assert.ok(c.x > 20 && c.x < 40, 'smooth: part of the way each frame');
  c.unfollow();
  const x = c.x;
  hero.obj.position.set(100, 0, 0);
  c.update(1 / 60);
  assert.equal(c.x, x);
  hero.alive = false;
  c.follow(hero);
  c.update(1 / 60);
  assert.equal(c.x, x, 'a destroyed actor is not followed');
});

test('follow behind: the camera stays behind the way the actor faces', () => {
  const c = new Camera3D(1);
  const hero = actor(0, 0, 0, Math.PI / 2);
  c.follow(hero, { distance: 5, height: 0, smooth: 1, behind: true });
  c.update(1 / 60);
  near(c.x, -5); near(c.z, 0, 1e-9);
});

test('shake: the camera shakes, then comes back exactly to where it was', () => {
  const c = new Camera3D(1);
  c.moveTo(0, 5, 10);
  let r = 7;
  const real = Math.random;
  Math.random = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  c.shake(1, 0.5);
  let moved = false;
  for (let i = 0; i < 20; i++) { c.update(1 / 60); if (c.x !== 0 || c.y !== 5) moved = true; }
  for (let i = 0; i < 60; i++) c.update(1 / 60);
  Math.random = real;
  assert.ok(moved, 'it shook');
  near(c.x, 0, 1e-9); near(c.y, 5, 1e-9); near(c.z, 10, 1e-9);
});

test('hand-held sway moves the camera a little and never drifts away', () => {
  const c = new Camera3D(1);
  c.moveTo(1, 2, 3);
  c.handheld(1);
  let far = 0;
  for (let i = 0; i < 6000; i++) { c.update(1 / 60); far = Math.max(far, Math.hypot(c.x - 1, c.y - 2)); }
  assert.ok(far > 0 && far < 0.1, `stays within a few centimetres (${far})`);
  c.handheld(0);
  c.update(1 / 60);
  near(c.x, 1, 1e-9); near(c.y, 2, 1e-9);
});

test('rack focus glides to the distance, and to an actor', () => {
  const c = new Camera3D(1);
  let started = 0;
  c.onFocusStart = () => { started++; };
  c.moveTo(0, 0, 10);
  c.focusOn(4, 0.5);
  assert.equal(started, 1);
  c.update(1 / 60);
  near(c.focusNow, 4, 1e-9);   // the first frame starts there
  c.focusOn(actor(0, 0, 0), 0.5);
  for (let i = 0; i < 240; i++) c.update(1 / 60);
  near(c.focusNow, 10, 0.01);
});


import { mat4, quat, Vec3 } from '../src/engine3d/math';

test('matrix maths used by sun shadows: ortho, lookAt and the normal matrix', () => {
  const o = mat4.ortho(mat4.create(), -2, 2, -1, 1, 0.5, 10.5);
  near(o[0], 0.5); near(o[5], 1); near(o[10], -0.2); near(o[12], 0); near(o[13], 0); near(o[14], -1.1); near(o[15], 1);
  const v = mat4.lookAt(mat4.create(), new Vec3(0, 0, 5), new Vec3(0, 0, 0));
  near(v[0], 1); near(v[5], 1); near(v[10], 1); near(v[14], -5);
  const same = mat4.lookAt(mat4.create(), new Vec3(1, 2, 3), new Vec3(1, 2, 3));
  near(same[10], 1);                                  // eye on the target: looks down -z instead of breaking
  const down = mat4.lookAt(mat4.create(), new Vec3(0, 5, 0), new Vec3(0, 0, 0));
  near(down[0], 1); near(down[6], 1); near(down[9], -1); // looking straight down: "up" is replaced
  const n = mat4.normalMatrix(new Float32Array(9), mat4.compose(mat4.create(), new Vec3(1, 2, 3), quat.create(), new Vec3(2, 4, 8)));
  near(n[0], 0.5); near(n[4], 0.25); near(n[8], 0.125);
  const flat = mat4.normalMatrix(new Float32Array(9), new Float32Array(16));
  near(flat[0], 1); near(flat[4], 1); near(flat[8], 1); // a squashed matrix falls back to no change
});

test('half turns about y and z become the right quaternions', () => {
  const y = quat.fromRotMat3(quat.create(), new Float32Array([-1, 0, 0, 0, 1, 0, 0, 0, -1]));
  near(Math.abs(y[1]), 1); near(y[3], 0);
  const z = quat.fromRotMat3(quat.create(), new Float32Array([-1, 0, 0, 0, -1, 0, 0, 0, 1]));
  near(Math.abs(z[2]), 1); near(z[3], 0);
});

import {sunMatrix} from '../src/engine3d/sun';
import {DirectionalLight,Camera} from '../src/engine3d/scene';
import {Vec3} from '../src/engine3d/math';

test('all four sun tiles cover their camera slices after moving and rotating',()=>{
 const sun=new DirectionalLight(0xffffff,1),cam=new Camera(1.8),tiles=new Float32Array(16);
 sun.position.set(2,7,4);sun.updateWorld();sun.shadow.cascades=true;
 for(const x of [0,104,-230]){
 cam.position.set(x,3,0);cam.updateWorld();cam.lookAt(0,0,-10);cam.updateWorld();
 const vp=sunMatrix(sun,cam,tiles);
 let start=cam.near;
 for(let i=0;i<16;i+=4){
 const end=tiles[i+3];
 assert.ok(end>start);
 for(const depth of [start,end])for(const u of [-1,1])for(const v of [-1,1]){
 const h=depth*Math.tan(cam.fov*Math.PI/360);
 const point=new Vec3(u*h*cam.aspect,h*v,-depth).applyMat4(cam.worldMatrix).applyMat4(vp);
 assert.ok(Math.abs(point.x*tiles[i]+tiles[i+1])<=1);
 assert.ok(Math.abs(point.y*tiles[i]+tiles[i+2])<=1);
 assert.ok(Math.abs(point.z)<=1);
 }
 start=end;
 }
 near(start,sun.shadow.area);
 }
});
