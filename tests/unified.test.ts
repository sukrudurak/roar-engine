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
