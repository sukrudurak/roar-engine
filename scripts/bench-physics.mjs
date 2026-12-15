// Run from the repository root with node scripts/bench-physics.mjs.
import { build } from 'esbuild';
import { createRequire } from 'node:module';
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
      export { makePhysics3D } from './src/world3d/physics3d';
      export { Actor3D } from './src/world3d/Actor3D';
      export { Mesh, Scene, StandardMaterial, shapes } from './src/engine3d/scene';
    `
  },
  bundle: true, platform: 'node', format: 'cjs', loader: { '.wasm': 'binary' }, write: false
});
const mod = { exports: {} };
new Function('module', 'require', bundle.outputFiles[0].text)(mod, createRequire(import.meta.url));
const { makePhysics3D, Actor3D, Mesh, Scene, StandardMaterial, shapes } = mod.exports;
const world = await makePhysics3D({ world: new Scene(), terrainInfo: () => undefined, groundAt: () => 0 }, {});
try {
  for (let i = 0; i < 400; i++) {
    const actor = new Actor3D(new Mesh(shapes.box(.4,.4,.4), new StandardMaterial()));
    actor.moveTo(i % 20 - 10, .2, Math.floor(i / 20) - 10);
    actor.shapeInfo = { kind: 'box', x: .4, y: .4, z: .4 };
    world.add(actor, { bounce: 0 });
  }
  const sample = () => {
    const start = performance.now();
    for (let i = 0; i < 300; i++) world.step(1 / 60);
    return (performance.now() - start) / 300;
  };
  sample();
  const times = Array.from({ length: 7 }, sample).sort((a,b) => a-b);
  console.log({ medianMsPerStep: times[3], sleeping: world.stats?.sleeping });
} finally {
  world.dispose();
}
