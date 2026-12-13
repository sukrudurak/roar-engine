import { parse } from 'acorn';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
let links=0,files=0,errors=0;
for (const file of readdirSync('graphics',{recursive:true}).filter(f=>f.endsWith('.js'))) {
 const path = resolve('graphics',file);
 const source = readFileSync(path,'utf8');
 const ast = parse(source,{ecmaVersion:'latest',sourceType:'module'});
 files++;
 function check(node) {
   if(!node || typeof node!=='object') return;
   if(node.source?.type==='Literal' && /^(Import|Export)/.test(node.type)) {
     const spec=node.source.value;
     links++;
     if(!spec.startsWith('.') || !existsSync(resolve(dirname(path),spec))) {
       console.log(file, spec); errors++;
     }
   }
   for(const value of Object.values(node)) if(typeof value==='object')check(value);
 }
 check(ast);
}
console.log({files,links,errors});
if(errors)process.exitCode=1;
