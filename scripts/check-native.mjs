// Run against the actual npm payload, also after optional assets have been generated.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import ts from './compiler/typescript.mjs';
import { parse } from 'acorn';
const pkg=JSON.parse(readFileSync('package.json','utf8'));
const packed=JSON.parse(execFileSync('npm',['pack','--dry-run','--json'],{encoding:'utf8'}))[0];
for(const deps of [pkg.dependencies,pkg.optionalDependencies,pkg.peerDependencies]){
  assert.ok(!Object.keys(deps??{}).some(name=>/^three($|-)/.test(name)),'External graphics dependency');
}
for(const {path} of packed.files){
  assert.doesNotMatch(path,/^(graphics|fixtures|atlas|\.upstream)\//);
  if (/^dist\/.*\.d\.c?ts$/.test(path)) {
    const file = ts.createSourceFile(path, readFileSync(path,'utf8'), ts.ScriptTarget.Latest);
    function visit(node) {
      assert.notEqual(node.kind, ts.SyntaxKind.AnyKeyword, 'Explicit any in ' + path + ' at offset ' + node.pos);
      ts.forEachChild(node, visit);
    }
    visit(file);
  }
  if(!/^dist\/.*\.c?js$/.test(path))continue;
  const source=readFileSync(path,'utf8');
  assert.doesNotMatch(source,/__THREE_DEVTOOLS__|__THREE_NODES__|__THREE__|THREE\.WebGLRenderer/);
  const pending=[parse(source,{ecmaVersion:'latest',sourceType:'module'})];
  while(pending.length){
    const node=pending.pop();
    const source=node.type==='CallExpression'&&node.callee.name==='require'?node.arguments[0]:node.source;
    if(source?.type==='Literal')assert.doesNotMatch(source.value,/^(?:three(?:$|[-/])|.*\/graphics\/)/);
    for(const child of Object.values(node))if(child&&typeof child==='object')pending.push(child);
  }
}
console.log('Native dependency and package checks passed for '+packed.files.length+' files.');
