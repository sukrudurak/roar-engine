/**
 * The small, always-included part of Roar Motion that every scene uses.
 * The real animation code is downloaded only on the first animation call.
 *
 * @internal
 */
import type { AnimVars, Motion, Playable, Targets, Timeline, TimelineVars } from './Motion';
import { loadMotionModule, standIn } from './lazy';

const SETTINGS = new Set([
  'duration', 'ease', 'delay', 'repeat', 'yoyo', 'repeatDelay', 'stagger', 'keyframes', 'path',
  'autoRotate', 'paused', 'onStart', 'onUpdate', 'onRepeat', 'onComplete', 'defaults',
]);

const isElement = (t: any) => typeof HTMLElement !== 'undefined' && t instanceof HTMLElement;
const list = (t: Targets): object[] => (Array.isArray(t) ? t : [t]);
const props = (v: Record<string, unknown>) => Object.keys(v).filter((k) => !SETTINGS.has(k));

function value(v: any, i: number, t: object, all: object[], current: number): number {
  if (typeof v === 'function') v = v(i, t, all);
  if (typeof v === 'number') return v;
  const s = String(v).trim();
  if (s.startsWith('+=')) return current + parseFloat(s.slice(2));
  if (s.startsWith('-=')) return current - parseFloat(s.slice(2));
  return parseFloat(s);
}

export class SceneMotion {
  private motion?: Motion;
  private ready?: Promise<Motion>;

  /** Has the animation code arrived yet? */
  get loaded(): boolean {
    return !!this.motion;
  }

  /** Download the animation code now (optional — it also happens on first use). */
  load(): Promise<Motion> {
    if (!this.ready) {
      this.ready = loadMotionModule().then((m) => (this.motion = new m.Motion()));
    }
    return this.ready;
  }

  to(targets: Targets, vars: AnimVars): Playable {
    if (this.motion) return this.motion.to(targets, vars);
    return standIn(this.load(), (m) => m.to(targets, vars));
  }

  from(targets: Targets, vars: AnimVars): Playable {
    if (this.motion) return this.motion.from(targets, vars);
    // Not downloaded yet: jump to the start values NOW (no flash), and remember where to end.
    const all = list(targets);
    const keys = props(vars);
    if (vars.keyframes || vars.path || all.some(isElement)) return standIn(this.load(), (m) => m.from(targets, vars));
    const ends = all.map((t: any) => Object.fromEntries(keys.map((k) => [k, Number(t[k]) || 0])));
    const starts = all.map((t: any, i) => Object.fromEntries(keys.map((k) => [k, value(vars[k], i, t, all, ends[i][k])])));
    all.forEach((t: any, i) => keys.forEach((k) => (t[k] = starts[i][k])));
    const settings = Object.fromEntries(Object.entries(vars).filter(([k]) => SETTINGS.has(k)));
    const fromVars = Object.fromEntries(keys.map((k) => [k, (i: number) => starts[i][k]]));
    const toVars = { ...settings, ...Object.fromEntries(keys.map((k) => [k, (i: number) => ends[i][k]])) };
    return standIn(this.load(), (m) => m.fromTo(targets, fromVars, toVars));
  }

  fromTo(targets: Targets, fromVars: Record<string, unknown>, toVars: AnimVars): Playable {
    if (this.motion) return this.motion.fromTo(targets, fromVars, toVars);
    const all = list(targets);
    if (!all.some(isElement)) this.setNow(all, fromVars);
    return standIn(this.load(), (m) => m.fromTo(targets, fromVars, toVars));
  }

  set(targets: Targets, vars: Record<string, unknown>): void {
    if (this.motion) return this.motion.set(targets, vars);
    const all = list(targets);
    if (all.some(isElement)) {
      this.load().then((m) => m.set(targets, vars));
      return;
    }
    this.setNow(all, vars);
  }

  timeline(vars: TimelineVars = {}): Timeline {
    if (this.motion) return this.motion.timeline(vars);
    return standIn(this.load(), (m) => m.timeline(vars));
  }

  kill(target?: object): void {
    this.motion?.kill(target);
  }

  tick(dt: number): void {
    this.motion?.tick(dt);
  }

  private setNow(all: object[], vars: Record<string, unknown>): void {
    const keys = props(vars);
    all.forEach((t: any, i) => keys.forEach((k) => (t[k] = value(vars[k], i, t, all, Number(t[k]) || 0))));
  }
}
