// Size budget: Roar.js is light by design, so CI fails if the main files grow past these limits (gzip sizes).
// Raise a limit only on purpose, in the same change that needs it.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const kb = (n) => Math.round(n / 1024);
const gz = (path) => gzipSync(readFileSync(path), { level: 9 }).length;
const BUDGET = {
  // What `import { Game } from 'roar-engine'` loads first (2D core, before the renderer chunks).
  'dist/index.js': 10,
  // What `import { Game3D } from 'roar-engine/3d'` loads first.
  'dist/3d.js': 24,
  'dist/motion.js': 5,
  // Whole games: the players that exports ship carry everything a game needs.
  'editor/public/player/roar-player.js': 225,
  'editor/public/player/roar-player-3d.js': 272, // +2 KB: water ripples and shorelines in both renderers (lake-water PR)
  'editor/public/player/roar-player-physics.js': 1550,
  'editor/public/player/roar-player-3d-physics.js': 1950,
  // Added to games that have Roar.js scripts.
  'editor/public/player/roar-loopguard.js': 40,
};
let bad = 0;
console.log('File                                         size (gzip)   limit');
for (const [file, limit] of Object.entries(BUDGET)) {
  let size;
  try { size = kb(gz(file)); } catch { console.log(`${file.padEnd(44)} missing`); bad++; continue; }
  const ok = size <= limit;
  if (!ok) bad++;
  console.log(`${file.padEnd(44)} ${String(size).padStart(6)} KB  ${String(limit).padStart(5)} KB ${ok ? '✓' : '✗ too big'}`);
}
const all = readdirSync('dist').filter((f) => f.endsWith('.js') || f.endsWith('.cjs')).reduce((s, f) => s + statSync(`dist/${f}`).size, 0);
console.log(`(whole dist JavaScript, not gzipped: ${kb(all)} KB)`);
if (bad) { console.error(`${bad} file(s) over budget.`); process.exit(1); }
console.log('Size budget kept.');
