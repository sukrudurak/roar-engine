import { wasmBytesEsbuild } from './scripts/wasm-bytes.mjs';

export default {
  entry: ['src/index.ts', 'src/3d.ts', 'src/motion.ts', 'src/kinetic.ts', 'src/animation.ts', 'src/landscape.ts', 'src/geometry.ts', 'src/studio.ts'],
  format: ['esm', 'cjs'],
  dts: { compilerOptions: { stripInternal: true } },
  // Source maps let people see Roar.js's own code in the browser's developer tools (third-party code is left out to keep the package light).
  sourcemap: true,
  clean: true,
  target: 'es2020',
  // The 2D renderer and the physics engine are built INTO Roar.js, so users install only one package.
  noExternal: ['earcut', 'pixi.js', '@dimforge/rapier2d-compat', '@dimforge/rapier3d-compat', 'meshoptimizer', 'draco3d'],
  // The Draco decoder's WebAssembly is built in as bytes; its Node-only branch is never used in browsers.
  esbuildPlugins: [wasmBytesEsbuild],
  external: ['node:fs'],
  splitting: true,
  minify: true,
};
