/** A fixed-rate silent VP8 WebM for offline cinema exports. EBML times are milliseconds. */
function uint(n: number) {
  const bytes: number[] = [];
  do {
    bytes.unshift(n % 256);
    n = Math.floor(n / 256);
  } while (n > 0);
  return Uint8Array.from(bytes);
}
function element(id: number, ...payload: BlobPart[]) {
  const blob = new Blob(payload);
  let length = 1;
  while (blob.size >= 2 ** (7 * length) - 1) length++;
  return new Blob([uint(id), uint(2 ** (7 * length) + blob.size), blob]);
}
const numberElement = (id: number, n: number) => element(id, uint(n));

/** Draw and encode exactly count frames, independent of rendering speed. Requires WebCodecs. */
export async function exportWebM(
  canvas: HTMLCanvasElement,
  count: number,
  fps: number,
  draw: (index: number) => void | Promise<void>,
  signal?: AbortSignal,
) {
  const { width, height } = canvas;
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 100000 ||
    !Number.isInteger(fps) ||
    fps < 1 ||
    fps > 120 ||
    !width ||
    !height ||
    width > 8192 ||
    height > 8192
  )
    throw RangeError('Invalid movie settings');
  if (typeof VideoEncoder === 'undefined')
    throw Error('WebCodecs unavailable. Use PNG frames or Record video.');
  const config = {
    codec: 'vp8',
    width,
    height,
    framerate: fps,
    bitrate: Math.round(Math.min(50000000, Math.max(250000, width * height * fps * 0.18))),
  };
  if (!(await VideoEncoder.isConfigSupported(config)).supported)
    throw Error('VP8 unavailable at this resolution');
  const header = element(
    0x1a45dfa3,
    numberElement(0x4286, 1),
    numberElement(0x42f7, 1),
    numberElement(0x42f2, 4),
    numberElement(0x42f3, 8),
    element(0x4282, 'webm'),
    numberElement(0x4287, 2),
    numberElement(0x4285, 2),
  );
  const duration = new ArrayBuffer(8);
  new DataView(duration).setFloat64(0, (1000 * count) / fps);
  const info = element(
    0x1549a966,
    numberElement(0x2ad7b1, 1000000),
    element(0x4d80, 'Roar'),
    element(0x5741, 'Roar'),
    element(0x4489, duration),
  );
  const track = element(
    0x1654ae6b,
    element(
      0xae,
      numberElement(0xd7, 1),
      numberElement(0x73c5, 1),
      numberElement(0x83, 1),
      element(0x86, 'V_VP8'),
      numberElement(0x23e383, Math.round(1e9 / fps)),
      element(0xe0, numberElement(0xb0, width), numberElement(0xba, height)),
    ),
  );
  const clusters: Blob[] = [];
  let failure: Error | undefined,
    bytes = 0;
  const encoder = new VideoEncoder({
    error: (e) => {
      failure = e;
    },
    output: (chunk) => {
      if (failure) return;
      bytes += chunk.byteLength;
      if (bytes > 512 * 1024 * 1024) {
        failure = new Error('Movie exceeds 512 MiB. Export a shorter range.');
        return;
      }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      const block = element(0xa3, new Uint8Array([129, 0, 0, chunk.type === 'key' ? 128 : 0]), data);
      clusters.push(element(0x1f43b675, numberElement(0xe7, Math.round(chunk.timestamp / 1000)), block));
    },
  });
  try {
    encoder.configure(config);
    for (let i = 0; i < count; i++) {
      signal?.throwIfAborted();
      await draw(i);
      signal?.throwIfAborted();
      if (failure) throw failure;
      if (canvas.width !== width || canvas.height !== height) throw Error('Canvas changed size');
      const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / fps) });
      try {
        encoder.encode(frame, { keyFrame: i % (2 * fps) === 0 });
      } finally {
        frame.close();
      }
      if (encoder.encodeQueueSize >= 4) await encoder.flush();
    }
    await encoder.flush();
    signal?.throwIfAborted();
    if (failure) throw failure;
    if (clusters.length !== count) throw Error('Missing encoded frames');
    return new Blob([header, element(0x18538067, info, track, new Blob(clusters))], { type: 'video/webm' });
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
}
