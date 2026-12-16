/** Scalar fields for procedural geometry. Random inputs are consumed only at construction. */
function checked(v: number) {
  if (!Number.isFinite(v)) throw RangeError('Expected a finite value');
  return v;
}
export function gradientNoise(seed: number | ArrayLike<number> = 0) {
  const table = new Uint8Array(256);
  if (typeof seed === 'number') {
    let state = checked(seed) >>> 0;
    for (let i = 0; i < 256; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const j = Math.floor(((i + 1) * state) / 4294967296);
      table[i] = table[j];
      table[j] = i;
    }
  } else {
    if (seed.length !== 256) throw RangeError('Expected a 256-entry permutation');
    table.set(seed);
    if (new Set(table).size !== 256 || table.some((v, i) => v !== seed[i]))
      throw RangeError('Invalid permutation');
  }
  return (x: number, y: number, z: number) => {
    const p = [x, y, z].map(checked),
      cell = p.map(Math.floor);
    const frac = p.map((v, i) => v - cell[i]),
      fade = frac.map((t) => t ** 3 * (10 + t * (6 * t - 15)));
    let result = 0;
    for (let corner = 0; corner < 8; corner++) {
      let hash = 0,
        weight = 1;
      const delta = frac.map((f, i) => {
        const bit = (corner >> i) & 1;
        weight *= bit ? fade[i] : 1 - fade[i];
        hash = table[(hash + cell[i] + bit) & 255];
        return f - bit;
      });
      const k = hash & 15;
      const a = delta[k < 8 ? 0 : 1],
        b = delta[k < 4 ? 1 : k === 12 || k === 14 ? 0 : 2];
      result += weight * ((k & 1 ? -a : a) + (k & 2 ? -b : b));
    }
    return result;
  };
}

/** Rank the coordinates to traverse a 2D, 3D or 4D simplex without a case table. */
export function simplexField(random: () => number = Math.random) {
  const hash = Uint8Array.from({ length: 256 }, () => {
    const r = random();
    if (!(r >= 0 && r < 1)) throw RangeError('Invalid random value');
    return Math.floor(r * 256);
  });
  return (...p: [number, number] | [number, number, number] | [number, number, number, number]) => {
    const n = p.length,
      root = Math.sqrt(n + 1),
      skew = (root - 1) / n,
      undo = skew / root;
    const sum = p.reduce((a, b) => a + checked(b), 0);
    const cell = p.map((x) => Math.floor(x + sum * skew)),
      offset = cell.reduce((a, b) => a + b, 0) * undo;
    const local = p.map((x, i) => x - cell[i] + offset);
    const order = local.map((_, i) => i).sort((i, j) => local[j] - local[i] || (n === 3 ? i - j : j - i));
    const step = p.map(() => 0);
    let field = 0;
    for (let v = 0; v <= n; v++) {
      if (v) step[order[v - 1]] = 1;
      const delta = local.map((x, i) => x + v * undo - step[i]);
      const falloff = (n === 2 ? 0.5 : 0.6) - delta.reduce((a, b) => a + b * b, 0);
      if (falloff <= 0) continue;
      let code = 0;
      for (let i = n - 1; i >= 0; i--) code = hash[(cell[i] + step[i] + code) & 255];
      let projection = 0;
      if (n === 4) {
        const skip = (code >> 3) & 3;
        let mask = 4;
        for (let i = 0; i < 4; i++)
          if (i !== skip) {
            projection += delta[i] * (code & mask ? -1 : 1);
            mask >>= 1;
          }
      } else {
        const k = code % 12;
        projection =
          (k & 1 ? -1 : 1) * delta[k < 8 ? 0 : 1] + (k & 2 ? -1 : 1) * (delta[k < 4 ? 1 : 2] ?? 0);
      }
      field += falloff ** 4 * projection;
    }
    return field * (n === 2 ? 70 : n === 3 ? 32 : 27);
  };
}

type RGB = [number, number, number];
/** Quantised piecewise linear colour ramp. Packed colours are linear RGB bytes. */
export function colourRamp(stops: readonly (readonly [number, number])[], bins = 32, min = 0, max = 1) {
  if (
    !Number.isInteger(bins) ||
    bins < 1 ||
    bins > 65536 ||
    !(checked(min) < checked(max)) ||
    stops[0]?.[0] !== 0 ||
    stops[stops.length - 1]?.[0] !== 1
  )
    throw RangeError('Invalid ramp');
  stops.forEach(([t, c], i) => {
    if (!Number.isInteger(c) || c < 0 || c > 0xffffff || !Number.isFinite(t) || (i && t <= stops[i - 1][0]))
      throw RangeError('Invalid colour stop');
  });
  let i = 1;
  const samples = Array.from({ length: bins + 1 }, (_, j) => {
    const t = j / bins;
    while (t > stops[i][0]) i++;
    const [a, c] = stops[i - 1],
      [b, d] = stops[i],
      s = (t - a) / (b - a);
    return [16, 8, 0].map((k) => (((c >> k) & 255) * (1 - s) + ((d >> k) & 255) * s) / 255);
  });
  return (value: number) =>
    samples[
      Math.round(bins * Math.max(0, Math.min(1, (checked(value) - min) / (max - min))))
    ].slice() as RGB;
}

const gamuts = {
  srgb: [
    0.4123908, 0.35758434, 0.18048079, 0.21263901, 0.71516868, 0.07219232, 0.01933082, 0.11919478,
    0.95053215,
  ],
  p3: [0.48657095, 0.26566769, 0.19821729, 0.22897456, 0.69173852, 0.07928691, 0, 0.04511338, 1.04394437],
  rec2020: [
    0.63695805, 0.1446169, 0.16888098, 0.26270021, 0.67799807, 0.05930172, 0, 0.02807269, 1.06098506,
  ],
};
/** Linear D65 colour conversion without clipping extended range or applying a transfer curve. */
export function convertGamut(rgb: RGB, from: keyof typeof gamuts, to: keyof typeof gamuts): RGB {
  const src = gamuts[from],
    dst = gamuts[to];
  const [r, g, b] = rgb.map(checked);
  const xyz = [0, 3, 6].map((k) => src[k] * r + src[k + 1] * g + src[k + 2] * b);
  function det(m: number[]) {
    return (
      m[0] * (m[4] * m[8] - m[5] * m[7]) +
      m[1] * (m[5] * m[6] - m[3] * m[8]) +
      m[2] * (m[3] * m[7] - m[4] * m[6])
    );
  }
  const denominator = det(dst);
  return [0, 1, 2].map(
    (i) => det(dst.map((x, j) => (j % 3 === i ? xyz[Math.floor(j / 3)] : x))) / denominator,
  ) as RGB;
}
