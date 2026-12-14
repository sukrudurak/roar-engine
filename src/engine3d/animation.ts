/**
 * Model animations: clips made of tracks, and a player that blends between them.
 * Used by the advanced 3D API.
 */
import { quat, type Quat } from './math';
import type { Node3D } from './scene';

export type TrackPath = 'translation' | 'rotation' | 'scale';

export interface Track {
  node: Node3D;
  path: TrackPath;
  times: Float32Array;
  values: Float32Array;
  interpolation: 'LINEAR' | 'STEP' | 'CUBICSPLINE';
}

export class Clip {
  readonly duration: number;
  constructor(public name: string, public tracks: Track[], minimumDuration = 0) {
    this.duration = tracks.reduce((m, t) => Math.max(m, t.times[t.times.length - 1] ?? 0), minimumDuration);
  }
}

export function checkWeight(weight: number) {
  if (!Number.isFinite(weight) || weight < 0 || weight > 1)
    throw RangeError('Animation weight must be between 0 and 1');
}

/** Resolve an exact clip name without guessing between duplicates. */
export function uniqueClip(clips: Clip[], name: string): Clip {
  const matches = clips.filter(c => c.name === name);
  if (matches.length !== 1) throw RangeError('Expected one animation clip: ' + name);
  return matches[0];
}

/** Resolve a named descendant for bone masks and root motion. */
export function uniqueJoint(root: Node3D, name: string): Node3D {
  const matches: Node3D[] = [];
  root.traverse(node => { if (node.name === name) matches.push(node); });
  if (!name || matches.length !== 1 || matches[0] === root)
    throw RangeError('Expected one movable child: ' + name);
  return matches[0];
}

/** Read a track at time t into out (3 values, or 4 for rotation). */
export function sample(tr: Track, t: number, out: Float32Array): void {
  const size = tr.path === 'rotation' ? 4 : 3;
  const times = tr.times;
  const cubic = tr.interpolation === 'CUBICSPLINE';
  const stride = cubic ? size * 3 : size;
  const off = cubic ? size : 0; // cubic spline keys are [in, value, out]
  const n = times.length;
  if (t <= times[0] || n === 1) { for (let i = 0; i < size; i++) out[i] = tr.values[off + i]; return; }
  if (t >= times[n - 1]) { for (let i = 0; i < size; i++) out[i] = tr.values[(n - 1) * stride + off + i]; return; }
  let k = 0, end = n - 1;
  while (end - k > 1) {
    const mid = (end + k) >>> 1;
    if (times[mid] <= t) k = mid;
    else end = mid;
  }
  const t0 = times[k], t1 = times[k + 1];
  const f = (t - t0) / (t1 - t0);
  const a = k * stride + off, b = (k + 1) * stride + off;
  if (tr.interpolation === 'STEP') { for (let i = 0; i < size; i++) out[i] = tr.values[a + i]; return; }
  if (cubic) {
    // Hermite tangents are rates per second. Scale both by the key interval.
    const dt = t1 - t0, g = 1 - f;
    for (let i = 0; i < size; i++) {
      out[i] = (1 + 2 * f) * g * g * tr.values[a + i] + f * g * g * dt * tr.values[a + size + i]
             + (1 + 2 * g) * f * f * tr.values[b + i] - g * f * f * dt * tr.values[b - size + i];
    }
    if (size === 4) quat.normalize(out, out);
    return;
  }
  if (size === 4) {
    const qa = tr.values.subarray(a, a + 4) as Quat, qb = tr.values.subarray(b, b + 4) as Quat;
    quat.slerp(out as Quat, qa, qb, f);
    return;
  }
  for (let i = 0; i < size; i++) out[i] = tr.values[a + i] + (tr.values[b + i] - tr.values[a + i]) * f;
}

export interface Action { previous: number; wraps: number; clip: Clip; time: number; weight: number; target: number; fadeSpeed: number; loop: boolean; speed: number; done: boolean; }

/** Plays model animations, with smooth cross-fades. */
export class AnimationPlayer {
  private actions: Action[] = [];
  private tmp = new Float32Array(4);
  paused = false;
  beforeUpdate?: () => void;
  beforePose?: () => void;
  onPose?: (actions: readonly Action[], seeking: boolean, dt: number) => void;
  onFinish?: () => void;
  get current(): Action | undefined { return this.actions.find(a => a.target === 1) ?? this.actions[0]; }

  /** @internal Install synchronised looping actions without advancing the clock. */
  mix(actions: Action[]): void {
    this.actions = actions;
    this.pose();
  }

  seek(seconds: number): void {
    const action = this.current;
    if (!action) return;
    action.time = Math.max(0, Math.min(seconds, action.clip.duration));
    action.done = false;
    action.weight = 1;
    this.actions = [action];
    this.pose();
    this.onPose?.(this.actions, true, 0);
  }

  play(clip: Clip, opts: { loop?: boolean; fade?: number; speed?: number } = {}): void {
    this.paused = false;
    this.beforePose?.();
    this.beforeUpdate = this.beforePose = this.onFinish = this.onPose = undefined;
    const fade = opts.fade ?? 0.2;
    for (const a of this.actions) { a.target = 0; a.fadeSpeed = fade > 0 ? 1 / fade : Infinity; }
    const existing = this.actions.find((a) => a.clip === clip);
    const act: Action = existing ?? { previous: 0, wraps: 0, clip, time: 0, weight: 0, target: 1, fadeSpeed: 0, loop: true, speed: 1, done: false };
    act.time = 0;
    act.done = false;
    act.loop = opts.loop !== false;
    act.speed = opts.speed ?? 1;
    act.target = 1;
    act.fadeSpeed = fade > 0 ? 1 / fade : Infinity;
    if (!this.actions.some((a) => a.weight > 0) || !isFinite(act.fadeSpeed)) act.weight = 1;
    if (!existing) this.actions.push(act);
  }

  stop(): void {
    this.actions = [];
    this.paused = false;
    this.beforePose?.();
    this.beforeUpdate = this.beforePose = this.onFinish = this.onPose = undefined;
  }

  update(dt: number): void {
    if (!this.actions.length || this.paused) return;
    if (dt > 0) this.beforeUpdate?.();
    let completed = false;
    for (const a of this.actions) {
      a.weight += Math.sign(a.target - a.weight) * Math.min(Math.abs(a.target - a.weight), (isFinite(a.fadeSpeed) ? dt * a.fadeSpeed : 1));
      a.previous = a.time;
      a.wraps = 0;
      if (!a.done) {
        a.time += dt * a.speed;
        if (a.loop && a.clip.duration > 0) {
          a.wraps = Math.floor(a.time / a.clip.duration);
          a.time %= a.clip.duration;
        }
        else if (a.time >= a.clip.duration) { a.time = a.clip.duration; a.done = true; if (a.target === 1) completed = true; }
      }
    }
    this.actions = this.actions.filter((a) => a.weight > 0 || a.target > 0);

    this.pose();
    const finish = this.onFinish;
    this.onPose?.(this.actions, false, dt);
    if (completed && finish === this.onFinish) finish?.();
  }

  private pose(): void {
    this.beforePose?.();
    // Blend every action into the nodes, by weight.
    const total = this.actions.reduce((s, a) => s + a.weight, 0) || 1;
    const seen = new Map<string, { node: Node3D; path: TrackPath; sum: Float32Array; w: number }>();
    for (const a of this.actions) {
      if (a.weight <= 0) continue;
      const w = a.weight / total;
      for (const tr of a.clip.tracks) {
        sample(tr, a.time, this.tmp);
        const key = `${tr.node.id}|${tr.path}`;
        let s = seen.get(key);
        if (!s) { s = { node: tr.node, path: tr.path, sum: new Float32Array(4), w: 0 }; seen.set(key, s); }
        if (tr.path === 'rotation') {
          if (s.w === 0) s.sum.set(this.tmp);
          else quat.slerp(s.sum as Quat, s.sum as Quat, this.tmp as Quat, w / (s.w + w));
        } else for (let i = 0; i < 3; i++) s.sum[i] += this.tmp[i] * w;
        s.w += w;
      }
    }
    for (const s of seen.values()) {
      if (s.path === 'translation') s.node.position.set(s.sum[0] / s.w, s.sum[1] / s.w, s.sum[2] / s.w);
      else if (s.path === 'scale') s.node.scale.set(s.sum[0] / s.w, s.sum[1] / s.w, s.sum[2] / s.w);
      else { s.node.useQuaternion = true; s.node.quaternion.set(s.sum.subarray(0, 4)); }
    }
  }
}
