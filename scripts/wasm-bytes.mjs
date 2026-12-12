/**
 * Turns `import bytes from 'x.wasm'` into a Uint8Array built into the code (used by the Draco decoder).
 * Uses atob, so it works in every browser and in Node 16+. One plugin for esbuild/tsup and one for Vite.
 */
import { readFileSync } from 'node:fs';

const code = (path) =>
  `const s=${JSON.stringify(readFileSync(path).toString('base64'))};const b=atob(s);const u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);export default u;`;

export const wasmBytesEsbuild = {
  name: 'wasm-bytes',
  setup(b) {
    b.onLoad({ filter: /\.wasm$/ }, (args) => ({ contents: code(args.path), loader: 'js' }));
  },
};

export const wasmBytesVite = () => ({
  name: 'wasm-bytes',
  enforce: 'pre',
  load(id) {
    if (id.endsWith('.wasm')) return code(id);
  },
});
