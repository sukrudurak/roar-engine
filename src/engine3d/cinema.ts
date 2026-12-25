type XYZ = [number, number, number];
export interface ShotKey {
  frame: number;
  eye: XYZ;
  target: XYZ;
  lens: number;
  cut?: boolean;
}
export function cameraTrack(keys: ShotKey[]) {
  if (!keys.length) throw RangeError('No shots');
  const track = keys.map((k, i) => {
    if (
      !Number.isSafeInteger(k.frame) ||
      k.frame < 0 ||
      k.frame <= (keys[i - 1]?.frame ?? -1) ||
      k.lens <= 0 ||
      ![...k.eye, ...k.target, k.lens].every(Number.isFinite)
    )
      throw RangeError('Invalid shot ' + i);
    return { ...k, eye: k.eye.slice() as XYZ, target: k.target.slice() as XYZ };
  });
  return (frame: number) => {
    if (!Number.isFinite(frame)) throw RangeError('Invalid time');
    const next = track.findIndex((k) => k.frame > frame);
    const a = track[next < 0 ? track.length - 1 : Math.max(0, next - 1)],
      b = track[next] ?? a;
    const t = a === b || b.cut ? 0 : (frame - a.frame) / (b.frame - a.frame),
      u = t * t * (3 - 2 * t);
    const mix = (x: number, y: number) => x + (y - x) * u;
    const vector = (x: XYZ, y: XYZ) => x.map((v, i) => mix(v, y[i])) as XYZ;
    return { eye: vector(a.eye, b.eye), target: vector(a.target, b.target), lens: mix(a.lens, b.lens) };
  };
}
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}
export type FramePass = (frame: Pixels, time: number) => Pixels;
function validate(frame: Pixels) {
  if (
    !Number.isSafeInteger(frame.width) ||
    !Number.isSafeInteger(frame.height) ||
    frame.width < 1 ||
    frame.height < 1 ||
    frame.data.length !== frame.width * frame.height * 4
  )
    throw RangeError('Invalid frame');
}
export function pipeline(...passes: FramePass[]): FramePass {
  return (frame, time) => {
    validate(frame);
    for (const pass of passes) {
      const next = pass(frame, time);
      validate(next);
      if (next.width !== frame.width || next.height !== frame.height) throw Error('Frame dimensions changed');
      frame = next;
    }
    return frame;
  };
}
/** Standard .cube order with red varying fastest. Linear interpolation inside each lattice cell. */
export function colourLUT(size: number, table: Float32Array): FramePass {
  if (
    !Number.isInteger(size) ||
    size < 2 ||
    size > 128 ||
    table.length !== 3 * size ** 3 ||
    !table.every(Number.isFinite)
  )
    throw RangeError('Invalid RGB cube');
  return (frame) => {
    const data = frame.data.slice();
    for (let i = 0; i < data.length; i += 4) {
      const p = [0, 1, 2].map((c) => (data[i + c] * (size - 1)) / 255),
        base = p.map((x) => Math.min(size - 2, Math.floor(x))),
        v = p.map((x, c) => x - base[c]);
      const rgb = [0, 0, 0];
      for (let corner = 0; corner < 8; corner++) {
        let weight = 1,
          index = 0;
        for (let c = 0; c < 3; c++) {
          const bit = (corner >> c) & 1;
          weight *= bit ? v[c] : 1 - v[c];
          index += (base[c] + bit) * size ** c;
        }
        for (let c = 0; c < 3; c++) rgb[c] += weight * table[3 * index + c];
      }
      for (let c = 0; c < 3; c++) data[i + c] = rgb[c] * 255;
    }
    return { width: frame.width, height: frame.height, data };
  };
}
/** Velocity in pixels per frame for each pixel. Zero velocities leave the background sharp. */
export function velocityBlur(velocity: Float32Array, samples = 5): FramePass {
  if (!Number.isInteger(samples) || samples < 2 || samples > 64) throw RangeError('Invalid sample count');
  return (frame) => {
    const { width, height } = frame,
      data = frame.data.slice();
    if (velocity.length !== width * height * 2 || !velocity.every(Number.isFinite))
      throw RangeError('Invalid velocity buffer');
    for (let i = 0; i < width * height; i++) {
      const dx = velocity[i * 2],
        dy = velocity[i * 2 + 1];
      if (!dx && !dy) continue;
      const sum = [0, 0, 0, 0];
      for (let j = 0; j < samples; j++) {
        const t = j / (samples - 1);
        const x = Math.max(0, Math.min(width - 1, Math.round((i % width) - dx * t)));
        const y = Math.max(0, Math.min(height - 1, Math.round(Math.floor(i / width) - dy * t)));
        for (let c = 0; c < 4; c++) sum[c] += frame.data[(x + y * width) * 4 + c];
      }
      for (let c = 0; c < 4; c++) data[i * 4 + c] = sum[c] / samples;
    }
    return { width: frame.width, height: frame.height, data };
  };
}
export function heatHaze(pixels = 3, frequency = 0.05): FramePass {
  if (!Number.isFinite(pixels + frequency)) throw RangeError('Invalid distortion');
  return (frame, time) => {
    const { width, height } = frame,
      data = frame.data.slice();
    for (let y = 0; y < height; y++) {
      const shift = Math.round(pixels * Math.sin(y * frequency + time * 4));
      for (let x = 0; x < width; x++) {
        const src = (y * width + Math.max(0, Math.min(width - 1, x + shift))) * 4;
        data.set(frame.data.subarray(src, src + 4), 4 * (y * width + x));
      }
    }
    return { width: frame.width, height: frame.height, data };
  };
}
/** Average independent subpixel renders. The caller offsets the projection for each sample. */
export function supersample(draw: (dx: number, dy: number) => Pixels, grid = 2) {
  if (!Number.isInteger(grid) || grid < 1 || grid > 8) throw RangeError('Invalid sampling grid');
  let sum: Uint16Array | undefined,
    width = 0,
    height = 0;
  for (let i = 0; i < grid * grid; i++) {
    const p = draw(((i % grid) + 0.5) / grid - 0.5, (Math.floor(i / grid) + 0.5) / grid - 0.5);
    validate(p);
    if (!sum) {
      sum = new Uint16Array(p.data.length);
      width = p.width;
      height = p.height;
    }
    if (width !== p.width || height !== p.height) throw RangeError('Sample dimensions changed');
    for (let j = 0; j < p.data.length; j++) sum[j] += p.data[j];
  }
  return { width, height, data: Uint8ClampedArray.from(sum!, (x) => x / (grid * grid)) };
}
/** Fixed-step PNG sequence. Await the writer before rendering again to bound memory. */
export async function frames(
  canvas: HTMLCanvasElement,
  count: number,
  fps: number,
  draw: (seconds: number, frame: number) => void | Promise<void>,
  write: (png: Blob, frame: number) => void | Promise<void>,
  signal?: AbortSignal,
) {
  if (!Number.isSafeInteger(count) || count < 1 || !(fps > 0 && fps <= 240))
    throw RangeError('Invalid frame settings');
  for (let i = 0; i < count; i++) {
    signal?.throwIfAborted();
    await draw(i / fps, i);
    signal?.throwIfAborted();
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(Error('PNG encoding failed')))),
    );
    signal?.throwIfAborted();
    await write(blob, i);
  }
}
/** Real-time recording at canvas resolution. Use frames() for deterministic offline export. */
export function recordCanvas(canvas: HTMLCanvasElement, fps = 30) {
  if (!(fps > 0 && fps <= 120)) throw RangeError('Invalid frame rate');
  if (typeof MediaRecorder === 'undefined' || !canvas.captureStream)
    throw Error('Use PNG export in this browser');
  const stream = canvas.captureStream(fps);
  const close = () => stream.getTracks().forEach((t) => t.stop());
  try {
    const recorder = new MediaRecorder(stream),
      parts: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size) parts.push(e.data);
    };
    const result = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => {
        close();
        resolve(new Blob(parts, { type: recorder.mimeType }));
      };
      recorder.onerror = () => {
        close();
        reject(Error('Recording failed'));
      };
    });
    recorder.start();
    return {
      result,
      stop() {
        if (recorder.state !== 'inactive') recorder.stop();
      },
    };
  } catch (e) {
    close();
    throw e;
  }
}

/** Resolve a jittered frame against reprojected history. Reset after cuts and resolution changes. */
export function temporalResolve(weight = 0.8) {
  if (!(weight >= 0 && weight < 1)) throw RangeError('Invalid history weight');
  let history: Pixels | undefined;
  return {
    reset() {
      history = undefined;
    },
    resolve(frame: Pixels, velocity?: Float32Array) {
      validate(frame);
      const { width, height } = frame,
        data = frame.data.slice();
      if (velocity && (velocity.length !== 2 * width * height || !velocity.every(Number.isFinite)))
        throw RangeError('Invalid motion field');
      if (history && history.width === width && history.height === height) {
        for (let i = 0; i < width * height; i++) {
          const x = i % width,
            y = Math.floor(i / width);
          const u = Math.round(x - (velocity?.[2 * i] ?? 0)),
            v = Math.round(y - (velocity?.[2 * i + 1] ?? 0));
          if (u < 0 || v < 0 || u >= width || v >= height) continue;
          for (let c = 0; c < 3; c++) {
            let low = 255,
              high = 0;
            for (let j = Math.max(0, y - 1); j <= Math.min(height - 1, y + 1); j++)
              for (let k = Math.max(0, x - 1); k <= Math.min(width - 1, x + 1); k++) {
                const value = frame.data[4 * (j * width + k) + c];
                low = Math.min(low, value);
                high = Math.max(high, value);
              }
            const old = history.data[4 * (u + v * width) + c];
            data[4 * i + c] = data[4 * i + c] * (1 - weight) + weight * Math.min(high, Math.max(low, old));
          }
        }
      }
      history = { width, height, data: data.slice() };
      return { width, height, data };
    },
  };
}
/** Integrate extinction along a depth ray. Density receives normalised screen coordinates and metric distance. */
export function volumeFog(
  depth: Float32Array,
  tint: XYZ,
  density: (x: number, y: number, z: number, time: number) => number,
  steps = 12,
): FramePass {
  if (!Number.isInteger(steps) || steps < 1 || steps > 128 || !tint.every((v) => v >= 0 && v <= 1))
    throw RangeError('Invalid volume settings');
  return (frame, time) => {
    const { width, height } = frame,
      data = frame.data.slice();
    if (depth.length !== width * height || depth.some((x) => !Number.isFinite(x) || x < 0))
      throw RangeError('Invalid depth');
    for (let i = 0; i < depth.length; i++) {
      let tau = 0;
      const delta = depth[i] / steps;
      for (let s = 0; s < steps; s++) {
        const d = density(
          ((i % width) + 0.5) / width,
          (Math.floor(i / width) + 0.5) / height,
          (s + 0.5) * delta,
          time,
        );
        if (!(Number.isFinite(d) && d >= 0)) throw RangeError('Invalid density');
        tau += d * delta;
      }
      const transmittance = Math.exp(-tau);
      for (let c = 0; c < 3; c++)
        data[i * 4 + c] = data[i * 4 + c] * transmittance + 255 * tint[c] * (1 - transmittance);
    }
    return { width: frame.width, height: frame.height, data };
  };
}

/** Screen-space horizon sampling on linear view depth. */
export function depthOcclusion(depth: Float32Array, radius = 8, strength = 0.7, bias = 0.01): FramePass {
  if (!(
    Number.isInteger(radius) &&
    radius > 0 &&
    radius <= 128 &&
    strength >= 0 &&
    strength <= 1 &&
    bias >= 0 &&
    Number.isFinite(bias)
  ))
    throw RangeError('Invalid occlusion settings');
  return (frame) => {
    const { width, height } = frame,
      data = frame.data.slice();
    if (depth.length !== width * height || depth.some((x) => !Number.isFinite(x) || x < 0))
      throw RangeError('Invalid depth');
    for (let i = 0; i < depth.length; i++) {
      let obscured = 0;
      for (let j = 0; j < 8; j++) {
        const angle = (j * Math.PI) / 4;
        let horizon = 0;
        for (let step = 1; step <= radius; step *= 2) {
          const x = (i % width) + Math.round(step * Math.cos(angle)),
            y = Math.floor(i / width) + Math.round(step * Math.sin(angle));
          if (x < 0 || x >= width || y < 0 || y >= height) continue;
          const dz = depth[i] - depth[y * width + x] - bias;
          if (dz > 0) horizon = Math.max(horizon, dz / Math.hypot(dz, (step * depth[i]) / height));
        }
        obscured += horizon;
      }
      for (let k = 0; k < 3; k++) data[i * 4 + k] *= 1 - (strength * obscured) / 8;
    }
    return { width: frame.width, height: frame.height, data };
  };
}
/** A seeded, recursively displaced lightning path for thickLine(). */
export function lightning(start: XYZ, end: XYZ, spread = 0.25, levels = 6, seed = 1) {
  if (
    !Number.isInteger(levels) ||
    levels < 0 ||
    levels > 12 ||
    spread < 0 ||
    ![...start, ...end, spread, seed].every(Number.isFinite)
  )
    throw RangeError('Invalid bolt');
  let points = [start, end];
  function jitter() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  }
  for (let step = 0; step < levels; step++) {
    const out: XYZ[] = [start];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i];
      out.push(a.map((v, j) => (v + b[j]) / 2 + jitter() * spread) as XYZ, b);
    }
    points = out;
    spread *= 0.56;
  }
  return points.map(([x, y, z]) => ({ x, y, z }));
}

/** Deterministic screen-space particles for offline shots. Time is in seconds. */
export function particleLayer(
  kind: 'rain' | 'snow' | 'dust' | 'fire' | 'smoke' | 'sparks',
  count = 150,
  seed = 1,
  wind = 0,
): FramePass {
  if (
    !Number.isInteger(count) ||
    count < 0 ||
    count > 10000 ||
    !Number.isSafeInteger(seed) ||
    !Number.isFinite(wind)
  )
    throw RangeError('Invalid emitter');
  function next() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const particles = Array.from({ length: count }, () => [next(), next(), next(), next()]);
  const tint = {
    rain: [142, 192, 238],
    snow: [245, 249, 255],
    dust: [255, 223, 168],
    smoke: [94, 93, 102],
    fire: [255, 106, 15],
    sparks: [255, 192, 56],
  }[kind];
  const rate = { rain: 1.2, snow: 0.17, dust: 0.045, smoke: 0.23, fire: 0.85, sparks: 0.65 }[kind];
  const local = ['fire', 'sparks', 'smoke'].includes(kind);
  const wrap = (x: number) => x - Math.floor(x);
  return ({ width, height, data }, time) => {
    if (!Number.isFinite(time)) throw RangeError('Invalid effect time');
    const out = data.slice();
    for (const [u, v, s, q] of particles) {
      const age = wrap(v + time * rate * (0.65 + s * 0.7)),
        fade = Math.sin(age * Math.PI);
      const x = local
        ? 0.5 +
          (u - 0.5) * (0.15 + age * (kind === 'sparks' ? 0.9 : 0.24)) +
          age * wind +
          0.035 * Math.sin(q * 6 + age * 7)
        : wrap(u + wind * time + 0.025 * Math.sin(q * 6 + time));
      const y = local
        ? 1 - age * (0.35 + 0.55 * s) + (kind === 'sparks' ? age * age * 0.55 : 0)
        : kind === 'dust'
          ? 1 - age
          : age;
      const radius = Math.max(
        1,
        Math.min(
          48,
          height *
            (kind === 'smoke' ? 0.02 + 0.08 * age : kind === 'fire' ? 0.035 * (1 - age) : 0.002) *
            (1 + s),
        ),
      );
      const length = kind === 'rain' ? Math.min(40, height * 0.03) : kind === 'sparks' ? 4 : 0;
      const opacity = fade * { smoke: 0.09, fire: 0.45, rain: 0.4, snow: 0.86, sparks: 1, dust: 0.32 }[kind];
      const cx = x * width,
        cy = y * height;
      for (
        let j = Math.max(0, Math.floor(cy - radius - length));
        j <= Math.min(height - 1, cy + radius);
        j++
      ) {
        const dy = j - cy,
          offset = cx + Math.max(-length, Math.min(0, dy)) * wind;
        for (
          let i = Math.max(0, Math.floor(offset - radius));
          i <= Math.min(width - 1, offset + radius);
          i++
        ) {
          const falloff = 1 - ((i - offset) ** 2 + Math.max(0, dy, -length - dy) ** 2) / radius ** 2;
          if (falloff <= 0) continue;
          const a = opacity * falloff * falloff,
            k = (j * width + i) * 4;
          for (let c = 0; c < 3; c++)
            out[k + c] = out[k + c] * (kind === 'fire' || kind === 'sparks' ? 1 : 1 - a) + a * tint[c];
          out[k + 3] += a * (255 - out[k + 3]);
        }
      }
    }
    return { width, height, data: out };
  };
}

/** Ray march a camera-space volume, clipped by linear depth at opaque surfaces. */
export function atmosphere(
  kind: 'cloud' | 'smoke' | 'fire',
  depth: Float32Array,
  near = 1,
  far = 8,
  steps = 12,
): FramePass {
  if (
    !Number.isInteger(steps) ||
    steps < 1 ||
    steps > 64 ||
    !(near >= 0 && far > near && Number.isFinite(far))
  )
    throw RangeError('Invalid volume interval');
  const cloud = kind === 'cloud',
    fire = kind === 'fire';
  return ({ width, height, data }, time) => {
    if (
      depth.length !== width * height ||
      !Number.isFinite(time) ||
      depth.some((v) => !(v >= 0 && Number.isFinite(v)))
    )
      throw RangeError('Invalid depth or time');
    const pixels = data.slice(),
      dz = (far - near) / steps;
    for (let i = 0; i < depth.length; i++) {
      const limit = Math.min(depth[i], far);
      if (limit <= near) continue;
      const u = ((((i % width) + 0.5) / width - 0.5) * width) / height,
        y = 1 - (Math.floor(i / width) + 0.5) / height;
      if (cloud && y < 0.45) continue;
      let trans = 1,
        r = 0,
        g = 0,
        b = 0;
      for (let j = 0; j < steps && trans > 0.005; j++) {
        const start = near + j * dz;
        if (start >= limit) break;
        const length = Math.min(limit - start, dz),
          z = (start + length * 0.5 - near) / (far - near);
        const x = u * (0.6 + z) + 0.045 * Math.sin(9 * y - 2 * time + 5 * z);
        const a = cloud ? y - 0.72 : y;
        const radius = cloud ? 0.25 : fire ? 0.24 - 0.18 * y : 0.12 + 0.26 * y;
        const shape = 1 - (cloud ? a * a : x * x) / radius ** 2 - (z - 0.5) ** 2 * 4;
        if (shape <= 0) continue;
        const drift = cloud ? x - time * 0.08 : y - time * (fire ? 0.8 : 0.23);
        const turbulence =
          0.55 +
          0.25 * Math.sin(21 * drift + 11 * z + Math.sin(x * 19 + y * 23)) +
          0.2 * Math.cos(32 * x + 9 * y + 27 * z - time);
        const density =
          Math.max(0, shape * turbulence - (cloud ? 0.19 : 0.075)) *
          (cloud ? 2 : fire ? 4 : 1.4) *
          (cloud ? 1 : 1 - y);
        const alpha = 1 - Math.exp(-density * length),
          weight = trans * alpha;
        const light = cloud ? 0.6 + 0.35 * y : 0.25 + 0.25 * turbulence;
        r += weight * (fire ? 1 : light);
        g += weight * (fire ? 0.18 + 0.76 * (1 - y) * turbulence : light);
        b += weight * (fire ? 0.18 * (1 - y) : light + 0.04);
        trans *= 1 - alpha;
      }
      const k = i * 4;
      pixels[k] = data[k] * trans + 255 * r;
      pixels[k + 1] = data[k + 1] * trans + 255 * g;
      pixels[k + 2] = data[k + 2] * trans + 255 * b;
      pixels[k + 3] = data[k + 3] * trans + 255 * (1 - trans);
    }
    return { width, height, data: pixels };
  };
}

/** Short screen-space shadow rays towards a directional light, in view coordinates (+Z away). */
export function contactShadows(
  depth: Float32Array,
  light: XYZ,
  verticalFov: number,
  reach = 0.5,
  strength = 0.6,
): FramePass {
  const mag = Math.hypot(...light);
  if (!(
    mag > 0 &&
    Number.isFinite(mag) &&
    verticalFov > 0 &&
    verticalFov < 180 &&
    reach > 0 &&
    Number.isFinite(reach) &&
    strength >= 0 &&
    strength <= 1
  ))
    throw RangeError('Invalid light ray');
  const [dx, dy, dz] = light.map((x) => (x * reach) / mag);
  return ({ width, height, data }) => {
    if (depth.length !== width * height || depth.some((v) => v < 0 || !Number.isFinite(v)))
      throw RangeError('Invalid depth');
    const pixels = data.slice(),
      f = height / (2 * Math.tan((verticalFov * Math.PI) / 360));
    for (let i = 0; i < depth.length; i++) {
      const x = i % width,
        y = Math.floor(i / width),
        z = depth[i];
      for (let j = 1; j <= 12; j++) {
        const t = j / 12,
          d = z + dz * t;
        if (d <= 0) break;
        const u = Math.floor(width * 0.5 + ((x + 0.5 - width * 0.5) * z + dx * t * f) / d),
          v = Math.floor(height * 0.5 + ((y + 0.5 - height * 0.5) * z - dy * t * f) / d);
        if (u < 0 || u >= width || v < 0 || v >= height) break;
        if (v === y && u === x) continue;
        const gap = d - depth[v * width + u];
        if (gap > reach * 0.01 && gap < reach * 0.25) {
          for (let c = 0; c < 3; c++) pixels[i * 4 + c] *= 1 - strength * (1 - t * t);
          break;
        }
      }
    }
    return { width, height, data: pixels };
  };
}
