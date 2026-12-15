import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Scene3D as Studio3D,Actor3D} from 'roar-engine/3d';
import {lessons} from '../atlas/player.js';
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
 const a = new Float32Array([1,2,3,7,0,0,0,7,1,1,0,7]);
 const attr=(v,stride,scale)=>({count:3,itemSize:3,getX:i=>v[i*stride]/scale,getY:i=>v[i*stride+1]/scale,getZ:i=>v[i*stride+2]/scale});
 const g={attributes:{position:attr(a,4,1),color:attr([255,0,0,0,255,0,0,0,255],3,255)}};
 const geo=new Studio3D().mesh(g).obj.geometry;
 a.fill(0);
 assert.equal(geo.position[0],1);assert.equal(geo.color[0],1);
 assert.equal(geo.normal.length,9);
});
test('Draw ranges are honoured and invalid triangles rejected',()=>{
 const array=[0,1,2,1,2,0,0,1,2];
 const g={attributes:{position:{count:3,itemSize:3,getX:i=>+(i===1),getY:i=>+(i===2),getZ:()=>0}},
 index:{array,count:9,getX:i=>array[i]},drawRange:{start:3,count:6}},s=new Studio3D();
 assert.deepEqual([...s.mesh(g).obj.geometry.index],[...g.index.array.slice(3,9)]);
 g.index.array[3]=9999;
 assert.throws(()=>s.mesh(g),/index/);
 g.drawRange={start:0,count:2};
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

test('Extended native solids match reference triangle counts and bounds',async()=>{
 const {Scene3D}=await import('roar-engine/3d');
 const scene=new Scene3D();
 const cases=[
 ['box',[2,3,4,3,4,5]],['sphere',[2,16,8,0,Math.PI,.2,2]],
 ['cylinder',[.4,1,2,16,4,false,.1,4]],['cone',[1,3,12,2,true,.2,4]],
 ['capsule',[1,3,5,16,3]],['torus',[2,.5,12,32,3,.5,2]],
 ['lathe',[[{x:1,y:0},{x:.8,y:1},{x:1.3,y:2}],16,.3,3]],
 ...['tetrahedron','octahedron','icosahedron','dodecahedron'].map(k=>[k,[2,2]]),
 ['polyhedron',[[1,0,0,0,1,0,0,0,1],[0,1,2],2,2]]
 ];
 const baseline={
 "box": [ 188, -1, -1.5, -2, 1, 1.5, 2
 ],
 "sphere": [ 256, -1.985426, -1.177002, 0, 1.985426, 1.960133, 1.985426
 ],
 "cylinder": [ 160, -0.818277, -1, -0.999135, 0.999574, 1, 0.995004
 ],
 "cone": [ 36, -0.871576, -1.5, -0.998295, 0.999298, 1.5, 0.980067
 ],
 "capsule": [ 384, -1, -2.5, -1, 1, 2.5, 1
 ],
 "torus": [ 768, -2.414385, 0, 0.239713, 2.438791, 2.438149, 0.498747
 ],
 "lathe": [ 64, -0.205069, 0, -1.29945, 1.29887, 2, 1.241937
 ],
 "tetrahedron": [ 36, -1.809068, -1.809068, -1.809068, 1.809068, 1.809068, 1.809068
 ],
 "octahedron": [ 72, -2, -2, -2, 2, 2, 2
 ],
 "icosahedron": [ 180, -1.958864, -1.958864, -1.958864, 1.958864, 1.958864, 1.958864
 ],
 "dodecahedron": [ 324, -1.983984, -1.983984, -1.983984, 1.983984, 1.983984, 1.983984
 ],
 "polyhedron": [ 9, 0, 0, 0, 2, 2, 2
 ]
};
 for(const [name,args] of cases){
  const native=(await scene.advancedSolid(name,1,2,3,args)).obj.geometry;
  // Do not count zero-area triangles where a reference grid collapses at a pole.
  function triangles(g){
   let count=0;
   const point=i=>{const j=3*(g.index?.[i]??i);return [g.position[j],g.position[j+1],g.position[j+2]]};
   for(let i=0;i<(g.index?.length??g.vertexCount);i+=3){
    const a=point(i),[x,y,z]=point(i+1).map((v,j)=>v-a[j]),[u,v,w]=point(i+2).map((p,j)=>p-a[j]);
    if(Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u)>1e-9)count++;
   }
   return count;
  }
  const [count,...bounds]=baseline[name];
  assert.equal(triangles(native),count,name);
  const actual=[native.min,native.max].flatMap(v=>[v.x,v.y,v.z]);
  actual.forEach((v,i)=>assert.ok(Math.abs(v-bounds[i])<1e-5,name));
 }
});

test('Native weighted curves, patches and volumes match reference samples', async()=>{
 const {Scene3D}=await import('roar-engine/3d');
 const scene=new Scene3D();
 const {nurbsCurve,nurbsSurface,nurbsVolume,bezier,spline}=await scene.curves();
 const u={degree:2,knots:[0,0,0,.35,1,1,1]},v={degree:1,knots:[0,0,1,1]};
 const grid=[0,1,2,3].map(x=>[0,1].map(y=>[0,1].map(z=>({x,y:y+x*x*.2,z:z-.3*x,w:1+.2*x+.5*y+.1*z}))));
 const patch=grid.map(row=>row.map(col=>col[1])),points=patch.map(row=>row[0]);
 const curve=nurbsCurve(u,points),surface=nurbsSurface(u,v,patch),volume=nurbsVolume(u,v,v,grid);
 const bez=bezier(points),cat=spline(points);
 // Evaluate the quadratic basis independently on each side of the inner knot.
 for(const t of [0,.1,.35,.5,.77,1]){
  const h=.35, a=Math.max(0,1-t/h), b=Math.max(0,(t-h)/(1-h));
  const basis=[a*a,a*t/h+(1-a-b)*(1-t),(1-a-b)*t+b*(1-t)/(1-h),b*b];
  const expected=(q,r)=>{
   const sum=[0,0,0];let total=0;
   grid.forEach((row,i)=>row.forEach((col,j)=>col.forEach(({x,y,z,w},k)=>{
    const weight=w*basis[i]*(j?q:1-q)*(k?r:1-r);
    total+=weight; [x,y,z].forEach((n,d)=>sum[d]+=n*weight);
   })));
   return {x:sum[0]/total,y:sum[1]/total,z:sum[2]/total};
  };
  assert.ok(curve.getPoint(t).distanceTo(expected(0,1))<1e-9);
  assert.ok(Math.abs(bez.getPoint(t).x-3*t)<1e-9);
  assert.ok(Number.isFinite(cat.getPoint(t).x));
  for(const q of [0,.23,.7,1]){
   assert.ok(surface(t,q).distanceTo(expected(q,1))<1e-9);
   for(const r of [0,.5,1])assert.ok(volume(t,q,r).distanceTo(expected(q,r))<1e-9);
  }
 }
});

test('Every catalogued Roar operation resolves natively',async()=>{
 const {routes}=await import('../scripts/native-routes.mjs');
 const {Scene3D}=await import('roar-engine/3d');
 const scene=new Scene3D(),curves=await scene.curves();
 for(const [key,[method]] of Object.entries(routes)){
  assert.equal(typeof (method.startsWith('curves().')?curves[method.slice(9)]:scene[method]),'function',method);
 }
});
