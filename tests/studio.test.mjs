import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Studio3D,Actor3D} from '../graphics/studio.js';
import {BufferGeometry,BoxGeometry,Uint8BufferAttribute,InterleavedBuffer,InterleavedBufferAttribute} from '../graphics/index.js';
import {lessons} from '../graphics/experiments.js';
import {readFileSync} from 'node:fs';
const points=[{x:0,y:0,z:0},{x:0,y:1,z:0},{x:1,y:0,z:0},{x:0,y:0,z:1}];
for(const k of ['sphere','box','teapot','torusKnot','roundedBox','dodecahedron','capsule','plane','ring','circle','tetrahedron','octahedron','icosahedron','cylinder','cone','torus']){
 test(k,()=>{
   const actor=new Studio3D().solid(k,1,2,3);
   assert.ok(actor instanceof Actor3D);
   assert.deepEqual([actor.x,actor.y,actor.z],[1,2,3]);
   assert.ok(actor.radius>0 && Number.isFinite(actor.radius));
 });
}
test('Friendly shape methods return native actors',()=>{
 const s=new Studio3D();
 for(const a of [s.knot(1,2,3),s.roundedBox(1,2,3),s.pipe(points),s.hull(points),
   s.vase(1,2,3,[[1,0],[2,1]]),s.extrude(1,2,3,[[0,0],[1,0],[0,1]]),
   s.surface((u,v)=>({x:u,y:v,z:0}))])assert.ok(a instanceof Actor3D && a.radius>0);
});
test('Interleaved positions and normalised colours survive conversion',()=>{
 const g=new BufferGeometry();
 const a=new InterleavedBuffer(new Float32Array([1,2,3,7,0,0,0,7,1,1,0,7]),4);
 g.setAttribute('position',new InterleavedBufferAttribute(a,3,0));
 g.setAttribute('color',new Uint8BufferAttribute([255,0,0,0,255,0,0,0,255],3,true));
 const geo=new Studio3D().mesh(g).obj.geometry;
 a.array.fill(0);
 assert.equal(geo.position[0],1);assert.equal(geo.color[0],1);
 assert.equal(geo.normal.length,9);
});
test('Draw ranges are honoured and invalid triangles rejected',()=>{
 const g=new BoxGeometry(), s=new Studio3D();
 g.setDrawRange(3,6);
 assert.deepEqual([...s.mesh(g).obj.geometry.index],[...g.index.array.slice(3,9)]);
 g.index.array[3]=9999;
 assert.throws(()=>s.mesh(g),/index/);
 g.setDrawRange(0,2);
 assert.throws(()=>s.mesh(g),/Incomplete/);
});
test('50 distinct experiments and valid ranges',()=>{
 assert.equal(new Set(lessons.map(l=>l.shader)).size,50);
 for(const l of lessons){
   assert.ok(l.min<=l.initial && l.initial<=l.max);
   assert.match(readFileSync('atlas/'+l.shader,'utf8'),/void main\s*\(/);
 }
});
test('Unknown experiment and add-on paths are rejected',async()=>{
 const s=new Studio3D();
 await assert.rejects(s.experiment(51),RangeError);
 await assert.rejects(s.tool('../outside'),/Unknown/);
});
