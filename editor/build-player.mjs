/**
 * Builds the Roar player that exported games use, into editor/public/player/.
 * 2D: roar-player.js (small, no physics) and roar-player-physics.js (with physics).
 * 3D: roar-player-3d.js and roar-player-3d-physics.js.
 * Run before building the editor: node editor/build-player.mjs
 */
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { wasmBytesEsbuild } from '../scripts/wasm-bytes.mjs';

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

// Exported players read the loop guard from roar-loopguard.js (added only to games with scripts).
const loopGuardFromFile = {
  name: 'loop-guard-from-file',
  setup(b) {
    b.onResolve({ filter: /\/loopguard$/ }, () => ({ path: 'loopguard-from-file', namespace: 'roar-guard' }));
    b.onLoad({ filter: /.*/, namespace: 'roar-guard' }, () => ({
      contents: `const g = () => globalThis.__roarLoopGuard;
export const LOOP_LIMIT_MS = 1500;
export class LoopTooLong extends Error {}
export const guardLoops = (...a) => (g() ? g().guardLoops(...a) : null);
export const loopHelpers = () => (g() ? g().loopHelpers() : { start: () => [0, 0], tick: () => {} });`,
      loader: 'js',
    }));
  },
};

// The 3D player without 3D physics (about 1.6 MB compressed less).
const noPhysics3D = {
  name: 'no-physics-3d',
  setup(b) {
    b.onResolve({ filter: /\/physics3d$/ }, () => ({ path: 'no-physics-3d', namespace: 'roar' }));
    b.onLoad({ filter: /.*/, namespace: 'roar' }, () => ({
      contents: `export async function makePhysics3D() { throw new Error('[Roar.js] This export has no 3D physics. Export again: the editor adds physics when an object uses it.'); }`,
      loader: 'js',
    }));
  },
};

// Strip redundant spaces and line comments from marked shader strings in exported games.
// Keep line breaks for shader directives and leave the development build readable.
const compactShaders = {
  name: 'compact-shaders',
  setup(b) {
    b.onLoad({ filter: /[\\/]engine3d[\\/](?:shaders|post|worldfx|Renderer|gpu[\\/](?:wgsl|effects))\.ts$/ }, ({ path }) => ({
      loader: 'ts',
      contents: readFileSync(path, 'utf8').replace(
        /((?:\/\* (?:glsl|wgsl) \*\/ |fx\()`)([^`]*)(`)/g,
        (_, start, source, end) => start + source
          .replace(/[ \t]*\/\/[^\r\n]*/g, '')
          .replace(/^[ \t]+/gm, '')
          .replace(/[ \t]*([,;=(){}*:\[\]])[ \t]*/g, '$1')
          .replace(/\n{2,}/g, '\n')
          .replace(/([;{}])\n(?!#|\$|$)/g, '$1') + end,
      ),
    }));
  },
};

for (const [file, plugins, entry] of [
  ['roar-player.js', [noPhysics, loopGuardFromFile], 'player.ts'],
  ['roar-player-physics.js', [loopGuardFromFile], 'player.ts'],
  ['roar-player-3d.js', [noPhysics3D, wasmBytesEsbuild, loopGuardFromFile], 'player3d.ts'],
  ['roar-player-3d-physics.js', [wasmBytesEsbuild, loopGuardFromFile], 'player3d.ts'],
  ['roar-loopguard.js', [], 'loopguard-entry.ts'],
  // The editor's Play preview (runs in a locked frame, see player/preview-core.ts).
  ['roar-preview.js', [noPhysics], 'preview.ts'],
  ['roar-preview-physics.js', [], 'preview.ts'],
  ['roar-preview-3d.js', [noPhysics3D, wasmBytesEsbuild], 'preview3d.ts'],
  ['roar-preview-3d-physics.js', [wasmBytesEsbuild], 'preview3d.ts'],
]) {
  await build({
    entryPoints: [new URL(`./player/${entry}`, import.meta.url).pathname],
    bundle: true,
    format: 'iife',
    minify: true,
    target: 'es2020',
    legalComments: 'none',
    outfile: out + file,
    // The Draco decoder mentions node:fs for Node only; browsers never reach it.
    external: ['node:fs'],
    plugins: [...plugins, compactShaders],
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
