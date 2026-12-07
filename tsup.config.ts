import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/3d.ts', 'src/motion.ts'],
  format: ['esm', 'cjs'],
  dts: { compilerOptions: { stripInternal: true } },
  sourcemap: false,
  clean: true,
  target: 'es2020',
  // The renderer is built INTO Roar.js, so users install only one package.
  noExternal: ['pixi.js', /^three/],
  splitting: true,
  minify: true,
});
