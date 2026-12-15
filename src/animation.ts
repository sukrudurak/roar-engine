import { movementSettings, type LocomotionSettings } from './world3d/locomotion';
export {
  CharacterLocomotion,
  movementDefaults,
  movementSettings,
  type LocomotionSettings,
  type MoveInput,
  type WarpPath,
} from './world3d/locomotion';
/** Portable character animation projects. @module roar-engine/animation */
import { AnimationController, type AnimationState } from './world3d/AnimationController';
import type { Actor3D } from './world3d/Actor3D';
import { makeLayer, type AnimationLayerOptions } from './world3d/animationLayers';
import type { AnimationMachineOptions } from './world3d/animationMachine';
import type { AnimationMarker } from './world3d/animationMarkers';
import type { BlendPoint } from './world3d/blendTree';
import type { RootMotionOptions } from './world3d/rootMotion';
import { Clip, type TrackPath, uniqueClip } from './engine3d/animation';

export interface AnimationProject {
  version: 1 | 2 | 3;
  locomotion?: LocomotionSettings;
  tracks?: AnimationTrackEdit[];
  entry: string;
  states: Record<string, AnimationState>;
  trees?: Record<string, BlendPoint[]>;
  machine?: AnimationMachineOptions;
  layers?: Record<string, AnimationLayerOptions>;
  markers?: Array<Pick<AnimationMarker, 'state' | 'phase' | 'name'>>;
  motion?: Pick<RootMotionOptions, 'bone' | 'axes'>;
  positions?: Record<string, { x: number; y: number }>;
}

function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new RangeError('Animation project: ' + reason);
}
function name(value: unknown): asserts value is string {
  check(typeof value === 'string' && value.trim() && value.length <= 256, 'invalid name');
}
function object(value: unknown): asserts value is Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value), 'expected an object');
}
function list(value: unknown): asserts value is unknown[] {
  check(Array.isArray(value) && value.length <= 4096, 'invalid list');
}
export interface AnimationTrackEdit {
  state: string;
  index: number;
  node: string;
  path: TrackPath;
  /** Version 3 allows explicit interpolation. Cubic keys store incoming tangent, value and outgoing tangent. */
  interpolation?: 'STEP' | 'LINEAR' | 'CUBICSPLINE';
  times: number[];
  values: number[];
}

function validateTracks(project: Record<string, unknown>) {
  if (project.version === 1) return check(project.tracks === undefined, 'track edits require version 2');
  check(project.version === 2 || project.version === 3, 'unsupported version');
  list(project.tracks);
  for (const t of project.tracks) {
    object(t);
    name(t.state);
    check(
      Number.isSafeInteger(t.index) && Number(t.index) >= 0 && typeof t.node === 'string',
      'invalid track',
    );
    check(t.path === 'translation' || t.path === 'rotation' || t.path === 'scale', 'invalid path');
    list(t.times);
    check(
      t.interpolation === undefined ||
        (project.version === 3 && ['STEP', 'LINEAR', 'CUBICSPLINE'].some((mode) => t.interpolation === mode)),
      'invalid interpolation',
    );
    const size = (t.path === 'rotation' ? 4 : 3) * (t.interpolation === 'CUBICSPLINE' ? 3 : 1);
    const values = t.values;
    check(
      t.times.length && Array.isArray(values) && values.length === size * t.times.length,
      'invalid key count',
    );
    let previous = -1;
    for (const time of t.times) {
      check(
        typeof time === 'number' &&
          Number.isFinite(Math.fround(time)) &&
          time >= 0 &&
          Math.fround(time) > previous,
        'invalid key time',
      );
      previous = Math.fround(time);
    }
    for (const v of values)
      check(typeof v === 'number' && Number.isFinite(Math.fround(v)), 'invalid component');
  }
}

function editedClips(actor: Actor3D, data: AnimationProject) {
  const clips = new Map<string, Clip>();
  const seen = new Set<string>();
  for (const edit of data.tracks ?? []) {
    const { state, index, path, node } = edit;
    check(Object.prototype.hasOwnProperty.call(data.states, state), 'unknown track state');
    const key = state + ':' + index;
    check(!seen.has(key), 'duplicate track');
    seen.add(key);
    let clip = clips.get(state);
    if (!clip) {
      const source = uniqueClip(actor.clips, data.states[state].clip);
      clip = new Clip(source.name, source.tracks.slice(), source.duration);
      clips.set(state, clip);
    }
    const track = clip.tracks[index];
    check(
      track &&
        track.path === path &&
        track.node.name === node &&
        (edit.interpolation !== undefined || track.interpolation !== 'CUBICSPLINE'),
      'incompatible track',
    );
    const times = new Float32Array(edit.times);
    check(times[times.length - 1] <= clip.duration, 'key exceeds clip duration');
    const values = new Float32Array(edit.values);
    const interpolation = edit.interpolation ?? track.interpolation;
    if (path === 'rotation') {
      for (
        let i = interpolation === 'CUBICSPLINE' ? 4 : 0;
        i < values.length;
        i += interpolation === 'CUBICSPLINE' ? 12 : 4
      ) {
        const length = Math.hypot(...values.subarray(i, i + 4));
        check(length > 0, 'zero rotation quaternion');
        for (let j = i; j < i + 4; j++) values[j] /= length;
      }
    }
    clip.tracks[index] = { ...track, times, values, interpolation };
  }
  return clips;
}

function validate(value: unknown): asserts value is AnimationProject {
  object(value);
  validateTracks(value);
  if (value.locomotion !== undefined) movementSettings(value.locomotion as LocomotionSettings);
  name(value.entry);
  object(value.states);
  for (const key of ['states', 'trees', 'layers', 'positions']) {
    if (value[key] === undefined) continue;
    const group = value[key];
    object(group);
    check(Object.keys(group).length <= 512, 'too many entries');
    for (const [id, item] of Object.entries(group)) {
      name(id);
      if (key === 'trees') {
        list(item);
        for (const point of item) {
          object(point);
          name(point.clip);
          check(Number.isFinite(point.speed), 'invalid speed');
        }
        continue;
      }
      object(item);
      if (key === 'positions') {
        check(Number.isFinite(item.x) && Number.isFinite(item.y), 'invalid node position');
        continue;
      }
      name(item.clip);
      check(item.loop === undefined || typeof item.loop === 'boolean', 'invalid loop flag');
      if (item.next !== undefined) name(item.next);
      if (key === 'layers') {
        list(item.bones);
        item.bones.forEach(name);
        check(item.descendants === undefined || typeof item.descendants === 'boolean', 'invalid mask');
      }
    }
  }
  check(Object.prototype.hasOwnProperty.call(value.states, value.entry), 'missing entry state');
  if (value.motion !== undefined) {
    object(value.motion);
    name(value.motion.bone);
    check(!('apply' in value.motion), 'motion callbacks must be supplied by the game');
  }
  if (value.markers !== undefined) {
    list(value.markers);
    for (const marker of value.markers) {
      object(marker);
      name(marker.name);
      name(marker.state);
      check(
        typeof marker.phase === 'number' && marker.phase >= 0 && marker.phase <= 1,
        'invalid marker phase',
      );
    }
  }
  if (value.machine !== undefined) {
    object(value.machine);
    const { parameters, blends, transitions } = value.machine;
    if (parameters !== undefined) object(parameters);
    if (blends !== undefined) object(blends);
    list(transitions);
    for (const rule of transitions) {
      object(rule);
      if (Array.isArray(rule.from)) rule.from.forEach(name);
      else name(rule.from);
      name(rule.to);
      if (rule.trigger !== undefined) name(rule.trigger);
      if (rule.when !== undefined) list(rule.when);
      check(rule.finished === undefined || typeof rule.finished === 'boolean', 'invalid completion flag');
    }
  }
}

/** Read a data-only project. Actor-specific references are checked during preparation. */
export function readAnimationProject(text: string): AnimationProject {
  check(typeof text === 'string' && text.length <= 1048576, 'expected at most 1 Mi characters');
  const value: unknown = JSON.parse(text);
  validate(value);
  return value;
}

/** Serialise the authored configuration, excluding live playback and game code. */
export function saveAnimationProject(project: AnimationProject): string {
  const text = JSON.stringify(
    project,
    (_key, value) => {
      check(
        typeof value !== 'function' && (typeof value !== 'number' || Number.isFinite(value)),
        'expected data and finite numbers',
      );
      return value;
    },
    2,
  );
  readAnimationProject(text);
  return text;
}

/** Validate against a model without interrupting playback. Call start() to take control. */
export async function prepareAnimationProject(
  actor: Actor3D,
  input: AnimationProject | string,
  handlers: { marker?: (event: AnimationMarker) => void; motion?: RootMotionOptions['apply'] } = {},
) {
  const data = readAnimationProject(typeof input === 'string' ? input : saveAnimationProject(input));
  for (const state of Object.values(data.states)) uniqueClip(actor.clips, state.clip);
  const clips = editedClips(actor, data);
  const controller = new AnimationController(
    actor,
    data.states,
    data.motion && { ...data.motion, apply: handlers.motion },
    clips,
  );
  for (const [id, points] of Object.entries(data.trees ?? {})) controller.defineBlend(id, points);
  if (data.machine) await controller.configureMachine(data.machine);
  const layers = Object.entries(data.layers ?? {});
  for (const [id, layer] of layers) {
    check(id.trim(), 'missing layer name');
    makeLayer(actor, layer, data.motion?.bone);
  }
  for (const { state, name, phase } of data.markers ?? [])
    controller.onMarker(state, name, phase, (event) => handlers.marker?.(event));
  return {
    controller,
    locomotion: movementSettings(data.locomotion),
    /** Resolve a clip state including any authored keys. */
    clipFor(state: string) {
      check(Object.prototype.hasOwnProperty.call(data.states, state), 'unknown clip state');
      return clips.get(state) ?? uniqueClip(actor.clips, data.states[state].clip);
    },
    start() {
      actor.stop();
      controller.play(data.entry, true);
      for (const [id, layer] of layers) controller.playLayer(id, layer);
      return controller;
    },
  };
}

export {
  ProceduralAnimator,
  type ProceduralRig,
  type ProceduralFrame,
  type GroundProbe,
  type JointChain,
} from './world3d/procedural';
export { TraversalAnimator, type TraversalRig, type LadderRungs } from './world3d/traversalAnimator';
export { CharacterInteractions, type InteractionPose, type InteractionTarget } from './world3d/interactions';
export { CharacterControls } from './world3d/CharacterControls';
export { CharacterMotion, rigProfile, transferMotion, type MotionFrame } from './world3d/rigProfile';
