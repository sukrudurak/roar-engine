/** @internal */
/** Turn '0-5', '0,2,4' or [0, 1] into a list of frame numbers. */
export function parseFrames(f: number[] | string): number[] {
  if (Array.isArray(f)) return f;
  const out: number[] = [];
  for (const part of f.split(',')) {
    const p = part.trim();
    if (!p) continue;
    const m = /^(\d+)\s*-\s*(\d+)$/.exec(p);
    if (m) {
      const a = +m[1], b = +m[2];
      const step = a <= b ? 1 : -1;
      for (let i = a; step > 0 ? i <= b : i >= b; i += step) out.push(i);
    } else out.push(Number(p));
  }
  return out.filter((n) => Number.isFinite(n));
}
