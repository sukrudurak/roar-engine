import type { Action } from '../engine3d/animation';

/** A point crossed during playback of a named state or blend tree. */
export interface AnimationMarker {
  readonly state: string;
  readonly name: string;
  /** Fraction of the cycle, from 0 (start) to 1 (end). */
  readonly phase: number;
  /** Marker position in seconds within the current cycle. */
  readonly time: number;
}

interface Listener {
  name: string;
  phase: number;
  active: boolean;
  notify: (event: AnimationMarker) => void;
}

/** @internal One timeline per controller, including synchronised blends. */
export class AnimationMarkers {
  private readonly listeners = new Map<string, Listener[]>();
  private start = true;
  revision = 0;

  reset(start: boolean) {
    this.start = start;
    this.revision++;
  }

  add(state: string, name: string, phase: number, notify: Listener['notify']) {
    if (!name.trim() || !Number.isFinite(phase) || phase < 0 || phase > 1 || typeof notify !== 'function')
      throw RangeError('Expected a marker name, phase from 0 to 1 and callback');
    const listener = { name, phase, notify, active: true };
    // Copy on registration so new callbacks cannot join an in-progress update.
    const list = [...(this.listeners.get(state) ?? []), listener];
    this.listeners.set(
      state,
      list.sort((a, b) => a.phase - b.phase),
    );
    return () => {
      if (!listener.active) return;
      listener.active = false;
      const remaining = this.listeners.get(state)!.filter((entry) => entry !== listener);
      if (remaining.length) this.listeners.set(state, remaining);
      else this.listeners.delete(state);
    };
  }

  dispatch(state: string, action: Action, duration: number, current: () => boolean) {
    const first = this.start;
    this.start = false;
    const list = this.listeners.get(state);
    if (!list || !action.clip.duration) return;
    const previous = action.previous / action.clip.duration;
    const end = action.time / action.clip.duration;
    const wraps = action.wraps;
    // Bound catch-up after extreme time jumps. Count down to avoid an unsafe integer loop.
    for (let left = Math.min(wraps, 256); left >= 0; left--) {
      for (const entry of list) {
        const { phase, name } = entry;
        if (!entry.active || (left === 0 && phase > end)) continue;
        if (left === wraps && phase <= previous && !(first && phase === 0)) continue;
        entry.notify({ state, name, phase, time: phase * duration });
        if (!current()) return;
      }
    }
  }
}
