// Load the downloadable pack from a directory unrelated to the installed engine.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { unzipSync } from 'fflate';
import { Scene3D, useRoarExtras } from '../../dist/3d.js';

const tmp = mkdtempSync(join(tmpdir(), 'roar-pack-'));
try {
  const manifest = readFileSync('package.json','utf8');
  const map = JSON.parse(execFileSync(process.execPath,['graphics/enable.mjs'],{encoding:'utf8'}));
  assert.ok(map.imports['roar-engine/webgpu'].endsWith('Three.WebGPU.js'));
  assert.equal(readFileSync('package.json','utf8'),manifest);
  for(const [path,data] of Object.entries(unzipSync(readFileSync('demo-dist/roar-extras.zip')))) {
    const dest=join(tmp,path);
    mkdirSync(dirname(dest),{recursive:true});
    writeFileSync(dest,data);
  }
  const directory=pathToFileURL(tmp+'/');
  assert.throws(()=>useRoarExtras(new URL('javascript:void(0)')));
  useRoarExtras(directory);
  const scene = new Scene3D();
  const native = await scene.tool('postprocessing/FilmPass');
  const compatibility = await scene.tool('compatibility/postprocessing/FilmPass');
  assert.equal(typeof compatibility.FilmPass,'function');
  assert.notEqual(native.FilmPass,compatibility.FilmPass);
  const pot=await scene.advancedSolid('compatibility/teapot',0,0,0,[1]);
  assert.ok(pot.obj.geometry.index.length>0);
  await assert.rejects(scene.experiment(51), /1 to 50/);
  useRoarExtras(new URL('missing/',directory));
  await assert.rejects(scene.tool('graphics'),/optional graphics/);
  assert.equal((await scene.tool('postprocessing/FilmPass')).FilmPass,native.FilmPass);
  console.log('Standalone optional graphics and lesson pack passed.');
} finally {
  useRoarExtras(null);
  rmSync(tmp,{recursive:true,force:true});
}
