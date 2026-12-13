import { cpSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const source=process.argv[2]??'.upstream/atlas';
if(!existsSync(join(source,'shaders/50-radioactive-decay.glsl')))throw Error('Pass the extracted Kinetic Atlas directory');
for(const name of ['assets','licenses','guide','downloads','shaders','index.html']){
  cpSync(join(source,name),join('atlas',name),{recursive:true});
}
function change(file,edits){
  const path=join('atlas',file);
  let s=readFileSync(path,'utf8');
  for(const [pattern,value] of edits){
    const changed=s.replace(pattern,value);
    if(changed===s)throw Error('Unexpected Atlas revision in '+path);
    s=changed;
  }
  writeFileSync(path,s);
}
change('index.html',[[/<script defer src="\.\/assets\/curriculum.js"><\/script>/,''],['defer src="./assets/atlas.js"','type="module" src="./assets/atlas.js"']]);
change('assets/curriculum.js',[[/^const atlas/,'export const atlas']]);
change('assets/instruments.js',[['function instrumentReadout(id,value)','function instrumentReadout(id,value,setText)']]);
change('assets/atlas.js',[
 [/^'use strict';/,"import { atlas } from './curriculum.js';\nimport { KineticPlayer } from '../../dist/kinetic.js';"],
 [/^const vertexSource = .*$/m,'const player = gl && new KineticPlayer(gl);'],
 ['vertex=null,',''],
 ['const programs=new Map();','const sources=new Map();'],
 [/function compile\(type,source\)[\s\S]*?function draw\(/,'function draw('],
 [/gl.viewport\([\s\S]*?gl.drawArrays\(gl.TRIANGLES,0,3\);/,'player.draw(currentProgram,state.time,state.param,state.yaw);'],
 ['instrumentReadout(state.id,state.param);','instrumentReadout(state.id,state.param,setText);'],
 ['vertex=null;programs.clear();',''],
 ['programs.has(id)','sources.has(id)'],
 ['compileProgram(id,source);','sources.set(id,source);'],
 ['currentProgram=programs.get(id);message.hidden=true;draw();','currentProgram=sources.get(id);draw();message.hidden=true;'],
 ["message.textContent='The live","currentProgram=null;message.hidden=false;message.textContent='The live"],
]);
