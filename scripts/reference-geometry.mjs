import { readFileSync } from 'node:fs';
// Numerical contracts only. Preserve different triangulations where the resulting surface agrees.
import * as geo from '../dist/geometry.js';
export async function compareGeometry(T, check, file) {
  const xyz = (...args) => new T.Vector3(...args);
  const range = Array.from({ length: 17 }, (_, i) => i / 16);
  const close = (a, b, eps = 1e-6) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) <= eps);
  const target = xyz();
  await check('curves/CurveExtras', ({ HeartCurve, HelixCurve }, ok) => {
    for (const [ref, native] of [
      [new HeartCurve(2), geo.heartPath(2)],
      [new HelixCurve(), geo.helix(30, 150, 5)],
    ]) {
      for (const t of range) ok(native.getPoint(t).distanceTo(ref.getPoint(t)) < 1e-10);
    }
  });
  await check('geometries/ParametricFunctions', (ref, ok) => {
    for (const [name, patch] of Object.entries(geo.patches))
      for (const u of range)
        for (const v of range) {
          ref[name === 'mobiusTube' ? 'mobius3d' : name](u, v, target);
          ok(patch(u, v).distanceTo(target) < 1e-10);
        }
  });
  await check('geometries/ParametricGeometry', ({ ParametricGeometry }, ok) => {
    for (const [w, h] of [
      [1, 1],
      [7, 13],
      [16, 11],
    ]) {
      const shape = (u, v) => xyz(u, v, Math.sin(u * v * 3));
      const r = new ParametricGeometry((u, v, p) => p.copy(shape(u, v)), w, h),
        g = geo.surface(shape, w, h);
      ok(close(g.position, r.attributes.position.array));
      ok(close(g.uv, r.attributes.uv.array));
      const ids = r.index.array;
      ok(g.index.length === ids.length);
      for (let i = 0; i < ids.length; i += 3)
        ok(
          [0, 1, 2].some((offset) =>
            [0, 1, 2].every((j) => ids[i + j] === g.index[i + ((j + offset) % 3)]),
          ),
        );
    }
  });
  function segments(p) {
    const key = (i) => Array.from(p.slice(i, i + 3), (x) => Math.round(x * 1e5)).join(',');
    const lines = [];
    for (let i = 0; i < p.length; i += 6) lines.push([key(i), key(i + 3)].sort().join(':'));
    return lines.sort().join('|');
  }
  await check('geometries/BoxLineGeometry', ({ BoxLineGeometry }, ok) => {
    for (const div of [
      [1, 1, 1],
      [2, 3, 5],
      [9, 2, 4],
    ]) {
      const r = new BoxLineGeometry(3, 4, 7, ...div),
        g = geo.boxGrid(xyz(3, 4, 7), div);
      ok(segments(r.attributes.position.array) === segments(g.position));
    }
  });
  function area(p, index) {
    const at = (i) => xyz().fromArray(p, 3 * (index ? index[i] : i));
    let sum = 0;
    for (let i = 0; i < (index?.length ?? p.length / 3); i += 3)
      sum += new T.Triangle(at(i), at(i + 1), at(i + 2)).getArea();
    return sum;
  }
  const cloud = [xyz(0, 0, 0), xyz(1, 0, 0), xyz(0, 2, 0), xyz(0, 0, 3), xyz(0.1, 0.1, 0.1), xyz(1, 1, 1)];
  await check('geometries/ConvexGeometry', ({ ConvexGeometry }, ok) => {
    for (const points of [cloud, cloud.slice(0, 4), cloud.slice().reverse()]) {
      const ref = new ConvexGeometry(points),
        g = geo.hull(points);
      ok(Math.abs(area(ref.attributes.position.array) - area(g.position, g.index)) < 1e-6);
      ok(ref.attributes.position.count === g.index.length);
    }
  });
  await check('math/ConvexHull', ({ ConvexHull }, ok) => {
    const r = new ConvexHull().setFromPoints(cloud),
      g = geo.convexRegion(cloud);
    for (const u of range)
      for (const v of range) {
        const p = xyz(1.2 * u - 0.1, v * 2.1, 0.123);
        ok(g.contains(p) === r.containsPoint(p));
      }
  });
  await check('geometries/LoftGeometry', ({ LoftGeometry }, ok) => {
    const rings = [0, 0.3, 2].map((z) =>
      [
        [0, 0],
        [2, 0],
        [2, 1],
        [0, 1],
      ].map(([x, y]) => xyz(x, y, z)),
    );
    for (const options of [
      { closed: false },
      {},
      { capStart: true },
      { capEnd: true },
      { capStart: true, capEnd: true },
    ]) {
      const ref = new LoftGeometry(rings, options),
        g = geo.loft(rings, { ...options, distanceUV: true });
      const n = (options.closed === false ? 4 : 5) * 3;
      ok(close(g.position.slice(0, n * 3), ref.attributes.position.array.slice(0, n * 3)));
      ok(close(g.uv.slice(0, n * 2), ref.attributes.uv.array.slice(0, n * 2)));
      ok(Math.abs(area(ref.attributes.position.array, ref.index.array) - area(g.position, g.index)) < 1e-6);
      ok(ref.index.count === g.index.length);
    }
  });
  await check('geometries/RoundedBoxGeometry', ({ RoundedBoxGeometry }, ok) => {
    for (const segments of [1, 2, 4])
      for (const radius of [0.1, 0.4, 1]) {
        const r = new RoundedBoxGeometry(2, 3, 4, segments, radius),
          g = geo.roundedBox(xyz(2, 3, 4), radius, segments);
        r.computeBoundingBox();
        ok(g.min.distanceTo(r.boundingBox.min) < 1e-6 && g.max.distanceTo(r.boundingBox.max) < 1e-6);
        ok(g.index.length === r.attributes.position.count);
        const inner = xyz(1 - radius, 1.5 - radius, 2 - radius);
        for (const p of [g.position, r.attributes.position.array]) {
          let worst = 0;
          for (let i = 0; i < p.length; i += 3) {
            const q = xyz().fromArray(p, i);
            worst = Math.max(
              worst,
              Math.abs(q.distanceTo(q.clone().clamp(inner.clone().negate(), inner)) - radius),
            );
          }
          ok(worst < 1e-5);
        }
      }
  });
  await check('geometries/DecalGeometry', ({ DecalGeometry }, ok) => {
    const plane = new T.PlaneGeometry(4, 4),
      mesh = new T.Mesh(plane);
    const native = new geo.Geometry(plane.attributes.position.array.slice(), {
      index: plane.index.array.slice(),
    });
    for (const x of [0, 0.4, 1.8, 3]) {
      const r = new DecalGeometry(mesh, xyz(x, 0, 0), new T.Euler(), xyz(1, 2, 1));
      const g = geo.decal(
        native,
        {
          centre: [x, 0, 0],
          half: [0.5, 1, 0.5],
          axes: [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
          ],
        },
        0,
      );
      ok(Math.abs(area(r.attributes.position.array) - area(g.position, g.index)) < 1e-5);
      ok(g.uv.every((v) => v >= 0 && v <= 1));
    }
  });
  await check('math/Capsule', ({ Capsule }, ok) => {
    const box = new T.Box3(xyz(-1, -1, -1), xyz(1, 1, 1));
    for (const t of range)
      for (const v of range) {
        const a = xyz(t * 6 - 3, -2, v * 4),
          b = xyz(t * 3, 1, v * 4 - 1);
        const ref = new Capsule(a, b, 0.5),
          n = geo.capsuleRegion(a, b, 0.5);
        ok(ref.intersectsBox(box) === n.mayOverlap(box.min, box.max));
        ok(n.centre().distanceTo(ref.getCenter(target)) < 1e-10);
      }
  });
  await check('math/Halton', ({ halton, haltonSequence }, ok) => {
    for (const base of [2, 3, 5, 13, 37]) {
      for (const i of [0, 1, 3, 19, 127, 1024, 123456789])
        ok(Math.abs(halton(i, base) - geo.halton(i, base)) < 1e-12);
      ok(close(geo.jitter(50, base, 7).flat(), haltonSequence(base, 7, 50).flat(), 1e-12));
    }
  });
  await check('math/ColorConverter', ({ ColorConverter }, ok) => {
    for (const h of [-0.15, ...range, 1.25])
      for (const s of [0, 0.3, 1])
        for (const v of [0, 0.7, 1]) {
          const color = ColorConverter.setHSV(new T.Color(), h, s, v),
            rgb = geo.hsvToRgb(h, s, v);
          ok(close(color.toArray(), rgb, 1e-10));
          const ref = ColorConverter.getHSV(color, {});
          ok(close(geo.rgbToHsv(...rgb), [ref.h, ref.s, ref.v], 1e-10));
        }
  });
  await check('math/ColorSpaces', (mod, ok) => {
    for (const v of range) {
      const input = [v, 1 - v, 0.54 - v];
      const ref = xyz(...input)
        .applyMatrix3(mod.LinearDisplayP3ColorSpaceImpl.toXYZ)
        .applyMatrix3(mod.LinearRec2020ColorSpaceImpl.fromXYZ);
      ok(close(geo.convertGamut(input, 'p3', 'rec2020'), ref.toArray(), 2e-6));
    }
  });
  await check('math/Lut', ({ Lut }, ok) => {
    const map = [
      [0, 0x005588],
      [0.4, 0x22ee33],
      [1, 0xffaa55],
    ];
    const lut = new Lut();
    lut.addColorMap('roar', map);
    lut.setColorMap('roar', 32).setMin(-2).setMax(4);
    const native = geo.colourRamp(map, 32, -2, 4);
    for (let i = -50; i < 100; i++) ok(close(native(i / 20), lut.getColor(i / 20).toArray()));
  });
  await check('math/ImprovedNoise', ({ ImprovedNoise }, ok) => {
    // Supply the reference lattice only during comparison. The native default uses a seeded shuffle.
    const source = readFileSync(file('math/ImprovedNoise'), 'utf8');
    const lattice = JSON.parse(source.match(/const _p\s*=\s*(\[[\d,\s]+\])/)[1]);
    const native = geo.gradientNoise(lattice),
      ref = new ImprovedNoise();
    for (const t of range)
      for (const v of range) {
        const p = [v * 21 - 9.01, t * 3.1, -0.17 + v * t];
        ok(Math.abs(native(...p) - ref.noise(...p)) < 1e-10);
      }
  });
  await check('math/SimplexNoise', ({ SimplexNoise }, ok) => {
    const random = () => {
      let state = 54321;
      return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
    };
    const native = geo.simplexField(random()),
      ref = new SimplexNoise({ random: random() });
    for (const t of range)
      for (const v of range) {
        const p = [v * 17.31 - 4.79, t * 5.71, -0.17 + v * t, t * 0.92 - 1.13];
        for (const [i, method] of ['noise', 'noise3d', 'noise4d'].entries()) {
          const q = p.slice(0, i + 2);
          ok(Math.abs(native(...q) - ref[method](...q)) < 1e-10);
        }
      }
  });
  await check('geometries/TextGeometry', ({ TextGeometry }, ok) => {
    const outline = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      hole = [
        [0.2, 0.2],
        [0.2, 0.8],
        [0.8, 0.8],
        [0.8, 0.2],
      ];
    const glyphs = { O: { advance: 1.25, profiles: [{ outer: outline, holes: [hole] }] } };
    const font = {
      generateShapes(text, size) {
        return Array.from(text, (_, i) => {
          const path = (ring) => ring.map(([x, y]) => new T.Vector2(size * (x + i * 1.25), size * y));
          const shape = new T.Shape(path(outline));
          shape.holes.push(new T.Path(path(hole)));
          return shape;
        });
      },
    };
    for (const size of [0.25, 1, 4]) {
      const ref = new TextGeometry('OO', { size, font, depth: 0.25, bevelEnabled: false }),
        n = geo.outlineText('OO', glyphs, size, 0.25);
      ref.computeBoundingBox();
      ok(n.max.distanceTo(ref.boundingBox.max) < 1e-6);
      ok(Math.abs(area(ref.attributes.position.array) - area(n.position, n.index)) < 1e-4);
    }
  });
  await check('geometries/TeapotGeometry', ({ TeapotGeometry }, ok) => {
    // Roar uses its own silhouette. Compare size response and record the actual envelope difference.
    const scale = (size) => {
      const r = new TeapotGeometry(size, 8),
        g = geo.teapot(size, 8);
      r.computeBoundingBox();
      return [
        r.boundingBox.getSize(xyz()).toArray(),
        [g.max.x - g.min.x, g.max.y - g.min.y, g.max.z - g.min.z],
      ];
    };
    const unit = scale(1),
      large = scale(3);
    ok(
      close(
        large[1].map((v, i) => v / unit[1][i]),
        large[0].map((v, i) => v / unit[0][i]),
        1e-5,
      ),
    );
    console.log('Teapot extents (reference, Roar)', unit);
  });
  await check('math/Octree', ({ Octree }, ok) => {
    const plane = new T.PlaneGeometry(6, 4, 8, 8),
      tree = new Octree(),
      p = plane.attributes.position.array,
      index = plane.index.array;
    const vertex = (i) => xyz().fromArray(p, index[i] * 3);
    for (let i = 0; i < index.length; i += 3)
      tree.addTriangle(new T.Triangle(vertex(i), vertex(i + 1), vertex(i + 2)));
    tree.build();
    const native = geo.triangleOctree(new geo.Geometry(p, { index }));
    for (const u of range)
      for (const v of range) {
        const o = xyz(8 * u - 4.01, v * 5 - 2.6, 2),
          d = xyz(0.1, 0.01, -1).normalize();
        const a = tree.rayIntersect(new T.Ray(o, d)),
          b = native.ray(o, d);
        ok(Boolean(a) === Boolean(b));
        if (a) ok(b.point.distanceTo(a.position) < 1e-8 && Math.abs(b.distance - a.distance) < 1e-8);
      }
  });
}
