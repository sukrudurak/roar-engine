import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// In the demo, "roar-engine" points to the engine source code,
// so you can change the engine and see it in the game straight away.
export default defineConfig({
  base: './',
  resolve: {
    alias: {
      'roar-engine': fileURLToPath(new URL('../src/index.ts', import.meta.url)),
    },
  },
  build: {
    outDir: '../demo-dist',
    emptyOutDir: true,
  },
});
