import { Vec3 } from './math';

/** Rotation-minimising frames with the residual twist distributed along a closed path. */
export function transport(centres: Vec3[], closed: boolean) {
  const segments = centres.length - 1;
  const tangents = centres.map((p, i) => {
    if (![p.x, p.y, p.z].every(Number.isFinite)) throw RangeError('Invalid sweep point');
    if (i && p.distanceTo(centres[i - 1]) < 1e-9) throw RangeError('Repeated sweep point');
    const a = centres[i - 1] ?? (closed ? centres[segments - 1] : p);
    const b = centres[i + 1] ?? (closed ? centres[1] : p);
    const t = b.clone().sub(a);
    if (t.length() < 1e-9) throw RangeError('Undefined sweep tangent');
    return t.normalize();
  });
  const frames: Vec3[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = tangents[i];
    let x = Math.abs(t.x) < 0.9 ? new Vec3(1, 0, 0) : new Vec3(0, 1, 0);
    if (i) {
      const prev = tangents[i - 1],
        sum = 1 + prev.dot(t);
      if (sum < 1e-8) throw RangeError('Path reverses direction');
      x = frames[i - 1].clone();
      x.sub(
        prev
          .clone()
          .add(t)
          .scale(x.dot(t) / sum),
      );
    }
    frames.push(x.sub(t.clone().scale(x.dot(t))).normalize());
  }
  const twist = closed
    ? Math.atan2(frames[segments].clone().cross(frames[0]).dot(tangents[0]), frames[segments].dot(frames[0]))
    : 0;
  const axes = frames.map((x, i) => {
    const t = tangents[i],
      angle = (twist * i) / segments;
    const a = x
      .clone()
      .scale(Math.cos(angle))
      .add(t.clone().cross(x).scale(Math.sin(angle)));
    return [a, t.clone().cross(a)];
  });
  return { axes, tangents };
}
