import {test} from 'node:test';
import assert from 'node:assert/strict';

import {mkdtempSync,cpSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const kinds=['sphere','box','teapot','torusKnot','roundedBox','dodecahedron','capsule','plane','ring','circle','tetrahedron','octahedron','icosahedron','cylinder','cone','torus'];
test('Native runtime operates with only dist present',async()=>{
 const tmp=mkdtempSync(join(tmpdir(),'roar-native-'));
 try{
  cpSync('dist',join(tmp,'dist'),{recursive:true});
  writeFileSync(join(tmp,'package.json'),'{"type":"module"}');
  const {Scene3D}=await import(pathToFileURL(join(tmp,'dist/3d.js')));
  const s=new Scene3D();
  for(const kind of kinds)assert.ok(s.solid(kind,0,0,0).radius>0);
  await assert.rejects(s.tool('graphics'),/optional graphics/);
  await assert.rejects(s.experiment(1),/optional atlas/);
  assert.ok(s.knot(0,0,0).radius>0);
 }finally{rmSync(tmp,{recursive:true,force:true});}
});
