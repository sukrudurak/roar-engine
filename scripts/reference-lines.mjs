import { strokeMesh, wirePairs, Geometry } from '../dist/geometry.js';
export async function compareLines(T, check) {
  const coords = [0, 0, 0, 3, 0, 0, 3, 4, 0, 3, 4, 2];
  const points = Array.from({ length: 4 }, (_, i) => new T.Vector3().fromArray(coords, i * 3));
  const index = [0, 1, 2, 0, 2, 3];
  const mesh = new T.BufferGeometry()
    .setAttribute('position', new T.Float32BufferAttribute(coords, 3))
    .setIndex(index);
  const wire = wirePairs(new Geometry(Float32Array.from(coords), { index: Uint16Array.from(index) }));
  function compare(g, native, ok, distances = false) {
    const a = g.attributes;
    ok(a.instanceStart.count === native.segments.length);
    native.segments.forEach(({ start, end, from, to }, i) => {
      for (const [attr, p] of [
        [a.instanceStart, start],
        [a.instanceEnd, end],
      ]) {
        ok(attr.getX(i) === p.x && attr.getY(i) === p.y && attr.getZ(i) === p.z);
      }
      if (distances) {
        ok(a.instanceDistanceStart.getX(i) === Math.fround(from));
        ok(a.instanceDistanceEnd.getX(i) === Math.fround(to));
      }
    });
  }
  const samples = [];
  for (const [name, pts, pairs] of [
    ['LineGeometry', points, false],
    ['LineSegmentsGeometry', points, true],
    ['WireframeGeometry2', wire, true],
  ]) {
    await check('lines/' + name, (mod, ok) => {
      const g = name === 'WireframeGeometry2' ? new mod[name](mesh) : new mod[name]().setPositions(coords);
      const native = strokeMesh(pts, { pairs });
      compare(g, native, ok);
      samples.push([g, native]);
    });
  }
  await check('lines/LineMaterial', ({ LineMaterial }, ok) => {
    const m = new LineMaterial({
      worldUnits: true,
      linewidth: 0.5,
      dashed: true,
      dashSize: 2,
      gapSize: 1,
      dashOffset: 1,
    });
    const { geometry: g } = strokeMesh(
      [
        { x: 0, y: 0, z: 0 },
        { x: 6, y: 0, z: 0 },
      ],
      { width: 0.5, dash: 2, gap: 1, offset: 1 },
    );
    ok(g.max.y - g.min.y === m.linewidth);
    const xs = [...new Set(g.position.filter((_, i) => i % 3 === 0))].sort((a, b) => a - b);
    ok(xs.length === 6);
    for (let i = 0; i < 60; i++) {
      const x = (i + 0.5) / 10;
      const visible = (x * m.dashScale + m.dashOffset) % (m.dashSize + m.gapSize) < m.dashSize;
      ok(visible === xs.some((v, j) => j % 2 === 0 && x > v && x < xs[j + 1]));
    }
  });
  for (const prefix of ['lines/', 'lines/webgpu/']) {
    for (const [i, name] of ['Line2', 'LineSegments2', 'Wireframe'].entries()) {
      await check(prefix + name, (mod, ok) => {
        const [g, native] = samples[i];
        g.deleteAttribute('instanceDistanceStart');
        g.deleteAttribute('instanceDistanceEnd');
        const line = new mod[name](g);
        line.computeLineDistances();
        compare(line.geometry, native, ok, true);
      });
    }
  }
}
