import { build } from 'esbuild';
import { cpSync,readFileSync,writeFileSync,readdirSync,mkdirSync,existsSync } from 'node:fs';
import { join,relative,dirname,sep } from 'node:path';
const source=process.argv[2]??'.upstream/graphics';
const dest='graphics';
if(!existsSync(join(source,'src/Three.js')))throw Error('Pass the extracted Three.js directory');
for(const [from,to] of [['src','core'],['examples/jsm','addons'],['LICENSE','LICENSE']]){
  cpSync(join(source,from),join(dest,to),{recursive:true});
}
const support=join(dest,'support');
mkdirSync(support,{recursive:true});
const libs='scripts/optional/node_modules';
for(const name of ['mp4box','opentype.js','tiny-inflate','string.prototype.codepointat','three-mesh-bvh']){
  const license=readdirSync(join(libs,name)).find(s=>s.startsWith('LICENSE'));
  cpSync(join(libs,name,license),join(support,name+'-LICENSE.txt'));
}
for(const name of ['mp4box','opentype.js','three-mesh-bvh/webgpu']){
  const outfile=join(support,name.split('/')[0]+'.js');
  const extra=name==='opentype.js'?'export {default} from "opentype.js";':'';
  await build({stdin:{contents:'export * from "'+name+'";'+extra,resolveDir:join(process.cwd(),'scripts/optional')},
    format:'esm',platform:'browser',bundle:true,minify:true,external:['three'],outfile});
}
const special={
  'three':'core/Three.js','three/tsl':'core/Three.TSL.js','three/webgpu':'core/Three.WebGPU.js',
  '../../../build/three.module.js':'core/Three.js',
  'three-mesh-bvh/webgpu':'support/three-mesh-bvh.js',
  'https://cdn.jsdelivr.net/npm/opentype.js@1.3.4/+esm':'support/opentype.js.js',
  'https://cdn.jsdelivr.net/npm/mp4box@2.3.0/+esm':'support/mp4box.js'
};
for(const folder of ['addons','support']){
  const base=join(dest,folder);
  for(const file of readdirSync(base,{recursive:true}).filter(f=>f.endsWith('.js'))){
    const path=join(base,file),content=readFileSync(path,'utf8');
    const output=content.replace(/((?:from\s*|import\s*\(?\s*)['"])([^'"]+)(['"])/g,(match,start,id,end)=>{
      const target=id.startsWith('three/addons/')?id.slice(6):special[id];
      if(typeof target!=='string')return match;
      const rel=relative(dirname(path),join(dest,target)).split(sep).join('/');
      return start+(rel.startsWith('.')?'':'./')+rel+end;
    });
    if(output!==content)writeFileSync(path,output);
  }
}
mkdirSync('fixtures',{recursive:true});
for(const f of ['md2/ogro/ogro.md2','vrml/creaseAngle.wrl','usdz/saeukkang.usdz','collada/test/polygons.dae','kmz/Box.kmz','3mf/vertexcolors.3mf','amf/rook.amf']){
  const file=join(source,'examples/models',f);
  cpSync(file,join('fixtures',f.split('/').pop()));
}
await import('../index-tools.mjs');
