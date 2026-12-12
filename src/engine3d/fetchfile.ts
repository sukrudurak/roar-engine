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
  const res = await fetch(url, { signal: opts.signal });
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
