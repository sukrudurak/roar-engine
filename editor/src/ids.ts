/**
 * Ids for new objects, scenes and assets.
 * Each id has 12 random characters from 0-9 and a-z (about 4.7 × 10^18 choices), so a project never gets the same
 * id twice in practice (ROAR-040). Every character is equally likely: bytes that would favour some characters are
 * thrown away and drawn again.
 */
const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
const LENGTH = 12;
const LIMIT = 252; // the largest multiple of 36 below 256

export function newId(prefix: string): string {
  let s = '';
  const bytes = new Uint8Array(LENGTH * 2);
  while (s.length < LENGTH) {
    crypto.getRandomValues(bytes);
    for (const b of bytes) {
      if (b < LIMIT) s += ALPHABET[b % 36];
      if (s.length === LENGTH) break;
    }
  }
  return `${prefix}-${s}`;
}
