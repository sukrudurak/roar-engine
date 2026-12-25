import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { wasmBytesVite } from '../scripts/wasm-bytes.mjs';
import { cspPlugin } from '../scripts/csp.mjs';

// The Roar Engine editor. "roar-engine" points to the engine source, so the editor
// always plays games with the newest engine code.
export default defineConfig({
  base: './',
  // The AI helper talks to Anthropic; nothing else outside this site.
  plugins: [{
    name: 'shared-shader-studio',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        if (!ctx.filename.endsWith('shader.html')) return html;
        return readFileSync(new URL('../demo/shader.html', import.meta.url), 'utf8')
          .replace('./shader.ts', './src/shaderFrame.ts');
      },
    },
  }, react(), wasmBytesVite(), cspPlugin(() => ({ 'connect-src': ['https://api.anthropic.com'] }))],
  resolve: {
    alias: [
      { find: /^roar-engine$/, replacement: fileURLToPath(new URL('../src/index.ts', import.meta.url)) },
      { find: /^roar-engine\/3d$/, replacement: fileURLToPath(new URL('../src/3d.ts', import.meta.url)) },
    ],
  },
  build: {
    outDir: '../demo-dist/editor',
    emptyOutDir: true,
    rollupOptions: {input: ['index.html','shader.html'].map(name=>fileURLToPath(new URL(name, import.meta.url)))},
    chunkSizeWarningLimit: 4000,
  },
});
