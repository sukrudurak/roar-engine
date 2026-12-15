import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Scene3D, Actor3D} from 'roar-engine/3d';
function validate(actor){
 assert.ok(actor instanceof Actor3D);
 const g=actor.obj.geometry;
 assert.ok(g.position.length>0&&g.position.every(Number.isFinite));
 assert.equal(g.position.length,g.normal.length);
 assert.ok(g.normal.every(Number.isFinite));
 assert.equal(g.uv.length,g.vertexCount*2);
 assert.ok(g.index.length>0&&g.index.length%3===0&&g.index.every(i=>i<g.vertexCount));
 return g;
}
const kinds=['sphere','box','teapot','torusKnot','roundedBox','dodecahedron','capsule','plane','ring','circle','tetrahedron','octahedron','icosahedron','cylinder','cone','torus'];
for(const kind of kinds)test('Scene3D native '+kind,()=>{
 const scene=new Scene3D(),a=scene.solid(kind,1,2,3);
 const geo=validate(a);
 assert.deepEqual([a.x,a.y,a.z],[1,2,3]);
 const faces={icosahedron:20,dodecahedron:36,octahedron:8,tetrahedron:4};
 if(faces[kind])assert.equal(geo.index.length,faces[kind]*3);
});
test('Concave extrusion has closed caps in either winding',()=>{
 const outline=[[0,0],[2,0],[2,1],[1,1],[1,2],[0,2]];
 for(const points of [outline,outline.slice().reverse()]){
   const g=validate(new Scene3D().extrude(0,0,0,points,3));
   assert.equal(g.index.length,60);
   assert.equal(g.max.z,3);
   assert.ok(g.normal[2]<-.99&&g.normal[20]>.99);
 }
});
test('Cube hull ignores interior points and has outward normals',()=>{
 const points=[{x:0,y:0,z:0}];
 for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1])points.push({x,y,z});
 const g=validate(new Scene3D().hull(points));
 assert.equal(g.index.length,36);
 for(let i=0;i<g.position.length;i+=3){
  assert.ok(g.position[i]*g.normal[i]+g.position[i+1]*g.normal[i+1]+g.position[i+2]*g.normal[i+2]>0);
 }
});
test('Knot and closed pipe join without a twist or split',()=>{
 const scene=new Scene3D(),points=[{x:1,y:0,z:0},{x:0,y:1,z:0},{x:-1,y:0,z:0},{x:0,y:-1,z:1}];
 for(const [a,cols] of [[scene.knot(0,0,0),17],[scene.pipe(points,.1,{},true),13]]){
   const g=validate(a);
   for(const data of [g.position,g.normal])for(let i=0;i<3*cols;i++)
    assert.ok(Math.abs(data[i]-data[data.length-3*cols+i])<1e-5);
 }
});
test('Large surfaces use 32-bit indices',()=>{
 const g=validate(new Scene3D().surface((x,y)=>({x,y,z:0}),{},256,256));
 assert.ok(g.index instanceof Uint32Array);
});
test('Invalid inputs fail before allocation',()=>{
 const s=new Scene3D();
 assert.throws(()=>s.surface(()=>({x:0,y:0,z:0}),{},4096,4096));
 assert.throws(()=>s.solid('sphere',0,0,0,[1,4096,4096]));
 assert.throws(()=>s.pipe([]));
 assert.throws(()=>s.hull(Array(4).fill({x:0,y:0,z:0})));
 assert.throws(()=>s.extrude(0,0,0,[[0,0],[1,1],[2,2]]));
 assert.throws(()=>s.knot(0,0,0,0));
});

import * as modelling from 'roar-engine/geometry';
test('Phase 5 scene helpers, constructor defaults, modifiers and single disposal', async () => {
  const scene = new Scene3D(),
    released = [];
  scene.setup({ width: 640, height: 480, renderer: { disposeGeometry: (g) => released.push(g) } });
  const panel = await scene.advancedSolid('plane', 0, 0, 0, [undefined, 2, undefined, 4]);
  const source = panel.obj.geometry;
  assert.equal(source.vertexCount, 10);
  const copy = modelling.deform(source, (p) => ({ ...p, z: p.y * 2 }));
  assert.equal(copy.max.z, 2);
  assert.equal(source.max.z, 0);
  assert.throws(() => modelling.deform(source, (p) => ({ ...p, y: Infinity })));
  const points = modelling.pointCloud(scene, [
    { x: 1, y: 0, z: 0 },
    { x: 2, y: 1, z: 0 },
  ]);
  const helper = modelling.boundsHelper(scene, points);
  assert.equal(modelling.bounds(helper).max.x, 2);
  points.destroy();
  points.destroy();
  scene.teardown();
  assert.equal(released.length, 3);
  assert.equal(new Set(released).size, 3);
  assert.throws(() => scene.shape(copy), /scene ended/);
  assert.equal(scene.owned.size, 0);
});
