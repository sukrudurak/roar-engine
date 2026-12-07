/**
 * Lazy Motion.
 *
 * The animation system lives in its own small file. It is downloaded the
 * FIRST time a scene calls to(), from(), fromTo(), set() or timeline().
 * Games that never animate never download it.
 *
 * Until the file arrives, Roar hands back a stand-in that remembers every
 * call (to, label, pause, ...) and replays them the moment Motion is ready.
 *
 * @internal
 */
import type { Motion as MotionType } from './Motion';

type MotionModule = typeof import('./Motion');

let modulePromise: Promise<MotionModule> | undefined;
let loaded: MotionModule | undefined;

/** Download the Motion file (only once). */
export function loadMotionModule(): Promise<MotionModule> {
  if (!modulePromise) modulePromise = import('./Motion').then((m) => (loaded = m));
  return modulePromise;
}

/** The Motion file, if it has arrived already. */
export function motionModule(): MotionModule | undefined {
  return loaded;
}

// Methods that ask a question. Before Motion arrives they answer with a sensible default.
const QUESTIONS: Record<string, unknown> = { progress: 0, timeScale: 1, isActive: true, labelTime: undefined };

const REAL = Symbol('roar.real');

/** Swap stand-ins for the real objects (e.g. tl.add(otherStandIn)). */
function unwrap(v: any): any {
  return v && typeof v === 'object' && v[REAL] ? v[REAL]() : v;
}

/**
 * A stand-in for an animation or timeline that is still downloading.
 * create() makes the real thing once Motion is ready.
 */
export function standIn<T extends object>(ready: Promise<MotionType>, create: (m: MotionType) => T): T {
  let real: T | undefined;
  const queue: { name: string; args: unknown[] }[] = [];
  let proxy: any;

  ready.then((m) => {
    real = create(m);
    for (const { name, args } of queue) (real as any)[name](...args.map(unwrap));
    queue.length = 0;
  });

  proxy = new Proxy(
    {},
    {
      get(_t, name: string | symbol) {
        if (name === REAL) return () => real;
        if (real) {
          const v = (real as any)[name];
          return typeof v === 'function' ? v.bind(real) : v;
        }
        if (name === 'then') {
          // await standIn → wait for Motion, then for the real animation to finish.
          return (ok?: any, fail?: any) =>
            ready.then(() => Promise.resolve().then(() => (real as any).then((v: unknown) => v))).then(ok, fail);
        }
        if (typeof name !== 'string') return undefined;
        if (name in QUESTIONS) return (...args: unknown[]) => {
          if (args.length && args[0] !== undefined) queue.push({ name, args });
          return QUESTIONS[name];
        };
        return (...args: unknown[]) => {
          queue.push({ name, args });
          return proxy; // keep chaining: tl.to(...).label(...).call(...)
        };
      },
    },
  );
  return proxy as T;
}
