/**
 * Ids for new objects, scenes and assets.
 * They are random (about 2.8 million million choices), so a reopened project never gets an id it already uses.
 * The old ids restarted from the clock in each session and could repeat (ROAR-040).
 */
const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

export function newId(prefix: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += ALPHABET[b % 36];
  return `${prefix}-${s}`;
}
