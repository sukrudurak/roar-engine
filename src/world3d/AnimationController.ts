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
  private layers?: AnimationLayers;
  private readonly motionBone?: string;
  private readonly motion?: ReturnType<typeof rootMotion>;

  constructor(
    private readonly actor: Actor3D,
    states: Record<string, AnimationState>,
    motion?: RootMotionOptions,
  ) {
    this.motionBone = motion?.bone;
    if (motion) this.motion = rootMotion(actor, motion);
    for (const [name, state] of Object.entries(states)) {
      if (!name || !actor.clips.some((clip) => clip.name === state.clip))
        throw RangeError('Unknown animation clip for state ' + name + ' on this actor');
      const { speed = 1, fade = 0.2, next } = state;
      if (!Number.isFinite(speed) || speed <= 0 || !Number.isFinite(fade) || fade < 0)
        throw RangeError('Invalid animation speed or fade for ' + name);
      if (next !== undefined && (state.loop || !Object.prototype.propertyIsEnumerable.call(states, next)))
        throw RangeError('Invalid next animation state for ' + name);
      this.states.set(name, { ...state, loop: state.loop ?? next === undefined });
    }
  }

  /** The active state or null when stopped or replaced by another player. */
  get state(): string | null {
    return this.actor.player?.onFinish === this.advance ? (this.active ?? null) : null;
  }

  /** Elapsed seconds within the current clip. */
  get time(): number {
    return this.state ? (this.actor.player!.current?.time ?? 0) : 0;
  }
  /** Duration of the current clip in seconds. */
  get duration(): number {
    return this.state ? (this.actor.player!.current?.clip.duration ?? 0) : 0;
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
    if (!this.state) this.layers = undefined;
    this.actor.play(state.clip, state);
    this.active = name;
    this.actor.player!.onFinish = this.advance;
    this.bindPose();
    this.layers?.draw();
    return this;
  }

  private bindPose() {
    const player = this.actor.player!;
    const layers = this.layers;
    player.beforePose = layers?.restore;
    player.onPose = layers
      ? (actions, seeking, dt) => {
          this.motion?.(actions, seeking);
          if (this.state) layers.draw(dt, seeking ? this.time : undefined);
        }
      : this.motion;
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
    if (this.state) this.actor.player!.seek(seconds);
    return this;
  }

  stop(): this {
    if (this.state) this.actor.stop();
    return this;
  }

  private readonly advance = () => {
    const next = this.states.get(this.active!)?.next;
    if (next !== undefined) this.play(next, true);
  };
}
