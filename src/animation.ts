/** Portable character animation projects. @module roar-engine/animation */
import { AnimationController, type AnimationState } from './world3d/AnimationController';
import type { Actor3D } from './world3d/Actor3D';
import { makeLayer, type AnimationLayerOptions } from './world3d/animationLayers';
import type { AnimationMachineOptions } from './world3d/animationMachine';
import type { AnimationMarker } from './world3d/animationMarkers';
import type { BlendPoint } from './world3d/blendTree';
import type { RootMotionOptions } from './world3d/rootMotion';
import { uniqueClip } from './engine3d/animation';

export interface AnimationProject {
  version: 1;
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
function validate(value: unknown): asserts value is AnimationProject {
  object(value);
  check(value.version === 1, 'unsupported version');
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
  const controller = new AnimationController(
    actor,
    data.states,
    data.motion && { ...data.motion, apply: handlers.motion },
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
    start() {
      actor.stop();
      controller.play(data.entry, true);
      for (const [id, layer] of layers) controller.playLayer(id, layer);
      return controller;
    },
  };
}
