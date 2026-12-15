import test from 'node:test';
import assert from 'node:assert/strict';
import * as geometry from '../src/engine3d/procedural';
import { exportMesh } from '../src/engine3d/meshExport';
import { convertObject } from '../src/engine3d/adopt';
import { parseArtwork } from '../src/engine3d/artwork';
import { InstancedMesh, Mesh, Node3D, StandardMaterial, shapes } from '../src/engine3d/scene';
import { mat4 } from '../src/engine3d/math';
import { KineticPlayer } from '../src/kinetic';

const kinds = ['sphere','box','teapot','torusKnot','roundedBox','dodecahedron','capsule','plane','ring','circle','tetrahedron','octahedron','icosahedron','cylinder','cone','torus'];
test('Native topology, finite attributes and index bounds',()=>{
  const ring = [0,1,2,3].map(i=>({x:Math.cos(i*Math.PI/2),y:0,z:Math.sin(i*Math.PI/2)}));
  const meshes = [
    ...kinds.map(name=>geometry.solid(name,[])),
    geometry.roundedBox(1,0),geometry.pipe(ring,.1,false),geometry.pipe(ring,.1,true),
    geometry.loft([ring,ring.map(p=>({...p,y:1}))]),
    geometry.tube(t=>({x:t,y:t*t,z:0})),geometry.vase([[0,0],[1,.5],[.5,1]]),
    geometry.extrude([[0,0],[0,2],[1,1],[2,2],[2,0],[0,0]],.2),
  ];
  for(const mesh of meshes){
    assert.ok(mesh.position.every(Number.isFinite));
    assert.ok(mesh.normal!.every(Number.isFinite));
    assert.equal(mesh.uv!.length,mesh.vertexCount*2);
    assert.ok(mesh.index!.every(i=>i<mesh.vertexCount));
    assert.ok(mesh.index!.length>0&&mesh.index!.length%3===0);
  }
  assert.throws(()=>geometry.solid('sphere',[1,4096,4096]));
  assert.throws(()=>geometry.solid('ring',[2,1]));
  assert.throws(()=>geometry.solid('unknown',[]));
  assert.throws(()=>geometry.solid('box',[NaN]));
  assert.throws(()=>geometry.pipe([],1,false));
  assert.throws(()=>geometry.hull(ring));
  assert.throws(()=>geometry.loft([ring,[]]));
  assert.throws(()=>geometry.extrude([[0,0],[0,1],[0,2]],1));
  assert.throws(()=>geometry.vase([]));
  assert.throws(()=>geometry.tube(()=>ring[0]));
});
test('Static exporters preserve reflected instances and ignore hidden nodes', async()=>{
  const root=new Node3D(), geo=shapes.box();
  const instances=new InstancedMesh(geo,new StandardMaterial(),2);
  const m=mat4.create();m[0]=-1;m[12]=6;instances.setMatrixAt(1,m);
  const hidden=new Mesh(geo,new StandardMaterial());hidden.visible=false;
  root.add(instances,hidden);
  const obj=await (await exportMesh(root,'obj')).text();
  assert.equal(obj.match(/^f /gm)?.length,24);
  assert.match(obj,/^v 6\.5 /m);
  assert.match(await (await exportMesh(root,'ply')).text(),/element face 24/);
  assert.equal((await exportMesh(root,'stl')).size,84+50*24);
  await assert.rejects(exportMesh(hidden,'obj'));
});
test('Mesh adoption preserves colours, transforms, bones and stepped animation',()=>{
  const bone={name:'joint',position:{x:1,y:2,z:3}};
  const attr=(size:number,values:number[])=>({itemSize:size,count:3,getX:(i:number)=>values[i],getY:()=>0,getZ:(i:number)=>i===2?1:0,getW:()=>0});
  const mesh={name:'body',geometry:{attributes:{position:attr(3,[0,1,0]),uv:attr(2,[0,1,0]),color:attr(3,[1,1,1]),skinWeight:attr(4,[1,1,1]),skinIndex:{...attr(4,[0,0,0]),getZ:()=>0}}},
    material:{color:{r:1,g:.5,b:.25}},skeleton:{bones:[bone],boneInverses:[{elements:Array.from(mat4.create())}]}};
  const clip={name:'rise',tracks:[{name:'joint.position',times:[0,1],values:[0,0,0,0,1,0],getInterpolation:()=>2300}]};
  const model=convertObject({children:[bone,mesh]},[clip])!;
  assert.equal(model.clips[0].tracks[0].node,model.scene.children[0].children[0]);
  const binding = (name:string) => convertObject({children:[bone]}, [
    { ...clip, tracks:[{ ...clip.tracks[0], name }] }
  ]);
  const named = binding('body.bones[joint].position')!;
  assert.equal(named.clips[0].tracks[0].node, named.scene.children[0].children[0]);
  assert.equal(binding('.bones['.repeat(20000) + '.position'), null);
  assert.equal(model.clips[0].tracks[0].interpolation,'STEP');
  assert.equal(convertObject({children:[mesh]}),null);
  assert.throws(()=>convertObject({children:[bone,bone]}));
  assert.throws(()=>convertObject({children:[bone]},[{...clip,tracks:[{...clip.tracks[0],times:[1,0]}]}]));
});
test('Static readers validate face sizes and reject truncated models',async()=>{
  const encode=(s:string)=>new TextEncoder().encode(s).buffer;
  const vtk='ASCII\nDATASET POLYDATA\nPOINTS 3 float\n0 0 0 1 0 0 0 1 0\nPOLYGONS 1 4\n3 0 1 2';
  const usd='#usda 1.0\ndef Mesh "A" { point3f[] points = [(0,0,0),(1,0,0),(0,1,0)] int[] faceVertexCounts = [3] int[] faceVertexIndices = [0,1,2] }';
  const wrl='IndexedFaceSet { coord Coordinate { point [0 0 0,1 0 0,0 1 0] } coordIndex [0 1 2 -1] }';
  for(const [type,source] of [['vtk',vtk],['usda',usd],['wrl',wrl]]){
    assert.equal((await parseArtwork(type,encode(source))).vertexCount,3);
  }
  await assert.rejects(parseArtwork('vtk',encode(vtk+' 8')));
  for(const ext of ['3ds','md2','usdz','amf'])await assert.rejects(parseArtwork(ext,encode('PK')));
});
test('Shader cache rejects invalid capacity and releases resources on loss and disposal',()=>{
  let deletes=0,draws=0;
  const canvas=new EventTarget();
  const gl=new Proxy({canvas,createProgram:()=>({}),createShader:()=>({}),getProgramParameter:()=>true,getShaderParameter:()=>true,
    deleteProgram:()=>deletes++,drawArrays:()=>draws++,isContextLost:()=>false},{get:(obj,key)=>Reflect.get(obj,key)??(()=>null)}) as unknown as WebGL2RenderingContext;
  assert.throws(()=>new KineticPlayer(gl,0));
  const player=new KineticPlayer(gl,1);
  player.draw('one',0,1);player.draw('one',1,2);player.draw('two',2,3);
  assert.equal(draws,3);assert.equal(deletes,1);
  canvas.dispatchEvent(new Event('webglcontextlost',{cancelable:true}));
  assert.equal(deletes,2);
  player.draw('one',0,1);player.dispose();player.dispose();
  assert.equal(deletes,3);assert.throws(()=>player.draw('one',0,1));
});

import {section} from '../src/engine3d/sections';
import {Vec3} from '../src/engine3d/math';
import {AnimationPlayer,Clip} from '../src/engine3d/animation';
import {cloneTree,parseGLTF} from '../src/engine3d/gltf';
import {DirectionalLight,AmbientLight,SpotLight,PointLight,HemisphereLight} from '../src/engine3d/scene';
import {startVR} from '../src/world3d/xr';

test('Native sections face outwards and fit their subdivision budgets',()=>{
 const cases:[string,unknown[]][]=[
  ['box',[1,2,3,2,3,4]],['cylinder',[1,2,2,7,4,false,.2,5]],['cone',[1,3,16,4,true]],
  ['sphere',[2,16,8,.2,5,0,Math.PI]],['capsule',[1,2,4,12,3]],['torus',[2,.5,8,24,4,.1,4]],
  ['lathe',[[[1,0],[2,1],[1,2]],16,0,3]],['icosahedron',[2,2]],['tetrahedron',[1,0]],
  ['polyhedron',[[1,0,0,0,1,0,0,0,1],[0,1,2],2,3]]
 ];
 for(const [kind,args] of cases){
  const g=section(kind,args)!;
  const read=(data:Float32Array,i:number)=>new Vec3(...data.slice(3*i,3*i+3));
  assert.ok(g.uv!.every(Number.isFinite));
  assert.ok(g.index!.length>0);
  for(let k=0;k<g.index!.length;k+=3){
   const [i,j,l]=g.index!.slice(k,k+3);
   const a=read(g.position,i),b=read(g.position,j),c=read(g.position,l);
   assert.ok(b.sub(a).cross(c.sub(a)).dot(read(g.normal!,i))>0,kind);
  }
 }
 assert.equal(section('text',[]),null);
 for(const [kind,args] of [['sphere',[1,4096,4096,0]],['box',[1,2,3,500,500,500]],['torus',[1,2,3,4,Infinity]],['cone',[-1,2,3,4]],['icosahedron',[1,500]],['polyhedron',[[1,1,1],[0,1,2]]]] as [string,unknown[]][])
   assert.throws(()=>section(kind,args));
});

test('Cubic tracks use time-scaled tangents, normalise rotation and preserve copied targets',()=>{
 const track={name:'bone.position',times:[0,2],values:[0,0,0, 0,0,0, 4,0,0, 0,0,0, 2,0,0, 0,0,0],createInterpolant:{isInterpolantFactoryMethodGLTFCubicSpline:true}};
 const model=convertObject({children:[{name:'bone'}]},[{name:'walk',tracks:[track]}])!;
 const clone=cloneTree(model.scene,model.clips);
 const bone=clone.scene.children[0].children[0];
 const player=new AnimationPlayer();
 player.play(clone.clips[0],{fade:0,loop:false});
 player.update(0);assert.equal(bone.position.x,0);
 player.update(1);assert.equal(bone.position.x,2);
 assert.equal(model.scene.children[0].children[0].position.x,0);
 player.update(1);assert.equal(bone.position.x,2);
 const rotation=new Clip('turn',[{node:bone,path:'rotation',interpolation:'CUBICSPLINE',times:new Float32Array([0,1]),values:new Float32Array([0,0,0,0,0,0,0,1,0,2,0,0,0,0,0,0,0,0,1,0,0,0,0,0])}]);
 player.play(rotation,{fade:0});player.update(.5);
 assert.ok(Math.abs(Math.hypot(...bone.quaternion)-1)<1e-6&&bone.quaternion[1]>0);
 assert.throws(()=>convertObject({children:[{name:'bone'}]},[{tracks:[{...track,values:[1,2]}]}]));
});

test('glTF rejects truncated cubic data before playback',async()=>{
 const json={asset:{version:'2.0'},nodes:[{}],accessors:[{type:'SCALAR',componentType:5126,count:1},{type:'VEC3',componentType:5126,count:1}],animations:[{channels:[{sampler:0,target:{node:0,path:'translation'}}],samplers:[{input:0,output:1,interpolation:'CUBICSPLINE'}]}]};
 await assert.rejects(parseGLTF(new TextEncoder().encode(JSON.stringify(json)).buffer),/invalid samples/);
});

test('A copied scene keeps light targets, instance buffers, surface flags and static matrices',()=>{
 const target={name:'goal',position:{x:1,y:2,z:3}},color={r:.2,g:.3,b:.7};
 const attr={itemSize:3,count:3,getX:(i:number)=>+(i===1),getY:(i:number)=>+(i===2),getZ:()=>0};
 const instance={isInstancedMesh:true,count:2,instanceMatrix:{array:[...mat4.create(),...mat4.create()],itemSize:16},instanceColor:attr,geometry:{attributes:{position:attr}},material:{alphaTest:.4,depthTest:false,depthWrite:false,side:2},matrixAutoUpdate:false,matrix:{elements:[...mat4.create()]}};
 instance.instanceMatrix.array[28]=7;
 const lights=['Directional','Spot','Ambient','Point','Hemisphere'].map(type=>({isLight:true,['is'+type+'Light']:true,color,groundColor:color,intensity:3,castShadow:true,distance:9,target,angle:.4,penumbra:.2}));
 const source=convertObject({children:[instance,target,...lights]})!.scene;
 const [batch,goal,sun,spot,ambient,point,sky]=cloneTree(source,[]).scene.children[0].children;
 assert.ok(batch instanceof InstancedMesh && sun instanceof DirectionalLight && spot instanceof SpotLight && ambient instanceof AmbientLight && point instanceof PointLight && sky instanceof HemisphereLight);
 assert.equal(sun.target,goal);assert.equal(spot.target,goal);assert.equal(point.range,9);assert.equal(spot.angle,.4);
 assert.deepEqual(sky.groundColor,[.2,.3,.7]);assert.equal(sun.castShadow,true);
 assert.equal(batch.matrixAuto,false);assert.equal(batch.instanceColor![3],1);assert.equal(batch.instanceMatrix[28],7);
 batch.instanceMatrix[28]=10;assert.equal((source.children[0].children[0] as InstancedMesh).instanceMatrix[28],7);
 assert.equal(batch.material.alphaCutoff,.4);assert.equal(batch.material.doubleSided,true);
 assert.equal(batch.material.depthTest,false);assert.equal(batch.material.depthWrite,false);
 assert.throws(()=>convertObject({...instance,count:3}),/instance/);
 assert.equal(convertObject({children:[{isLight:true}]}),null);
});

test('Native VTK exports transformed triangles and reads big-endian binary POLYDATA',async()=>{
 const mesh=new Mesh(shapes.box(),new StandardMaterial());mesh.position.x=7;
 const blob=await exportMesh(mesh,'vtk');
 const g=await parseArtwork('vtk',await blob.arrayBuffer());
 assert.equal(g.index!.length,36);assert.equal(g.sphereCenter.x,7);
 await assert.rejects(parseArtwork('vtk',await blob.arrayBuffer(),{vertices:2}),/too much/);
 const p=Buffer.alloc(36);p.writeFloatBE(1,12);p.writeFloatBE(1,28);
 const cells=Buffer.alloc(16);[3,0,1,2].forEach((v,i)=>cells.writeUInt32BE(v,4*i));
 const data=Uint8Array.from(Buffer.concat([Buffer.from('# vtk DataFile Version 3.0\nRoar\nBINARY\nDATASET POLYDATA\nPOINTS 3 float\n'),p,Buffer.from('\nPOLYGONS 1 4\n'),cells])).buffer;
 assert.deepEqual([...(await parseArtwork('vtk',data)).index!],[0,1,2]);
 await assert.rejects(parseArtwork('vtk',data.slice(0,-1)));
});

test('Ending a scene closes its VR session even during initialisation',async()=>{
 const previous=['window','navigator'].map(key=>Object.getOwnPropertyDescriptor(globalThis,key));
 let ends=0,notifications=0;
 const session=Object.assign(new EventTarget(),{
  requestReferenceSpace:async()=>({}),requestAnimationFrame:()=>1,updateRenderState:()=>{},
  end:async()=>{ends++;session.dispatchEvent(new Event('end'));},
 });
 try{
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{xr:{requestSession:async()=>session}}});
  Object.defineProperty(globalThis,'window',{configurable:true,value:{XRWebGLLayer:class{}}});
  const game={renderer:{gl:{},target:null},xrActive:false,isDestroyed:false};
  const abort=new AbortController();
  await startVR(game as any,()=>notifications++,abort.signal);
  assert.ok(game.xrActive);abort.abort();assert.equal(game.xrActive,false);
  assert.equal(ends,1);assert.equal(notifications,1);
  const next=new AbortController();
  const pending=startVR(game as any,()=>notifications++,next.signal);
  next.abort();assert.equal(await pending,null);assert.equal(ends,2);assert.equal(notifications,1);
  session.requestReferenceSpace=async()=>{throw Error('No space')};
  await assert.rejects(startVR(game as any,()=>{}),/No space/);
  assert.equal(ends,3);
 }finally{
  ['window','navigator'].forEach((key,i)=>{if(previous[i])Object.defineProperty(globalThis,key,previous[i]!);else Reflect.deleteProperty(globalThis,key);});
 }
});

import { bezier, spline, nurbsCurve, nurbsSurface, nurbsVolume } from '../src/engine3d/curves';
import { fill, sweepProfile } from '../src/engine3d/profiles';

test('Rational splines preserve a quarter circle and copy the source controls',()=>{
 const q={degree:2,knots:[0,0,0,1,1,1]},controls=[{x:1,y:0},{x:1,y:1,w:Math.SQRT1_2},{x:0,y:1}];
 const arc=nurbsCurve(q,controls);
 controls[0].x=11;q.knots[3]=.5;
 for(const p of arc.getSpacedPoints(20))assert.ok(Math.abs(p.length()-1)<1e-10);
 assert.ok(Math.abs(arc.getLength()-Math.PI/2)<1e-5);
 assert.ok(Math.abs(arc.getTangentAt(.25).dot(arc.getPointAt(.25)))<1e-6);
 assert.throws(()=>arc.getPoint(NaN));assert.throws(()=>arc.getPointAt(-1));
 assert.throws(()=>arc.getSpacedPoints(0));
 const line=bezier([{x:0,y:0},{x:0,y:0},{x:4,y:0}]);
 assert.ok(Math.abs(line.getPointAt(.5).x-2)<1e-5);
 assert.equal(line.getPoint(.5).x,1);
 assert.throws(()=>spline([{x:0,y:0},{x:0,y:0}]));
 assert.throws(()=>bezier([]));
});

test('Tensor-product grids, repeated knots and invalid spline input',()=>{
 const a={degree:1,knots:[2,2,4,4]};
 const rows=[0,1].map(x=>[0,1].map(y=>[0,1].map(z=>({x,y,z}))));
 const volume=nurbsVolume(a,a,a,rows),patch=nurbsSurface(a,a,rows.map(r=>r.map(c=>c[0])));
 assert.deepEqual(volume(.25,.5,.75),new Vec3(.25,.5,.75));
 assert.deepEqual(patch(.25,.5),new Vec3(.25,.5,0));
 const kink=nurbsCurve({degree:2,knots:[0,0,0,.5,.5,1,1,1]},[0,1,2,3,4].map(x=>({x,y:x*x})));
 assert.deepEqual(kink.getPoint(.5),new Vec3(2,4,0));
 assert.throws(()=>nurbsCurve(a,[{x:0,y:1}]));
 assert.throws(()=>nurbsCurve(a,[{x:0,y:0},{x:1,y:0,w:0}]));
 assert.throws(()=>nurbsCurve({...a,knots:[0,0,1,0]},[]));
 assert.throws(()=>nurbsCurve({...a,knots:[0,0,0,1,1]},[]));
 assert.throws(()=>nurbsCurve({...a,degree:30},[]));
 assert.throws(()=>nurbsCurve({...a,knots:new Array(10000).fill(0)},[]));
 assert.throws(()=>nurbsVolume(...([1,2,3].map(()=>({degree:1,knots:Array.from({length:100},(_,i)=>i)})) as [typeof a,typeof a,typeof a]),[]));
});

test('Flat polygons and straight sweeps have correct area, volume and cap orientation',()=>{
 const outline:[number,number][]=[[0,0],[0,2],[1,1],[2,2],[2,0],[0,0]];
 const path=bezier([{x:0,y:0,z:0},{x:0,y:0,z:4}]);
 for(const g of [fill(outline),sweepProfile(outline,path,8)]){
  let area=0,volume=0;
  const point=(i:number)=>new Vec3(...g.position.slice(3*i,3*i+3));
  for(let i=0;i<g.index!.length;i+=3){
   const [a,b,c]=Array.from(g.index!.slice(i,i+3),point);
   const n=b.sub(a).cross(c.sub(a));
   area+=n.length()/2;volume+=a.dot(n)/6;
  }
  if(g.max.z===0){assert.equal(area,3);assert.equal(g.normal![2],1);}
  else assert.ok(Math.abs(volume-12)<1e-6);
 }
 assert.throws(()=>sweepProfile(outline,path,8,true));
 assert.throws(()=>sweepProfile(outline,bezier([{x:1,y:1},{x:1,y:1}])));
});

test('Closed sweeps reconnect both positions and normals along the seam',()=>{
 const curve=spline([0,1,2,3,4,5].map(i=>({x:Math.cos(i*Math.PI/3),y:Math.sin(i*Math.PI/3),z:i%2*.4})),true);
 const mesh=sweepProfile([[-.1,-.1],[.1,-.1],[.1,.1],[-.1,.1]],curve,80,true);
 for(const data of [mesh.position,mesh.normal!])for(let side=0;side<4;side++){
  const offset=side*81*6;
  for(let i=0;i<6;i++)assert.ok(Math.abs(data[offset+i]-data[offset+80*6+i])<1e-5);
 }
 assert.equal(mesh.index!.length,4*80*6);
});

import { baseFinish, finish } from '../src/engine3d/finish';

test('Surface edits preserve defaults, validate ranges and leave shared settings intact', () => {
  assert.equal(finish(baseFinish), undefined);
  const glass = finish({ transmission: 0.7, ior: 1.52 });
  assert.equal(finish({ ior: 1.52 }, glass), glass);
  const edited = finish({ transmission: 0 }, glass);
  assert.equal(glass?.transmission, 0.7);
  assert.equal(edited?.transmission, 0);
  assert.equal(edited?.ior, 1.52);
  for (const invalid of [{ clearcoat: 2 }, { ior: 0 }, { scatter: NaN }, { normalScale: Infinity }])
    assert.throws(() => finish(invalid), RangeError);
});

test('Physical surface factors survive native GLB export and loading', async () => {
  const mat = new StandardMaterial();
  assert.equal(mat.blended, false);
  mat.finish = finish({ clearcoat: 0.8, coatRoughness: 0.1, transmission: 0.6, thickness: 1.45, ior: 1.52,
    iridescence: 0.35, filmThickness: 340, anisotropy: 0.5, anisotropyRotation: -1 });
  assert.equal(mat.refractive, true);
  assert.equal(mat.blended, true);
  mat.unlit = true;
  assert.equal(mat.refractive, false);
  assert.equal(mat.blended, false);
  mat.unlit = false;
  const blob = await exportMesh(new Mesh(shapes.box(), mat), 'glb');
  const model = await parseGLTF(await blob.arrayBuffer());
  const loaded: StandardMaterial[] = [];
  model.scene.traverse(node => { if (node instanceof Mesh) loaded.push(node.material); });
  assert.equal(loaded.length, 1);
  assert.deepEqual(loaded[0].finish, mat.finish);
  assert.equal(loaded[0].transparent, false);
});

import { ORDER, validateReflection } from '../src/engine3d/postinfo';

test('Screen-space reflections use valid distances and run before focus and grading', () => {
  validateReflection({});
  validateReflection({ radius: 1, strength: 0 });
  validateReflection({ radius: 12, strength: 1 });
  for (const radius of [0, -1, Infinity, NaN]) assert.throws(() => validateReflection({ radius }), RangeError);
  for (const strength of [-1, 1.1, NaN]) assert.throws(() => validateReflection({ strength }), RangeError);
  assert.ok(ORDER.indexOf('ao') < ORDER.indexOf('ssr'));
  assert.ok(ORDER.indexOf('ssr') < ORDER.indexOf('focus'));
  assert.ok(ORDER.indexOf('ssr') < ORDER.indexOf('grade'));
});

import { Actor3D } from '../src/world3d/Actor3D';
import { AnimationController } from '../src/world3d/AnimationController';

function animatedActor() {
  const bone = new Node3D();
  const clips = ['Idle', 'Run', 'Jump'].map((name, i) => new Clip(name, [{
    node: bone, path: 'translation', interpolation: 'LINEAR',
    times: new Float32Array([0, 1]), values: new Float32Array([0, 0, 0, i * 10, 0, 0]),
  }]));
  const actor = new Actor3D(new Node3D(), clips);
  const controller = new AnimationController(actor, {
    idle: { clip: 'Idle', fade: 0 },
    run: { clip: 'Run', speed: 2, fade: 0.5 },
    jump: { clip: 'Jump', next: 'idle', fade: 0 },
    hold: { clip: 'Jump', loop: false, fade: 0 },
  });
  return { actor, bone, controller, tick: (dt: number) => actor.step(dt, 0, null) };
}

test('Character states crossfade and repeated input preserves playback time', () => {
  const { controller: c, tick, bone } = animatedActor();
  assert.equal(c.state, null);
  c.play('idle');
  tick(0.1);
  c.play('run');
  tick(0.25);
  assert.equal(bone.position.x, 2.5);
  assert.equal(c.play('run').time, 0.5);
  assert.equal(c.duration, 1);
  tick(0.25);
  assert.equal(c.time, 0);
  c.pause().seek(0.7);
  tick(0.8);
  assert.equal(c.paused, true);
  assert.equal(bone.position.x, 7);
  c.resume();
  tick(0.05);
  assert.equal(bone.position.x, 8);
  assert.equal(c.play('run', true).time, 0);
  assert.equal(c.stop().state, null);
});

test('Single plays finish once and direct calls cancel automatic transitions', () => {
  const { controller: c, tick, actor, bone } = animatedActor();
  actor.physicsDriven = true;
  c.play('jump');
  tick(1);
  assert.equal(c.state, 'idle');
  tick(0.1);
  assert.equal(bone.position.x, 0);
  c.play('hold');
  tick(2);
  assert.equal(c.finished, true);
  assert.equal(bone.position.x, 20);
  assert.equal(c.seek(-1).time, 0);
  assert.equal(c.seek(2).time, 1);
  c.play('jump').pause();
  actor.play('Run', { fade: 0 });
  c.stop();
  tick(1.5);
  assert.equal(c.state, null);
  assert.equal(bone.position.x, 5);
  c.play('jump');
  tick(0.95);
  c.play('run');
  tick(0.1);
  assert.equal(c.state, 'run');
});

test('Invalid character states fail before changing the active clip', () => {
  const { controller: c, actor } = animatedActor();
  c.play('idle');
  for (const state of [{ clip: 'Missing' }, { clip: 'Idle', speed: NaN }, { clip: 'Idle', fade: -1 },
    { clip: 'Idle', next: 'missing' }, { clip: 'Idle', next: 'idle', loop: true }]) {
    assert.throws(() => new AnimationController(actor, { idle: state }), RangeError);
  }
  assert.throws(() => c.play('missing'), RangeError);
  assert.throws(() => c.seek(Infinity), RangeError);
  assert.equal(c.state, 'idle');
});

import { readFileSync } from 'node:fs';
import { CharacterRig } from '../src/world3d/CharacterRig';
import { Skeleton, SkinnedMesh } from '../src/engine3d/scene';

function limb() {
  const parent = new Node3D(), upper = new Node3D(), mid = new Node3D(), hand = new Node3D();
  upper.name = 'upper';
  mid.name = 'mid';
  hand.name = 'hand';
  mid.position.x = hand.position.x = 1;
  upper.add(mid);
  mid.add(hand);
  const mesh = new SkinnedMesh(shapes.box(), new StandardMaterial());
  mesh.skeleton = new Skeleton([upper, mid, hand], [mat4.create(), mat4.create(), mat4.create()]);
  parent.add(mesh, upper);
  const actor = new Actor3D(parent);
  return { actor, parent, upper, mid, hand, mesh, rig: new CharacterRig(actor) };
}

test('Local bone rotations, reset and ambiguous names', () => {
  const { rig, mesh, actor } = limb();
  assert.deepEqual(rig.bones, ['upper', 'mid', 'hand']);
  rig.setRotation('upper', 0, 0, 90);
  assert.ok(Math.abs(rig.position('hand').y - 2) < 1e-5);
  assert.equal(rig.reset('upper').position('hand').x, 2);
  assert.throws(() => rig.setRotation('mid', NaN, 0, 0));
  assert.throws(() => rig.position('missing'), /Unknown/);
  const other = new Node3D();
  other.name = 'mid';
  mesh.skeleton.bones.push(other);
  assert.throws(() => new CharacterRig(actor).position('mid'), /Ambiguous/);
});

test('Two-bone reach respects bend direction, weight and extension limits', () => {
  const { rig, hand } = limb();
  const reach = (target: Vec3, weight = 1, pole = new Vec3(0, 1, 0)) =>
    rig.reach('upper', 'mid', 'hand', target, { weight, pole });
  const target = new Vec3(1, 1, 0);
  assert.ok(reach(target, 0));
  assert.equal(rig.position('hand').x, 2);
  reach(target, 0.5);
  assert.ok(Math.abs(rig.position('mid').y - Math.SQRT1_2) < 1e-5);
  assert.ok(reach(target));
  assert.ok(target.distanceTo(rig.position('hand')) < 1e-5);
  assert.ok(rig.position('mid').y > 0.999);
  for (const sign of [-1, 1]) {
    reach(target, 1, new Vec3(0, 0, sign));
    assert.ok(sign * rig.position('mid').z > 0.7);
  }
  rig.reset();
  assert.equal(reach(new Vec3(-9, 0, 0)), false);
  assert.ok(rig.position('hand').x < -1.999);
  assert.ok(reach(new Vec3()));
  assert.ok(new Vec3().distanceTo(rig.position('hand')) < 1e-5);
  hand.position.x = 0.5;
  assert.equal(reach(new Vec3(0.1, 0, 0)), false);
  assert.ok(Math.abs(rig.position('hand').x - 0.5) < 1e-5);
});

test('Reach uses world space under transformed parents and rejects invalid chains', () => {
  const { parent, rig, mid, hand } = limb();
  parent.position.set(2, 3, 4);
  parent.rotation.y = 1.3;
  parent.scale.set(2, 3, 1);
  const target = new Vec3(2.4, 3.4, 4.6);
  const solve = () => rig.reach('upper', 'mid', 'hand', target);
  assert.ok(solve());
  assert.ok(target.distanceTo(rig.position('hand')) < 1e-5);
  assert.throws(() => rig.reach('upper', 'hand', 'mid', target));
  assert.throws(() => rig.reach('upper', 'mid', 'hand', target, { weight: 2 }));
  assert.throws(() => rig.reach('upper', 'mid', 'hand', new Vec3(Infinity, 0, 0)));
  parent.scale.y = 0;
  assert.throws(solve, /Singular/);
  mid.scale.y = 2;
  assert.throws(solve, /uniform/);
  mid.scale.y = 1;
  hand.position.x = 0;
  assert.throws(solve, /length/);
});

for (const pose of ['t-pose', 'a-pose']) {
  test(pose + ' hero tracks a moving point during Walk', async () => {
    const bytes = readFileSync('demo/public/models/rig/' + pose + '-hero-rigged.glb');
    const { scene, clips } = await parseGLTF(Uint8Array.from(bytes).buffer);
    const hero = new Actor3D(scene, clips);
    const rig = new CharacterRig(hero);
    hero.play('Walk');
    let frames = 0;
    hero.onUpdate = () => {
      const p = rig.position('mixamorig:LeftArm');
      const target = new Vec3(p.x + 0.21, p.y + 0.1 * Math.sin(frames++), p.z + 0.26);
      assert.ok(rig.reach('mixamorig:LeftArm', 'mixamorig:LeftForeArm', 'mixamorig:LeftHand', target,
        { pole: { x: p.x + 0.3, y: p.y - 1, z: p.z } }));
      assert.ok(target.distanceTo(rig.position('mixamorig:LeftHand')) < 1e-4);
    };
    for (let i = 0; i < 60; i++) hero.step(1 / 30, 0, null);
    assert.equal(frames, 60);
  });
}

test('Retargeting preserves rest offsets, stepped keys and duration on a clipless actor', () => {
  const source = limb(), target = limb();
  source.upper.rotation.z = Math.PI / 2;
  target.upper.name = 'arm';
  target.upper.rotation.z = -Math.PI / 2;
  target.mid.position.x = 3;
  const from = new CharacterRig(source.actor), to = new CharacterRig(target.actor);
  const h = Math.SQRT1_2;
  const clip = new Clip('Lift', [
    { node: source.upper, path: 'rotation', interpolation: 'STEP',
      times: new Float32Array([0, 1]), values: new Float32Array([0,0,h,h, 0,0,1,0]) },
    { node: source.mid, path: 'scale', interpolation: 'LINEAR',
      times: new Float32Array([0, 2]), values: new Float32Array([1,1,1, 2,2,2]) }
  ]);
  source.actor.clips.push(clip);
  from.setRotation('upper', 30, 0, 0);
  const name = to.retargetFrom(from, 'Lift', { bones: { upper: 'arm' } });
  assert.deepEqual(target.actor.animations, ['Lift']);
  const transferred = target.actor.clips[0];
  assert.equal(transferred.duration, 2);
  assert.equal(transferred.tracks.length, 1);
  assert.notEqual(transferred.tracks[0].times, clip.tracks[0].times);
  assert.notEqual(transferred.tracks[0].values, clip.tracks[0].values);
  const play = new AnimationController(target.actor, { lift: { clip: name } }).play('lift').pause();
  play.seek(0.8);
  assert.ok(Math.abs(to.position('hand').y + 4) < 1e-5);
  play.seek(1.5);
  assert.ok(Math.abs(to.position('hand').x - 4) < 1e-5);
  assert.equal(target.mid.scale.x, 1);
  assert.equal(cloneTree(target.parent, [transferred]).clips[0].duration, 2);
});

test('Cubic transfer scales translation tangents without adding rest offsets', () => {
  const a = limb(), b = limb();
  a.upper.position.x = 2;
  b.upper.position.x = 10;
  b.upper.rotation.z = Math.PI;
  const from = new CharacterRig(a.actor), to = new CharacterRig(b.actor);
  a.actor.clips.push(new Clip('Move', [
    { node: a.upper, path: 'translation', interpolation: 'CUBICSPLINE', times: new Float32Array([0, 1]),
      values: new Float32Array([0,0,0, 2,0,0, 2,0,0, 0,0,0, 3,0,0, 0,0,0]) },
    { node: a.upper, path: 'rotation', interpolation: 'CUBICSPLINE', times: new Float32Array([0, 1]),
      values: new Float32Array([0,0,0,0, 0,0,0,1, 2,0,0,0, 0,0,0,0, 0,0,0,1, 0,0,0,0]) }
  ]));
  to.retargetFrom(from, 'Move', { translation: { bone: 'upper', scale: 2 } });
  b.actor.play('Move');
  b.actor.player!.seek(0.5);
  assert.equal(b.upper.position.x, 11.5);
  assert.ok(Math.abs(b.upper.quaternion[1] - 0.25 / Math.hypot(1, 0.25)) < 1e-5);
});

test('Invalid retarget mappings fail without installing partial clips', () => {
  const a = limb(), b = limb();
  a.actor.clips.push(new Clip('Bend', [a.upper, a.mid].map(node => ({
    node, path: 'rotation', interpolation: 'LINEAR', times: new Float32Array([0]),
    values: new Float32Array([0,0,0,1])
  }))));
  assert.throws(() => b.rig.retargetFrom(a.rig, 'Missing'));
  assert.throws(() => b.rig.retargetFrom(a.rig, 'Bend', { bones: { mid: 'upper' } }));
  assert.throws(() => b.rig.retargetFrom(a.rig, 'Bend', { bones: { mid: null, upper: null } }));
  assert.throws(() => b.rig.retargetFrom(a.rig, 'Bend', { bones: { mid: 'typo' } }));
  assert.throws(() => b.rig.retargetFrom(a.rig, 'Bend', { translation: { bone: 'upper' } }));
  assert.equal(b.actor.player, undefined);
  assert.equal(b.actor.clips.length, 0);
  b.rig.retargetFrom(a.rig, 'Bend');
  assert.throws(() => b.rig.retargetFrom(a.rig, 'Bend'));
  assert.deepEqual(b.actor.animations, ['Bend']);
});

test('A-pose hero plays the T-pose wave without changing either skeleton or original clips', async () => {
  const [source, target] = await Promise.all(['t-pose', 'a-pose'].map(async pose => {
    const bytes = readFileSync('demo/public/models/rig/' + pose + '-hero-rigged.glb');
    const { scene, clips } = await parseGLTF(Uint8Array.from(bytes).buffer);
    return new Actor3D(scene, clips);
  }));
  const from = new CharacterRig(source), to = new CharacterRig(target);
  const hand = 'mixamorig:RightHand', elbow = 'mixamorig:RightForeArm';
  const original = target.clips.slice();
  const start = new Vec3().copy(to.position(hand));
  const length = start.distanceTo(to.position(elbow));
  const sourceStart = new Vec3().copy(from.position(hand));
  const name = to.retargetFrom(from, 'Wave', { name: 'Transferred Wave' });
  assert.deepEqual(target.clips.slice(0, 3), original);
  assert.equal(target.clips[3].tracks.length, 22);
  target.play(name);
  let moved = false;
  for (let i = 0; i < 60; i++) {
    target.step(1 / 30, 0, null);
    const point = new Vec3().copy(to.position(hand));
    if (point.distanceTo(start) > 0.05) moved = true;
    assert.ok(Math.abs(point.distanceTo(to.position(elbow)) - length) < 1e-5);
  }
  assert.ok(moved);
  assert.equal(sourceStart.distanceTo(from.position(hand)), 0);
});

function rootFixture() {
  const { actor, bone, tick } = animatedActor();
  bone.name = 'Hips';
  actor.obj.add(bone);
  bone.position.set(1, 2, 3);
  actor.clips[1].tracks[0].values.set([11, 2, -5, 21, 6, -3]);
  const states = {
    run: { clip: 'Run', speed: 2, fade: 0 },
    jump: { clip: 'Jump', next: 'idle', fade: 0.5 },
    idle: { clip: 'Idle', fade: 0 },
  };
  const controller = new AnimationController(actor, states, { bone: 'Hips' });
  return { actor, bone, tick, controller, states };
}

test('Root motion counts complete cycles and keeps vertical bob on the skeleton', () => {
  const { actor, bone, tick, controller } = rootFixture();
  controller.play('run');
  tick(1.125);
  assert.deepEqual([actor.x, actor.y, actor.z], [22.5, 0, 4.5]);
  assert.deepEqual([bone.position.x, bone.position.y, bone.position.z], [1, 3, 3]);
  tick(0.375);
  assert.deepEqual([actor.x, actor.z], [30, 6]);
  controller.pause().seek(0.75);
  tick(1);
  assert.equal(actor.x, 30);
  assert.equal(bone.position.x, 1);
  controller.resume();
  tick(0.25);
  assert.equal(actor.x, 35);
  controller.play('run', true);
  tick(0.125);
  assert.equal(actor.x, 37.5);
  actor.play('Run', { fade: 0 });
  tick(0.5);
  assert.equal(actor.x, 37.5);
  assert.equal(bone.position.x, 16);
});

test('Root motion blends displacement across unrelated offsets and finishes once', () => {
  const { actor, controller, tick } = rootFixture();
  controller.play('run');
  tick(0.125);
  controller.play('jump');
  tick(0.25);
  assert.equal(actor.x, 7.5);
  assert.equal(actor.z, 1);
  tick(1);
  assert.equal(actor.x, 22.5);
  assert.equal(controller.state, 'idle');
  tick(1);
  assert.equal(actor.x, 22.5);
  controller.stop();
  tick(1);
  assert.equal(actor.x, 22.5);
});

test('Root motion follows nested orientation and scale without adding parent offsets', () => {
  const { actor, bone, tick, states } = rootFixture();
  const pivot = new Node3D();
  pivot.position.set(40, 50, 60);
  pivot.rotation.z = Math.PI / 2;
  actor.obj.add(pivot);
  pivot.add(bone);
  actor.scale = 2;
  actor.x = 100;
  new AnimationController(actor, states, { bone: 'Hips', axes: 'xyz' }).play('run');
  tick(0.25);
  assert.ok(Math.abs(actor.x - 96) < 1e-5);
  assert.ok(Math.abs(actor.y - 10) < 1e-5);
  assert.equal(actor.z, 2);
  assert.equal(bone.position.y, 2);
});

test('Root motion supports custom physics handling and rejects invalid roots', () => {
  const { actor, states, tick } = rootFixture();
  assert.throws(() => new AnimationController(actor, states, { bone: 'Unknown' }));
  const other = new Node3D();
  other.name = 'Other';
  actor.obj.add(other);
  assert.throws(() => new AnimationController(actor, states, { bone: 'Other' }), /translation/);
  actor.physicsDriven = true;
  assert.throws(() => new AnimationController(actor, states, { bone: 'Hips' }), /Physics/);
  const steps: number[] = [];
  const control = new AnimationController(actor, states, {
    bone: 'Hips', axes: 'y', apply: d => steps.push(d.y)
  }).play('run');
  tick(0.25);
  control.pause().seek(0.8);
  tick(0.25);
  assert.deepEqual(steps, [2]);
  assert.equal(actor.y, 0);
  other.name = 'Hips';
  assert.throws(() => new AnimationController(actor, states, { bone: 'Hips' }), /movable/);
});

function layeredActor() {
  const { actor, bone, tick, controller } = rootFixture();
  const arm = new Node3D(), hand = new Node3D();
  arm.name = 'Arm';
  hand.name = 'Hand';
  arm.position.x = 2;
  bone.add(arm);
  arm.add(hand);
  const keys = (node: Node3D, path: 'translation' | 'rotation' | 'scale', values: number[]) => ({
    node, path, interpolation: 'LINEAR' as const, times: new Float32Array([0, 1]), values: new Float32Array(values),
  });
  actor.clips.push(new Clip('Gesture', [
    keys(bone, 'translation', [100,100,100, 200,200,200]),
    keys(arm, 'translation', [10,0,0, 14,0,0]),
    keys(hand, 'rotation', [0,0,0,1, 0,0,1,0]),
    keys(hand, 'scale', [1,1,1, 3,3,3]),
  ]));
  return { actor, bone, tick, controller, arm, hand };
}

test('Layers respect masks and independent clocks without replacing root travel', () => {
  const { actor, bone, tick, controller, arm, hand } = layeredActor();
  controller.play('run').playLayer('wave', { clip: 'Gesture', bones: ['Hips'], speed: 0.5 });
  tick(0.5);
  assert.equal(controller.layerTime('wave'), 0.25);
  assert.equal(actor.x, 10);
  assert.equal(bone.position.y, 2);
  assert.equal(arm.position.x, 11);
  assert.equal(hand.scale.x, 1.5);
  controller.pause().seek(1);
  tick(0.2);
  assert.equal(controller.layerTime('wave'), 0.5);
  assert.equal(actor.x, 10);
  assert.ok(Math.abs(hand.quaternion[2] - Math.SQRT1_2) < 1e-6);
  controller.setLayerWeight('wave', 0.5);
  assert.equal(arm.position.x, 7);
  assert.ok(Math.abs(hand.quaternion[2] - Math.sin(Math.PI / 8)) < 1e-6);
  controller.stopLayer('wave');
  assert.equal(hand.useQuaternion, false);
  assert.equal(hand.scale.x, 1);
  assert.equal(arm.position.x, 2);
});

test('Sparse and overlapping layers restore without drift, including during state transitions', () => {
  const { actor, tick, controller, arm, hand } = layeredActor();
  const mask = { clip: 'Gesture', bones: ['Arm'], descendants: false, loop: false };
  controller.play('jump').playLayer('first', { ...mask, weight: 0.5 });
  for (let i = 0; i < 120; i++) tick(1 / 60);
  assert.equal(controller.state, 'idle');
  assert.equal(controller.layerTime('first'), 1);
  assert.equal(arm.position.x, 8);
  assert.equal(hand.scale.x, 1);
  controller.playLayer('second', { ...mask, weight: 0.5 });
  assert.equal(arm.position.x, 9);
  controller.stopLayer('first');
  assert.equal(arm.position.x, 6);
  controller.setLayerWeight('second', 0);
  assert.equal(arm.position.x, 2);
  controller.setLayerWeight('second', 1);
  actor.play('Idle');
  assert.equal(arm.position.x, 2);
  assert.equal(controller.layerTime('second'), undefined);
  controller.play('run');
  tick(0.5);
  assert.equal(arm.position.x, 2);
  controller.playLayer('wave', mask).stop();
  assert.equal(arm.position.x, 2);
});

test('Invalid masks and weights do not disturb an active layer', () => {
  const { actor, controller, arm } = layeredActor();
  const options = { clip: 'Gesture', bones: ['Arm'] };
  assert.throws(() => controller.playLayer('a', options));
  controller.play('idle').playLayer('a', options);
  for (const patch of [{ bones: [] }, { bones: ['missing'] }, { speed: 0 }, { weight: NaN }, { clip: 'missing' }])
    assert.throws(() => controller.playLayer('a', { ...options, ...patch }));
  assert.throws(() => controller.setLayerWeight('a', 2));
  const other = new Node3D();
  other.name = 'Arm';
  actor.obj.add(other);
  assert.throws(() => controller.playLayer('a', options));
  assert.equal(arm.position.x, 10);
  assert.equal(controller.layerTime('a'), 0);
});

for (const pose of ['t-pose', 'a-pose']) {
  test(pose + ' walks with a wave on the right arm only', async () => {
    const bytes = readFileSync('demo/public/models/rig/' + pose + '-hero-rigged.glb');
    const { scene, clips } = await parseGLTF(Uint8Array.from(bytes).buffer);
    const copy = cloneTree(scene, clips);
    const actor = new Actor3D(scene, clips), reference = new Actor3D(copy.scene, copy.clips);
    const rig = new CharacterRig(actor), base = new CharacterRig(reference);
    const controller = new AnimationController(actor, { walk: { clip: 'Walk' } }).play('walk');
    reference.play('Walk');
    controller.playLayer('arm', { clip: 'Wave', bones: ['mixamorig:RightShoulder'] });
    let distance = 0;
    for (let i = 0; i < 60; i++) {
      actor.step(1 / 30, 0, null);
      reference.step(1 / 30, 0, null);
      for (const name of ['mixamorig:LeftHand', 'mixamorig:LeftFoot', 'mixamorig:RightFoot', 'mixamorig:Hips'])
        assert.deepEqual(rig.position(name), base.position(name));
      distance = Math.max(distance, new Vec3().copy(rig.position('mixamorig:RightHand')).distanceTo(base.position('mixamorig:RightHand')));
    }
    assert.ok(distance > 0.05);
    controller.stopLayer('arm');
    assert.deepEqual(rig.position('mixamorig:RightHand'), base.position('mixamorig:RightHand'));
  });
}

test('Speed blends preserve phase across uneven clip lengths and repeated inputs', () => {
  const { actor, bone, tick } = animatedActor();
  const slow = new Clip('Slow', [{ ...actor.clips[1].tracks[0], times: new Float32Array([0, 2]) }]);
  actor.clips.push(slow);
  const control = new AnimationController(actor, {}).defineBlend('move', [
    { clip: 'Jump', speed: 3 }, { clip: 'Slow', speed: 1 }, { clip: 'Idle', speed: 0 },
  ]).blend('move', 2);
  assert.equal(control.duration, 1.5);
  assert.deepEqual(control.blendWeights, { Slow: 0.5, Jump: 0.5 });
  tick(0.375);
  assert.equal(bone.position.x, 3.75);
  control.blend('move', 2).pause().blend('move', 1);
  assert.equal(control.time, 0.5);
  assert.equal(bone.position.x, 2.5);
  control.seek(1).blend('move', 100);
  tick(1);
  assert.equal(control.time, 0.5);
  assert.equal(bone.position.x, 10);
  control.resume();
  tick(0.75);
  assert.equal(control.time, 0.25);
  control.blend('move', -1);
  assert.deepEqual(control.blendWeights, { Idle: 1 });
  assert.equal(bone.position.x, 0);
});

test('Directional blends wrap across north and interpolate between speed thresholds', () => {
  const { controller, bone } = animatedActor();
  controller.defineBlend('move', [
    { speed: 0, clip: 'Idle' },
    { speed: 2, direction: 315, clip: 'Run' },
    { speed: 2, direction: 45, clip: 'Jump' },
  ]).blend('move', 1, 360).seek(0.5);
  assert.deepEqual(controller.blendWeights, { Idle: 0.5, Run: 0.25, Jump: 0.25 });
  assert.equal(bone.position.x, 3.75);
  controller.blend('move', 2, -45);
  assert.deepEqual(controller.blendWeights, { Run: 1 });
  controller.blend('move', 2, 22.5);
  assert.deepEqual(controller.blendWeights, { Run: 0.25, Jump: 0.75 });
  assert.equal(bone.position.x, 8.75);
  for (let angle = -360; angle <= 360; angle += 5) {
    const weights = Object.values(controller.blend('move', 1.8, angle).blendWeights);
    assert.ok(Math.abs(weights.reduce((sum, v) => sum + v, 0) - 1) < 1e-10);
  }
});

test('Blended root motion counts wraps and input changes keep layer clocks intact', () => {
  const { controller, tick, actor, arm } = layeredActor();
  controller.defineBlend('move', [
    { speed: 0, clip: 'Idle' }, { speed: 1, clip: 'Run' }, { speed: 2, clip: 'Run', rate: 2 },
  ]).blend('move', 0.5).playLayer('arm', { clip: 'Gesture', bones: ['Arm'] });
  tick(2.25);
  assert.equal(actor.x, 11.25);
  assert.equal(actor.z, 2.25);
  assert.equal(arm.position.x, 11);
  controller.blend('move', 1.5);
  assert.equal(controller.duration, 0.75);
  assert.deepEqual(controller.blendWeights, { Run: 1 });
  assert.equal(controller.layerTime('arm'), 0.25);
  assert.equal(actor.x, 11.25);
  tick(0.375);
  assert.equal(actor.x, 16.25);
  controller.pause().seek(0.375);
  assert.equal(actor.x, 16.25);
  assert.equal(controller.layerTime('arm'), 0.375);
  controller.play('idle');
  tick(0.1);
  assert.equal(controller.state, 'idle');
  assert.deepEqual(controller.blendWeights, {});
  assert.equal(actor.x, 16.25);
  actor.stop();
  assert.equal(controller.state, null);
});

test('Blend validation is atomic and direct playback takes back control', () => {
  const { actor, controller, tick } = animatedActor();
  const point = { speed: 0, clip: 'Idle' };
  controller.play('run');
  for (const other of [{ speed: 1, clip: 'missing' }, { ...point, direction: 360 },
    { ...point, speed: NaN }, { ...point, speed: -1 }, { ...point, speed: 1, rate: 0 }]) {
    assert.throws(() => controller.defineBlend('move', [point, other]));
  }
  assert.equal(controller.state, 'run');
  const points = [point, { speed: 1, clip: 'Run' }];
  assert.throws(() => controller.defineBlend('run', points));
  controller.defineBlend('move', points).blend('move', 0.75);
  assert.throws(() => controller.defineBlend('move', points));
  assert.throws(() => controller.blend('move', 1, Infinity));
  assert.throws(() => controller.blend('missing', 1));
  assert.deepEqual(controller.blendWeights, { Idle: 0.25, Run: 0.75 });
  actor.play('Jump', { fade: 0 });
  controller.stop();
  tick(0.25);
  assert.equal(controller.state, null);
  assert.equal(actor.player!.current!.time, 0.25);
});

test('Markers follow speed across multiple cycles and keep end before start at seams', () => {
  const { controller, tick } = animatedActor();
  const seen: string[] = [];
  for (const [name, phase] of [['end', 1], ['right', 0.75], ['left', 0.25], ['start', 0]] as const) {
    controller.onMarker('run', name, phase, e => {
      assert.equal(e.state, 'run');
      assert.equal(e.time, phase);
      seen.push(e.name);
    });
  }
  controller.play('run');
  tick(0);
  assert.deepEqual(seen, []);
  tick(1.125);
  assert.deepEqual(seen, ['start','left','right','end','start','left','right','end','start','left']);
  controller.play('run');
  tick(0.01);
  assert.equal(seen.length, 10);
  controller.play('run', true);
  tick(0.01);
  assert.equal(seen.at(-1), 'start');
});

test('Seeking, pausing and fading out do not replay markers', () => {
  const { controller, actor, tick } = animatedActor();
  const events: string[] = [];
  controller.onMarker('idle', 'old', 0.5, e => events.push(e.name));
  controller.onMarker('run', 'step', 0.5, e => events.push(e.name));
  controller.play('idle');
  tick(0.4);
  controller.play('run');
  tick(0.15);
  controller.pause().seek(0.75);
  tick(1);
  controller.seek(0.5).resume();
  tick(0.01);
  assert.deepEqual(events, []);
  controller.seek(0.25);
  tick(0.125);
  assert.deepEqual(events, ['step']);
  actor.play('Run');
  tick(0.5);
  assert.deepEqual(events, ['step']);
});

test('A blend emits one marker per crossing after root movement and arm posing', () => {
  const { controller, actor, arm, tick } = layeredActor();
  const times: number[] = [];
  controller.defineBlend('move', [{ clip: 'Idle', speed: 0 }, { clip: 'Run', speed: 1, rate: 2 }]);
  controller.onMarker('move', 'step', 0.5, e => {
    times.push(e.time);
    assert.ok(actor.x > 0);
    assert.ok(arm.position.x > 10);
  });
  controller.blend('move', 0.5).playLayer('arm', { clip: 'Gesture', bones: ['Arm'] });
  tick(0.375);
  assert.deepEqual(times, [0.375]);
  controller.blend('move', 1);
  tick(0.5);
  assert.deepEqual(times, [0.375, 0.25]);
});

test('Marker callbacks can unsubscribe, switch states and replace automatic transitions', () => {
  const { controller, tick } = animatedActor();
  const events: string[] = [];
  controller.onMarker('jump', 'landing', 1, e => {
    events.push(e.name);
    controller.play('jump', true);
  });
  controller.onMarker('jump', 'stale', 1, e => events.push(e.name));
  controller.play('jump');
  tick(1);
  assert.equal(controller.state, 'jump');
  assert.equal(controller.time, 0);
  assert.deepEqual(events, ['landing']);
  const remove = controller.onMarker('jump', 'switch', 0.25, e => {
    events.push(e.name);
    remove();
    controller.play('hold');
  });
  tick(0.75);
  assert.equal(controller.state, 'hold');
  remove();
  controller.onMarker('hold', 'done', 1, e => events.push(e.name));
  tick(2);
  tick(1);
  assert.deepEqual(events, ['landing', 'switch', 'done']);
});

test('Marker registration validates inputs and handles listener edits during dispatch', () => {
  const { controller, tick } = animatedActor();
  const seen: string[] = [];
  const push = (e: { name: string }) => seen.push(e.name);
  assert.throws(() => controller.onMarker('missing', 'test', 0, push));
  assert.throws(() => controller.onMarker('run', ' ', 0, push));
  for (const phase of [-1, NaN, Infinity, 1.1]) assert.throws(() => controller.onMarker('run', 'bad', phase, push));
  const once = controller.onMarker('idle', 'first', 0.2, e => {
    push(e);
    cancel();
    once();
    controller.onMarker('idle', 'new', 0.4, push);
  });
  const cancel = controller.onMarker('idle', 'second', 0.2, push);
  controller.play('idle');
  tick(0.5);
  assert.deepEqual(seen, ['first']);
  tick(1);
  assert.deepEqual(seen, ['first', 'new']);
});

test('Machine evaluates ordered conditions, consumes queued triggers once and keeps next as fallback', async () => {
  const { controller, tick } = animatedActor();
  await controller.configureMachine({
    parameters: { grounded: false, speed: 0 },
    transitions: [
      { from: ['idle', 'run'], to: 'jump', trigger: 'go', when: [{ parameter: 'grounded', op: '==', value: true }] },
      { from: 'idle', to: 'run', when: [{ parameter: 'speed', op: '>', value: 1 }] },
      { from: 'jump', to: 'run', finished: true, when: [{ parameter: 'speed', op: '>=', value: 2 }] },
      { from: 'run', to: 'idle', when: [{ parameter: 'speed', op: '<', value: 0.5 }] },
    ],
  });
  controller.play('idle').trigger('go').trigger('go');
  tick(0.1);
  assert.equal(controller.state, 'idle');
  controller.setParameter('grounded', true).setParameter('speed', 2);
  tick(0.25);
  assert.equal(controller.state, 'jump');
  assert.equal(controller.time, 0.25);
  tick(0.75);
  assert.equal(controller.state, 'run');
  tick(0.25);
  assert.equal(controller.time, 0.5);
  controller.setParameter('speed', 0);
  tick(0.1);
  assert.equal(controller.state, 'idle');
  controller.trigger('go');
  tick(1);
  assert.equal(controller.state, 'idle');
});

test('Machine binds speed and heading to a blend without restarting the gait or arm layer', async () => {
  const { actor, controller, tick } = layeredActor();
  controller.defineBlend('move', [
    { speed: 0, clip: 'Idle' },
    { speed: 2, direction: 0, clip: 'Run' },
    { speed: 2, direction: 90, clip: 'Jump' },
  ]);
  await controller.configureMachine({
    parameters: { speed: 0, heading: 0, enabled: true },
    blends: { move: { speed: 'speed', direction: 'heading' } },
    transitions: [
      { from: 'idle', to: 'move', when: [
        { parameter: 'enabled', op: '!=', value: false },
        { parameter: 'speed', op: '>', value: 0.1 },
      ] },
      { from: 'move', to: 'idle', when: [{ parameter: 'speed', op: '<=', value: 0.05 }] },
    ],
  });
  controller.play('idle').playLayer('arm', { clip: 'Gesture', bones: ['Arm'] });
  controller.setParameter('speed', 1);
  tick(0.25);
  assert.equal(controller.state, 'move');
  assert.deepEqual(controller.blendWeights, { Idle: 0.5, Run: 0.5 });
  assert.equal(actor.x, 1.25);
  controller.setParameter('heading', 45).setParameter('speed', 2);
  tick(0.25);
  assert.deepEqual(controller.blendWeights, { Run: 0.5, Jump: 0.5 });
  assert.equal(controller.time, 0.5);
  assert.equal(controller.layerTime('arm'), 0.5);
  assert.equal(actor.x, 5);
  controller.setParameter('speed', 0.05);
  tick(0.1);
  assert.equal(controller.state, 'idle');
});

test('Machine pauses, cancels pending signals and releases playback to the actor', async () => {
  const { actor, controller, tick } = animatedActor();
  await controller.play('idle').configureMachine({ transitions: [{ from: 'idle', to: 'jump', trigger: 'jump' }] });
  controller.pause().trigger('jump').seek(0.2);
  tick(0.1);
  assert.equal(controller.state, 'idle');
  controller.trigger('jump', false).resume();
  tick(0.1);
  assert.equal(controller.state, 'idle');
  controller.trigger('jump');
  actor.play('Run', { fade: 0 });
  tick(0.1);
  assert.equal(actor.player!.current!.clip.name, 'Run');
  controller.play('idle');
  tick(0.1);
  assert.equal(controller.state, 'idle');
  controller.pause().trigger('jump').resume();
  tick(0);
  assert.equal(controller.state, 'idle');
  tick(0.1);
  assert.equal(controller.state, 'jump');
});

test('Machine checks completion after markers and honours an explicit state change', async () => {
  const { controller, tick } = animatedActor();
  await controller.configureMachine({ parameters: { ready: false }, transitions: [
    { from: 'jump', to: 'run', finished: true, when: [{ parameter: 'ready', op: '==', value: true }] },
  ] });
  const remove = controller.onMarker('jump', 'land', 1, () => controller.setParameter('ready', true));
  controller.play('jump');
  tick(1);
  assert.equal(controller.state, 'run');
  remove();
  controller.onMarker('jump', 'interrupt', 1, () => controller.play('hold'));
  controller.play('jump');
  tick(1);
  assert.equal(controller.state, 'hold');
});

test('Invalid machine definitions and inputs leave the previous configuration intact', async () => {
  const { controller, tick } = animatedActor();
  await controller.play('idle').configureMachine({ parameters: { speed: 0 }, transitions: [
    { from: 'idle', to: 'run', trigger: 'start' },
  ] });
  controller.trigger('start');
  const bad = (from: string, to: string) => controller.configureMachine({ transitions: [{ from, to, finished: true }] });
  await assert.rejects(() => bad('missing', 'idle'));
  await assert.rejects(() => bad('idle', 'missing'));
  await assert.rejects(() => bad('run', 'idle'));
  await assert.rejects(() => controller.configureMachine({ transitions: [{ from: 'idle', to: 'run' }] }));
  await assert.rejects(() => controller.configureMachine({ parameters: { flag: true }, transitions: [
    { from: 'idle', to: 'run', when: [{ parameter: 'flag', op: '>', value: true }] },
  ] }));
  await assert.rejects(() => controller.configureMachine({ transitions: [], blends: { unknown: { speed: 'speed' } } }));
  assert.throws(() => controller.setParameter('speed', true));
  assert.throws(() => controller.setParameter('speed', NaN));
  assert.throws(() => controller.setParameter('missing', 1));
  assert.throws(() => controller.trigger('unknown'));
  tick(0.1);
  assert.equal(controller.state, 'run');
});

import { readAnimationProject, saveAnimationProject, prepareAnimationProject, type AnimationProject } from '../src/animation';

test('Animation files preserve graphs, layer masks, markers, blend inputs and root movement', async () => {
  const { actor, tick, arm } = layeredActor();
  const data: AnimationProject = {
    version: 1, entry: 'idle', states: { idle: { clip: 'Idle' } },
    trees: { move: [{ clip: 'Idle', speed: 0 }, { clip: 'Run', speed: 1 }] },
    machine: {
      parameters: { speed: 0 }, blends: { move: { speed: 'speed' } },
      transitions: [{ from: 'idle', to: 'move', trigger: 'go' }]
    },
    layers: { wave: { clip: 'Gesture', bones: ['Arm'] } },
    markers: [{ state: 'move', name: 'step', phase: 0.25 }],
    motion: { bone: 'Hips', axes: 'x' }, positions: { idle: { x: 8, y: 42 } }
  };
  const text = saveAnimationProject(data);
  assert.deepEqual(readAnimationProject(text), data);
  const seen: string[] = [];
  const prepared = await prepareAnimationProject(actor, text, { marker: e => seen.push(e.name) });
  const player = prepared.start().setParameter('speed', 1).trigger('go');
  tick(0.25);
  assert.equal(player.state, 'move');
  assert.equal(actor.x, 2.5);
  assert.equal(arm.position.x, 11);
  assert.deepEqual(seen, ['step']);
});

test('Bad animation projects cannot replace an active controller', async () => {
  const { actor, controller, tick } = layeredActor();
  controller.play('idle');
  const data: AnimationProject = { version: 1, entry: 'idle', states: { idle: { clip: 'Idle' } } };
  for (const patch of [
    { version: 2 }, { entry: 'invalid' }, { states: { idle: { clip: 'missing' } } },
    { machine: { transitions: [{ from: 'idle', to: 'unknown', trigger: 'go' }] } },
    { markers: [{ name: 'sound', state: 'unknown', phase: 0.5 }] },
    { layers: { arm: { clip: 'Gesture', bones: ['missing'] } } },
    { motion: { bone: 'Hips', apply: 'not code' } },
    { trees: { bad: [] } },
  ]) await assert.rejects(prepareAnimationProject(actor, JSON.stringify({ ...data, ...patch })));
  assert.throws(() => readAnimationProject(' '.repeat(1048577)));
  assert.throws(() => saveAnimationProject({ ...data, states: { idle: { clip: 'Idle', speed: Infinity } } }));
  const ready = await prepareAnimationProject(actor, data);
  data.entry = 'changed';
  tick(0.25);
  assert.equal(controller.time, 0.25);
  assert.equal(ready.start().state, 'idle');
  assert.equal(controller.state, null);
});

test('Timeline keys affect one state only and survive reopening without changing the source', async () => {
  const { actor, arm } = layeredActor();
  const edit = { state: 'custom', index: 1, node: 'Arm', path: 'translation' as const,
    times: [0, 0.5, 1], values: [10,0,0, 22,0,0, 14,0,0] };
  const project: AnimationProject = { version: 2, entry: 'custom',
    states: { custom: { clip: 'Gesture' }, original: { clip: 'Gesture' } },
    tracks: [edit, { state: 'custom', index: 2, node: 'Hand', path: 'rotation',
      times: [0], values: [0,0,0,2] }] };
  const ready = await prepareAnimationProject(actor, saveAnimationProject(project));
  assert.equal(ready.clipFor('custom').tracks[2].values[3], 1);
  const player = ready.start().pause().seek(0.5);
  assert.equal(arm.position.x, 22);
  player.seek(0.25);
  assert.equal(arm.position.x, 16);
  player.play('original').pause().seek(0.5);
  assert.equal(arm.position.x, 12);
  for (const patch of [{ times: [0,0,1] }, { times: [0,0.5,2] }, { node: 'Other' },
    { index: 99 }, { values: [] }, { state: 'missing' }, { times: [0,0.5,0.500000001] }]) {
    await assert.rejects(prepareAnimationProject(actor, { ...project, tracks: [{ ...edit, ...patch }] }));
  }
  await assert.rejects(prepareAnimationProject(actor, { ...project, tracks: [edit, edit] }));
  assert.equal(player.state, 'original');
  assert.equal(arm.position.x, 12);
});

test('Curve projects preserve tangents and sample cubic values without normalising quaternion tangents', async () => {
  const { actor, arm } = layeredActor();
  const project: AnimationProject = {
    version: 3, entry: 'custom', states: { custom: { clip: 'Gesture', speed: 0.5 } },
    tracks: [
      { state: 'custom', index: 1, node: 'Arm', path: 'translation', interpolation: 'CUBICSPLINE',
        times: [0,1], values: [0,0,0, 0,0,0, 4,0,0, 0,0,0, 8,0,0, 0,0,0] },
      { state: 'custom', index: 2, node: 'Hand', path: 'rotation', interpolation: 'CUBICSPLINE',
        times: [0], values: [0,0,0,0, 0,0,0,2, 0,0,4,0] },
    ],
  };
  const ready = await prepareAnimationProject(actor, saveAnimationProject(project));
  ready.start().pause().seek(0.5);
  assert.equal(arm.position.x, 4.5);
  assert.deepEqual([...ready.clipFor('custom').tracks[2].values], [0,0,0,0, 0,0,0,1, 0,0,4,0]);
  assert.throws(() => saveAnimationProject({ ...project, version: 2 }));
  const first = project.tracks![0];
  for (const patch of [{ interpolation: 'BAD' }, { values: [0,0,0,1,1,1] }])
    assert.throws(() => readAnimationProject(JSON.stringify({ ...project, tracks: [{ ...first, ...patch }] })));
});

import { ProceduralAnimator } from '../src/animation';
import { Euler, quat } from '../src/engine3d/math';

test('Procedural tracking, blending, limits and spring motion are reversible', () => {
  const { actor, upper, mid, hand } = limb();
  const motion = new ProceduralAnimator(actor, {
    head: 'upper', eyes: ['mid'], springs: [{bone:'hand',frequency:3,amplitude:10}],
    limits: {upper:{min:{x:-10,y:-10,z:-10},max:{x:10,y:10,z:10}}},
  });
  const lookAt = {x:3,y:1,z:2};
  motion.update(0.1,{lookAt,impulse:15});
  const first = upper.currentQuat().slice();
  assert.ok(Math.abs(quat.toEuler(first,new Euler()).y - Math.PI/18)<1e-6);
  assert.ok(Math.abs(mid.currentQuat()[1])>0.001);
  assert.ok(hand.currentQuat()[0]>0);
  for(let i=0;i<60;i++)motion.update(1/60,{lookAt});
  assert.deepEqual(upper.currentQuat(),first);
  assert.ok(Math.abs(hand.currentQuat()[0])<1e-5);
  motion.update(0,{lookAt,weight:0});
  assert.equal(upper.useQuaternion,false);
  const blend = new ProceduralAnimator(actor,{head:'upper'});
  blend.update(0,{lookAt,weight:0.5});
  const half = upper.currentQuat()[1];
  blend.update(0,{lookAt});
  assert.ok(upper.currentQuat()[1]>half && half>0);
  blend.restore();
  assert.throws(()=>blend.update(-1));
  assert.throws(()=>blend.update(0,{weight:2}));
  assert.throws(()=>new ProceduralAnimator(actor,{legs:[['upper','hand','mid']]}));
  assert.throws(()=>new ProceduralAnimator(actor,{head:'absent'}));
});

test('Kinematic motion rejects gaps, excessive steps and invalid samples', () => {
  const { actor, upper } = limb();
  const motion = new ProceduralAnimator(actor,{legs:[['upper','mid','hand']]});
  assert.equal(motion.move(1,0,()=>0.1),true);
  assert.equal(motion.move(1,0,()=>null),false);
  assert.equal(motion.move(1,0,()=>1),false);
  assert.deepEqual([actor.x,actor.y],[1,0.1]);
  assert.deepEqual(motion.update(0.1,{ground:()=>null}),[false]);
  assert.throws(()=>motion.update(0.1,{ground:()=>NaN}));
  assert.equal(upper.useQuaternion,false);
  actor.gravity=true;
  assert.throws(()=>motion.move(1,0,()=>0));
});

for(const pose of ['t-pose','a-pose']){
  test(pose+' procedural feet, hands and breathing layer over animation',async()=>{
    const bytes=readFileSync('demo/public/models/rig/'+pose+'-hero-rigged.glb');
    const {scene,clips}=await parseGLTF(Uint8Array.from(bytes).buffer);
    const actor=new Actor3D(scene,clips),rig=new CharacterRig(actor);
    const motion=new ProceduralAnimator(actor,{
      hips:'mixamorig:Hips',spine:'mixamorig:Spine',ankle:0.11,
      legs:[['mixamorig:LeftUpLeg','mixamorig:LeftLeg','mixamorig:LeftFoot'],['mixamorig:RightUpLeg','mixamorig:RightLeg','mixamorig:RightFoot']],
      arms:[['mixamorig:LeftArm','mixamorig:LeftForeArm','mixamorig:LeftHand']],
    });
    const ground=(x:number,z:number)=>0.03*x+0.02*z;
    const foot='mixamorig:LeftFoot',hand='mixamorig:LeftHand';
    actor.play('Idle');
    let contacts=0,peak=0;
    for(let i=0;i<120;i++){
      motion.restore();
      const speed=i<60?1:2.5;
      assert.ok(motion.move(0,speed/60,ground));
      actor.step(1/60,0,null);
      const arm=rig.position('mixamorig:LeftArm');
      const target=new Vec3(arm.x+0.17,arm.y,arm.z+0.29);
      const before=rig.position(foot);
      const planted=motion.update(1/60,{speed,ground,hands:[target]});
      const p=rig.position(foot);
      const clearance=p.y-ground(p.x,p.z)-0.11;
      if(planted[0]){assert.ok(Math.abs(clearance)<1e-4);contacts++}
      peak=Math.max(peak,clearance);
      assert.ok(target.distanceTo(rig.position(hand))<1e-4);
      motion.restore();
      assert.ok(new Vec3().copy(before).distanceTo(rig.position(foot))<1e-5);
    }
    assert.ok(contacts>15 && peak>0.12);
  });
}

test('Procedural feet preserve sole orientation and breathing does not accumulate', () => {
  const {actor,upper,mid,hand,rig}=limb();
  mid.position.set(0,-1,0);
  hand.position.set(0,-1,0);
  actor.y=2;
  const feet=new ProceduralAnimator(actor,{legs:[['upper','mid','hand']],ankle:0.1});
  assert.deepEqual(feet.update(0,{ground:()=>0.1}),[true]);
  assert.ok(Math.abs(rig.position('hand').y-0.2)<1e-5);
  assert.ok(new Vec3(0,0,1).applyMat4Dir(hand.worldMatrix).distanceTo(new Vec3(0,0,1))<1e-5);
  feet.restore();
  const torso=new ProceduralAnimator(actor,{spine:'upper'});
  torso.update(0.25,{breaths:60});
  assert.ok(upper.currentQuat()[0]>0.01);
  torso.update(0.75,{breaths:60});
  assert.ok(Math.abs(upper.currentQuat()[0])<1e-6);
  torso.update(0.25,{breaths:0});
  assert.ok(Math.abs(upper.currentQuat()[0])<1e-6);
});

import { CharacterLocomotion, movementSettings } from '../src/animation';

test('Locomotion accelerates and brakes, pivots by the shortest arc and stops at warp destinations', () => {
  const {actor}=limb();
  const mover=new CharacterLocomotion(actor,{acceleration:2, braking:4, turnRate:90});
  const idle={x:0,z:0,ground:()=>0};
  actor.ry=175;
  assert.equal(mover.advance(0.1,{...idle,facing:-175}).state,'pivot');
  assert.ok(Math.abs(actor.ry-184)<1e-6);
  assert.equal(mover.advance(0.5,{...idle,x:3}).speed,1);
  assert.equal(mover.advance(0.1,idle).speed,0.6);
  mover.warpTo(1,2,0.5);
  for(let i=0;i<6;i++)mover.advance(0.1,idle);
  assert.ok(Math.abs(actor.x-1)<1e-6&&Math.abs(actor.z-2)<1e-6);
  mover.warpTo(2,2,0.5);
  assert.equal(mover.advance(0.5,{...idle,ground:x=>x>1.4?null:0}).blocked,true);
  assert.ok(actor.x<=1.4);
  assert.throws(()=>mover.advance(0.1,{...idle,x:NaN}));
});

test('Stairs, steep slopes and jump transitions use sampled ground',()=>{
  const {actor}=limb();
  const mover=new CharacterLocomotion(actor,{stepHeight:0.18,slope:30});
  const walk={x:0,z:1,ground:(_x:number,z:number)=>Math.floor(z/0.25)*0.15};
  assert.equal(mover.advance(0.6,walk).blocked,false);
  assert.ok(Math.abs(actor.y-0.3)<1e-6);
  assert.equal(mover.advance(0.1,{...walk,ground:()=>0.6}).blocked,true);
  actor.moveTo(0,0,0);
  assert.equal(mover.advance(0.3,{...walk,ground:(_x,z)=>z}).blocked,true);
  assert.equal(mover.advance(0.3,{...walk,ground:(_x,z)=>z*0.25}).blocked,false);
  const states=new Set<string>();
  for(let i=0;i<120;i++){
    states.add(mover.advance(1/60,{x:0,z:0,jump:true,ground:()=>0}).state);
  }
  assert.deepEqual([...states],['jump','fall','land','idle']);
  assert.equal(actor.y,0);
});

test('Planted feet hold their world position, follow platform translation and release in air',()=>{
  const {actor,upper,mid,hand,rig}=limb();
  mid.position.set(0,-1,0);hand.position.set(0,-1,0);upper.position.y=1.75;
  const motion=new ProceduralAnimator(actor,{legs:[['upper','mid','hand']],ankle:0.05});
  const mover=new CharacterLocomotion(actor,{acceleration:60});
  const input={x:0,z:1,ground:()=>0};
  assert.equal(motion.update(1/60,mover.advance(1/60,input))[0],true);
  const initial=new Vec3().copy(rig.position('hand'));
  for(let i=0;i<8;i++){
    motion.restore();
    motion.update(1/60,mover.advance(1/60,input));
    assert.ok(initial.distanceTo(rig.position('hand'))<1e-5);
  }
  const delta=new Vec3(0.1,0.2,0.05);
  motion.restore();
  motion.update(1/60,mover.advance(1/60,{...input,platformDelta:delta,ground:()=>0.2}));
  assert.ok(initial.add(delta).distanceTo(rig.position('hand'))<1e-5);
  motion.restore();
  assert.deepEqual(motion.update(1/60,mover.advance(1/60,{...input,ground:()=>0.2,jump:true})),[false]);
  const x=actor.x;
  mover.advance(1/60,{...input,platformDelta:delta,ground:()=>0.2});
  assert.equal(actor.x,x);
});

test('Movement settings round trip and reject malformed projects before starting',async()=>{
  const {actor}=layeredActor();
  const data:AnimationProject={version:1,entry:'idle',states:{idle:{clip:'Idle'}},locomotion:{strideScale:1.2,footLock:false}};
  const ready=await prepareAnimationProject(actor,saveAnimationProject(data));
  assert.deepEqual(ready.locomotion,movementSettings(data.locomotion));
  for(const locomotion of [{slope:90},{footLock:1},{braking:0},{stepHeight:-1},{strideScale:0},{other:true}])
    assert.throws(()=>readAnimationProject(JSON.stringify({...data,locomotion})));
});

test('Motion warping preserves a curved clip path and its non-linear timing',()=>{
  const {actor}=limb();
  const motion=new CharacterLocomotion(actor);
  const input={x:0,z:0,ground:()=>0};
  motion.warpTo(2,0,1,t=>({x:0.2*Math.sin(Math.PI*t),z:t*t}));
  motion.advance(0.5,input);
  assert.ok(Math.abs(actor.x-0.5)<1e-6);
  assert.ok(Math.abs(actor.z+0.4)<1e-6);
  motion.advance(0,input);
  assert.ok(Math.abs(actor.x-0.5)<1e-6);
  motion.advance(0.5,input);
  assert.ok(Math.abs(actor.x-2)<1e-6 && Math.abs(actor.z)<1e-6);
  assert.throws(()=>motion.warpTo(0,1,1,()=>({x:0,z:0})));
});

import { TraversalAnimator, type TraversalRig } from '../src/animation';
const traversalBones: TraversalRig = {
  hips:'mixamorig:Hips',spine:'mixamorig:Spine',
  arms:[['mixamorig:LeftArm','mixamorig:LeftForeArm','mixamorig:LeftHand'],['mixamorig:RightArm','mixamorig:RightForeArm','mixamorig:RightHand']],
  legs:[['mixamorig:LeftUpLeg','mixamorig:LeftLeg','mixamorig:LeftFoot'],['mixamorig:RightUpLeg','mixamorig:RightLeg','mixamorig:RightFoot']],
};
async function swimmer(pose='t-pose', options:Partial<TraversalRig>={}){
  const bytes=readFileSync('demo/public/models/rig/'+pose+'-hero-rigged.glb');
  const {scene,clips}=await parseGLTF(Uint8Array.from(bytes).buffer);
  const actor=new Actor3D(scene,clips),rig=new CharacterRig(actor);
  actor.play('Idle'); actor.step(0.1,0,null);
  const poses=new TraversalAnimator(actor,{...traversalBones,...options});
  const point=(name:string)=>new Vec3().copy(rig.position('mixamorig:'+name));
  return {actor,poses,point};
}
for (const pose of ['t-pose','a-pose']){
  test(pose+' swimming, diving and rolling restore the sampled clip',async()=>{
    const height=pose==='a-pose'?1.46:1.72;
    const {actor,poses,point}=await swimmer(pose,{height});
    const start=point('LeftHand');
    const swim={state:'swim',rollPhase:0} as const;
    poses.update(0.2,swim);
    const stroke=point('LeftHand');
    poses.update(0.25,swim);
    assert.ok(stroke.distanceTo(point('LeftHand'))>0.1);
    const before=point('Head');
    assert.ok(before.y>height*0.72, String(before.y));
    poses.update(0,{state:'dive',rollPhase:0});
    assert.ok(before.distanceTo(point('Head'))<1e-5);
    poses.update(0.2,{state:'dive',rollPhase:0});
    assert.ok(before.y>point('Head').y+0.1);
    poses.update(0.2,{state:'roll',rollPhase:0.5});
    assert.ok(point('Head').y<point('Hips').y);
    poses.reset();
    assert.ok(start.distanceTo(point('LeftHand'))<1e-5);
    assert.equal(actor.y,0);
  });
}
test('Traversal hand placement, planted rungs and landing recovery',async()=>{
  const {actor,poses,point}=await swimmer('t-pose',{blend:0});
  const anchor={x:0,y:1.24,z:0.35};
  poses.update(0.1,{state:'climb',grip:anchor,rollPhase:0});
  assert.ok(point('LeftHand').distanceTo({...anchor,x:0.14*1.72})<0.01);
  const ladder={first:{x:0,y:0.2,z:0.3},spacing:0.3,count:10};
  const climb={state:'ladder',rollPhase:0} as const;
  poses.update(0.1,climb,ladder);
  const hand=point('RightHand'),foot=point('LeftFoot');
  assert.ok(hand.distanceTo({x:-0.14*1.72,y:1.7,z:0.3})<0.001);
  assert.ok(foot.distanceTo({x:0.08*1.72,y:0.5,z:0.3})<0.001);
  actor.y+=0.05;
  poses.update(0.1,climb,ladder);
  assert.ok(hand.distanceTo(point('RightHand'))<0.001 && foot.distanceTo(point('LeftFoot'))<0.001);
  actor.y=0;
  poses.reset();
  const hips=point('Hips');
  poses.land(6);
  for(let i=0;i<5;i++)poses.update(1/60,{state:'land',rollPhase:0});
  assert.ok(point('Hips').y<hips.y-0.04);
  for(let i=0;i<60;i++)poses.update(1/60,{state:'idle',rollPhase:0});
  assert.ok(point('Hips').distanceTo(hips)<0.001);
  assert.equal(actor.x,0);
});

test('Traversal validates settings, supports partial weight and leans into turns without moving the actor',async()=>{
  const {actor,poses,point}=await swimmer('t-pose',{weight:0.5,blend:0});
  assert.throws(()=>new TraversalAnimator(actor,{...traversalBones,weight:2}));
  assert.throws(()=>new TraversalAnimator(actor,{...traversalBones,hips:'missing'}));
  assert.throws(()=>poses.update(0.1,{state:'ladder',rollPhase:0},{first:actor,spacing:0,count:1}));
  assert.throws(()=>poses.land(NaN));
  const start=point('Hips');
  poses.update(0.1,{state:'crouch',rollPhase:0});
  assert.ok(Math.abs(start.y-point('Hips').y-1.72*0.245*0.5)<0.001);
  poses.restore();
  const run={state:'sprint',rollPhase:0} as const;
  poses.update(0.1,run);
  poses.restore();
  actor.ry=45;
  const before=point('Head');
  poses.update(0.1,run);
  assert.ok(point('Head').distanceTo(before)>0.04);
  poses.reset();
  assert.ok(point('Head').distanceTo(before)<1e-5);
  assert.equal(actor.ry,45);
});

import { CharacterInteractions } from '../src/animation';
const propAt = (x: number, z: number, y = 0) => ({ x, y, z, ry: 0 });

test('nearby interactions filter by facing, distance and height, then prefer the nearest', () => {
  const hero = propAt(0, 0);
  const seats = [propAt(0, -0.1), propAt(0, 0.2, 3), propAt(0, 1), propAt(0, 0.7)];
  const actions = new CharacterInteractions(hero, seats.map(object => ({ kind: 'seat', object })));
  assert.equal(actions.nearby?.object, seats[3]);
  hero.ry = 180;
  assert.equal(actions.nearby?.object, seats[0]);
  hero.x = 10;
  assert.equal(actions.use(), false);
  assert.throws(() => actions.update(-1));
  assert.throws(() => new CharacterInteractions(hero, [{ kind: 'seat', object: hero }]));
  assert.throws(() => new CharacterInteractions(hero, [{ kind: 'door', object: seats[0], width: 0 }]));
});

test('carry follows turns, fades out on release and can target either hand', () => {
  for (const hands of ['left', 'right', 'both'] as const) {
    const hero = propAt(0, 0), box = propAt(0, 0.6, 0.2);
    const actions = new CharacterInteractions(hero, [{ kind: 'carry', object: box, hands, width: 0.4 }]);
    assert.ok(actions.use());
    assert.equal(actions.update(0.12)?.weight, 0.5);
    hero.ry = 90; hero.x = 2;
    const pose = actions.update(0.12)!;
    assert.equal(!!pose.left, hands !== 'right');
    assert.equal(!!pose.right, hands !== 'left');
    assert.ok(Math.abs(box.x - 2.42) < 1e-6);
    actions.use();
    assert.equal(box.y, 0.2);
    assert.equal(actions.update(0.12)?.weight, 0.5);
    assert.equal(actions.update(0.12), undefined);
  }
});

test('push and pull use measured displacement and cancel restores the original position', () => {
  const hero = propAt(0, 0), box = propAt(0, 0.8, 0.7);
  const actions = new CharacterInteractions(hero, [{ kind: 'push', object: box, width: 1, depth: 0.6 }]);
  actions.use();
  hero.z = 1;
  assert.equal(actions.update(0.3)?.left?.z, 1.5);
  hero.z = -0.5;
  actions.update(0.3);
  assert.ok(Math.abs(box.z - 0.3) < 1e-6);
  actions.reset();
  assert.equal(box.z, 0.8);
  assert.equal(actions.current, undefined);
});

test('doors preserve their hinge, ignore repeat use and close back to the initial transform', () => {
  const door = propAt(0, 0.6, 1);
  const actions = new CharacterInteractions(propAt(0, 0), [{ kind: 'door', object: door, width: 1, angle: -90 }]);
  actions.use();
  assert.equal(actions.use(), false);
  actions.update(0.24);
  assert.ok(Math.abs(door.x - 0.5 * Math.cos(door.ry * Math.PI / 180) + 0.5) < 1e-6);
  actions.update(0.5);
  assert.equal(actions.prompt, 'Close door');
  actions.use();
  actions.update(1);
  assert.ok(Math.abs(door.x) < 1e-6 && Math.abs(door.z - 0.6) < 1e-6 && door.ry === 0);
});

test('seating lowers the pelvis and hand placement restores the underlying clip', async () => {
  const { actor, poses, point } = await swimmer();
  const idle = { state: 'idle', rollPhase: 0 } as const;
  const hips = point('Hips'), hand = point('RightHand');
  poses.update(0.3, idle, undefined, { kind: 'seat', weight: 1 });
  assert.ok(hips.y - point('Hips').y > 0.4);
  poses.restore();
  assert.ok(hips.distanceTo(point('Hips')) < 1e-5);
  const actions = new CharacterInteractions(actor, [{ kind: 'carry', object: propAt(0, 0.6), width: 0.4 }]);
  assert.ok(actions.use());
  const pose = actions.update(0.3)!;
  poses.update(0.3, idle, undefined, pose);
  assert.ok(point('RightHand').distanceTo(new Vec3().copy(pose.right!)) < 0.08);
  poses.restore();
  assert.ok(hand.distanceTo(point('RightHand')) < 1e-5);
});

test('standing or cancelling restores the approach position and facing', () => {
  const hero = propAt(0, 1), seat = propAt(0, 0.4, 0.22);
  hero.ry = 180;
  const actions = new CharacterInteractions(hero, [{ kind: 'seat', object: seat }]);
  for (const cancel of [false, true]) {
    assert.ok(actions.use());
    assert.equal(hero.z, 0.4);
    assert.equal(hero.ry, 0);
    if (cancel) actions.reset();
    else actions.use();
    assert.deepEqual(hero, { x: 0, y: 0, z: 1, ry: 180 });
  }
});

for (const pose of ['a-pose', 't-pose']) {
  test(pose + ' ragdoll follows world-space hips and restores the clip', async () => {
    const { actor, poses, point } = await swimmer(pose);
    actor.moveTo(-3, 0.2, 5);
    actor.ry = 145;
    const before = point('Head');
    const skeleton = poses.snapshot();
    const hips = new Vec3().copy(skeleton.hips).add(new Vec3(0.4, -0.45, 0.2));
    assert.equal(skeleton.limbs.length, 4);
    const rotation = new Float32Array([Math.sin(0.6), 0, 0, Math.cos(0.6)]);
    poses.update(0.1, {
      state: 'fall', rollPhase: 0,
      ragdoll: {
        state: 'fallen', pose: { ...skeleton, hips, rotation, weight: 1 },
        recover: () => false, cancel() {},
      },
    });
    assert.ok(point('Hips').distanceTo(hips) < 1e-4);
    assert.ok(point('Head').y < before.y - 0.5);
    poses.restore();
    assert.ok(point('Head').distanceTo(before) < 1e-4);
  });
}

import { CharacterControls } from '../src/animation';

const neutralInput = {
  axisX: () => 0, axisY: () => 0, isDown: () => false, wasPressed: () => false,
};
function controller(axes: number[], active: number[] = []): Gamepad {
  return {
    connected: true, mapping: 'standard', axes,
    buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: active.includes(i), touched: false, value: 0 })),
  } as Gamepad;
}

test('character stick filters drift and normalises diagonal movement across devices', () => {
  const input = new CharacterControls();
  const rest = input.sample(neutralInput, controller([0.1, -0.1, 0.1]));
  assert.deepEqual([rest.x, rest.y, rest.turn], [0, 0, 0]);
  const half = input.sample(neutralInput, controller([0, -0.575, 1]));
  assert.ok(Math.abs(half.y + 0.5) < 1e-6);
  assert.equal(half.turn, -1);
  const mixed = input.sample({ ...neutralInput, axisX: () => 1 }, controller([0, -1]));
  assert.ok(Math.abs(Math.hypot(mixed.x, mixed.y) - 1) < 1e-6);
  assert.equal(mixed.x, -mixed.y);
});

test('gamepad actions trigger once, release on disconnect and preserve keyboard input', () => {
  const input = new CharacterControls();
  const pad = controller([], [0, 2, 7, 12]);
  const start = input.sample(neutralInput, pad);
  assert.ok(start.wasPressed('KeyH') && start.isDown('Space') && start.isDown('ShiftLeft'));
  assert.equal(start.y, -1);
  const held = input.sample(neutralInput, pad);
  assert.ok(!held.wasPressed('KeyH') && held.isDown('KeyH'));
  const removed = input.sample({ ...neutralInput, isDown: (code: string) => code === 'Space' }, null);
  assert.ok(!removed.isDown('KeyH') && removed.isDown('Space'));
  assert.equal(removed.y, 0);
  assert.ok(input.sample(neutralInput, pad).wasPressed('KeyH'));
  input.dispose();
});

test('solid doors check both directions of the sweep before starting a swing', () => {
  for (const sign of [-1, 1]) {
    const hero = propAt(0, -sign * 0.45);
    hero.ry = sign === 1 ? 0 : 180;
    const panel = propAt(0, 0, 1);
    const actions = new CharacterInteractions(hero, [
      { kind: 'door', object: panel, width: 1, angle: sign * 90, clearance: 0.34 },
    ]);
    assert.equal(actions.prompt, 'Step clear');
    assert.equal(actions.use(), false);
    assert.equal(actions.current, undefined);
    assert.equal(panel.ry, 0);
    hero.z *= -1;
    hero.ry += 180;
    assert.ok(actions.use());
    actions.update(0.8);
    hero.z *= -1;
    hero.ry = -90;
    assert.equal(actions.prompt, 'Step clear');
    assert.equal(actions.use(), false);
    assert.equal(panel.ry, sign * 90);
    hero.z *= -1;
    hero.ry = sign === 1 ? -150 : -30;
    assert.ok(actions.use());
    actions.update(0.8);
    assert.equal(panel.ry, 0);
  }
});

test('door clearance protects the tip and edges without blocking distant actors', () => {
  const hero = propAt(0.66, -0.1);
  hero.ry = -90;
  const panel = propAt(0, 0, 1);
  const target = { kind: 'door' as const, object: panel, width: 1, clearance: 0.25 };
  const actions = new CharacterInteractions(hero, [target]);
  assert.equal(actions.use(), false);
  hero.z = 0.1;
  assert.equal(actions.use(), false);
  hero.x = 0.85;
  assert.equal(actions.use(), true);
  actions.reset();
  for (const clearance of [-1, NaN, Infinity])
    assert.throws(() => new CharacterInteractions(hero, [{ ...target, clearance }]), RangeError);
});

test('ordinary locomotion skips foot probes until a crouch or landing needs them', async () => {
  const { poses } = await swimmer();
  const position = poses.rig.position.bind(poses.rig);
  const probes: string[] = [];
  poses.rig.position = name => {
    probes.push(name);
    return position(name);
  };
  for (const state of ['idle', 'walk', 'sprint'] as const)
    poses.update(1 / 60, { state, rollPhase: 0 });
  assert.equal(probes.length, 0);
  poses.update(1 / 60, { state: 'crouch', rollPhase: 0 });
  assert.deepEqual(probes, ['mixamorig:LeftFoot', 'mixamorig:RightFoot']);
  poses.land(5);
  poses.update(1 / 60, { state: 'land', rollPhase: 0 });
  assert.equal(probes.length, 4);
});

test('sampling idle input does not mutate earlier gamepad presses', () => {
  const controls = new CharacterControls();
  const idle = controls.sample(neutralInput, null);
  const down = controls.sample(neutralInput, controller([], [2]));
  controls.resetTouch();
  const held = controls.sample(neutralInput, controller([], [2]));
  const released = controls.sample(neutralInput, null);
  controls.dispose();
  assert.ok(!idle.wasPressed('KeyH') && !idle.isDown('KeyH'));
  assert.ok(down.wasPressed('KeyH') && down.isDown('KeyH'));
  assert.ok(!held.wasPressed('KeyH') && held.isDown('KeyH'));
  assert.ok(!released.wasPressed('KeyH') && !released.isDown('KeyH'));
});

import * as modelling from '../src/geometry';
const plate5: modelling.Profile = {
  outer: [
    [0, 0],
    [0, 6],
    [8, 6],
    [8, 0],
    [0, 0],
  ],
  holes: [
    [
      [1, 1],
      [3, 1],
      [3, 3],
      [1, 3],
    ],
    [
      [5, 2],
      [5, 4],
      [7, 4],
      [7, 2],
    ],
  ],
};
function measure5(g: modelling.Geometry) {
  const idx = g.index!;
  const at = (i: number) => new Vec3(...g.position.subarray(3 * i, 3 * i + 3));
  let volume = 0,
    area = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = at(idx[i]),
      b = at(idx[i + 1]),
      c = at(idx[i + 2]);
    const normal = b.sub(a).cross(c.sub(a));
    assert.ok(normal.length() > 1e-10, 'non-degenerate face');
    area += normal.length() / 2;
    volume += a.dot(normal) / 6;
  }
  return { volume, area };
}

test('Phase 5 holes preserve cap area, interior walls and signed volume', () => {
  const source = JSON.stringify(plate5);
  assert.equal(measure5(modelling.polygon(plate5)).area, 40);
  const solid = modelling.extrude(plate5, 2);
  assert.ok(Math.abs(measure5(solid).volume - 80) < 1e-6);
  assert.equal(measure5(solid).area, 168);
  const curved = modelling.sweep(
    plate5,
    bezier([
      { x: 0, y: 0 },
      { x: 0, y: 0, z: 2 },
    ]),
    8,
  );
  assert.ok(Math.abs(measure5(curved).volume - 80) < 1e-5);
  const bevel = modelling.extrude(plate5, 2, 0.2);
  const volume = measure5(bevel).volume;
  assert.ok(volume < 80 && volume > 70);
  assert.ok(bevel.normal!.every(Number.isFinite));
  assert.equal(JSON.stringify(plate5), source);
});

test('Phase 5 validates contours and rejects collapsed bevels', () => {
  const outer = plate5.outer;
  for (const hole of [
    [
      [0, 1],
      [2, 1],
      [2, 2],
    ],
    [
      [9, 9],
      [10, 9],
      [10, 10],
    ],
    [
      [1, 1],
      [1, 1],
      [1, 2],
    ],
    [
      [1, 1],
      [4, 4],
      [4, 1],
      [1, 4],
    ],
    [
      [2, 2],
      [NaN, 1],
      [3, 3],
    ],
  ] as modelling.Outline[])
    assert.throws(() => modelling.polygon({ outer, holes: [hole] }), RangeError);
  assert.throws(() => modelling.extrude(plate5, 3, 0.6), RangeError);
  assert.throws(() => modelling.extrude(plate5, 1, 0.5), RangeError);
  assert.throws(() =>
    modelling.polygon({
      outer,
      holes: [
        plate5.holes![0],
        [
          [1.2, 1.2],
          [1.5, 1.2],
          [1.5, 1.5],
        ],
      ],
    }),
  );
  const concave: modelling.Profile = {
    outer: [
      [0, 0],
      [3, 0],
      [3, 1],
      [1, 1],
      [1, 3],
      [0, 3],
    ],
  };
  assert.equal(measure5(modelling.polygon(concave)).area, 5);
  assert.ok(measure5(modelling.extrude(concave, 1, 0.1)).volume > 4);
});

test('Phase 5 path sampling, rational surface and shared transport frames', () => {
  const axis = { degree: 1, knots: [0, 0, 1, 1] };
  const patch = modelling.nurbsSurface(axis, axis, [
    [
      { x: 0, y: 0 },
      { x: 0, y: 2 },
    ],
    [
      { x: 2, y: 0 },
      { x: 2, y: 2, w: 3 },
    ],
  ]);
  assert.ok(patch(0.5, 0.5).distanceTo(new Vec3(4 / 3, 4 / 3, 0)) < 1e-8);
  const curve = modelling.bezier([
    { x: 0, y: 0 },
    { x: 0.1, y: 0 },
    { x: 4, y: 0 },
  ]);
  assert.ok(Math.abs(curve.getPointAt(0.5).x - 2) < 0.001);
  const circle = (t: number) => ({
    x: Math.cos(2 * Math.PI * t),
    y: Math.sin(2 * Math.PI * t),
    z: 0.2 * Math.sin(4 * Math.PI * t),
  });
  const tube = geometry.tube(circle, 64, 0.1, 8, true);
  for (const data of [tube.normal!, tube.position])
    for (let i = 0; i < 27; i++) assert.ok(Math.abs(data[i] - data[64 * 27 + i]) < 1e-5);
  assert.throws(() =>
    modelling.thickLine([
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 0 },
      { x: 1, y: 0, z: 0 },
    ]),
  );
  assert.throws(() => modelling.sweep(plate5, { getPointAt: circle }, 4097));
  assert.throws(() => modelling.sweep(plate5, curve, 64, true));
});

test('Phase 5 instance bounds include ancestor transforms and live instance edits', () => {
  const mesh = new InstancedMesh(shapes.box(), new StandardMaterial(), 2);
  const actor = new Actor3D(mesh),
    parent = new Node3D();
  parent.add(mesh);
  parent.position.x = 10;
  mesh.position.y = 3;
  assert.throws(() => mesh.add(parent));
  const before = actor.radius;
  modelling.setInstance(actor, 1, { x: 4, y: 0, z: 0, scale: { x: 2, y: 4, z: 1 }, rz: 90 });
  const b = modelling.bounds(actor)!;
  assert.ok(Math.abs(b.max.x - 16) < 1e-5 && Math.abs(b.max.y - 4) < 1e-5 && b.min.x === 9.5);
  assert.ok(actor.radius > before);
  const saved = mesh.instanceMatrix.slice();
  assert.throws(() => modelling.setInstance(actor, 2, { x: 0, y: 0, z: 0 }));
  assert.throws(() => modelling.setInstance(actor, 0, { x: NaN, y: 0, z: 0 }));
  assert.deepEqual(mesh.instanceMatrix, saved);
  mesh.count = 0;
  assert.equal(modelling.bounds(actor), null);
});

import { CharacterMotion, rigProfile, transferMotion } from '../src/animation';

test('automatic profiles, slope contacts and motion crossfade on exported humanoids', async () => {
  const actors: Actor3D[] = [];
  for (const stance of ['t-pose','a-pose']) {
    const bytes = readFileSync('demo/public/models/rig/'+stance+'-hero-rigged.glb');
    const {scene,clips} = await parseGLTF(Uint8Array.from(bytes).buffer);
    const actor = new Actor3D(scene, clips);
    const profile = rigProfile(actor);
    assert.equal(profile.legs!.length, 2);
    assert.equal(profile.arms!.length, 2);
    assert.ok(profile.ankle! > 0);
    const motion = new CharacterMotion(actor, profile);
    const rig = new CharacterRig(actor);
    let planted = 0;
    actor.play('Idle');
    for (let i=0; i<100; i++) {
      motion.restore();
      if (i === 25) actor.play('Walk', {fade:.25});
      actor.step(1/60,0,null);
      const root = rig.position(profile.arms![0][0]);
      const target = {x:root.x,y:root.y-.3,z:root.z+.16};
      const contacts = motion.update(1/60,{speed:i<25?0:1,ground:x=>.03*x,footLock:true,hands:[target],breaths:15});
      planted += contacts!.filter(Boolean).length;
      assert.ok(new Vec3().copy(rig.position(profile.arms![0][2])).distanceTo(target)<.001);
    }
    assert.ok(planted>0);
    motion.reset();
    actors.push(actor);
  }
  const dest = new CharacterRig(actors[1]);
  assert.equal(transferMotion(new CharacterRig(actors[0]),dest,'Idle','Transferred'), 'Transferred');
});

test('facial controls, grip, timed blinks and breathing layer without cumulative drift', () => {
  const {actor, upper, mid, hand} = limb();
  const motion = new CharacterMotion(actor,{lids:['upper'],jaw:'mid',fingers:['hand']});
  motion.update(.09,{grip:1,jawOpen:1,halfLife:.09});
  assert.ok(upper.currentQuat()[0]>.4 && mid.currentQuat()[0]>.12 && hand.currentQuat()[0]<-.2);
  motion.restore();
  assert.equal(upper.currentQuat()[0],0);
  for (let i=0; i<100; i++) motion.update(.01,{blink:1,grip:1,jawOpen:1,halfLife:0});
  assert.ok(Math.abs(upper.currentQuat()[0]-Math.sin(.425))<1e-5);
  motion.reset();
  assert.equal(hand.currentQuat()[0],0);
  assert.throws(()=>motion.update(.01,{blink:1.5}));
  assert.throws(()=>motion.update(.01,{halfLife:-1}));
  assert.throws(()=>motion.update(.01,{},-1));
});

test('rate-limited animation holds its last pose and resumes without losing elapsed time', () => {
  const a=limb(), b=limb();
  const fast=new CharacterMotion(a.actor,{spine:'upper'}), slow=new CharacterMotion(b.actor,{spine:'upper'});
  let updates=0;
  for(let i=0;i<60;i++) {
    fast.update(1/60);
    if(slow.update(1/60,{},15)) updates++;
  }
  assert.equal(updates,15);
  assert.ok(Math.abs(a.upper.currentQuat()[0]-b.upper.currentQuat()[0])<1e-5);
});

test('automatic retargeting resolves namespaces, rejects ambiguous roles and scales hip keys', () => {
  const a=limb(), b=limb();
  for (const [model, prefix, size] of [[a,'mixamorig:',1],[b,'',2]] as const) {
    model.upper.name=prefix+'LeftUpLeg'; model.mid.name=prefix+'LeftLeg'; model.hand.name=prefix+'LeftFoot';
    model.mid.position.x=model.hand.position.x=size;
    const hips=new Node3D(); hips.name=prefix+'Hips';
    model.parent.add(hips);
    model.mesh.skeleton = new Skeleton([model.upper,model.mid,model.hand,hips],Array.from({length:4},()=>mat4.create()));
    if(model===a) model.actor.clips.push(new Clip('Step',[{node:hips,path:'translation',interpolation:'LINEAR',
      times:new Float32Array([0,1]),values:new Float32Array([0,0,0,1,0,0])}]));
  }
  transferMotion(new CharacterRig(a.actor),new CharacterRig(b.actor),'Step','Stride',true);
  assert.equal(b.actor.clips[0].tracks[0].values[3],2);
  b.hand.name='left_leg';
  assert.throws(()=>rigProfile(b.actor),/Ambiguous/);
});

test('quadruped auto profile pairs diagonal paws and idles on uneven terrain', () => {
  const root = new Node3D(), joints: Node3D[]=[];
  function add(parent:Node3D, name:string, x:number,y:number,z:number) {
    const n=new Node3D();
    n.name='mixamorig:'+name;
    n.position.set(x,y,z);
    parent.add(n); joints.push(n);
    return n;
  }
  const hips=add(root,'Hips',0,.7,-.5), spine=add(hips,'Spine',0,0,.5);
  for (const side of ['Left','Right']) for (const pair of ['Front','Hind']) {
    const front=pair==='Front', id=side+pair;
    const a=add(front?spine:hips,id+'Upper',side === 'Left' ? .2 : -.2,0,front ? .5 : 0);
    const b=add(a,id+'Lower',0,-.3,front?-.08:.08);
    add(b,id+'Paw',0,-.3,front ? .08 : -.08);
  }
  const mesh=new SkinnedMesh(shapes.box(),new StandardMaterial());
  mesh.skeleton=new Skeleton(joints,joints.map(()=>mat4.create()));
  root.add(mesh);
  const actor=new Actor3D(root), profile=rigProfile(actor);
  assert.deepEqual(profile.legs!.map(c=>c[2].split(':')[1]),
    ['LeftFrontPaw','RightFrontPaw','RightHindPaw','LeftHindPaw']);
  const motion=new CharacterMotion(actor,profile);
  assert.deepEqual(motion.update(.016,{ground:x=>x*.02,footLock:true}),[true,true,true,true]);
  const rig=new CharacterRig(actor);
  for (const chain of profile.legs!) {
    const pos=rig.position(chain[2]);
    assert.ok(Math.abs(pos.y-(.1+pos.x*.02))<1e-4);
  }
  assert.deepEqual(motion.update(.016,{airborne:true}),[false,false,false,false]);
});
