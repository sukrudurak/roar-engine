/**
 * Eases — how an animation speeds up and slows down.
 *
 * Use a name like 'power2.out', 'back.inOut', 'elastic.out', 'bounce.out',
 * 'sine.in', 'expo.inOut', 'steps(5)' or 'linear'.
 * Just 'power2' means 'power2.out'.
 */
export type EaseFn = (t: number) => number;

type Kind = 'in' | 'out' | 'inOut';
type Family =
  | 'power1' | 'power2' | 'power3' | 'power4'
  | 'quad' | 'cubic' | 'quart' | 'quint'
  | 'sine' | 'expo' | 'circ' | 'back' | 'elastic' | 'bounce';

/** All ease names Roar understands. */
export type EaseName = 'linear' | 'none' | Family | `${Family}.${Kind}` | `steps(${number})`;

const bounceOut: EaseFn = (t) => {
  const n = 7.5625, d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
  return n * (t -= 2.625 / d) * t + 0.984375;
};

/** The "in" version of each family; out and inOut are made from it. */
const IN: Record<string, EaseFn> = {
  power1: (t) => t * t,
  power2: (t) => t * t * t,
  power3: (t) => t * t * t * t,
  power4: (t) => t * t * t * t * t,
  sine: (t) => 1 - Math.cos((t * Math.PI) / 2),
  expo: (t) => (t === 0 ? 0 : Math.pow(2, 10 * t - 10)),
  circ: (t) => 1 - Math.sqrt(1 - t * t),
  back: (t) => 2.70158 * t * t * t - 1.70158 * t * t,
  elastic: (t) => (t === 0 || t === 1 ? t : -Math.pow(2, 10 * t - 10) * Math.sin((t * 10 - 10.75) * ((2 * Math.PI) / 3))),
  bounce: (t) => 1 - bounceOut(1 - t),
};
const ALIAS: Record<string, string> = { quad: 'power1', cubic: 'power2', quart: 'power3', quint: 'power4' };

const make = (inFn: EaseFn, kind: Kind): EaseFn => {
  if (kind === 'in') return inFn;
  if (kind === 'out') return (t) => 1 - inFn(1 - t);
  return (t) => (t < 0.5 ? inFn(t * 2) / 2 : 1 - inFn((1 - t) * 2) / 2);
};

const cache = new Map<string, EaseFn>();

/** Turn an ease name (or function) into an ease function. */
export function getEase(ease?: EaseName | EaseFn | string): EaseFn {
  if (typeof ease === 'function') return ease;
  const name = (ease ?? 'power1.out').trim();
  const hit = cache.get(name);
  if (hit) return hit;
  let fn: EaseFn;
  const steps = /^steps\((\d+)\)$/.exec(name);
  if (name === 'linear' || name === 'none') fn = (t) => t;
  else if (steps) {
    const n = Math.max(1, Number(steps[1]));
    fn = (t) => (t >= 1 ? 1 : Math.floor(t * n) / n);
  } else {
    const [familyRaw, kindRaw] = name.split('.');
    const family = ALIAS[familyRaw] ?? familyRaw;
    const kind = (kindRaw ?? 'out') as Kind;
    const inFn = IN[family];
    if (!inFn || !['in', 'out', 'inOut'].includes(kind)) {
      console.warn(`[Roar.js] Unknown ease "${name}". Using "power1.out".`);
      fn = make(IN.power1, 'out');
    } else fn = make(inFn, kind);
  }
  cache.set(name, fn);
  return fn;
}

/** Every family name, handy for menus and teaching pages. */
export const EASE_FAMILIES: Family[] = ['power1', 'power2', 'power3', 'power4', 'sine', 'expo', 'circ', 'back', 'elastic', 'bounce'];
