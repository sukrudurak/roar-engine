import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/3d.ts', 'src/motion.ts'],
  format: ['esm', 'cjs'],
  dts: { compilerOptions: { stripInternal: true } },
  sourcemap: false,
  clean: true,
  target: 'es2020',
  // The 2D renderer and the physics engine are built INTO Roar.js, so users install only one package.
  noExternal: ['pixi.js', '@dimforge/rapier2d-compat', '@dimforge/rapier3d-compat'],
  splitting: true,
  minify: true,
});
