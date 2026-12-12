/**
 * Builds the Roar player that exported games use, into editor/public/player/.
 * Two versions: roar-player.js (small, no physics) and roar-player-physics.js (with physics).
 * Run before building the editor: node editor/build-player.mjs
 */
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const out = new URL('./public/player/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });

// The small player does not carry the physics engine (about 1.3 MB compressed).
const noPhysics = {
  name: 'no-physics',
  setup(b) {
    b.onResolve({ filter: /two\/physics$/ }, () => ({ path: 'no-physics', namespace: 'roar' }));
    b.onLoad({ filter: /.*/, namespace: 'roar' }, () => ({
      contents: `export async function makePhysics() { throw new Error('[Roar.js] This export has no physics. Export again: the editor adds physics when an object uses it.'); }`,
      loader: 'js',
    }));
  },
};

for (const [file, plugins] of [['roar-player.js', [noPhysics]], ['roar-player-physics.js', []]]) {
  await build({
    entryPoints: [new URL('./player/player.ts', import.meta.url).pathname],
    bundle: true,
    format: 'iife',
    minify: true,
    target: 'es2020',
    legalComments: 'none',
    outfile: out + file,
    plugins,
    logLevel: 'warning',
  });
}
// Exported games carry the licences of the code inside them (Roar.js, PixiJS, Rapier).
const root = new URL('../', import.meta.url);
writeFileSync(
  out + 'LICENSES.txt',
  'This game was made with Roar Engine (https://github.com/sukrudurak/roar-engine).\n' +
    'It includes the following open-source code.\n\n' +
    '== Roar.js ==\n' + readFileSync(new URL('LICENSE', root), 'utf8') + '\n\n' +
    readFileSync(new URL('THIRD_PARTY_NOTICES.md', root), 'utf8'),
);
console.log('Roar player built.');
