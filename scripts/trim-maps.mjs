// Source maps: keep Roar.js's own code (so people can read it in the browser's developer tools) and leave out
// the copies of bundled third-party code, which would make the npm package much heavier.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const dir = new URL('../dist/', import.meta.url);
let saved = 0;
for (const f of readdirSync(dir).filter((n) => n.endsWith('.map'))) {
  const file = new URL(f, dir);
  const before = readFileSync(file, 'utf8');
  const map = JSON.parse(before);
  if (map.sourcesContent) map.sourcesContent = map.sources.map((s, i) => (/node_modules|wasm-bytes|^\0/.test(s) ? null : map.sourcesContent[i]));
  const after = JSON.stringify(map);
  saved += before.length - after.length;
  writeFileSync(file, after);
}
console.log(`Source maps trimmed (${Math.round(saved / 1024 / 1024)} MB of third-party code left out).`);
