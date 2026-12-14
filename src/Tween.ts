/** Easing functions: take a value 0..1 and return a value 0..1. */
export const Ease = {
  linear: (t: number) => t,
  inQuad: (t: number) => t * t,
  outQuad: (t: number) => 1 - (1 - t) * (1 - t),
  inOutQuad: (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  outBack: (t: number) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  outElastic: (t: number) => {
    if (t === 0 || t === 1) return t;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
  },
};

export type EaseFn = (t: number) => number;

export interface TweenOptions {
  ease?: EaseFn;
  delay?: number;
  onDone?: () => void;
}

/** A small tween: moves number properties of an object over time. */
export class Tween {
  private from: Record<string, number> = {};
  private time = 0;
  done = false;

  constructor(
    private target: Record<string, unknown>,
    private to: Record<string, number>,
    private duration: number,
    private opts: TweenOptions = {},
  ) {
    this.time = -(opts.delay ?? 0);
  }

  step(dt: number): void {
    if (this.done) return;
    const starting = this.time < 0 && this.time + dt >= 0;
    this.time += dt;
    if (this.time < 0) return;
    if (starting || Object.keys(this.from).length === 0) {
      for (const k of Object.keys(this.to)) this.from[k] = Number(this.target[k]);
    }
    const t = Math.min(1, this.duration <= 0 ? 1 : this.time / this.duration);
    const e = (this.opts.ease ?? Ease.outQuad)(t);
    for (const k of Object.keys(this.to)) {
      this.target[k] = this.from[k] + (this.to[k] - this.from[k]) * e;
    }
    if (t >= 1) {
      this.done = true;
      this.opts.onDone?.();
    }
  }
}
