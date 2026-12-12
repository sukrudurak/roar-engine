import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// The Roar Engine editor. "roar-engine" points to the engine source, so the editor
// always plays games with the newest engine code.
export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: [{ find: /^roar-engine$/, replacement: fileURLToPath(new URL('../src/index.ts', import.meta.url)) }],
  },
  build: {
    outDir: '../demo-dist/editor',
    emptyOutDir: true,
    chunkSizeWarningLimit: 4000,
  },
});
