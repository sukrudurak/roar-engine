import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as geo from '../dist/geometry.js';
const tri = () =>
  new geo.Geometry(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), {
    index: new Uint16Array([0, 1, 2]),
    uv: new Float32Array([0, 0, 1, 0, 0, 1]),
  });
test('merge, split and weld preserve seams and independent storage', () => {
  const a = tri(),
    b = tri();
  b.uv[0] = 1;
  const g = geo.mergeMeshes([a, b]);
  assert.equal(geo.weld(g).vertexCount, 4);
  const parts = geo.splitMesh(g, (i) => i);
  assert.equal(parts.size, 2);
  parts.get(0).position[0] = 9;
  assert.equal(a.position[0], 0);
  assert.throws(() => geo.weld(g, 0));
});
test('subdivide and reduce static meshes with bounds on growth', () => {
  const a = tri();
  const b = geo.subdivide(a, 2);
  assert.equal(b.vertexCount, 15);
  assert.equal(b.index.length, 48);
  assert.ok(geo.simplify(b, 0.6).vertexCount < 15);
  assert.equal(geo.tessellate(a, 0.8).index.length, 12);
  assert.throws(() => geo.subdivide(a, 15));
  a.joints = new Uint16Array(12);
  assert.throws(() => geo.splitEdges(a));
});
test('edge angle separates faces and barycentric samples lie on the surface', () => {
  const g = new geo.Geometry(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]), {
    index: new Uint16Array([0, 1, 2, 0, 3, 1]),
  });
  assert.equal(geo.splitEdges(g).vertexCount, 6);
  assert.equal(geo.splitEdges(g, 120).vertexCount, 4);
  assert.deepEqual(
    geo.surfaceSampler(tri())(() => 0.25),
    [0.375, 0.125, 0],
  );
});
test('oriented bounds, octree and repeatable noise', () => {
  const a = {
    centre: [0, 0, 0],
    axes: [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    half: [1, 1, 1],
  };
  assert.ok(geo.overlaps(a, { ...a, centre: [2, 0, 0] }));
  assert.ok(!geo.overlaps(a, { ...a, centre: [2.1, 0, 0] }));
  const q = geo.pointOctree(Array.from({ length: 200 }, (_, i) => [i, 0, 0]));
  assert.deepEqual(q([45, 0, 0], 1).sort(), [44, 45, 46]);
  assert.ok(Math.abs(geo.noise3(0.999999, 1, 0) - geo.noise3(1, 1, 0)) < 1e-6);
});
import * as studio from '../dist/studio.js';
test('RGBE scanlines preserve highlights and reject malformed runs', () => {
  const header = Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X 8\n');
  const map = studio.readHDR(
    Buffer.concat([header, Buffer.from([2, 2, 0, 8, 136, 128, 136, 64, 136, 0, 136, 130])]),
  );
  assert.deepEqual([...studio.prefilter(map).at(-1).rgb], [2, 1, 0]);
  assert.throws(() => studio.readHDR(Buffer.concat([header, Buffer.from([2, 2, 0, 8, 137, 1])])));
});
test('panels conserve power and dispose. Baking honours visibility', () => {
  let power = 0,
    removed = 0;
  studio
    .panelLight(
      {
        bulb(x, y, z, o) {
          power += o.strength;
          return {
            destroy() {
              removed++;
            },
          };
        },
      },
      [0, 0, 0],
      4,
      3,
      80,
    )
    .dispose();
  assert.equal(power, 80);
  assert.equal(removed, 4);
  const lights = [{ position: [0, 0, 1], rgb: [Math.PI, 0, 0] }];
  assert.equal(studio.bakeLighting(tri(), lights)[0], 1);
  assert.equal(studio.bakeLighting(tri(), lights, () => 0)[0], 0);
  assert.equal(studio.cascadeSplits(0.1, 100).at(-1), 100);
  assert.equal(studio.surfaceMaterial('glass', [1, 1, 1]).refractive, true);
});
test('shader generation rejects cycles, duplicates, bad references and non-finite colours', () => {
  const graph = studio.starterGraph();
  assert.match(studio.shaderSource(graph).fragment, /previewLight/);
  assert.throws(() => studio.shaderSource({ ...graph, output: 'absent' }), /Missing/);
  assert.throws(() => studio.shaderSource({ ...graph, nodes: graph.nodes.concat(graph.nodes) }), /Invalid/);
  graph.nodes[0].value[1] = Infinity;
  assert.throws(() => studio.shaderSource(graph), /colour/);
  graph.nodes[0].value[1] = 0;
  graph.nodes.at(-1).inputs[0] = 'lit';
  assert.throws(() => studio.shaderSource(graph), /Cycle/);
});
test('compute fallback updates particles without mutating input and rejects disposed work', async () => {
  const kernel = await studio.computeKernel(studio.motionKernel(-2), { requestAdapter: async () => null });
  const a = new Float32Array([0, 0, 1, 3]);
  assert.deepEqual([...(await kernel.step(a, 1))], [1, 1, 1, 1]);
  assert.equal(a[0], 0);
  await assert.rejects(kernel.step(a, -1));
  kernel.dispose();
  await assert.rejects(kernel.step(a, 1));
});
test('shot interpolation, hard cuts and endpoint holds', () => {
  const a = { frame: 0, eye: [0, 0, 0], target: [0, 0, 1], lens: 20 };
  const track = studio.cameraTrack([a, { ...a, frame: 20, lens: 60 }, { ...a, frame: 30, cut: true }]);
  assert.equal(track(10).lens, 40);
  assert.equal(track(29).lens, 60);
  assert.equal(track(30).lens, 20);
  assert.throws(() => studio.cameraTrack([a, a]));
});
test('LUT grading preserves alpha, motion blur respects stationary pixels and supersampling averages', () => {
  const cube = [];
  for (let i = 0; i < 8; i++) cube.push(1 - (i & 1), (i >> 1) & 1, (i >> 2) & 1);
  const frame = { width: 2, height: 1, data: new Uint8ClampedArray([0, 0, 0, 255, 200, 0, 0, 255]) };
  const apply = studio.pipeline(
    studio.colourLUT(2, new Float32Array(cube)),
    studio.velocityBlur(new Float32Array([0, 0, 1, 0]), 2),
    studio.heatHaze(0),
  );
  assert.deepEqual([...apply(frame, 0).data], [255, 0, 0, 255, 155, 0, 0, 255]);
  assert.equal(
    studio.supersample((x) => ({ ...frame, data: frame.data.map(() => (x < 0 ? 0 : 100)) })).data[1],
    50,
  );
  assert.equal(frame.data[4], 200);
});
test('offline frames wait for the writer and respect cancellation', async () => {
  const events = [],
    canvas = {
      toBlob(fn) {
        fn(new Blob());
      },
    };
  await studio.frames(
    canvas,
    2,
    25,
    (t) => events.push(t),
    async (_, i) => events.push('save' + i),
  );
  assert.deepEqual(events, [0, 'save0', 0.04, 'save1']);
  const c = new AbortController();
  c.abort();
  await assert.rejects(
    studio.frames(
      canvas,
      1,
      25,
      () => {},
      () => {},
      c.signal,
    ),
  );
});
test('projected decals stay in bounds and field surfaces face outward', () => {
  const box = {
    centre: [0, 0, 0],
    half: [0.25, 0.25, 0.1],
    axes: [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
  };
  const d = geo.decal(tri(), box);
  assert.equal(d.index.length, 6);
  assert.ok(d.uv.every((v) => v >= 0 && v <= 1));
  const ball = geo.isoSurface((x, y, z) => x * x + y * y + z * z - 0.3, 10);
  assert.ok(ball.index.length > 60);
  for (let i = 0; i < ball.position.length; i += 3)
    assert.ok(ball.position.slice(i, i + 3).reduce((s, x, k) => s + x * ball.normal[i + k], 0) > 0);
});
test('light clusters reject out-of-range lights and probes interpolate', () => {
  const probe = studio.probeGrid([0, 0, 0], [1, 1, 1], 3, (p) => p);
  assert.deepEqual(probe([0.25, 0.75, 2]), [0.25, 0.75, 1]);
  const grid = studio.lightGrid([{ position: [0, 0, 0], rgb: [1, 1, 1], range: 1 }], 2);
  assert.equal(grid([0, 0, 0]).length, 1);
  assert.equal(grid([1, 1, 1]).length, 0);
});
test('GPU-free sorting and mesh animation preserve source geometry', async () => {
  const cpu = { requestAdapter: async () => null };
  assert.deepEqual([...(await studio.sortKeys(new Float32Array([4, 1, 4, -1]), cpu))], [-1, 1, 4, 4]);
  const mesh = tri();
  mesh.normalUv = mesh.uv.slice();
  const anim = await studio.waveDeformer(mesh, 0.5, 2, cpu);
  const pose = await anim.sample(Math.PI / 2);
  assert.equal(pose.position[1], 0.5);
  assert.equal(mesh.position[1], 0);
  assert.deepEqual(pose.normalUv, mesh.normalUv);
  anim.dispose();
});
test('temporal history resets on cuts and fog is integrated by depth', () => {
  const frame = { width: 2, height: 1, data: new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]) };
  const aa = studio.temporalResolve(0.5);
  aa.resolve(frame);
  const swapped = { ...frame, data: new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]) };
  assert.equal(aa.resolve(swapped).data[0], 128);
  aa.reset();
  assert.equal(aa.resolve(swapped).data[0], 255);
  const result = studio.volumeFog(new Float32Array([1, 0]), [1, 0, 0], () => Math.log(2), 1)(frame, 0);
  assert.equal(result.data[0], 128);
  assert.equal(result.data[5], 255);
});
test('EXR reads planar half-floats by channel name and checks scan offsets', async () => {
  const word = (n) => {
    const b = Buffer.alloc(4);
    b.writeInt32LE(n);
    return b;
  };
  const attr = (key, type, data) =>
    Buffer.concat([Buffer.from(key + '\0' + type + '\0'), word(data.length), data]);
  const channels = Buffer.concat([
    ...['B', 'G', 'R'].map((name) =>
      Buffer.concat([Buffer.from(name + '\0'), word(1), word(0), word(1), word(1)]),
    ),
    Buffer.alloc(1),
  ]);
  const head = Buffer.concat([
    word(20000630),
    word(2),
    attr('channels', 'chlist', channels),
    attr('compression', 'compression', Buffer.alloc(1)),
    attr('dataWindow', 'box2i', Buffer.alloc(16)),
    Buffer.alloc(1),
  ]);
  const file = Buffer.concat([
    head,
    word(head.length + 8),
    word(0),
    word(0),
    word(6),
    Buffer.from([0, 56, 0, 60, 0, 64]),
  ]);
  const map = studio.readEXR(file);
  assert.deepEqual(studio.reflectionProbe(map)([0, 1, 0]), [2, 1, 0.5]);
  const { deflateSync } = await import('node:zlib');
  for (const mode of [2, 3]) {
    const height = mode === 2 ? 1 : 3;
    const header = Buffer.from(head);
    header[header.indexOf('compression\0compression\0') + 28] = mode;
    header.writeInt32LE(15, header.length - 9);
    header.writeInt32LE(height - 1, header.length - 5);
    const raw = Buffer.alloc(96 * height);
    for (let i = 0; i < raw.length; i += 2) raw.writeUInt16LE(0x3800 + Math.floor(i / 32) * 0x100, i);
    const coded = Buffer.concat([raw.filter((_, i) => i % 2 === 0), raw.filter((_, i) => i % 2 === 1)]);
    for (let i = coded.length - 1; i > 0; i--) coded[i] = coded[i] - coded[i - 1] + 128;
    const zip = deflateSync(coded);
    const compressed = Buffer.concat([
      header,
      word(header.length + 8),
      word(0),
      word(0),
      word(zip.length),
      zip,
    ]);
    assert.throws(() => studio.readEXR(compressed), /Async/);
    const image = await studio.readEXRAsync(compressed);
    assert.deepEqual([...image.rgb.slice(0, 3)], [0.75, 0.625, 0.5]);
    assert.equal(image.rgb.at(-1), height === 1 ? 0.5 : 1.5);
    await assert.rejects(studio.readEXRAsync(compressed.subarray(0, -1)));
  }
  file.writeInt32LE(0, head.length);
  assert.throws(() => studio.readEXR(file), /offset/);
});
test('directional depth cascades only shadow points behind the occluder', () => {
  const shadow = studio.shadowCascades(tri(), [0, 0, 0], [0, 0, 1], [1, 3], 128);
  assert.equal(shadow([0.25, 0.25, -0.2]), 0);
  assert.equal(shadow([0.25, 0.25, -2]), 0);
  assert.equal(shadow([0.25, 0.25, 0.1]), 1);
  assert.equal(shadow([-0.25, 0.25, -0.2]), 1);
});
test('occlusion darkens a recess and lightning keeps endpoints', () => {
  const frame = { width: 3, height: 3, data: new Uint8ClampedArray(36).fill(255) };
  const depth = new Float32Array(9).fill(1);
  depth[4] = 4;
  const out = studio.depthOcclusion(depth)(frame, 0);
  assert.ok(out.data[16] < 255);
  assert.equal(out.data[0], 255);
  const bolt = studio.lightning([0, 5, 0], [0, 0, 0]);
  assert.equal(bolt.length, 65);
  assert.equal(bolt[0].y, 5);
  assert.equal(bolt.at(-1).y, 0);
});
test('procedural ground normals, seeded city layout and both shader dialects', () => {
  const grid = geo.heightMesh(20, 4, () => 0);
  assert.equal(grid.normal[1], 1);
  assert.equal(grid.index.length, 96);
  const town = geo.cityBlocks(5);
  assert.equal(town.length, 16);
  assert.ok(town.every((b) => b.y === b.scale.y / 2));
  assert.match(studio.shaderWGSL(studio.starterGraph()), /@fragment/);
});
test('bind pose modifiers retain joint IDs and normalise the strongest four weights', () => {
  const a = tri();
  a.joints = new Uint16Array([2, 5, 8, 9, 10, 12, 14, 16, 2, 0, 0, 0]);
  a.weights = new Float32Array([0.4, 0.3, 0.2, 0.1, 0.4, 0.3, 0.2, 0.1, 1, 0, 0, 0]);
  const b = geo.subdivide(a);
  assert.deepEqual([...b.joints.slice(12, 16)], [2, 10, 5, 12]);
  for (let i = 0; i < b.weights.length; i += 4)
    assert.ok(Math.abs(b.weights.slice(i, i + 4).reduce((a, b) => a + b) - 1) < 1e-6);
  const c = geo.mergeMeshes([a, geo.twist(a, 1)]);
  assert.deepEqual(geo.splitMesh(c, (i) => i).get(1).weights, a.weights);
  assert.equal(geo.weld(c).vertexCount, 3);
  assert.notEqual(geo.bend(a, 1e-8).weights, a.weights);
  assert.ok(Math.abs(geo.bend(a, 1e-8).position[6] + 5e-9) < 1e-14);
  a.weights[0] = -1;
  assert.throws(() => geo.deform(a, (v) => v));
});
test('area emission respects orientation, occlusion and sample density', () => {
  const bake = (sign, n, vis = 1) =>
    studio.bakeLighting(
      tri(),
      studio.areaSamples([0, 0, 1], [1, 0, 0], [0, sign, 0], [1, 0, 0], n),
      () => vis,
    )[0];
  assert.equal(bake(1, 4), 0);
  assert.ok(bake(-1, 4) > 0);
  assert.ok(Math.abs(bake(-1, 16) - 2 * bake(-1, 32, 0.5)) < 0.001);
});
test('simulation snapshots are independent and disposed with their kernel', async () => {
  const k = await studio.computeKernel(studio.motionKernel(-2), { requestAdapter: async () => null });
  const state = k.simulation(new Float32Array([0, 0, 1, 3]));
  state.advance(1);
  const snap = await state.snapshot();
  state.advance(0.5);
  assert.deepEqual([...snap], [1, 1, 1, 1]);
  assert.deepEqual([...(await state.snapshot())], [1.5, 1, 1, 0]);
  assert.throws(() => state.advance(-1));
  k.dispose();
  assert.throws(() => state.advance(1));
});
import { Scene3D, Camera3D } from '../dist/3d.js';
test('automatic scene buffers isolate rigid object motion, camera motion and cuts', () => {
  const scene = new Scene3D();
  scene.camera = new Camera3D(1);
  scene.camera.moveTo(0, 0, 5).lookAt(0, 0, 0);
  scene.box(0, 0, -2, 10).moveTo(0, 0, -7);
  const box = scene.box(0, 0, 0, 1);
  const pass = studio.motionPass(64, 64);
  const centre = 32 * 64 + 32,
    side = 32 * 64 + 12;
  const first = pass.capture(scene);
  assert.ok(Math.abs(first.depth[centre] - 4.5) < 1e-5);
  assert.ok(first.velocity.every((x) => Math.abs(x) < 1e-4));
  box.x = 0.25;
  const second = pass.capture(scene);
  assert.ok(Math.abs(second.velocity[centre * 2] - (32 * Math.sqrt(3) * 0.25) / 4.5) < 1e-4);
  assert.ok(Math.abs(second.velocity[side * 2]) < 1e-4);
  scene.camera.moveTo(0.5, 0, 5);
  assert.ok(pass.capture(scene).velocity[side * 2] < -1);
  pass.reset();
  assert.ok(pass.capture(scene).velocity.every((x) => Math.abs(x) < 1e-4));
});
test('particle overlays are repeatable when seeking and leave the source untouched', () => {
  const frame = { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4) };
  for (const kind of ['fire', 'smoke', 'rain', 'snow', 'dust', 'sparks']) {
    const layer = studio.particleLayer(kind, 50, 91);
    const first = layer(frame, 0.5);
    assert.ok(first.data.some(Boolean));
    assert.notDeepEqual(first.data, layer(frame, 1).data);
    assert.deepEqual(first.data, layer(frame, 0.5).data);
  }
  assert.ok(!frame.data.some(Boolean));
});
test('image passes preserve browser ImageData dimensions inherited from the prototype', () => {
  const pixels = Object.create({ width: 2, height: 2, data: new Uint8ClampedArray(16) });
  const result = studio.pipeline(
    studio.depthOcclusion(new Float32Array(4)),
    studio.velocityBlur(new Float32Array(8)),
  )(pixels, 0);
  assert.equal(result.width, 2);
  assert.equal(result.height, 2);
});
test('vertex cache ordering preserves oriented faces with fewer misses', () => {
  const g = geo.mergeMeshes([
    geo.subdivide(tri(), 2),
    geo.subdivide(
      geo.deform(tri(), (p) => ({ ...p, z: 1 })),
      2,
    ),
  ]);
  const orig = g.index.slice();
  for (let i = 0; i < 32; i++)
    g.index.set(orig.slice(((i % 2) * 16 + (i >> 1)) * 3, ((i % 2) * 16 + (i >> 1)) * 3 + 3), 3 * i);
  const result = geo.optimiseMesh(g, 6);
  const faces = (m) =>
    Array.from({ length: m.index.length / 3 }, (_, i) =>
      Array.from(m.index.slice(i * 3, i * 3 + 3), (v) => m.position.slice(3 * v, 3 * v + 3).join()).join('|'),
    ).sort();
  assert.deepEqual(faces(result.geometry), faces(g));
  assert.ok(result.after < result.before);
  assert.throws(() => geo.optimiseMesh(g, 2));
});
test('barycentric triangle projection handles face, edge and collapsed cases', () => {
  const a = [0, 0, 0],
    b = [1, 0, 0],
    c = [0, 1, 0];
  assert.deepEqual(geo.closestTriangle([0.25, 0.5, 2], a, b, c).weights, [0.25, 0.25, 0.5]);
  assert.deepEqual(geo.closestTriangle([1, 1, 0], a, b, c).position, [0.5, 0.5, 0]);
  assert.equal(geo.closestTriangle([0.5, 1, 0], a, b, b).distance, 1);
  assert.equal(geo.closestTriangle([3, 4, 0], a, a, a).distance, 5);
});
test('probe follows moving emitters and excludes its owner', () => {
  const s = new Scene3D(),
    box = s.box(2, 0, 0, 2, { color: '#ff0000' }).glow('#ff0000', 2);
  const read = () => studio.captureProbe(s.world, [0, 0, 0]);
  const first = read();
  assert.ok(studio.reflectionProbe(first)([1, 0, 0])[0] > 2);
  assert.ok(studio.diffuseProbe(first)([1, 0, 0])[0] > 0);
  assert.equal(studio.diffuseProbe(first)([-1, 0, 0])[0], 0);
  box.x = -2;
  assert.equal(studio.reflectionProbe(read())([1, 0, 0])[0], 0);
  assert.ok(studio.captureProbe(s.world, [0, 0, 0], [0, 0, 0], 4, box.obj).rgb.every((v) => !v));
});
test('offline player reconstructs the original Draco decoder byte for byte', async () => {
  const { playerWasmBytes } = await import('../scripts/wasm-bytes.mjs');
  const { readFileSync } = await import('node:fs');
  const { createRequire } = await import('node:module');
  const path = createRequire(import.meta.url).resolve('draco3d/draco_decoder.wasm');
  let load;
  playerWasmBytes.setup({
    onLoad(_, callback) {
      load = callback;
    },
  });
  const { contents } = load({ path });
  const { default: decoded } = await import(
    'data:text/javascript;base64,' + Buffer.from(contents).toString('base64')
  );
  assert.deepEqual(Buffer.from(decoded), readFileSync(path));
  assert.ok(WebAssembly.validate(decoded));
});
test('volume rays stop at surfaces and respond to time', () => {
  const f = { width: 16, height: 16, data: new Uint8ClampedArray(1024) };
  for (const kind of ['smoke', 'fire', 'cloud']) {
    const d = new Float32Array(256).fill(0.5),
      pass = studio.atmosphere(kind, d);
    assert.deepEqual(pass(f, 0).data, f.data);
    d.fill(10);
    assert.notDeepEqual(pass(f, 0).data, pass(f, 1).data);
  }
});
test('contact ray only darkens pixels behind a nearby blocker', () => {
  const frame = { width: 16, height: 16, data: new Uint8ClampedArray(1024).fill(255) };
  const d = new Float32Array(256).fill(1);
  d[8] = 0.92;
  const data = studio.contactShadows(d, [1, 0, 0], 60)(frame, 0).data;
  assert.ok(data[7 * 4] < 255);
  assert.equal(data[9 * 4], 255);
  assert.equal(data[7 * 4 + 3], 255);
});
import { checkProject } from '../dist/index.js';
test('project inspector can safely read shader graph outputs', () => {
  const box = { id: 'b', kind: 'box', name: 'Mesh', x: 0, y: 0, z: 0, shaderGraph: studio.starterGraph() };
  const project = {
    format: 'roar-project',
    version: 2,
    name: 'Graph',
    game: { mode: '3d', width: 800, height: 600, background: '#202030' },
    variables: {},
    assets: [],
    startScene: 's',
    scenes: [{ id: 's', name: 'Main', objects: [box] }],
  };
  assert.deepEqual(checkProject(project), []);
  box.shaderGraph.nodes = [null];
  assert.ok(checkProject(project).some((s) => s.includes('shader graph')));
});
test('dynamic diffuse bounce follows moving sources, shadow blockers and disposal',()=>{
 const s=new Scene3D();
 const wall=s.box(0,0,0,1,{color:'#ffffff'}).obj;
 const lamp=s.box(2,0,0,1).glow('#ff0000',3);
 const gi=studio.dynamicLighting(s.world);
 gi.update();
 const bright=wall.indirect[0];
 assert.ok(bright>0);assert.equal(wall.indirect[1],0);
 lamp.x=4;gi.update();assert.ok(wall.indirect[0]<bright&&wall.indirect[0]>0);
 s.box(2,0,0,1,{color:'#000000'});gi.update();assert.equal(wall.indirect[0],0);
 gi.dispose();assert.equal(wall.indirect,undefined);
});
test('motion snapshots skin and displacement without changing source positions',()=>{
 const s=new Scene3D();s.camera=new Camera3D(1);s.camera.moveTo(0,0,5).lookAt(0,0,0);
 const mesh=s.box(0,0,0,1).obj,g=mesh.geometry,original=g.position.slice();
 g.joints=new Uint16Array(g.vertexCount*4);g.weights=new Float32Array(g.vertexCount*4);
 for(let i=0;i<g.weights.length;i+=4)g.weights[i]=1;
 const bone=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
 mesh.skeleton={update(){},boneMatrices:bone};
 const pass=studio.motionPass(64,64),i=2*(32*64+32);
 pass.capture(s);bone[12]=.2;
 assert.ok(pass.capture(s).velocity[i]>2);
 mesh.deformPose=p=>{for(let j=0;j<p.length;j+=3)p[j]-=.2};
 assert.ok(pass.capture(s).velocity[i]<-2);
 assert.deepEqual(g.position,original);
});

test('capsule distance distinguishes a corner miss, tangent, through segment and sphere', () => {
  const p = (x, y, z) => ({ x, y, z }),
    min = p(-1, -1, -1),
    max = p(1, 1, 1);
  const corner = geo.capsuleRegion(p(1.4, 1.4, -2), p(1.4, 1.4, 2), 0.5);
  assert.equal(corner.mayOverlap(min, max), true);
  assert.equal(corner.intersects(min, max), false);
  assert.ok(geo.capsuleRegion(p(-4, 1.5, 0), p(4, 1.5, 0), 0.5).intersects(min, max));
  assert.ok(geo.capsuleRegion(p(-4, 4, 0), p(4, -4, 0), 0).intersects(min, max));
  assert.ok(geo.capsuleRegion(p(1, 1, 1), p(1, 1, 1), 0).intersects(min, max));
  assert.throws(() => corner.intersects(max, min));
});
test('loft caps face away from a concave section with independent seam normals', () => {
  const sections = [0, 1, 4].map((z) =>
    [
      [0, 0],
      [2, 0],
      [2, 1],
      [1, 1],
      [1, 2],
      [0, 2],
    ].map(([x, y]) => ({ x, y, z })),
  );
  const g = geo.loft(sections, { capStart: true, capEnd: true, distanceUV: true });
  assert.equal(g.vertexCount, 33);
  assert.equal(g.index.length, 96);
  assert.equal(g.uv[14], 0.25);
  assert.deepEqual(g.normal.slice(0, 3), g.normal.slice(18, 21));
  assert.equal(g.normal[21 * 3 + 2], -1);
  assert.equal(g.normal[27 * 3 + 2], 1);
  assert.throws(() => geo.loft(sections, { closed: false, capStart: true }));
  sections[0][1].z = 0.3;
  assert.throws(() => geo.loft(sections, { capStart: true }), /planar/);
});
test('outline glyph holes stay open when queried through a static triangle octree', () => {
  const glyph = {
    advance: 1.2,
    profiles: [
      {
        outer: [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
        holes: [
          [
            [0.2, 0.2],
            [0.2, 0.8],
            [0.8, 0.8],
            [0.8, 0.2],
          ],
        ],
      },
    ],
  };
  const g = geo.outlineText('OO', { O: glyph }, 1, 0.25),
    tree = geo.triangleOctree(g);
  const ray = (x) => tree.ray({ x, y: 0.5, z: 1 }, { x: 0, y: 0, z: -3 });
  assert.equal(ray(0.5), null);
  assert.equal(ray(1.7), null);
  assert.equal(ray(0.1).distance, 0.75);
  g.position.fill(0);
  assert.equal(ray(1.3).distance, 0.75);
  assert.throws(() => geo.outlineText('X', { O: glyph }));
  assert.throws(() => tree.ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }));
});
test('procedural fields validate parameters, preserve repeatability and linear colour', () => {
  const a = geo.gradientNoise(13),
    b = geo.gradientNoise(13);
  assert.equal(a(0.2, -3, 0.7), b(0.2, -3, 0.7));
  assert.equal(a(1, 2, 3), 0);
  assert.throws(() => geo.gradientNoise(new Uint8Array(256)));
  const f = geo.simplexField(() => 0.33);
  assert.ok(Number.isFinite(f(1, 2, 3, 4)));
  assert.throws(() => geo.simplexField(() => 1));
  assert.throws(() => geo.halton(1, 1));
  assert.deepEqual(geo.jitter(2), [
    [0.5, 1 / 3],
    [0.25, 2 / 3],
  ]);
  const rgb = [1.23, -0.2, 0.4];
  const converted = geo.convertGamut(geo.convertGamut(rgb, 'srgb', 'p3'), 'p3', 'srgb');
  converted.forEach((v, i) => assert.ok(Math.abs(v - rgb[i]) < 1e-8));
  const ramp = geo.colourRamp(
    [
      [0, 0],
      [1, 0xffffff],
    ],
    4,
  );
  assert.deepEqual(ramp(0.51), [0.5, 0.5, 0.5]);
  assert.throws(() =>
    geo.colourRamp([
      [0, 0],
      [0, 1],
      [1, 2],
    ]),
  );
  assert.deepEqual(geo.hsvToRgb(-1, 1, 1), [1, 0, 0]);
});
test('offset projection keeps UVs within the texture and hull bounds reject outside points', () => {
  const g = geo.surface((u, v) => ({ x: 4 * u - 2, y: 4 * v - 2, z: 0 }), 1, 1);
  const decal = geo.decal(g, {
    centre: [0.4, 0, 0],
    half: [0.5, 1, 0.5],
    axes: [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
  });
  assert.ok(decal.uv.length && decal.uv.every((v) => v >= 0 && v <= 1));
  const region = geo.convexRegion(
    [
      [0, 0, 0],
      [0, 1, 0],
      [1, 0, 0],
      [0, 0, 1],
    ].map(([x, y, z]) => ({ x, y, z })),
  );
  assert.equal(region.contains({ x: 0.2, y: 0.2, z: 0.2 }), true);
  assert.equal(region.contains({ x: 0.4, y: 0.4, z: 0.4 }), false);
  assert.throws(() => geo.boxGrid({ x: 1, y: 1, z: 1 }, [0, 1, 2]));
});

test('curve frames preserve sections, wrap negative offsets and never accumulate edits',async()=>{
 const path=geo.bezier([{x:0,y:0},{x:3,y:0}]);
 const mod=geo.curveModifier(path,{span:1});
 const source=tri(),saved=source.position.slice();
 const first=mod.apply(source);
 assert.equal(first.position[3],3);
 assert.equal(Math.hypot(...first.position.slice(6)),1);
 assert.deepEqual(first.uv,source.uv);
 assert.notEqual(first.uv,source.uv);
 assert.deepEqual(source.position,saved);
 const worker=await mod.compute();
 try{
 assert.equal(worker.backend,'cpu');
 assert.deepEqual((await worker.apply(source,.25)).position,mod.apply(source,.25).position);
 }finally{worker.dispose()}
 await assert.rejects(worker.apply(source),/disposed/);
 const circle=geo.curveModifier(geo.helix(1,0,1),{closed:true,span:1});
 const p={x:0,y:.3,z:.2};
 assert.ok(circle.point(p,-.25).distanceTo(circle.point(p,.75))<1e-6);
 assert.throws(()=>geo.curveModifier(path,{closed:true}));
 assert.throws(()=>geo.curveModifier(path,{span:0}));
 assert.throws(()=>mod.apply(source,NaN));
});

test('edge reduction respects fixed boundaries, skin channels and winding',()=>{
 const g=geo.surface((u,v)=>({x:u,y:v,z:0}),8,8);
 g.joints=new Uint16Array(g.vertexCount*4);
 g.weights=new Float32Array(g.vertexCount*4);
 for(let i=0;i<g.vertexCount;i++){g.joints[4*i]=i;g.weights[4*i]=1}
 g.normalUv=g.uv.map(x=>1-x);
 const out=geo.reduceMesh(g,55);
 assert.equal(out.vertexCount,55);
 assert.equal(g.vertexCount,81);
 const kept=new Set();
 for(let i=0;i<out.vertexCount;i++){
 const id=out.joints[4*i];kept.add(id);
 assert.equal(out.weights[4*i],1);
 assert.equal(out.normalUv[2*i],g.normalUv[id*2]);
 assert.equal(out.normal[i*3+2],1);
 }
 for(let i=0;i<81;i++)if(i%9===0||i%9===8||i<9||i>=72)assert.ok(kept.has(i));
 assert.throws(()=>geo.reduceMesh(g,2));
 assert.equal(geo.reduceMesh(tri(),3).vertexCount,3);
});

import { districtPlan, createDistrict, streetBatch, treeSites } from '../dist/landscape.js';
test('district layout is reproducible and rejects impossible dimensions', () => {
  const a = districtPlan({ seed: 99 });
  assert.deepEqual(a, districtPlan({ seed: 99 }));
  assert.notDeepEqual(a, districtPlan({ seed: 98 }));
  assert.equal(a.batches.get('tower').length, 24);
  assert.throws(() => districtPlan({ blocksX: 0 }), RangeError);
  assert.throws(() => treeSites({}, -1, 0, 1), RangeError);
  assert.throws(() => streetBatch('bench', [{ x: 0, y: 0, z: 2, width: -1 }]), RangeError);
});
test('district owns one coloured indexed mesh per family and releases it once', () => {
  const scene = new Scene3D(), released = [];
  scene.game = { renderer: { disposeGeometry: g => released.push(g) } };
  const district = createDistrict(scene);
  assert.equal(district.actors.size, 11);
  for (const actor of district.actors.values()) {
    const g = actor.obj.geometry;
    assert.ok(g.index.every(i => i < g.position.length / 3));
    assert.equal(g.normal.length, g.position.length);
    assert.equal(g.color.length, g.position.length);
    assert.equal(g.uv.length * 3, g.position.length * 2);
    assert.ok(g.position.every(Number.isFinite));
  }
  district.dispose();
  district.dispose();
  assert.equal(scene.actors.length, 0);
  assert.equal(released.length, 11);
});
test('stroke distances count only visible paths between pairs and retain continuous dash phase', () => {
  const p = [0, 3, 10, 14].map(x => ({ x, y: 0, z: 0 }));
  const s = geo.strokeMesh(p, { pairs: true, dash: 2, gap: 2 });
  assert.equal(s.length, 7);
  assert.equal(s.segments[1].from, 3);
  assert.deepEqual([...new Set(s.geometry.position.filter((_, i) => i % 3 === 0))], [0, 2, 11, 13]);
  assert.equal(geo.strokeMesh([p[0], p[0]]).geometry.position.length, 0);
  assert.throws(() => geo.strokeMesh(p.slice(1), { pairs: true }), RangeError);
  assert.throws(() => geo.strokeMesh(p, { dash: 0 }), RangeError);
});
test('wire edges deduplicate coincident unindexed triangle seams', () => {
  const g = new geo.Geometry(Float32Array.from([0,0,0, 1,0,0, 0,1,0, 0,1,0, 1,0,0, 1,1,0]));
  assert.equal(geo.wirePairs(g).length, 10);
});
