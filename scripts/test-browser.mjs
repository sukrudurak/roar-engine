// Serve the project only on loopback while each check runs. Stop on the first failed child.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
const mode=process.argv[2]??'core';
const checks={
  pages:[['verify-atlas']],
  glass:[['verify-materials','--bench']],
  core:[['verify-studio','--native'],['verify-materials']],
  lab:[['verify-atlas'],['verify-studio','--native']],
  full:[['verify-atlas'],['verify-studio'],['verify-tools'],['check-assets'],['verify-materials']]
};
if(!Object.hasOwn(checks,mode))throw Error('Choose core, glass, lab, pages or full');
const root=mode==='pages'?resolve('demo-dist'):process.cwd();
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.wasm':'application/wasm','.ttf':'font/ttf'};
const server=createServer(async(req,res)=>{
  try{
    const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    const file=resolve(root,'.'+path+(path.endsWith('/')?'index.html':''));
    if(!file.startsWith(root+sep)||!/^\/(?:studio\.html$|(?:atlas|graphics|dist|fixtures)\/)/.test(path))throw Error();
    if(mode!=='full'&&path.startsWith('/graphics/'))throw Error();
    const bytes=await readFile(file);
    res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream'});
    res.end(bytes);
  }catch{res.writeHead(404);res.end();}
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
try{
  const env={...process.env,BASE:'http://127.0.0.1:'+server.address().port,CORE_ONLY:mode==='core'?'1':''};
  for(const [script,...args] of checks[mode]){
    const child=spawn(process.execPath,['scripts/'+script+'.mjs',...args],{env,stdio:'inherit'});
    const [code]=await once(child,'exit');
    if(code!==0)throw Error(script+' failed');
  }
}finally{server.close();server.closeAllConnections();}
