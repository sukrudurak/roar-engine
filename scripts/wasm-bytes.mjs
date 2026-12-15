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

/** For single-file players, give the 64 most frequent bytes a one-character code.
 * Rare bytes use a page marker and one digit. Byte boundaries stay aligned for gzip.
 * No network access, streaming decompressor or new runtime dependency is required.
 */
export const playerWasmBytes = {
  name: 'player-wasm-bytes',
  setup(build) {
    build.onLoad({ filter: /\.wasm$/ }, ({ path }) => {
      const bytes = readFileSync(path);
      const frequency = new Uint32Array(256);
      for (const byte of bytes) frequency[byte]++;
      const order = Array.from(frequency.keys()).sort((a,b) => frequency[b]-frequency[a] || a-b);
      const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/-_.';
      const codes = [];
      order.forEach((byte, i) => {
        codes[byte] = (i < 64 ? '' : alphabet[63 + (i >> 6)]) + alphabet[i & 63];
      });
      const encoded = Array.from(bytes, byte => codes[byte]).join('');
      return { loader:'js', contents:`
        const digits = ${JSON.stringify(alphabet)};
        const encoded = ${JSON.stringify(encoded)};
        const order = ${JSON.stringify(order)};
        const index = new Uint8Array(128);
        for(let i=0;i<digits.length;i++) index[digits.charCodeAt(i)] = i;
        const bytes = new Uint8Array(${bytes.length});
        for(let i=0,j=0;i<encoded.length;i++){
          let code=index[encoded.charCodeAt(i)];
          if(code>=64) code=(code-63)*64+index[encoded.charCodeAt(++i)];
          bytes[j++]=order[code];
        }
        export default bytes;
      ` };
    });
  },
};
