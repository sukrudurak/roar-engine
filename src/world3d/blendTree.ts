import type { Action, Clip } from '../engine3d/animation';

/** A looping clip at a speed threshold and optional heading. */
export interface BlendPoint {
  clip: string;
  /** Non-negative movement speed in game units per second. */
  speed: number;
  /** Degrees around the movement circle. Defaults to 0. */
  direction?: number;
  /** Playback multiplier at this point. Defaults to 1. */
  rate?: number;
}

interface Sample {
  clip: Clip;
  angle: number;
  period: number;
}
interface Row {
  speed: number;
  samples: Sample[];
}
const heading = (degrees: number) => ((degrees % 360) + 360) % 360;

/** @internal Interpolate headings on each speed ring before mixing adjacent rings. */
export class BlendTree {
  private readonly rows: Row[];

  constructor(clips: Clip[], points: readonly BlendPoint[]) {
    if (points.length < 2) throw RangeError('A blend tree needs at least two points');
    const groups = new Map<number, Sample[]>();
    for (const { clip: name, speed, direction = 0, rate = 1 } of points) {
      const matches = clips.filter((c) => c.name === name);
      if (matches.length !== 1) throw RangeError('Expected one blend clip: ' + name);
      const clip = matches[0],
        period = clip.duration / rate;
      if (![speed, direction, rate, period].every(Number.isFinite) || speed < 0 || rate <= 0 || period <= 0)
        throw RangeError('Invalid blend point or clip duration');
      const angle = heading(direction);
      const samples = groups.get(speed) ?? [];
      if (samples.some((s) => s.angle === angle)) throw RangeError('Duplicate blend point');
      samples.push({ clip, angle, period });
      groups.set(speed, samples);
    }
    this.rows = Array.from(groups, ([speed, samples]) => ({
      speed,
      samples: samples.sort((a, b) => a.angle - b.angle),
    })).sort((a, b) => a.speed - b.speed);
  }

  evaluate(speed: number, direction: number, phase: number) {
    if (!Number.isFinite(speed) || !Number.isFinite(direction)) throw RangeError('Invalid blend input');
    const angle = heading(direction);
    const weights = new Map<Clip, number>();
    let duration = 0;
    const add = (point: Sample, weight: number) => {
      if (weight <= 0) return;
      duration += point.period * weight;
      weights.set(point.clip, (weights.get(point.clip) ?? 0) + weight);
    };
    const row = ({ samples }: Row, weight: number) => {
      if (samples.length === 1) return add(samples[0], weight);
      const index = samples.findIndex((s) => s.angle > angle);
      const right = index < 0 ? 0 : index;
      const a = samples[(right + samples.length - 1) % samples.length],
        b = samples[right];
      const fraction = heading(angle - a.angle) / heading(b.angle - a.angle);
      add(a, weight * (1 - fraction));
      add(b, weight * fraction);
    };
    const hi = this.rows.findIndex((r) => r.speed >= speed);
    if (hi < 0) row(this.rows[this.rows.length - 1], 1);
    else if (hi === 0) row(this.rows[0], 1);
    else {
      const a = this.rows[hi - 1],
        b = this.rows[hi];
      const fraction = (speed - a.speed) / (b.speed - a.speed);
      row(a, 1 - fraction);
      row(b, fraction);
    }
    // Keep every clip at the same fraction of its stride, even when durations differ.
    const actions: Action[] = Array.from(weights, ([clip, weight]) => ({
      clip,
      weight,
      target: weight,
      time: phase * clip.duration,
      previous: phase * clip.duration,
      speed: clip.duration / duration,
      wraps: 0,
      fadeSpeed: 0,
      loop: true,
      done: false,
    }));
    return { actions, duration, speed, direction };
  }
}
