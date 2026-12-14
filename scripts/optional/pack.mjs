// Build a separately downloadable static pack. Run after preparing both optional sources.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, cpSync } from 'node:fs';
import { join, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { zipSync, strToU8 } from 'fflate';
import assert from 'node:assert/strict';

for (const path of ['atlas/index.html','atlas/assets/curriculum.js','graphics/core/Three.js',
  'graphics/addons/Addons.js','graphics/tools.js','graphics/LICENSE','dist/kinetic.js','dist/3d.js']) {
  assert.ok(existsSync(path), 'Missing prepared asset: ' + path);
}
const files = {};
for (const dir of ['graphics','atlas','dist']) {
  for (const entry of readdirSync(dir,{recursive:true,withFileTypes:true})) {
    if (!entry.isFile() || (dir === 'dist' && !entry.name.endsWith('.js'))) continue;
    const path = join(entry.parentPath,entry.name).split(sep).join('/');
    if (path.split('/').some(part => part.startsWith('.') || part === 'node_modules')) continue;
    files[path] = readFileSync(path);
  }
}
for (const path of ['LICENSE','THIRD_PARTY_NOTICES.md','STUDIO.md']) files[path] = readFileSync(path);
const { version } = JSON.parse(readFileSync('package.json','utf8'));
files['package.json'] = strToU8(JSON.stringify({private:true,type:'module',version}));
const archive=zipSync(files,{level:6,mtime:new Date(2000,0,1)});
const name='roar-extras.zip';
mkdirSync('demo-dist',{recursive:true});
writeFileSync(join('demo-dist',name),archive);
writeFileSync(join('demo-dist',name+'.sha256'),createHash('sha256').update(archive).digest('hex')+'  '+name+'\n');
// The lesson page imports the matching standalone shader player.
cpSync('atlas','demo-dist/atlas',{recursive:true});
mkdirSync('demo-dist/dist',{recursive:true});
await build({entryPoints:['dist/kinetic.js'],bundle:true,format:'esm',outfile:'demo-dist/dist/kinetic.js'});
console.log('Prepared Atlas and',Object.keys(files).length,'files in',name);
