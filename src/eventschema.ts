/**
 * The one list of every event-sheet condition and action: their fields, which fields may be left out, the ranges of
 * numbers, and whether they work in 2D games, 3D games or both. The runtime (events.ts), the project check
 * (validate.ts), the editor's event sheet and the AI helper all read this list, so they cannot disagree.
 */

/** What kind of thing a field holds. */
export type FieldKind =
  | 'target'   // an object name, or #tag for every object with that tag
  | 'object'   // an object name to copy
  | 'key'      // a key name: left, right, up, down, jump, action, or a key code such as KeyA or Space
  | 'prop'     // a property of an object (PROPS or PROPS_3D)
  | 'op'       // a comparison (OPS)
  | 'value'    // a number, true/false, text, or a small sum such as score + 1
  | 'number'   // a number
  | 'text'     // text, which may contain {sums}
  | 'var'      // a variable name
  | 'scene'    // a scene name
  | 'sound'    // a sound asset name
  | 'color'    // a colour such as #ffc428
  | 'where';   // top, middle or bottom

export interface FieldSpec {
  kind: FieldKind;
  optional?: boolean;
  /** Smallest and biggest allowed number (number fields). */
  min?: number;
  max?: number;
}

export interface PartSpec {
  fields: Record<string, FieldSpec>;
  /** Which games it works in (default both). */
  modes?: readonly ('2d' | '3d')[];
}

const f = (kind: FieldKind, extra: Omit<FieldSpec, 'kind'> = {}): FieldSpec => ({ kind, ...extra });
const opt = (kind: FieldKind, extra: Omit<FieldSpec, 'kind'> = {}): FieldSpec => ({ kind, optional: true, ...extra });

export const CONDITION_SCHEMA: Record<string, PartSpec> = {
  start: { fields: {} },
  everyFrame: { fields: {} },
  every: { fields: { seconds: f('number', { min: 0.01, max: 3600 }) } },
  keyPressed: { fields: { key: f('key') } },
  keyDown: { fields: { key: f('key') } },
  pointerPressed: { fields: {} },
  clicked: { fields: { target: f('target') } },
  overlaps: { fields: { target: f('target'), other: f('target') } },
  compare: { fields: { target: f('target'), prop: f('prop'), op: f('op'), value: f('value') } },
  variable: { fields: { name: f('var'), op: f('op'), value: f('value') } },
  onGround: { fields: { target: f('target') } },
  offScreen: { fields: { target: f('target') } },
  noneLeft: { fields: { target: f('target') } },
  chance: { fields: { percent: f('number', { min: 0, max: 100 }) } },
};

export const ACTION_SCHEMA: Record<string, PartSpec> = {
  set: { fields: { target: f('target'), prop: f('prop'), value: f('value') } },
  add: { fields: { target: f('target'), prop: f('prop'), value: f('value') } },
  destroy: { fields: { target: f('target') } },
  spawn: { fields: { object: f('object'), at: opt('target'), x: opt('value'), y: opt('value') } },
  setVar: { fields: { name: f('var'), value: f('value') } },
  addVar: { fields: { name: f('var'), value: f('value') } },
  setText: { fields: { target: f('target'), text: f('text') }, modes: ['2d'] },
  goTo: { fields: { scene: f('scene') } },
  restart: { fields: {} },
  shake: { fields: { power: opt('number', { min: 0, max: 200 }) } },
  burst: { fields: { target: f('target'), color: opt('color') } },
  playSound: { fields: { sound: f('sound') } },
  jump: { fields: { target: f('target') } },
  tween: { fields: { target: f('target'), prop: f('prop'), value: f('value'), seconds: f('number', { min: 0, max: 600 }) } },
  log: { fields: { text: f('text') } },
  showText: { fields: { text: f('text'), where: opt('where') }, modes: ['3d'] },
};

/** Keys the editor offers (any browser key code such as KeyZ or Digit1 also works). */
export const KEYS = ['left', 'right', 'up', 'down', 'jump', 'action', 'Space', 'Enter', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyE', 'KeyQ', 'KeyR', 'ShiftLeft'];
/** Properties events can read and change in 2D games. */
export const PROPS = ['x', 'y', 'vx', 'vy', 'rotation', 'scale', 'alpha', 'visible', 'flipX'];
/** Properties events can read and change in 3D games. */
export const PROPS_3D = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'rx', 'ry', 'rz', 'scale', 'visible'];
/** The comparisons a condition can use. */
export const OPS = ['=', '!=', '<', '<=', '>', '>='];
/** The places showText can put its text. */
export const WHERE = ['top', 'middle', 'bottom'];

/** A key name events accept: the friendly names, or a browser key code. */
export const isKey = (v: unknown): boolean => typeof v === 'string' && /^(left|right|up|down|jump|action|[A-Z][A-Za-z0-9]{1,20})$/.test(v);
/** A variable name: letters, digits and _, not starting with a digit. */
export const isVarName = (v: unknown): boolean => typeof v === 'string' && /^[A-Za-z_]\w{0,63}$/.test(v);
/** A colour: #rgb, #rrggbb or #rrggbbaa. */
export const isColour = (v: unknown): boolean => typeof v === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v);

/** The conditions and actions that work in this kind of game. */
export function schemaFor(is3D: boolean): { conditions: Record<string, PartSpec>; actions: Record<string, PartSpec> } {
  const mode = is3D ? '3d' : '2d';
  const keep = (t: Record<string, PartSpec>) => Object.fromEntries(Object.entries(t).filter(([, s]) => !s.modes || s.modes.includes(mode)));
  return { conditions: keep(CONDITION_SCHEMA), actions: keep(ACTION_SCHEMA) };
}
