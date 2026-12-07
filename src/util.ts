/** A random number between min and max. */
export const rand = (min: number, max: number) => min + Math.random() * (max - min);

/** A random whole number from min to max (both included). */
export const randInt = (min: number, max: number) => Math.floor(rand(min, max + 1));

/** A random item from a list. */
export const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

/** Keep a value between min and max. */
export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/** Move from a to b by t (0..1). */
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
