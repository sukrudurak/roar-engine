/**
 * Changing the API kindly: an old name keeps working for at least one minor version and says once, in the
 * console, what to use instead (see docs/SUPPORT.md).
 * @internal
 */
const told = new Set<string>();

export function deprecated(old: string, instead: string, removedIn: string): void {
  if (told.has(old)) return;
  told.add(old);
  console.warn(`[Roar.js] ${old} is old and will be removed in ${removedIn}. Use ${instead} instead.`);
}
