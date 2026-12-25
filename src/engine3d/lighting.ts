import { Geometry, StandardMaterial, Texture } from './scene';
import { finish } from './finish';
import type { Scene3D } from '../world3d/Scene3D';
type Triple = [number, number, number];
export interface Radiance {
  width: number;
  height: number;
  rgb: Float32Array;
}
/** Radiance RGBE. Standard -Y +X orientation, raw pixels or planar scanline RLE. */
export function readHDR(bytes: Uint8Array): Radiance {
  let offset = 0;
  const line = () => {
    const start = offset;
    while (offset < bytes.length && bytes[offset] !== 10 && offset < 16384) offset++;
    if (bytes[offset] !== 10) throw Error('Truncated HDR header');
    return new TextDecoder().decode(bytes.subarray(start, offset++)).trim();
  };
  if (!['#?RADIANCE', '#?RGBE'].includes(line())) throw Error('Expected RGBE');
  let row,
    valid = false;
  while ((row = line())) if (row === 'FORMAT=32-bit_rle_rgbe') valid = true;
  const match = /^-Y (\d+) \+X (\d+)$/.exec(line());
  if (!valid || !match) throw Error('Unsupported HDR layout');
  const width = Number(match[2]),
    height = Number(match[1]);
  if (!width || !height || width * height > 16777216 || width > 32767) throw RangeError('HDR size');
  const rgb = new Float32Array(width * height * 3),
    scan = new Uint8Array(width * 4);
  function byte() {
    if (offset >= bytes.length) throw Error('Truncated HDR pixels');
    return bytes[offset++];
  }
  for (let y = 0; y < height; y++) {
    if (width >= 8 && bytes[offset] === 2 && bytes[offset + 1] === 2 && bytes[offset + 2] < 128) {
      offset += 2;
      if (byte() * 256 + byte() !== width) throw Error('HDR scan width');
      for (let c = 0; c < 4; c++) {
        let x = 0;
        while (x < width) {
          const tag = byte(),
            length = tag > 128 ? tag - 128 : tag;
          if (!length || x + length > width) throw Error('Invalid HDR run');
          const value = tag > 128 ? byte() : -1;
          for (let i = 0; i < length; i++) scan[4 * x++ + c] = value < 0 ? byte() : value;
        }
      }
    } else for (let i = 0; i < scan.length; i++) scan[i] = byte();
    for (let x = 0; x < width; x++) {
      const e = scan[x * 4 + 3],
        scale = e ? 2 ** (e - 136) : 0;
      for (let c = 0; c < 3; c++) rgb[3 * (y * width + x) + c] = scan[4 * x + c] * scale;
    }
  }
  return { width, height, rgb };
}
function check(map: Radiance) {
  if (
    !Number.isInteger(map.width) ||
    !Number.isInteger(map.height) ||
    map.width < 1 ||
    map.height < 1 ||
    map.rgb.length !== map.width * map.height * 3 ||
    !map.rgb.every((x) => Number.isFinite(x) && x >= 0)
  )
    throw RangeError('Invalid radiance');
}
/** Solid-angle weighted equirectangular mip chain, retaining linear HDR values. */
export function prefilter(map: Radiance) {
  check(map);
  const levels = [map];
  while (map.width > 1 || map.height > 1) {
    const width = Math.ceil(map.width / 2),
      height = Math.ceil(map.height / 2),
      rgb = new Float32Array(width * height * 3);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const sum = [0, 0, 0];
        let total = 0;
        for (let j = y * 2; j < Math.min(y * 2 + 2, map.height); j++)
          for (let i = x * 2; i < Math.min(x * 2 + 2, map.width); i++) {
            const w = Math.sin((Math.PI * (j + 0.5)) / map.height);
            total += w;
            for (let c = 0; c < 3; c++) sum[c] += w * map.rgb[(j * map.width + i) * 3 + c];
          }
        rgb.set(
          sum.map((v) => v / total),
          3 * (y * width + x),
        );
      }
    map = { width, height, rgb };
    levels.push(map);
  }
  return levels;
}
/** Convert a selected level to the standard Roar environment texture at a chosen exposure. */
export async function environment(scene: Scene3D, map: Radiance, exposure = 1) {
  check(map);
  if (!(exposure > 0 && Number.isFinite(exposure))) throw RangeError('Invalid exposure');
  const canvas = document.createElement('canvas');
  canvas.width = map.width;
  canvas.height = map.height;
  const ctx = canvas.getContext('2d')!,
    image = ctx.createImageData(map.width, map.height);
  for (let i = 0; i < map.rgb.length; i++) {
    const k = Math.floor(i / 3) * 4;
    image.data[k + (i % 3)] = 255 * (1 - Math.exp(-map.rgb[i] * exposure)) ** (1 / 2.2);
    image.data[k + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  const texture = new Texture(canvas);
  texture.wrap = 'repeat';
  await scene.skybox(texture);
  return texture;
}
export function surfaceMaterial(style: 'satin' | 'velvet' | 'wax' | 'glass', colour: Triple) {
  if (colour.some((v) => !(v >= 0 && v <= 1))) throw RangeError('Invalid linear colour');
  const mat = new StandardMaterial();
  mat.color = [...colour];
  mat.roughness = { satin: 0.38, velvet: 0.94, wax: 0.64, glass: 0.06 }[style];
  mat.finish = finish(
    {
      satin: { anisotropy: 0.82, clearcoat: 0.13 },
      velvet: { scatter: 0.45, anisotropy: 0.34 },
      wax: { scatter: 0.88, clearcoat: 0.15 },
      glass: { transmission: 0.98, thickness: 0.2, ior: 1.5 },
    }[style],
  );
  return mat;
}
/** Four quadrant samples of a horizontal rectangular emitter. Uses four point light slots. */
export function panelLight(
  scene: Scene3D,
  centre: Triple,
  width: number,
  depth: number,
  power: number,
  color = '#ffffff',
) {
  if (!centre.every(Number.isFinite) || ![width, depth, power].every((v) => Number.isFinite(v) && v > 0))
    throw RangeError('Invalid panel');
  const bulbs = [-1, 1].flatMap((x) =>
    [-1, 1].map((z) =>
      scene.bulb(centre[0] + (x * width) / 4, centre[1], centre[2] + (z * depth) / 4, {
        color,
        strength: power / 4,
      }),
    ),
  );
  return { bulbs, dispose: () => bulbs.forEach((b) => b.destroy()) };
}
export function cascadeSplits(near: number, far: number, count = 4, blend = 0.6) {
  if (!(
    near > 0 &&
    far > near &&
    Number.isFinite(far) &&
    Number.isInteger(count) &&
    count > 0 &&
    count <= 16 &&
    blend >= 0 &&
    blend <= 1
  ))
    throw RangeError('Invalid shadow range');
  return Array.from({ length: count }, (_, i) => {
    const t = (i + 1) / count;
    return i + 1 === count ? far : blend * near * (far / near) ** t + (1 - blend) * (near + (far - near) * t);
  });
}
export interface LightSample {
  position: Triple;
  rgb: Triple;
  /** Unit direction for a one-sided differential emitter. */
  facing?: Triple;
}
/** Sample a rectangular area for diffuse baking. Full edge vectors define size and winding. */
export function areaSamples(
  centre: Triple,
  u: Triple,
  v: Triple,
  radiance: Triple,
  steps = 4,
): LightSample[] {
  const axis: Triple = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const area = Math.hypot(...axis);
  if (
    !Number.isInteger(steps) ||
    steps < 1 ||
    steps > 64 ||
    !(area > 0) ||
    ![area, ...centre, ...radiance].every(Number.isFinite) ||
    radiance.some((x) => x < 0)
  )
    throw RangeError('Invalid emitter');
  return Array.from({ length: steps ** 2 }, (_, i) => ({
    position: centre.map(
      (x, k) =>
        x + u[k] * (((i % steps) + 0.5) / steps - 0.5) + v[k] * ((Math.floor(i / steps) + 0.5) / steps - 0.5),
    ) as Triple,
    rgb: radiance.map((x) => (x * area) / steps ** 2) as Triple,
    facing: axis.map((x) => x / area) as Triple,
  }));
}
/** Bake local-space diffuse irradiance. Visibility can include baked occlusion or contact shadows. */
export function bakeLighting(
  g: Geometry,
  lights: LightSample[],
  visibility: (from: Triple, to: Triple) => number = () => 1,
) {
  if (
    !g.normal ||
    g.normal.length !== g.position.length ||
    lights.some(
      (l) =>
        ![...l.position, ...l.rgb].every(Number.isFinite) ||
        (l.facing && !(Math.abs(Math.hypot(...l.facing) - 1) < 1e-5)),
    )
  )
    throw RangeError('Expected vertex normals and finite lights');
  const colour = new Float32Array(g.position.length);
  for (let i = 0; i < colour.length; i += 3) {
    const p: Triple = [g.position[i], g.position[i + 1], g.position[i + 2]];
    for (const light of lights) {
      const d = light.position.map((v, k) => v - p[k]),
        r = Math.max(0.001, Math.hypot(...d));
      const emission = light.facing
        ? Math.max(0, -d.reduce((s, x, k) => s + x * light.facing![k], 0) / r)
        : 1;
      const visible = visibility(p, light.position);
      if (!(visible >= 0 && visible <= 1)) throw RangeError('Invalid visibility');
      const factor =
        (emission *
          visible *
          Math.max(
            0,
            d.reduce((s, v, k) => s + g.normal![i + k] * v, 0),
          )) /
        (Math.PI * r ** 3);
      for (let k = 0; k < 3; k++) colour[i + k] += light.rgb[k] * factor;
    }
  }
  return colour;
}

import { Vec3 } from './math';
import { raycast } from './pick';
import type { Node3D } from './scene';
/** Build a static world-space visibility function for vertex baking. Refresh after moving objects. */
export function shadowVisibility(root: Node3D, bias = 0.001) {
  if (!(bias > 0 && Number.isFinite(bias))) throw RangeError('Invalid shadow bias');
  root.updateWorldFromRoot();
  return (from: Triple, to: Triple) => {
    const origin = new Vec3(...from),
      dir = new Vec3(...to).sub(origin),
      length = dir.length();
    if (length <= bias) return 1;
    dir.normalize();
    origin.add(dir.clone().scale(bias));
    return raycast(root, { origin, dir }).some((hit) => hit.distance < length - bias) ? 0 : 1;
  };
}
/** Regular grid of RGB irradiance samples, interpolated at world positions. */
export function probeGrid(min: Triple, max: Triple, size: number, sample: (p: Triple) => Triple) {
  if (
    !Number.isInteger(size) ||
    size < 2 ||
    size > 64 ||
    min.some((x, k) => !(max[k] > x && Number.isFinite(max[k] - x)))
  )
    throw RangeError('Invalid probe volume');
  const values = new Float32Array(size ** 3 * 3);
  for (let i = 0; i < size ** 3; i++) {
    const point = min.map(
      (v, k) => v + ((max[k] - v) * (Math.floor(i / size ** k) % size)) / (size - 1),
    ) as Triple;
    const rgb = sample(point);
    if (!rgb.every(Number.isFinite)) throw RangeError('Invalid probe');
    values.set(rgb, i * 3);
  }
  return (point: Triple): Triple => {
    const coords = point.map((v, k) =>
      Math.min(size - 1, Math.max(0, ((size - 1) * (v - min[k])) / (max[k] - min[k]))),
    );
    const rgb: Triple = [0, 0, 0];
    for (let j = 0; j < 8; j++) {
      let w = 1,
        id = 0;
      for (let k = 0; k < 3; k++) {
        const bit = (j >> k) & 1,
          base = Math.min(size - 2, Math.floor(coords[k])),
          t = coords[k] - base;
        id += (base + bit) * size ** k;
        w *= bit ? t : 1 - t;
      }
      for (let k = 0; k < 3; k++) rgb[k] += w * values[id * 3 + k];
    }
    return rgb;
  };
}
/** Map local light bounds into a uniform grid for querying nearby emitters. */
export function lightGrid(lights: (LightSample & { range: number })[], cell: number) {
  if (!(cell > 0 && Number.isFinite(cell))) throw RangeError('Invalid cell width');
  const buckets = new Map<string, number[]>();
  let budget = 1000000;
  lights.forEach(({ position, range }, id) => {
    if (!(range > 0 && Number.isFinite(range) && position.every(Number.isFinite)))
      throw RangeError('Invalid light');
    const lo = position.map((x) => Math.floor((x - range) / cell)),
      hi = position.map((x) => Math.floor((x + range) / cell));
    if (![...lo, ...hi].every(Number.isSafeInteger)) throw RangeError('Invalid grid coordinates');
    for (let x = lo[0]; x <= hi[0]; x++)
      for (let y = lo[1]; y <= hi[1]; y++)
        for (let z = lo[2]; z <= hi[2]; z++) {
          if (--budget < 0) throw RangeError('Light grid budget exceeded');
          const key = [x, y, z].join();
          if (!buckets.has(key)) buckets.set(key, []);
          buckets.get(key)!.push(id);
        }
  });
  return (point: Triple) =>
    (buckets.get(point.map((x) => Math.floor(x / cell)).join()) ?? [])
      .map((i) => lights[i])
      .filter((l) => Math.hypot(...point.map((x, k) => x - l.position[k])) <= l.range);
}

/** Single-part uncompressed OpenEXR scanlines. Only full-resolution HALF and FLOAT channels are accepted. */
function exrHeader(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;
  function word() {
    const n = view.getInt32(pos, true);
    pos += 4;
    return n;
  }
  function name() {
    const start = pos;
    while (pos < bytes.length && bytes[pos] !== 0 && pos - start <= 255) pos++;
    if (bytes[pos] !== 0) throw Error('Invalid EXR string');
    return new TextDecoder().decode(bytes.subarray(start, pos++));
  }
  if (word() !== 20000630 || word() !== 2) throw Error('Expected a single scanline EXR');
  const channels: { key: string; type: number }[] = [];
  let width = 0,
    height = 0,
    yMin = 0,
    compression = -1;
  const seen = new Set<string>();
  for (;;) {
    const key = name();
    if (!key) break;
    const type = name(),
      length = word(),
      end = pos + length;
    if (length < 0 || end > bytes.length || seen.has(key) || seen.size > 1024)
      throw Error('Invalid EXR attribute');
    seen.add(key);
    if (key === 'compression') compression = type === 'compression' && length === 1 ? bytes[pos] : -1;
    if (key === 'dataWindow' && type === 'box2i' && length === 16) {
      const xMin = word();
      yMin = word();
      width = word() - xMin + 1;
      height = word() - yMin + 1;
    }
    if (key === 'channels' && type === 'chlist') {
      while (pos < end) {
        const channel = name();
        if (!channel) break;
        const encoding = word();
        pos += 4;
        if (
          (encoding !== 1 && encoding !== 2) ||
          word() !== 1 ||
          word() !== 1 ||
          channels.length >= 32 ||
          channels.some((c) => c.key === channel)
        )
          throw Error('Unsupported EXR channel');
        channels.push({ key: channel, type: encoding });
      }
      if (pos !== end) throw Error('Invalid channel list');
    }
    pos = end;
  }
  if (
    ![0, 2, 3].includes(compression) ||
    width < 1 ||
    height < 1 ||
    width * height > 16777216 ||
    height > 65536 ||
    !['R', 'G', 'B'].every((key) => channels.some((c) => c.key === key))
  )
    throw Error('Expected raw or ZIP RGB EXR');
  const table = pos,
    rowBytes = width * channels.reduce((s, c) => s + (c.type === 1 ? 2 : 4), 0);
  const lines = compression === 3 ? 16 : 1,
    count = Math.ceil(height / lines);
  if (table + count * 16 > bytes.length || rowBytes * lines > 67108864)
    throw Error('Truncated or oversized EXR');
  const rgb = new Float32Array(width * height * 3),
    rows = new Set<number>();
  function* chunks() {
    for (let row = 0; row < count; row++) {
      pos = Number(view.getBigUint64(table + 8 * row, true));
      if (pos < table + 8 * count || pos + 8 > bytes.length) throw Error('Invalid scan offset');
      const y = word() - yMin,
        size = word(),
        n = Math.min(lines, height - y),
        expected = n * rowBytes;
      if (
        y < 0 ||
        y >= height ||
        y % lines ||
        rows.has(y) ||
        size <= 0 ||
        size > expected ||
        pos + size > bytes.length ||
        (!compression && size !== expected)
      )
        throw Error('Invalid EXR scanline');
      rows.add(y);
      yield { y, n, expected, data: bytes.subarray(pos, pos + size) };
    }
  }
  function decode(data: Uint8Array, start: number, n: number) {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let pos = 0;
    for (let y = start; y < start + n; y++) {
      for (const { key, type } of channels) {
        const index = ['R', 'G', 'B'].indexOf(key);
        for (let x = 0; x < width; x++) {
          let v: number;
          if (type === 1) {
            const h = view.getUint16(pos, true);
            pos += 2;
            const e = (h >> 10) & 31,
              m = h & 1023;
            if (e === 31) throw Error('Non-finite half float');
            v = (h & 32768 ? -1 : 1) * (e === 0 ? m * 2 ** -24 : (1 + m / 1024) * 2 ** (e - 15));
          } else {
            v = view.getFloat32(pos, true);
            pos += 4;
          }
          if (!Number.isFinite(v)) throw Error('Non-finite channel');
          if (index !== -1) rgb[(y * width + x) * 3 + index] = Math.max(0, v);
        }
      }
    }
  }
  return { chunks, decode, compression, map: { width, height, rgb } };
}
/** Synchronous reader for uncompressed scanlines. */
export function readEXR(bytes: Uint8Array): Radiance {
  const h = exrHeader(bytes);
  if (h.compression) throw Error('Use readEXRAsync for ZIP compression');
  for (const chunk of h.chunks()) h.decode(chunk.data, chunk.y, chunk.n);
  return h.map;
}
/** Decode raw, ZIPS (one row) or ZIP (sixteen rows) with bounded native inflation. */
export async function readEXRAsync(bytes: Uint8Array): Promise<Radiance> {
  const h = exrHeader(bytes);
  for (const { data, y, n, expected } of h.chunks()) {
    if (data.length === expected) {
      h.decode(data, y, n);
      continue;
    }
    const reader = new Blob([new Uint8Array(data)])
      .stream()
      .pipeThrough(new DecompressionStream('deflate'))
      .getReader();
    const packed = new Uint8Array(expected);
    let offset = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.length > expected - offset) {
        await reader.cancel();
        throw Error('Oversized EXR block');
      }
      packed.set(value, offset);
      offset += value.length;
    }
    if (offset !== expected) throw Error('Short EXR block');
    for (let i = 1; i < expected; i++) packed[i] += packed[i - 1] - 128;
    const raw = new Uint8Array(expected);
    for (let i = 0; i < expected; i++) raw[i] = packed[(i >> 1) + (i % 2) * Math.ceil(expected / 2)];
    h.decode(raw, y, n);
  }
  return h.map;
}

/** Sample a direction from a linear equirectangular reflection probe. Roughness selects the mip level. */
export function reflectionProbe(map: Radiance) {
  const levels = prefilter(map);
  return (direction: Triple, roughness = 0): Triple => {
    const [x, y, z] = direction,
      length = Math.hypot(x, y, z);
    if (!(length > 0 && Number.isFinite(length) && roughness >= 0 && roughness <= 1))
      throw RangeError('Invalid probe lookup');
    const u = (Math.atan2(z, x) / (2 * Math.PI) + 1.5) % 1,
      v = Math.acos(Math.min(1, Math.max(-1, y / length))) / Math.PI;
    const level = roughness * (levels.length - 1);
    const lookup = (m: Radiance, c: number) =>
      m.rgb[3 * (Math.min(m.height - 1, Math.floor(v * m.height)) * m.width + Math.floor(u * m.width)) + c];
    const t = level % 1;
    return [0, 1, 2].map(
      (c) => (1 - t) * lookup(levels[Math.floor(level)], c) + t * lookup(levels[Math.ceil(level)], c),
    ) as Triple;
  };
}

/** CPU directional shadow cascades for static world-space triangles.
 * Rebuild when the camera anchor, light or geometry changes. The light vector points towards the sun.
 */
export function shadowCascades(g: Geometry, anchor: Triple, sun: Triple, ranges: number[], resolution = 256) {
  if (
    !Number.isInteger(resolution) ||
    resolution < 8 ||
    resolution > 1024 ||
    !ranges.length ||
    ranges.length > 8 ||
    ranges.some((r, i) => !(r > (ranges[i - 1] ?? 0) && Number.isFinite(r))) ||
    !anchor.every(Number.isFinite) ||
    !sun.every(Number.isFinite) ||
    !Math.hypot(...sun) ||
    !g.position.every(Number.isFinite) ||
    g.joints
  )
    throw RangeError('Invalid cascade inputs');
  const light = new Vec3(...sun).normalize(),
    right = new Vec3(...(Math.abs(light.y) < 0.9 ? [0, 1, 0] : [1, 0, 0])).cross(light).normalize();
  const up = light.clone().cross(right),
    origin = new Vec3(...anchor);
  const project = (p: Vec3) => {
    const d = p.sub(origin);
    return [right.dot(d), up.dot(d), light.dot(d)];
  };
  const vertices = Array.from({ length: g.vertexCount }, (_, i) =>
    project(new Vec3(g.position[i * 3], g.position[i * 3 + 1], g.position[i * 3 + 2])),
  );
  const ids = g.index ?? vertices.map((_, i) => i);
  if (ids.length % 3 || ids.some((i) => i >= vertices.length)) throw RangeError('Invalid shadow faces');
  let budget = 50000000;
  const maps = ranges.map((range) => {
    const depth = new Float32Array(resolution ** 2).fill(-Infinity);
    const scale = resolution / (2 * range),
      centre = resolution / 2 - 0.5;
    const xyz = vertices.map(([x, y, z]) => [x * scale + centre, y * scale + centre, z]);
    for (let i = 0; i < ids.length; i += 3) {
      const [a, b, c] = [xyz[ids[i]], xyz[ids[i + 1]], xyz[ids[i + 2]]];
      const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.abs(det) < 1e-9) continue;
      const min = (k: number) => Math.max(0, Math.ceil(Math.min(a[k], b[k], c[k])));
      const max = (k: number) => Math.min(resolution - 1, Math.floor(Math.max(a[k], b[k], c[k])));
      const x0 = min(0),
        x1 = max(0),
        y0 = min(1),
        y1 = max(1);
      if (x0 > x1 || y0 > y1) continue;
      budget -= (x1 - x0 + 1) * (y1 - y0 + 1);
      if (budget < 0) throw RangeError('Shadow raster budget exceeded');
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / det;
          const v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / det;
          if (u < 0 || v < 0 || u + v > 1) continue;
          const j = y * resolution + x;
          depth[j] = Math.max(depth[j], u * a[2] + v * b[2] + (1 - u - v) * c[2]);
        }
    }
    return { depth, range, scale, centre };
  });
  return (point: Triple, bias = 0.002) => {
    if (!point.every(Number.isFinite) || !Number.isFinite(bias) || bias < 0)
      throw RangeError('Invalid shadow sample');
    const [x, y, z] = project(new Vec3(...point));
    const m = maps.find((level) => Math.hypot(x, y, z) <= level.range);
    if (!m) return 1;
    const cx = Math.round(x * m.scale + m.centre),
      cy = Math.round(y * m.scale + m.centre);
    let lit = 0,
      n = 0;
    for (let i = Math.max(0, cx - 1); i <= Math.min(resolution - 1, cx + 1); i++)
      for (let j = Math.max(0, cy - 1); j <= Math.min(resolution - 1, cy + 1); j++) {
        n++;
        if (m.depth[j * resolution + i] <= z + bias) lit++;
      }
    return lit / n;
  };
}

/** Low-resolution equirectangular probe for small scenes. Samples opaque base colours and emission. */
export function captureProbe(
  root: Node3D,
  centre: Triple,
  sky: Triple = [0, 0, 0],
  height = 16,
  exclude?: Node3D,
): Radiance {
  if (
    !Number.isInteger(height) ||
    height < 2 ||
    height > 128 ||
    ![...centre, ...sky].every(Number.isFinite) ||
    sky.some((v) => v < 0)
  )
    throw RangeError('Invalid probe settings');
  root.updateWorldFromRoot();
  const width = height * 2,
    rgb = new Float32Array(width * height * 3),
    origin = new Vec3(...centre);
  for (let y = 0; y < height; y++) {
    const theta = (Math.PI * (y + 0.5)) / height;
    for (let x = 0; x < width; x++) {
      const angle = 2 * Math.PI * ((x + 0.5) / width - 0.5);
      const dir = new Vec3(
        Math.cos(angle) * Math.sin(theta),
        Math.cos(theta),
        Math.sin(angle) * Math.sin(theta),
      );
      const hit = raycast(root, { origin, dir }).find(({ node }) => {
        if (node.material.transparent || node.geometry.joints) return false;
        for (let n: Node3D | null = node; n; n = n.parent) if (n === exclude) return false;
        return true;
      });
      const m = hit?.node.material;
      for (let k = 0; k < 3; k++)
        rgb[3 * (y * width + x) + k] = m ? m.color[k] + m.emissive[k] * m.emissiveIntensity : sky[k];
    }
  }
  return { width, height, rgb };
}

/** Cosine-weighted diffuse lighting from an environment. Returns irradiance divided by pi. */
export function diffuseProbe(map: Radiance) {
  check(map);
  const samples: Array<[number, number, number, number, number, number]> = [];
  const stride = Math.max(1, Math.ceil(Math.sqrt((map.width * map.height) / 4096)));
  for (let y = 0; y < map.height; y += stride)
    for (let x = 0; x < map.width; x += stride) {
      const w = Math.min(stride, map.width - x),
        h = Math.min(stride, map.height - y);
      const t = (Math.PI * (y + h / 2)) / map.height,
        a = 2 * Math.PI * ((x + w / 2) / map.width - 0.5),
        s = Math.sin(t);
      const i = 3 * ((y + Math.floor(h / 2)) * map.width + x + Math.floor(w / 2)),
        area = w * h * s;
      samples.push([
        Math.cos(a) * s * area,
        Math.cos(t) * area,
        Math.sin(a) * s * area,
        map.rgb[i],
        map.rgb[i + 1],
        map.rgb[i + 2],
      ]);
    }
  return (normal: Triple): Triple => {
    if (!normal.every(Number.isFinite) || !Math.hypot(...normal)) throw RangeError('Invalid normal');
    let sum = 0;
    const colour: Triple = [0, 0, 0];
    for (const sample of samples) {
      const d = Math.max(0, sample[0] * normal[0] + sample[1] * normal[1] + sample[2] * normal[2]);
      sum += d;
      for (let c = 0; c < 3; c++) colour[c] += sample[3 + c] * d;
    }
    return sum ? (colour.map((v) => v / sum) as Triple) : [map.rgb[0], map.rgb[1], map.rgb[2]];
  };
}
