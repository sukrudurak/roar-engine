import { TerrainField, treeSites, districtPlan, streetBatch, streetModel } from '../dist/landscape.js';
export async function compareGenerators(T, check) {
  const placements = [
    { x: 4, y: 0, z: -8, yaw: 90 },
    { x: -9, y: 1, z: 3, yaw: -30 },
  ];
  const matrices = placements.map(({ x, y, z, yaw }) =>
    new T.Matrix4().makeRotationY((yaw * Math.PI) / 180).setPosition(x, y, z),
  );
  const close = (x, y) => Math.abs(x - y) < 1e-5;
  const city = 'generators/city/';
  const models = {
    Bench: 'bench',
    Car: 'car',
    Person: 'person',
    Hydrant: 'hydrant',
    Sidewalk: 'pavement',
    StreetTree: 'tree',
    Streetlight: 'lamp',
    Trafficlight: 'signal',
    Trashcan: 'bin',
  };
  for (const [name, kind] of Object.entries(models)) {
    const key = name + 'Generator';
    await check(city + key, (mod, ok) => {
      const generator = new mod[key]();
      const cars = matrices.map((matrix) => ({ matrix, color: 0xf5c518 }));
      const group = generator.build(kind === 'car' ? cars : matrices);
      const reference = group.geometry ? group : group.children[0];
      const batch = streetBatch(kind, placements);
      const groups = kind === 'person' ? group.children : [reference];
      ok(groups.reduce((n, m) => n + m.count, 0) === batch.count);
      for (let i = 0; i < batch.count; i++) {
        for (const k of [12, 13, 14])
          ok(
            close(
              kind === 'person'
                ? groups[i].instanceMatrix.array[k]
                : reference.instanceMatrix.array[i * 16 + k],
              batch.instanceMatrix[i * 16 + k],
            ),
          );
        // Pedestrian height varies independently of placement.
        if (kind !== 'person')
          for (const k of [0, 2, 8, 10])
            ok(
              close(
                kind === 'person'
                  ? groups[i].instanceMatrix.array[k]
                  : reference.instanceMatrix.array[i * 16 + k],
                batch.instanceMatrix[i * 16 + k],
              ),
            );
      }
      reference.geometry.computeBoundingBox();
      ok(close(reference.geometry.boundingBox.min.y, batch.geometry.min.y));
      if (kind === 'person' || kind === 'signal')
        ok(close(reference.geometry.boundingBox.max.y, batch.geometry.max.y));
      generator.dispose?.();
    });
  }
  await check(city + 'InstancedMeshGenerator', ({ createInstances, updateInstances }, ok) => {
    const reference = createInstances(new T.BoxGeometry(), new T.MeshBasicMaterial(), 2, 'test');
    for (const n of [2, 0, 1]) {
      updateInstances(reference, matrices.slice(0, n));
      const native = streetBatch('bench', placements.slice(0, n));
      ok(reference.count === native.count && reference.visible === native.visible);
      ok(native.instanceMatrix.every((value, i) => close(value, reference.instanceMatrix.array[i])));
    }
  });
  await check(city + 'CityGeneratorUtils', ({ part }, ok) => {
    const { geometry, zones } = streetModel('bench');
    const m = new T.BufferGeometry()
      .setAttribute('position', new T.BufferAttribute(geometry.position.slice(), 3))
      .setIndex(Array.from(geometry.index));
    for (const code of new Set(zones)) {
      const attr = part(m, code).attributes.partId;
      ok(attr.count === zones.length);
      ok(zones.every((z, i) => z !== code || z === attr.getX(i)));
    }
  });
  await check(city + 'SkyscraperGenerator', ({ SkyscraperGenerator }, ok) => {
    for (const height of [60, 120]) {
      const reference = new SkyscraperGenerator({ totalHeight: height, seed: 1 }).build();
      reference.geometry.computeBoundingBox();
      const tower = streetBatch('tower', [{ x: 0, y: 0, z: 0, height }]);
      const actual = tower.geometry.max.y * tower.instanceMatrix[5];
      ok(Math.abs(reference.geometry.boundingBox.max.y - actual) < 4);
    }
  });
  await check('generators/CityGenerator', ({ CityGenerator }, ok) => {
    for (const blocksX of [1, 2]) {
      const spec = { seed: 77, blocksX, blocksZ: 1, lotsX: 2, lotsZ: 1, lot: 30, street: 18 };
      const ref = new CityGenerator(spec),
        plan = districtPlan(spec);
      ref.build();
      ok(plan.width === ref.layout.cityW && plan.depth === ref.layout.cityD);
      ok(ref.towers.length === plan.batches.get('tower').length);
      ref.dispose();
    }
  });
  const params = { size: 40, segments: 16, seed: 7 };
  let terrain;
  await check('generators/TerrainGenerator', ({ TerrainGenerator }, ok) => {
    terrain = new TerrainGenerator(params);
    terrain.build();
    // Feed identical height samples to both interpolators. Compare at grid points and along edges.
    const field = new TerrainField({
      ...params,
      detail: params.segments,
      height: (x, z) => terrain.sampleHeight(x, z),
    });
    for (let i = 0; i <= 32; i++)
      for (let j = 0; j <= 16; j++) {
        const x = (40 * i) / 32 - 20,
          z = (40 * j) / 16 - 20;
        ok(close(field.heightAt(x, z), terrain.sampleHeight(x, z)));
      }
  });
  await check('generators/ForestGenerator', ({ ForestGenerator }, ok) => {
    const field = new TerrainField({ size: 40, detail: 16, height: () => 0, seed: 7 });
    for (const count of [4, 9]) {
      const ref = new ForestGenerator({
        count,
        seed: 7,
        altitudeMin: -1,
        altitudeMax: 2,
        minSlope: -1,
        sink: 0,
      });
      const mesh = ref.build({
        parameters: params,
        minY: -1,
        maxY: 1,
        sampleHeight: () => 0,
        sampleSlope: () => 1,
      }).children[0];
      const sites = treeSites(field, count, -1, 1);
      ok(mesh.count === sites.length);
      sites.forEach((p, i) =>
        ok(
          close(p.y, mesh.instanceMatrix.array[16 * i + 13]) && Math.abs(p.x) <= 20 && Math.abs(p.z) <= 20,
        ),
      );
      ref.dispose();
    }
    terrain.dispose();
  });
  await check('generators/TreeGenerator', ({ TreeGenerator }, ok) => {
    const plant = (seed) => new TreeGenerator().setSeed(seed).setLevels(2).build().geometry;
    const ref = plant(8),
      g = streetModel('tree', 8).geometry;
    ref.computeBoundingBox();
    ok(close(ref.boundingBox.min.y, g.min.y));
    // Same-seed repeatability and seed sensitivity, allowing distinct native topology.
    for (const seed of [8, 9]) {
      const a = plant(seed).attributes.position.array,
        b = streetModel('tree', seed).geometry.position;
      const same = (x, y) => x.length === y.length && x.every((v, i) => v === y[i]);
      ok(same(a, ref.attributes.position.array) === (seed === 8) && same(b, g.position) === (seed === 8));
    }
  });
}
