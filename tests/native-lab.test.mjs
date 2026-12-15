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
test('EXR reads planar half-floats by channel name and checks scan offsets', () => {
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
