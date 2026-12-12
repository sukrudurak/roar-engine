// Bundles make-test-app.ts (with a tiny stand-in for the engine) and runs it.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const here = (f) => fileURLToPath(new URL(f, import.meta.url));
await build({
  entryPoints: [here('./make-test-app.ts')],
  bundle: true, platform: 'node', format: 'esm', outfile: here('./.make-test-app.out.mjs'),
  alias: { 'roar-engine': here('./engine-constants.ts') }, logLevel: 'warning',
});
process.argv[2] ??= 'test-app';
process.argv[3] ??= 'mobile';
await import('./.make-test-app.out.mjs');
