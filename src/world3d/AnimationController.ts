import type { Clip } from '../engine3d/animation';
import type { AnimationMachine, AnimationMachineOptions } from './animationMachine';
import { AnimationMarkers, type AnimationMarker } from './animationMarkers';
import { BlendTree, type BlendPoint } from './blendTree';
import { AnimationLayers, type AnimationLayerOptions } from './animationLayers';
import { rootMotion, type RootMotionOptions } from './rootMotion';
import type { Actor3D } from './Actor3D';

/** A named character action linked to a clip in a model. Times are in seconds. */
export interface AnimationState {
  clip: string;
  /** Seconds to blend into this state. Defaults to 0.2. */
  fade?: number;
  /** Playback multiplier. Must be positive. */
  speed?: number;
  /** Defaults to true unless a next state is supplied. */
  loop?: boolean;
  /** State to enter after a single play, for example idle after a jump. */
  next?: string;
}

/**
 * Control a model through named states. The actor's normal update advances the clips.
 * Calling actor.play() or actor.stop() directly gives control back to the actor.
 */
export class AnimationController {
  private readonly states = new Map<string, AnimationState>();
  private active?: string;
  private machine?: AnimationMachine;
  private readonly markers = new AnimationMarkers();
  private readonly trees = new Map<string, BlendTree>();
  private mix?: ReturnType<BlendTree['evaluate']>;
  private layers?: AnimationLayers;
  private readonly motionBone?: string;
  private readonly motion?: ReturnType<typeof rootMotion>;

  constructor(
    private readonly actor: Actor3D,
    states: Record<string, AnimationState>,
    motion?: RootMotionOptions,
    private readonly edits?: ReadonlyMap<string, Clip>,
  ) {
    this.motionBone = motion?.bone;
    if (motion) this.motion = rootMotion(actor, motion);
    for (const [name, state] of Object.entries(states)) {
      if (!name || !actor.clips.some((clip) => clip.name === state.clip))
        throw RangeError('Unknown animation clip: ' + state.clip);
      const { speed = 1, fade = 0.2, next } = state;
      if (!Number.isFinite(speed) || speed <= 0 || !Number.isFinite(fade) || fade < 0)
        throw RangeError('Invalid animation speed or fade for ' + name);
      if (next !== undefined && (state.loop || !Object.prototype.propertyIsEnumerable.call(states, next)))
        throw RangeError('Invalid next state: ' + next);
      this.states.set(name, { ...state, loop: state.loop ?? next === undefined });
    }
  }

  /** Install a validated set of transition rules and reset its parameters and triggers. */
  async configureMachine(options: AnimationMachineOptions): Promise<this> {
    const { AnimationMachine } = await import('./animationMachine');
    this.machine = new AnimationMachine(this, options, this.states, this.trees);
    if (this.state) this.bindPose();
    return this;
  }

  private configured() {
    if (!this.machine) throw RangeError('Configure animation transitions first');
    return this.machine;
  }

  /** Update a declared numeric or boolean input for the next playback step. */
  setParameter(name: string, value: number | boolean): this {
    this.configured().set(name, value);
    return this;
  }

  /** Queue one signal. Pass false to cancel a pending signal. */
  trigger(name: string, active = true): this {
    this.configured().signal(name, active);
    return this;
  }

  /** The active state or null when stopped or replaced by another player. */
  get state(): string | null {
    return this.actor.player?.onFinish === this.advance ? (this.active ?? null) : null;
  }

  /**
   * Trigger a callback when playback crosses a fraction of a state or blend cycle.
   * Returns an unsubscribe function. Seeking never emits markers.
   */
  onMarker(
    state: string,
    name: string,
    phase: number,
    callback: (event: AnimationMarker) => void,
  ): () => void {
    if (!this.states.has(state) && !this.trees.has(state)) throw RangeError('Unknown marker state: ' + state);
    return this.markers.add(state, name, phase, callback);
  }

  /** Register a speed or directional blend tree. The name must be unique on this controller. */
  defineBlend(name: string, points: readonly BlendPoint[]): this {
    if (!name.trim() || this.states.has(name) || this.trees.has(name))
      throw RangeError('Invalid or duplicate blend name');
    this.trees.set(name, new BlendTree(this.actor.clips, points));
    return this;
  }

  /** Start a blend or change its inputs while keeping the stride phase. Direction is in degrees. */
  blend(name: string, speed: number, direction = 0): this {
    const tree = this.trees.get(name);
    if (!tree) throw RangeError('Unknown blend tree: ' + name);
    const same = this.state === name;
    if (same && this.mix?.speed === speed && this.mix.direction === direction) return this;
    const mix = tree.evaluate(speed, direction, same ? this.time / this.duration : 0);
    if (!this.state) this.actor.player!.stop();
    this.acquire();
    if (!same) this.markers.reset(true);
    this.active = name;
    this.mix = mix;
    this.bindPose();
    this.showMix();
    return this;
  }

  /** Current clip contributions, combined when multiple points use the same clip. */
  get blendWeights(): Readonly<Record<string, number>> {
    return this.state && this.mix
      ? Object.fromEntries(this.mix.actions.map((a) => [a.clip.name, a.weight]))
      : {};
  }

  private showMix(seek?: number) {
    const { actions, duration } = this.mix!;
    if (seek !== undefined) {
      for (const a of actions) a.time = (seek / duration) * a.clip.duration;
    }
    this.actor.player!.mix(actions);
    this.motion?.(actions, true);
    this.layers?.draw(0, seek);
  }

  /** Elapsed seconds within the current clip or blended cycle. */
  get time(): number {
    if (!this.state) return 0;
    if (!this.mix) return this.actor.player!.current?.time ?? 0;
    const a = this.mix.actions[0];
    return (a.time / a.clip.duration) * this.mix.duration;
  }
  /** Duration of the current clip or blended cycle in seconds. */
  get duration(): number {
    return this.state ? (this.mix?.duration ?? this.actor.player!.current?.clip.duration ?? 0) : 0;
  }
  get paused(): boolean {
    return !!this.state && this.actor.player!.paused;
  }
  /** True when a single play is holding its last pose. */
  get finished(): boolean {
    return !!this.state && !!this.actor.player!.current?.done;
  }

  /** Repeating a state each frame keeps its time. Pass true to restart it. */
  play(name: string, restart = false): this {
    const state = this.states.get(name);
    if (!state) throw RangeError('Unknown animation state ' + name);
    if (this.state === name && !restart) return this;
    this.acquire();
    this.markers.reset(true);
    this.mix = undefined;
    const clip = this.edits?.get(name);
    if (clip) this.actor.player!.play(clip, state);
    else this.actor.play(state.clip, state);
    this.active = name;
    this.bindPose();
    this.layers?.draw();
    return this;
  }

  private acquire() {
    if (this.state) return;
    this.layers = undefined;
    this.machine?.clear();
  }

  private bindPose() {
    const player = this.actor.player!;
    player.onFinish = this.advance;
    const layers = this.layers;
    player.beforeUpdate = this.machine?.evaluate;
    player.beforePose = layers?.restore;
    player.onPose = (actions, seeking, dt) => {
      const revision = this.markers.revision;
      const action = this.mix?.actions[0] ?? player.current;
      this.motion?.(actions, seeking);
      if (!this.state || revision !== this.markers.revision) return;
      layers?.draw(dt, seeking ? this.time : undefined);
      if (!seeking && dt > 0 && action) {
        this.markers.dispatch(
          this.state,
          action,
          this.duration,
          () => !!this.state && revision === this.markers.revision,
        );
      }
    };
  }

  /** Start or replace a named override after starting the base state. Later layers take priority. */
  playLayer(name: string, options: AnimationLayerOptions): this {
    if (!this.state) throw RangeError('Play a base state before adding a layer');
    this.layers ??= new AnimationLayers(this.actor, this.motionBone);
    this.layers.play(name, options);
    this.bindPose();
    return this;
  }

  /** Change the blend immediately, including when paused. */
  setLayerWeight(name: string, weight: number): this {
    if (!this.state || !this.layers) throw RangeError('Unknown layer: ' + name);
    this.layers.weight(name, weight);
    return this;
  }

  /** Remove an override and reveal the pose underneath. */
  stopLayer(name: string): this {
    if (this.state) this.layers?.stop(name);
    return this;
  }

  /** Playback time in seconds, or undefined for an inactive layer. */
  layerTime(name: string): number | undefined {
    return this.state ? this.layers?.time(name) : undefined;
  }

  pause(): this {
    if (this.state) this.actor.player!.paused = true;
    return this;
  }

  resume(): this {
    if (this.state) this.actor.player!.paused = false;
    return this;
  }

  /** Show a pose immediately. Seeking ends any crossfade and preserves pause. */
  seek(seconds: number): this {
    if (!Number.isFinite(seconds)) throw RangeError('Invalid animation time');
    if (this.state) this.markers.reset(false);
    if (this.state && this.mix) this.showMix(Math.max(0, Math.min(seconds, this.duration)));
    else if (this.state) this.actor.player!.seek(seconds);
    return this;
  }

  stop(): this {
    this.machine?.clear();
    if (this.state) this.actor.stop();
    return this;
  }

  private readonly advance = () => {
    // An end marker may already have switched state, restarted or sought.
    if (!this.finished || this.machine?.evaluate(true)) return;
    const next = this.states.get(this.active!)?.next;
    if (next !== undefined) this.play(next, true);
  };
}
