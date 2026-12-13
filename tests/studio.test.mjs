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
 for(const [name,args] of cases){
  const native=(await scene.advancedSolid(name,1,2,3,args)).obj.geometry;
  const ref=(await scene.advancedSolid('compatibility/'+name,1,2,3,args)).obj.geometry;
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
  assert.equal(triangles(native),triangles(ref),name);
  // The regular polyhedra may have a different starting orientation.
  if(name.endsWith('hedron')&&name!=='polyhedron'){
   for(const g of [native,ref])for(let i=0;i<g.position.length;i+=3)
    assert.ok(Math.abs(Math.hypot(...g.position.slice(i,i+3))-2)<1e-5,name);
  }else for(const key of ['min','max'])assert.ok(native[key].distanceTo(ref[key])<1e-5,name+' '+key);
 }
});

test('Native weighted curves, patches and volumes match reference samples', async()=>{
 const {Scene3D}=await import('roar-engine/3d');
 const scene=new Scene3D();
 const {nurbsCurve,nurbsSurface,nurbsVolume,bezier,spline}=await scene.curves();
 const {NURBSCurve}=await scene.tool('compatibility/curves/NURBSCurve');
 const {NURBSSurface}=await scene.tool('compatibility/curves/NURBSSurface');
 const {NURBSVolume}=await scene.tool('compatibility/curves/NURBSVolume');
 const {Vector3,CubicBezierCurve3,CatmullRomCurve3}=await import('../graphics/index.js');
 const u={degree:2,knots:[0,0,0,.35,1,1,1]},v={degree:1,knots:[0,0,1,1]};
 const grid=[0,1,2,3].map(x=>[0,1].map(y=>[0,1].map(z=>({x,y:y+x*x*.2,z:z-.3*x,w:1+.2*x+.5*y+.1*z}))));
 const patch=grid.map(row=>row.map(col=>col[1])),points=patch.map(row=>row[0]);
 const curve=nurbsCurve(u,points),surface=nurbsSurface(u,v,patch),volume=nurbsVolume(u,v,v,grid);
 const reference=new NURBSCurve(2,u.knots,points);
 const surfaceRef=new NURBSSurface(2,1,u.knots,v.knots,patch);
 const volumeRef=new NURBSVolume(2,1,1,u.knots,v.knots,v.knots,grid);
 const vectors=points.map(p=>new Vector3(p.x,p.y,p.z));
 const bez=bezier(points),bezRef=new CubicBezierCurve3(...vectors),cat=spline(points),catRef=new CatmullRomCurve3(vectors);
 const target=new Vector3();
 for(const t of [0,.1,.35,.5,.77,1]){
  assert.ok(curve.getPoint(t).distanceTo(reference.getPoint(t))<1e-9);
  assert.ok(bez.getPoint(t).distanceTo(bezRef.getPoint(t))<1e-9);
  assert.ok(cat.getPoint(t).distanceTo(catRef.getPoint(t))<1e-9);
  for(const q of [0,.23,.7,1]){
   surfaceRef.getPoint(t,q,target);
   assert.ok(surface(t,q).distanceTo(target)<1e-9);
   for(const r of [0,.5,1]){
    volumeRef.getPoint(t,q,r,target);
    assert.ok(volume(t,q,r).distanceTo(target)<1e-9);
   }
  }
 }
});

test('Every catalogued Roar operation resolves alongside its optional source',async()=>{
 const {routes}=await import('../scripts/native-routes.mjs');
 const {tools}=await import('../graphics/tools.js');
 const {Scene3D}=await import('roar-engine/3d');
 const scene=new Scene3D(),curves=await scene.curves();
 assert.equal(Object.keys(tools).length,506);
 for(const [key,[method]] of Object.entries(routes)){
  assert.equal(typeof tools[key],'function',key);
  assert.equal(typeof (method.startsWith('curves().')?curves[method.slice(9)]:scene[method]),'function',method);
 }
});
