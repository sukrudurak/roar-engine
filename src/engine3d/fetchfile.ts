/**
 * Downloading model files safely: a size limit (so a huge or endless file cannot fill the memory),
 * stopping when the scene that asked for it is gone, and joining paths the standard way.
 */

/** The biggest model file (or one of its parts) Roar will read by default: 256 MB. */
export const MODEL_LIMIT = 256 * 1024 * 1024;

export interface FetchOptions {
  /** Stop the download (a scene ending stops its downloads). */
  signal?: AbortSignal;
  /** Biggest size in bytes (default MODEL_LIMIT). */
  maxBytes?: number;
  /** Limits on what a model unpacks into (a small compressed file can unpack into a huge one). */
  budget?: Partial<LoadBudget>;
}

/**
 * How much one model may unpack into. A size limit on the download is not enough: compressed meshes and
 * pictures can be small to download and huge in memory. The defaults are far above what a game needs, and well
 * below what would stop a browser tab; raise them in scene.model(url, x, y, z, { budget }) if a real model needs it.
 */
export interface LoadBudget {
  /** Corners (vertices) in all meshes together (default 5,000,000). */
  vertices: number;
  /** Triangle corners (indices) in all meshes together (default 15,000,000). */
  indices: number;
  /** Pixels in one picture (default 8192 × 8192). Bigger pictures are left out, with a warning. */
  picturePixels: number;
  /** Keyframe values in all animations together (default 20,000,000). */
  animationValues: number;
}

export const DEFAULT_BUDGET: LoadBudget = { vertices: 5_000_000, indices: 15_000_000, picturePixels: 8192 * 8192, animationValues: 20_000_000 };

/** Counts what a model unpacks into and stops with a clear message when it goes over the budget. */
export function budgetFor(b: Partial<LoadBudget> = {}) {
  const max = { ...DEFAULT_BUDGET, ...b };
  const used = { vertices: 0, indices: 0, animationValues: 0 };
  const words = { vertices: 'corners (vertices)', indices: 'triangle corners (indices)', animationValues: 'animation values' };
  return {
    max,
    spend(kind: keyof typeof used, n: number) {
      if (!Number.isFinite(n) || n < 0) throw new Error(`[Roar.js] This model is damaged: it gives ${n} ${words[kind]}.`);
      used[kind] += n;
      if (used[kind] > max[kind]) {
        throw new Error(`[Roar.js] This model unpacks into more than ${max[kind].toLocaleString('en-GB')} ${words[kind]}, too much to open safely. Simplify it, or raise the limit with { budget: { ${kind}: ... } }.`);
      }
    },
  };
}

/**
 * A picture's width and height read from its first bytes (PNG, JPEG, WebP, GIF), without unpacking it, so a
 * picture that would unpack into gigabytes can be refused first. null if the format is not recognised.
 */
export function pictureSize(b: Uint8Array): { width: number; height: number } | null {
  const u32 = (o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { width: u32(16), height: u32(20) };
  if (b.length >= 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return { width: b[6] | (b[7] << 8), height: b[8] | (b[9] << 8) };
  if (b.length >= 30 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) {
    const kind = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (kind === 'VP8X') return { width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    if (kind === 'VP8 ') return { width: (b[26] | (b[27] << 8)) & 0x3fff, height: (b[28] | (b[29] << 8)) & 0x3fff };
    if (kind === 'VP8L') { const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); return { width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 }; }
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let o = 2;
    while (o + 9 < b.length) {
      if (b[o] !== 0xff) { o++; continue; }
      const m = b[o + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { height: (b[o + 5] << 8) | b[o + 6], width: (b[o + 7] << 8) | b[o + 8] };
      o += 2 + ((b[o + 2] << 8) | b[o + 3]);
    }
  }
  return null;
}

/**
 * A plain message for a file that could not be read because it is damaged, cut short or not what its name says.
 * Messages Roar already wrote, and a stopped download, pass through unchanged; the original error is kept as cause.
 */
export function damaged(e: unknown, what: string): Error {
  if (e instanceof Error && (e.message.startsWith('[Roar.js]') || e.name === 'AbortError')) return e;
  const detail = e instanceof Error ? e.message.slice(0, 120) : String(e).slice(0, 120);
  const err = new Error(`[Roar.js] This ${what} file is damaged, cut short or not really a ${what} file, so it cannot be opened (${detail}).`);
  (err as Error & { cause?: unknown }).cause = e;
  return err;
}

/** Join a path inside a model (texture.png, model.bin) to the model's own address, like a browser would. */
export function resolveUrl(rel: string, base: string): string {
  if (/^(data|blob):/i.test(rel)) return rel;
  try {
    const root = typeof location !== 'undefined' && /^https?:|^file:/.test(location.href) ? location.href : 'http://roar.invalid/';
    const href = new URL(rel, new URL(base || './', root)).href;
    return href.startsWith('http://roar.invalid/') ? href.slice('http://roar.invalid/'.length) : href;
  } catch {
    return (base.includes('/') ? base.slice(0, base.lastIndexOf('/') + 1) : '') + rel;
  }
}

const mb = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;

/** Download a file as bytes, refusing anything bigger than the limit (checked while it downloads). */
export async function fetchBytes(url: string, opts: FetchOptions = {}): Promise<ArrayBuffer> {
  const max = opts.maxBytes ?? MODEL_LIMIT;
  const name = url.startsWith('data:') ? 'the model data' : `"${url.slice(0, 80)}"`;
  let res: Response;
  try {
    res = await fetch(url, { signal: opts.signal });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;   // stopped on purpose (the scene ended)
    throw new Error(`[Roar.js] Could not download ${name}: the address is wrong or the network is not working.`);
  }
  if (!res.ok) throw new Error(`[Roar.js] Could not load ${name} (${res.status}).`);
  const said = Number(res.headers.get('content-length'));
  if (said > max) throw new Error(`[Roar.js] ${name} is ${mb(said)}, bigger than the ${mb(max)} limit.`);
  if (!res.body) {
    const buf = await res.arrayBuffer();
    if (buf.byteLength > max) throw new Error(`[Roar.js] ${name} is bigger than the ${mb(max)} limit.`);
    return buf;
  }
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      void reader.cancel();
      throw new Error(`[Roar.js] ${name} is bigger than the ${mb(max)} limit.`);
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.byteLength; }
  return out.buffer;
}
