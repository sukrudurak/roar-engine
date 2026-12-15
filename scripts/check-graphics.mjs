// Check the source tree too. A package-only check misses downloads in CI and Pages.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const paths = execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0');
let count=0;
for (const path of paths) {
  if (!/\.(?:[cm]?[jt]sx?|html|json|ya?ml)$/.test(path)) continue;
  const source=readFileSync(path,'utf8');
  const forbidden = /mrdoob\/three\.js|(?:from\s*|import\s*(?:\(\s*)?|require\s*\(\s*)['"](?:three(?:['"/-])|[^'"]*\/graphics\/)|['"](?:node_modules\/)?three(?:-[\w-]+)?['"]\s*:\s*['"]|(?:unpkg\.com|cdn\.jsdelivr\.net\/npm)\/three(?:@|\/)|__THREE_DEVTOOLS__\s*\./i;
  assert.doesNotMatch(source.match(forbidden)?.[0] ?? '', forbidden, path);
  count++;
}
console.log('Checked',count,'tracked sources, manifests and workflows for graphics dependencies.');
