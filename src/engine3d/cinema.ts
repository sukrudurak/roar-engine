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
    return { ...frame, data };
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
    return { ...frame, data };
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
    return { ...frame, data };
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
  if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) throw Error('Use PNG export in this browser');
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
    return { ...frame, data };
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
    return { ...frame, data };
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
