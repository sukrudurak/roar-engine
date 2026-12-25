import * as geo from '../dist/geometry.js';
export async function compareModifiers(T, check) {
  for (const name of ['CurveModifier', 'CurveModifierGPU']) {
    await check('modifiers/' + name, ({ Flow }, ok) => {
      const reference = new Flow(new T.Mesh(new T.BoxGeometry(), new T.MeshBasicMaterial()));
      const controls = [new T.Vector3(), new T.Vector3(2, 3, 1), new T.Vector3(5, 0, 0)];
      const path = geo.bezier(controls),
        modifier = geo.curveModifier(path, { span: 1 });
      reference.updateCurve(0, new T.QuadraticBezierCurve3(...controls));
      ok(Math.abs(reference.curveLengthArray[0] - path.getLength()) < 0.0001);
      const { width, data } = reference.splineTexture.image;
      // Compare Roar's centreline with the half-float positions used by each reference shader.
      let offset = 0;
      for (const shift of [0, 0.25, -0.125]) {
        reference.moveAlongCurve(shift);
        offset += shift;
        const uniform = reference.uniforms.pathOffset;
        ok((uniform.value ?? uniform) === offset);
        for (let j = 0; j <= 64; j++) {
          const i = (j / 128 + offset) * width;
          const expected = new T.Vector3(
            ...[0, 1, 2].map((k) => T.DataUtils.fromHalfFloat(data[i * 4 + k])),
          );
          ok(modifier.point({ x: j / 128, y: 0, z: 0 }, offset).distanceTo(expected) < 0.005);
        }
      }
      reference.splineTexture.dispose();
    });
  }
  await check('modifiers/SimplifyModifier', async ({ SimplifyModifier }, ok) => {
    for (const count of [8, 18, 26]) {
      const ref = new T.PlaneGeometry(2, 2, 8, 8);
      const source = new geo.Geometry(ref.attributes.position.array.slice(), {
        index: ref.index.array.slice(),
        uv: ref.attributes.uv.array.slice(),
      });
      const a = await new SimplifyModifier().modify(ref, count),
        b = geo.reduceMesh(source, source.vertexCount - count);
      const measures = (p, idx) => {
        let area = 0;
        for (let i = 0; i < idx.length; i += 3) {
          const [x, y, z] = Array.from(idx.slice(i, i + 3), (j) => new T.Vector3().fromArray(p, j * 3));
          const signed = y.sub(x).cross(z.sub(x)).z / 2;
          ok(signed > 0);
          area += signed;
        }
        return area;
      };
      ok(b.vertexCount === source.vertexCount - count);
      ok(a.index.count < ref.index.count && b.index.length < source.index.length);
      ok(
        Math.abs(measures(a.attributes.position.array, a.index.array) - measures(b.position, b.index)) <
          1e-6,
      );
      ok(b.uv.every((v, i) => v === 0.5 + 0.5 * b.position[3 * Math.floor(i / 2) + (i % 2)]));
    }
  });
}
