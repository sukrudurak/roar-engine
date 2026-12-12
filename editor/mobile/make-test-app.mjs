// Bundles make-test-app.ts (with a tiny stand-in for the engine) and runs it.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const here = (f) => fileURLToPath(new URL(f, import.meta.url));
await build({
  entryPoints: [here('./make-test-app.ts')],
  bundle: true, platform: 'node', format: 'esm', outfile: here('./.make-test-app.out.mjs'),
  alias: { 'roar-engine': here('./engine-constants.ts') }, logLevel: 'warning',
  // Vite's "file.cs?raw" imports: the file's text.
  plugins: [{
    name: 'raw',
    setup(b) {
      b.onResolve({ filter: /\?raw$/ }, (a) => ({ path: new URL(a.path.replace(/\?raw$/, ''), 'file://' + a.resolveDir + '/').pathname, namespace: 'raw' }));
      b.onLoad({ filter: /.*/, namespace: 'raw' }, async (a) => ({ contents: (await import('node:fs')).readFileSync(a.path, 'utf8'), loader: 'text' }));
    },
  }],
});
process.argv[2] ??= 'test-app';
process.argv[3] ??= 'mobile';
await import('./.make-test-app.out.mjs');
