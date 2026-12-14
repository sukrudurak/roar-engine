/**
 * Roar Motion — Roar's own animation system (MIT licence).
 *
 * to(), from(), fromTo(), timelines with a position parameter, stagger,
 * keyframes, motion paths, yoyo and repeat. Written for Roar.js
 * (see the README credits for the libraries that inspired the style).
 */
import { getEase, type EaseFn, type EaseName } from './eases';

// =====================================================================
// Types
// =====================================================================

export type Target = object;
export type Targets = Target | Target[];

/** How to spread animations over many targets. */
export interface StaggerVars {
  /** Seconds between each target. */
  each?: number;
  /** OR: total seconds shared between all targets. */
  amount?: number;
  /** Where the wave starts: 'start', 'end', 'center', 'edges', 'random' or a number (index). */
  from?: 'start' | 'end' | 'center' | 'edges' | 'random' | number;
}

/** Settings for to(), from(), fromTo() and timeline children. Any other key is a property to animate. */
export interface AnimVars {
  /** Seconds (default 0.5). */
  duration?: number;
  /** e.g. 'power2.out', 'back.inOut', 'elastic.out', 'bounce.out', 'steps(4)', 'linear' */
  ease?: EaseName | EaseFn;
  /** Seconds to wait before starting. */
  delay?: number;
  /** Extra times to play (-1 = forever). */
  repeat?: number;
  /** Go back and forth when repeating. */
  yoyo?: boolean;
  /** Seconds to wait between repeats. */
  repeatDelay?: number;
  /** Spread over many targets: a number of seconds, or StaggerVars. */
  stagger?: number | StaggerVars;
  /** A list of steps, played one after another. */
  keyframes?: Record<string, unknown>[];
  /** Move along a smooth path through these points, e.g. [{x:100,y:50},{x:200,y:0}]. */
  path?: Record<string, number>[];
  /** Turn to face the direction of the path (true, or an extra angle in degrees). */
  autoRotate?: boolean | number;
  /** Start paused. */
  paused?: boolean;
  onStart?: () => void;
  /** Called every frame with progress 0..1. */
  onUpdate?: (progress: number) => void;
  onRepeat?: () => void;
  onComplete?: () => void;
  [prop: string]: unknown;
}

export interface TimelineVars extends Pick<AnimVars, 'repeat' | 'yoyo' | 'repeatDelay' | 'delay' | 'paused' | 'onStart' | 'onUpdate' | 'onRepeat' | 'onComplete'> {
  /** Settings every child gets unless it says otherwise, e.g. { duration: 1, ease: 'power2.inOut' } */
  defaults?: AnimVars;
}

/**
 * Where to put something in a timeline:
 * nothing = at the end · 2 = at 2 seconds · '<' = with the previous one ·
 * '>' = after the previous one · '+=0.5' = half a second after the end ·
 * '-=0.5' = overlap by half a second · 'myLabel' · 'myLabel+=1' · '<0.2'
 */
export type Position = number | string;

const RESERVED = new Set([
  'duration', 'ease', 'delay', 'repeat', 'yoyo', 'repeatDelay', 'stagger', 'keyframes', 'path',
  'autoRotate', 'paused', 'onStart', 'onUpdate', 'onRepeat', 'onComplete', 'curviness', 'defaults',
]);

// =====================================================================
// Reading and writing values (objects, actors and web page elements)
// =====================================================================

const DOM_KEYS = ['x', 'y', 'rotation', 'scale', 'opacity'];

function isElement(t: any): t is HTMLElement {
  return typeof HTMLElement !== 'undefined' && t instanceof HTMLElement;
}

function domState(el: HTMLElement): Record<string, number> {
  const anyEl = el as any;
  if (!anyEl.__roar) anyEl.__roar = { x: 0, y: 0, rotation: 0, scale: 1, opacity: Number(getComputedStyle(el).opacity) || 1 };
  return anyEl.__roar;
}

function read(target: any, key: string): number {
  if (isElement(target) && DOM_KEYS.includes(key)) return domState(target)[key];
  const v = target[key];
  return typeof v === 'number' ? v : parseFloat(v) || 0;
}

function write(target: any, key: string, value: number): void {
  if (isElement(target) && DOM_KEYS.includes(key)) {
    const s = domState(target);
    s[key] = value;
    target.style.transform = `translate(${s.x}px, ${s.y}px) rotate(${s.rotation}deg) scale(${s.scale})`;
    target.style.opacity = String(s.opacity);
    return;
  }
  target[key] = value;
}

/** '+=50' → start + 50, '-=20' → start - 20, '10' → 10 */
function resolve(value: any, start: number): number {
  if (typeof value === 'number') return value;
  const s = String(value).trim();
  if (s.startsWith('+=')) return start + parseFloat(s.slice(2));
  if (s.startsWith('-=')) return start - parseFloat(s.slice(2));
  return parseFloat(s);
}

function propsOf(vars: Record<string, unknown>): string[] {
  return Object.keys(vars).filter((k) => !RESERVED.has(k));
}

// =====================================================================
// Playable — anything with a duration that can repeat and yoyo
// =====================================================================

export abstract class Playable {
  /** Seconds for one play-through. */
  duration = 0;
  repeat = 0;
  yoyo = false;
  repeatDelay = 0;
  onStart?: () => void;
  onUpdate?: (progress: number) => void;
  onRepeat?: () => void;
  onComplete?: () => void;

  /** @internal */ _started = false;
  /** @internal */ _lastTotal = -1;
  /** @internal */ _lastIter = 0;
  /** @internal */ _done = false;
  /** @internal */ _killed = false;

  // Playhead for top-level items (driven by a Motion).
  /** @internal */ _motion?: Motion;
  /** @internal */ _head = 0;
  /** @internal */ _paused = false;
  /** @internal */ _reversed = false;
  /** @internal */ _speed = 1;
  private _resolve?: () => void;
  private _promise?: Promise<void>;

  /** Total seconds including repeats (Infinity if it repeats forever). */
  get totalDuration(): number {
    if (this.repeat < 0) return Infinity;
    return this.duration * (this.repeat + 1) + this.repeatDelay * this.repeat;
  }

  /** @internal Draw the animation at a moment (seconds from its start, repeats included). */
  renderTotal(tt: number): void {
    if (this._killed) return;
    const total = this.totalDuration;
    const clamped = Math.min(Math.max(tt, 0), total);
    if (!this._started && tt > 0) {
      this._started = true;
      this.onStart?.();
    }
    let iter = 0;
    let t: number;
    if (this.duration <= 0) {
      t = tt >= 0 ? 0 : -1;
    } else {
      const cycle = this.duration + this.repeatDelay;
      iter = Math.floor(clamped / cycle);
      if (isFinite(total) && clamped >= total) iter = this.repeat;
      t = Math.min(clamped - iter * cycle, this.duration);
      if (this.yoyo && iter % 2 === 1) t = this.duration - t;
    }
    if (iter !== this._lastIter && this._lastTotal >= 0) this.onRepeat?.();
    this._lastIter = iter;
    this.renderLocal(t);
    this.onUpdate?.(this.duration > 0 ? t / this.duration : tt >= 0 ? 1 : 0);
    const forward = tt >= this._lastTotal;
    if (forward && isFinite(total) && tt >= total && this._lastTotal < total) this.onComplete?.();
    this._lastTotal = tt;
  }

  /** @internal Draw one play-through at local time t (0..duration; -1 = before the start). */
  abstract renderLocal(t: number): void;

  // ---------- Controls ----------

  /** Play forwards (from where it is). */
  play(): this { this._paused = false; this._reversed = false; this.attach(); return this; }
  /** Freeze where it is. */
  pause(): this { this._paused = true; return this; }
  /** Carry on after pause(). */
  resume(): this { this._paused = false; this.attach(); return this; }
  /** Play backwards. */
  reverse(): this { this._paused = false; this._reversed = !this._reversed; this.attach(); return this; }
  /** Start again from the beginning. */
  restart(): this { this._head = 0; this._done = false; this._paused = false; this._reversed = false; this.renderTotal(0); this.attach(); return this; }
  /** Jump to a time in seconds. */
  seek(time: number): this { this._head = time; this.renderTotal(time); return this; }
  /** Read or set how far through it is (0..1). */
  progress(p?: number): number {
    const total = isFinite(this.totalDuration) ? this.totalDuration : this.duration;
    if (p !== undefined) this.seek(p * total);
    return total > 0 ? Math.min(Math.max(this._head / total, 0), 1) : 1;
  }
  /** Speed: 1 = normal, 2 = double speed, 0.5 = slow motion. */
  timeScale(speed?: number): number { if (speed !== undefined) this._speed = speed; return this._speed; }
  /** Is it playing right now? */
  isActive(): boolean { return !!this._motion && !this._paused && !this._done && !this._killed; }
  /** Stop and forget this animation. */
  kill(): void { this._killed = true; this._motion?.detach(this); this._resolve?.(); }

  /** Lets you write: await scene.to(...) */
  then<A = void, B = never>(onDone?: ((v: void) => A | PromiseLike<A>) | null, onFail?: ((e: unknown) => B | PromiseLike<B>) | null): Promise<A | B> {
    if (!this._promise) this._promise = new Promise<void>((r) => (this._resolve = r));
    if (this._done || this._killed) this._resolve?.();
    return this._promise.then(onDone, onFail);
  }

  /** @internal */
  step(dt: number): void {
    if (this._paused || this._done || this._killed) return;
    const total = this.totalDuration;
    this._head += dt * this._speed * (this._reversed ? -1 : 1);
    if (this._head < 0 && this._reversed) {
      this._head = 0;
      this.renderTotal(0);
      this.finish();
      return;
    }
    if (this._head >= 0 || this._started) this.renderTotal(Math.max(this._head, 0));
    if (!this._reversed && this._head >= total) this.finish();
  }

  private finish(): void {
    this._done = true;
    this._motion?.detach(this);
    this._resolve?.();
  }

  private attach(): void {
    this._done = false;
    this._motion?.attach(this);
  }
}

// =====================================================================
// Anim — one animation of one target
// =====================================================================

export class Anim extends Playable {
  private ease: EaseFn;
  private keys: string[];
  private start: Record<string, number> = {};
  private end: Record<string, number> = {};
  private ready = false;
  private path?: Record<string, number>[];
  private autoRotate: boolean | number;

  /** @internal */
  constructor(
    readonly target: Target,
    private vars: AnimVars,
    private fromVars?: Record<string, unknown>,
  ) {
    super();
    this.duration = vars.duration ?? 0.5;
    this.ease = getEase(vars.ease);
    this.repeat = vars.repeat ?? 0;
    this.yoyo = !!vars.yoyo;
    this.repeatDelay = vars.repeatDelay ?? 0;
    this.onStart = vars.onStart;
    this.onUpdate = vars.onUpdate;
    this.onRepeat = vars.onRepeat;
    this.onComplete = vars.onComplete;
    this.path = vars.path;
    this.autoRotate = vars.autoRotate ?? false;
    const pathKeys = this.path?.length ? Object.keys(this.path[0]) : [];
    this.keys = [...new Set([...propsOf(vars), ...(fromVars ? propsOf(fromVars) : []), ...pathKeys])];
  }

  /** @internal Read start values (done at the moment the animation first starts). */
  init(): void {
    if (this.ready) return;
    this.ready = true;
    const t = this.target as any;
    for (const k of this.keys) {
      const current = read(t, k);
      this.start[k] = this.fromVars && k in this.fromVars ? resolve(this.fromVars[k], current) : current;
      this.end[k] = k in this.vars && !RESERVED.has(k) ? resolve(this.vars[k], current) : current;
    }
  }

  /** @internal from(): jump to the start values straight away. */
  applyStartNow(): void {
    this.init();
    for (const k of this.keys) write(this.target, k, this.start[k]);
  }

  renderLocal(t: number): void {
    if (t < 0 && !this.ready) return;
    this.init();
    const p = this.duration > 0 ? this.ease(Math.max(t, 0) / this.duration) : t >= 0 ? 1 : 0;
    if (this.path?.length) return this.renderPath(p);
    for (const k of this.keys) write(this.target, k, this.start[k] + (this.end[k] - this.start[k]) * p);
  }

  private renderPath(p: number): void {
    const keys = Object.keys(this.path![0]);
    const pts = [Object.fromEntries(keys.map((k) => [k, this.start[k]])), ...this.path!];
    const pos = catmullRom(pts, keys, p);
    keys.forEach((k) => write(this.target, k, pos[k]));
    if (this.autoRotate !== false) {
      const ahead = catmullRom(pts, keys, Math.min(p + 0.001, 1));
      const behind = catmullRom(pts, keys, Math.max(p - 0.001, 0));
      const extra = typeof this.autoRotate === 'number' ? this.autoRotate : 0;
      const t = this.target as any;
      if ('ry' in t && 'z' in pos) {
        t.ry = (Math.atan2(ahead.x - behind.x, ahead.z - behind.z) * 180) / Math.PI + extra;
      } else if (isElement(t)) {
        write(t, 'rotation', (Math.atan2(ahead.y - behind.y, ahead.x - behind.x) * 180) / Math.PI + extra);
      } else if ('rotation' in t) {
        t.rotation = Math.atan2(ahead.y - behind.y, ahead.x - behind.x) + (extra * Math.PI) / 180;
      }
    }
  }
}

/** A smooth curve through points (Catmull-Rom spline). p goes 0..1 along the whole path. */
function catmullRom(pts: Record<string, number>[], keys: string[], p: number): Record<string, number> {
  const n = pts.length - 1;
  if (n < 1) return pts[0];
  const f = Math.min(Math.max(p, 0), 1) * n;
  const i = Math.min(Math.floor(f), n - 1);
  const t = f - i;
  const p0 = pts[Math.max(i - 1, 0)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(i + 2, n)];
  const out: Record<string, number> = {};
  const t2 = t * t, t3 = t2 * t;
  for (const k of keys) {
    out[k] = 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3);
  }
  return out;
}

// =====================================================================
// Callback — a function placed on a timeline
// =====================================================================

class Callback extends Playable {
  private fired = false;
  constructor(private fn: () => void) { super(); }
  renderLocal(t: number): void {
    if (t >= 0 && !this.fired) { this.fired = true; this._started = true; this.fn(); }
    if (t < 0) this.fired = false;
  }
}

// =====================================================================
// Timeline — many animations arranged in time
// =====================================================================

interface Child { item: Playable; at: number; }

export class Timeline extends Playable {
  private children: Child[] = [];
  private labels: Record<string, number> = {};
  private last?: Child;
  private defaults: AnimVars;

  /** @internal */
  constructor(vars: TimelineVars = {}) {
    super();
    this.repeat = vars.repeat ?? 0;
    this.yoyo = !!vars.yoyo;
    this.repeatDelay = vars.repeatDelay ?? 0;
    this.onStart = vars.onStart;
    this.onUpdate = vars.onUpdate;
    this.onRepeat = vars.onRepeat;
    this.onComplete = vars.onComplete;
    this.defaults = vars.defaults ?? {};
  }

  /** Animate targets TO these values. */
  to(targets: Targets, vars: AnimVars, position?: Position): this {
    return this.add(build(targets, { ...this.defaults, ...vars }), position, vars.delay);
  }

  /** Animate targets FROM these values to where they are now. */
  from(targets: Targets, vars: AnimVars, position?: Position): this {
    return this.add(build(targets, { ...this.defaults, ...vars }, 'from'), position, vars.delay);
  }

  /** Animate targets from one set of values to another. */
  fromTo(targets: Targets, fromVars: Record<string, unknown>, toVars: AnimVars, position?: Position): this {
    return this.add(build(targets, { ...this.defaults, ...toVars }, 'fromTo', fromVars), position, toVars.delay);
  }

  /** Set values instantly at a point in the timeline. */
  set(targets: Targets, vars: Record<string, unknown>, position?: Position): this {
    return this.add(build(targets, { ...vars, duration: 0 }), position);
  }

  /** Run a function at a point in the timeline. */
  call(fn: () => void, position?: Position): this {
    return this.add(new Callback(fn), position);
  }

  /** Name a moment, so you can place things at 'myLabel' later. */
  label(name: string, position?: Position): this {
    this.labels[name] = this.resolvePosition(position);
    return this;
  }

  /** Leave a gap of some seconds. */
  wait(seconds: number): this {
    return this.add(new Callback(() => {}), `+=${seconds}`);
  }

  /** Put another animation or timeline inside this one. */
  add(item: Playable, position?: Position, delay = 0): this {
    const at = this.resolvePosition(position) + delay;
    if (item._motion) item._motion.detach(item);
    item._motion = undefined;
    const child = { item, at };
    this.children.push(child);
    this.children.sort((a, b) => a.at - b.at);
    this.last = child;
    this.duration = Math.max(this.duration, at + item.totalDuration);
    return this;
  }

  /** The moment of a label, or undefined. */
  labelTime(name: string): number | undefined {
    return this.labels[name];
  }

  private resolvePosition(pos?: Position): number {
    const end = this.duration;
    if (pos === undefined) return end;
    if (typeof pos === 'number') return pos;
    const s = pos.trim();
    const prevStart = this.last?.at ?? 0;
    const prevEnd = this.last ? this.last.at + this.last.item.totalDuration : 0;
    const offset = (rest: string) => (rest ? (rest.startsWith('+=') ? parseFloat(rest.slice(2)) : rest.startsWith('-=') ? -parseFloat(rest.slice(2)) : parseFloat(rest)) : 0);
    if (s.startsWith('<')) return prevStart + offset(s.slice(1));
    if (s.startsWith('>')) return prevEnd + offset(s.slice(1));
    if (s.startsWith('+=') || s.startsWith('-=')) return end + offset(s);
    const m = /^([^+\-]+)((?:\+=|-=).*)?$/.exec(s);
    if (m) {
      const name = m[1];
      if (!(name in this.labels)) this.labels[name] = end;
      return this.labels[name] + offset(m[2] ?? '');
    }
    return end;
  }

  renderLocal(t: number): void {
    // Undo things that have not started yet (latest first), then draw the rest in order.
    for (let i = this.children.length - 1; i >= 0; i--) {
      const c = this.children[i];
      if (t < c.at && c.item._started) c.item.renderTotal(t - c.at);
    }
    for (const c of this.children) {
      if (t >= c.at) c.item.renderTotal(t - c.at);
    }
  }
}

// =====================================================================
// Building animations (stagger, keyframes)
// =====================================================================

function staggerOffsets(count: number, s: number | StaggerVars): number[] {
  const opt: StaggerVars = typeof s === 'number' ? { each: s } : s;
  const order = Array.from({ length: count }, (_, i) => i);
  const from = opt.from ?? 'start';
  let dist: number[];
  if (from === 'random') {
    const shuffled = [...order].sort(() => Math.random() - 0.5);
    dist = order.map((i) => shuffled.indexOf(i));
  } else {
    const origin = from === 'start' ? 0 : from === 'end' ? count - 1 : from === 'center' || from === 'edges' ? (count - 1) / 2 : from;
    dist = order.map((i) => Math.abs(i - origin));
    if (from === 'edges') {
      const max = Math.max(...dist);
      dist = dist.map((d) => max - d);
    }
  }
  const maxDist = Math.max(...dist, 0);
  const each = opt.amount !== undefined ? (maxDist > 0 ? opt.amount / maxDist : 0) : (opt.each ?? 0.1);
  return dist.map((d) => d * each);
}

/** Values can be functions: (index, target, allTargets) => value — a different value for each target. */
function perTarget(vars: Record<string, unknown> | undefined, i: number, t: Target, all: Target[]): any {
  if (!vars) return vars;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(vars)) out[k] = typeof v === 'function' && !RESERVED.has(k) ? v(i, t, all) : v;
  return out;
}

/** @internal Make the right kind of animation for targets and vars. */
export function build(targets: Targets, vars: AnimVars, mode: 'to' | 'from' | 'fromTo' = 'to', fromVars?: Record<string, unknown>): Playable {
  const list = Array.isArray(targets) ? targets : [targets];

  // Many targets + stagger → a small timeline.
  if (list.length > 1 || vars.stagger !== undefined) {
    const { stagger, onStart, onUpdate, onComplete, onRepeat, ...rest } = vars;
    const offsets = staggerOffsets(list.length, stagger ?? 0);
    const tl = new Timeline({ onStart, onUpdate, onComplete, onRepeat });
    list.forEach((t, i) => tl.add(build(t, perTarget(rest, i, t, list), mode, perTarget(fromVars, i, t, list)), offsets[i]));
    return tl;
  }

  const target = list[0];
  vars = perTarget(vars, 0, target, list);
  fromVars = perTarget(fromVars, 0, target, list);

  // Keyframes → steps one after another.
  if (vars.keyframes?.length) {
    const { keyframes, duration, ease, onStart, onUpdate, onComplete, onRepeat, repeat, yoyo, repeatDelay } = vars;
    const tl = new Timeline({ onStart, onUpdate, onComplete, onRepeat, repeat, yoyo, repeatDelay });
    const each = (duration ?? 0.5 * keyframes.length) / keyframes.length;
    for (const k of keyframes) tl.to(target, { duration: each, ease: ease ?? 'power1.inOut', ...k });
    return tl;
  }

  if (mode === 'from') {
    // Start from vars, end where the target is now.
    const startVals: Record<string, unknown> = {};
    const endVals: Record<string, unknown> = {};
    for (const k of propsOf(vars)) {
      startVals[k] = vars[k];
      endVals[k] = read(target, k);
    }
    const settings = Object.fromEntries(Object.entries(vars).filter(([k]) => RESERVED.has(k)));
    const a = new Anim(target, { ...settings, ...endVals }, startVals);
    a.applyStartNow();
    return a;
  }
  if (mode === 'fromTo') {
    const a = new Anim(target, vars, fromVars);
    a.applyStartNow();
    return a;
  }
  return new Anim(target, vars);
}

// =====================================================================
// Motion — the "clock" that plays animations
// =====================================================================

export class Motion {
  private items = new Set<Playable>();
  private raf = 0;

  /** Animate targets TO these values. */
  to(targets: Targets, vars: AnimVars): Playable {
    return this.start(build(targets, vars), vars.delay, vars.paused);
  }

  /** Animate targets FROM these values to where they are now. */
  from(targets: Targets, vars: AnimVars): Playable {
    return this.start(build(targets, vars, 'from'), vars.delay, vars.paused);
  }

  /** Animate from one set of values to another. */
  fromTo(targets: Targets, fromVars: Record<string, unknown>, toVars: AnimVars): Playable {
    return this.start(build(targets, toVars, 'fromTo', fromVars), toVars.delay, toVars.paused);
  }

  /** Set values straight away. */
  set(targets: Targets, vars: Record<string, unknown>): void {
    build(targets, { ...vars, duration: 0 }).renderTotal(0);
  }

  /** Make a timeline to arrange many animations in time. */
  timeline(vars: TimelineVars = {}): Timeline {
    const tl = new Timeline(vars);
    this.start(tl, vars.delay, vars.paused);
    return tl;
  }

  /** Stop animations: all of them, or only those of one target. */
  kill(target?: Target): void {
    for (const it of [...this.items]) {
      if (!target || (it instanceof Anim && it.target === target)) it.kill();
    }
  }

  /** Move every animation forward by dt seconds (games call this every frame). */
  tick(dt: number): void {
    for (const it of [...this.items]) it.step(dt);
  }

  /** Play animations on a normal web page (not inside a game). */
  autoPlay(): this {
    if (this.raf || typeof requestAnimationFrame === 'undefined') return this;
    let last = performance.now();
    const loop = (now: number) => {
      this.tick(Math.min((now - last) / 1000, 0.1));
      last = now;
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
    return this;
  }

  /** @internal */
  attach(item: Playable): void {
    item._motion = this;
    this.items.add(item);
  }

  /** @internal */
  detach(item: Playable): void {
    this.items.delete(item);
  }

  private start(item: Playable, delay = 0, paused = false): Playable {
    item._head = -delay;
    item._paused = paused;
    this.attach(item);
    return item;
  }
}

/** A ready-made Motion that plays by itself — for animating web pages and menus. */
export const motion = new Motion();
let autoStarted = false;
/** Animate anything on a web page (starts its own clock on first use). */
export function animate(targets: Targets, vars: AnimVars): Playable {
  if (!autoStarted) { motion.autoPlay(); autoStarted = true; }
  return motion.to(targets, vars);
}
