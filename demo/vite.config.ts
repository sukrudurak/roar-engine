import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { wasmBytesVite } from '../scripts/wasm-bytes.mjs';
import { cspPlugin } from '../scripts/csp.mjs';

// In the demo, "roar-engine" points to the engine source code,
// so you can change the engine and see it in the game straight away.
export default defineConfig({
  base: './',
  // Roar Create (create.html) talks to Hugging Face; every other page only to this site.
  plugins: [{
    name: 'roar-shape-studio',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        if (!ctx.filename.endsWith('/studio.html')) return html;
        // Serve the same native gallery as the source checkout. Optional lesson files stay local.
        return readFileSync(new URL('../studio.html', import.meta.url), 'utf8')
          .replace("'./dist/3d.js'", "'roar-engine/3d'")
          .replace("!new URLSearchParams(location.search).has('lab')", 'true');
      },
    },
  }, wasmBytesVite(), cspPlugin((file: string) => (file.endsWith('create.html')
    ? { 'connect-src': ['https://huggingface.co', 'https://*.hf.space', 'wss://*.hf.space'], 'img-src': ['https://huggingface.co', 'https://*.hf.space'] }
    : {}))],
  resolve: {
    alias: [
      { find: /^roar-engine\/motion$/, replacement: fileURLToPath(new URL('../src/motion.ts', import.meta.url)) },
      { find: /^roar-engine\/3d$/, replacement: fileURLToPath(new URL('../src/3d.ts', import.meta.url)) },
      { find: /^roar-engine$/, replacement: fileURLToPath(new URL('../src/index.ts', import.meta.url)) },
    ],
  },
  build: {
    outDir: '../demo-dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        studio: fileURLToPath(new URL('./studio.html', import.meta.url)),
        coin: fileURLToPath(new URL('./coin.html', import.meta.url)),
        game3d: fileURLToPath(new URL('./3d.html', import.meta.url)),
        toolbox: fileURLToPath(new URL('./toolbox.html', import.meta.url)),
        motion: fileURLToPath(new URL('./motion.html', import.meta.url)),
        platformer: fileURLToPath(new URL('./platformer.html', import.meta.url)),
        physics: fileURLToPath(new URL('./physics.html', import.meta.url)),
        cinematic: fileURLToPath(new URL('./cinematic.html', import.meta.url)),
        physics3d: fileURLToPath(new URL('./physics3d.html', import.meta.url)),
        shots: fileURLToPath(new URL("./shots.html", import.meta.url)),
        shader: fileURLToPath(new URL("./shader.html", import.meta.url)),
        geometry: fileURLToPath(new URL("./geometry.html", import.meta.url)),
        landscape: fileURLToPath(new URL("./landscape.html", import.meta.url)),
        character: fileURLToPath(new URL("./character.html", import.meta.url)),
        rig: fileURLToPath(new URL('./rig.html', import.meta.url)),
        animator: fileURLToPath(new URL("./animator.html", import.meta.url)),
        create: fileURLToPath(new URL('./create.html', import.meta.url)),
        privacy: fileURLToPath(new URL('./privacy.html', import.meta.url)),
        check: fileURLToPath(new URL('./check.html', import.meta.url)),
        bench: fileURLToPath(new URL('./bench.html', import.meta.url)),
        featherfall: fileURLToPath(new URL('./featherfall.html', import.meta.url)),
        stress: fileURLToPath(new URL('./stress.html', import.meta.url)),
        renderers: fileURLToPath(new URL('./renderers.html', import.meta.url)),
      },
    },
  },
});
