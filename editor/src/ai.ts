/**
 * The AI helper: turns a sentence ("when the player touches a coin, add 1 to score and play ding") into event-sheet
 * events. It asks Claude with the person's own API key, which stays in their browser and goes only to Anthropic.
 * Everything that comes back is checked before it reaches the sheet: unknown kinds, objects or fields are dropped
 * with a note, so a wrong answer can never break a project.
 */
import type { GameEvent, ProjectScene, RoarProject } from 'roar-engine';

type F = 'target' | 'other' | 'at' | 'object' | 'key' | 'prop' | 'op' | 'value' | 'number' | 'text' | 'var' | 'scene' | 'sound' | 'color' | 'where';
/** Every condition and action the sheet understands, with its fields (? = may be left out). */
export const SCHEMA: { conditions: Record<string, Record<string, F | `${F}?`>>; actions: Record<string, Record<string, F | `${F}?`>> } = {
  conditions: {
    start: {}, everyFrame: {}, every: { seconds: 'number' }, keyPressed: { key: 'key' }, keyDown: { key: 'key' }, pointerPressed: {},
    clicked: { target: 'target' }, overlaps: { target: 'target', other: 'other' },
    compare: { target: 'target', prop: 'prop', op: 'op', value: 'value' }, variable: { name: 'var', op: 'op', value: 'value' },
    onGround: { target: 'target' }, offScreen: { target: 'target' }, noneLeft: { target: 'target' }, chance: { percent: 'number' },
  },
  actions: {
    set: { target: 'target', prop: 'prop', value: 'value' }, add: { target: 'target', prop: 'prop', value: 'value' }, destroy: { target: 'target' },
    spawn: { object: 'object', at: 'at?', x: 'value?', y: 'value?' }, setVar: { name: 'var', value: 'value' }, addVar: { name: 'var', value: 'value' },
    setText: { target: 'target', text: 'text' }, goTo: { scene: 'scene' }, restart: {}, shake: { power: 'number?' },
    burst: { target: 'target', color: 'color?' }, playSound: { sound: 'sound' }, jump: { target: 'target' },
    tween: { target: 'target', prop: 'prop', value: 'value', seconds: 'number' }, log: { text: 'text' },
    showText: { text: 'text', where: 'where?' },
  },
};

/** The conditions and actions for this kind of game (3D games have no text objects; 2D games have no showText). */
export function schemaFor(three: boolean): typeof SCHEMA {
  const actions = { ...SCHEMA.actions };
  delete actions[three ? 'setText' : 'showText'];
  return { conditions: SCHEMA.conditions, actions };
}
const PROPS_3D = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'rx', 'ry', 'rz', 'scale', 'visible'];
const KEYS = ['left', 'right', 'up', 'down', 'jump', 'action', 'Space', 'Enter', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyE', 'KeyQ', 'KeyR', 'ShiftLeft'];
const PROPS = ['x', 'y', 'vx', 'vy', 'rotation', 'scale', 'alpha', 'visible', 'flipX'];
const OPS = ['=', '!=', '<', '<=', '>', '>='];

export const MODELS = [
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet (good and quick)' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku (cheapest)' },
  { id: 'claude-opus-5-5', label: 'Claude Opus (best for big requests)' },
];

/** What the AI may use in this scene. */
function context(project: RoarProject, scene: ProjectScene) {
  const objects = scene.objects.map((o) => ({ name: o.name, kind: o.kind, tags: o.tags ?? [], behaviours: (o.behaviours ?? []).map((b) => b.name) }));
  const tags = [...new Set(scene.objects.flatMap((o) => o.tags ?? []))];
  return {
    objects,
    tags,
    variables: project.variables ?? {},
    scenes: project.scenes.map((s) => s.name),
    sounds: project.assets.filter((a) => a.type === 'sound').map((a) => a.name),
  };
}

export function systemPrompt(project: RoarProject, scene: ProjectScene): string {
  return `You write events for the event sheet of Roar Engine, a game maker for learners. An event is: when ALL conditions are true, do the actions in order.
Reply with JSON only (no other words, no code fences), in this shape:
{"events":[{"comment":"short plain English","conditions":[...],"actions":[...]}],"variables":{"name":startValue},"note":"one short sentence for the learner"}

Conditions and actions, with their fields:
${JSON.stringify(schemaFor(project.game.mode === '3d'))}

Field rules:
- target/other/at: an object NAME from the scene, or "#tag" for every object with that tag. Picking works like Construct: after "overlaps Player #coin", actions on "#coin" act only on the coins that touched.
- object (spawn): the NAME of an object to copy. spawn without "at" uses x and y as a place; with "at" they are an offset.
- key: one of ${JSON.stringify(KEYS)} (or any KeyboardEvent.code such as "KeyF").
${project.game.mode === '3d'
    ? `- This is a 3D game. prop: one of ${JSON.stringify(PROPS_3D)}. x, y and z are in metres; y is up; z is towards the camera (negative z is away). rx, ry and rz turn the object in degrees (ry turns it left and right). There are no text objects: show words with showText (where: top, middle or bottom). jump needs the object to have physics.`
    : `- prop: one of ${JSON.stringify(PROPS)}. rotation is in degrees. y grows downwards; the screen is ${project.game.width} × ${project.game.height}.`}
- op: one of ${JSON.stringify(OPS)}.
- value: a number, true/false, or a small sum as text using variables, self.x and random(a, b), e.g. "score + 1", "random(40, 920)".
- text: may show variables in braces, e.g. "Score: {score}".
- var: a variable name; if you use a new one, also give it in "variables" with a start value.
- Only use objects, tags, scenes and sounds that exist (below). If something needed is missing, say so in "note" and do what you can.

This scene ("${scene.name}"):
${JSON.stringify(context(project, scene))}`;
}

export interface AiResult { events: GameEvent[]; variables: Record<string, number | string | boolean>; note: string; dropped: string[] }

/** Pull the JSON out of the reply (it may come with a fence or words around it). */
export function parseReply(text: string): any {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('The AI did not answer with events. Try saying it another way.');
  return JSON.parse(t.slice(a, b + 1));
}

let n = 0;
const newId = () => `ev-ai-${Date.now().toString(36)}-${(n++).toString(36)}`;

/** Keep only what the sheet understands; list what was dropped and why. */
export function cleanEvents(raw: any, project: RoarProject, scene: ProjectScene): AiResult {
  const dropped: string[] = [];
  const names = new Set(project.scenes.flatMap((s) => s.objects.map((o) => o.name)));
  const tags = new Set(scene.objects.flatMap((o) => o.tags ?? []));
  const scenes = new Set(project.scenes.map((s) => s.name));
  const sounds = new Set(project.assets.filter((a) => a.type === 'sound').map((a) => a.name));
  const variables: AiResult['variables'] = {};
  for (const [k, v] of Object.entries(raw?.variables ?? {})) if (/^[A-Za-z_]\w*$/.test(k) && ['number', 'string', 'boolean'].includes(typeof v)) variables[k] = v as never;
  const knownVars = new Set([...Object.keys(project.variables ?? {}), ...Object.keys(variables)]);

  const fieldOk = (kind: string, v: any): string | null => {
    switch (kind) {
      case 'target': case 'other': case 'at':
        if (typeof v !== 'string' || !v) return 'needs an object';
        if (v.startsWith('#') ? !tags.has(v.slice(1)) : !names.has(v)) return `there is no object or tag "${v}"`;
        return null;
      case 'object': return typeof v === 'string' && names.has(v) ? null : `there is no object "${v}" to copy`;
      case 'key': return typeof v === 'string' && /^(left|right|up|down|jump|action|[A-Z][A-Za-z0-9]+)$/.test(v) ? null : `"${v}" is not a key`;
      case 'prop': return (project.game.mode === '3d' ? PROPS_3D : PROPS).includes(v) ? null : `"${v}" is not a property`;
      case 'where': return ['top', 'middle', 'bottom'].includes(v) ? null : `"${v}" is not top, middle or bottom`;
      case 'op': return OPS.includes(v) ? null : `"${v}" is not a comparison`;
      case 'value': return ['number', 'string', 'boolean'].includes(typeof v) ? null : 'needs a value';
      case 'number': return typeof v === 'number' && Number.isFinite(v) ? null : 'needs a number';
      case 'text': return typeof v === 'string' ? null : 'needs text';
      case 'var': if (typeof v !== 'string' || !/^[A-Za-z_]\w*$/.test(v)) return `"${v}" is not a variable name`; if (!knownVars.has(v)) variables[v] = 0; return null;
      case 'scene': return scenes.has(v) ? null : `there is no scene "${v}"`;
      case 'sound': return sounds.has(v) ? null : `there is no sound "${v}"`;
      case 'color': return typeof v === 'string' ? null : 'needs a colour';
    }
    return 'unknown field';
  };
  const cleanPart = (part: any, table: Record<string, Record<string, string>>, what: string): any | null => {
    const spec = part && table[part.type];
    if (!spec) { dropped.push(`${what} "${part?.type}" is not something the sheet knows`); return null; }
    const out: any = { type: part.type };
    for (const [key, k] of Object.entries(spec) as [string, string][]) {
      const optional = k.endsWith('?'), kind = k.replace('?', '');
      if (part[key] === undefined || part[key] === '') {
        if (optional) continue;
        dropped.push(`${what} "${part.type}" is missing ${key}`);
        return null;
      }
      const why = fieldOk(kind, part[key]);
      if (why) { dropped.push(`${what} "${part.type}": ${why}`); return null; }
      out[key] = part[key];
    }
    return out;
  };
  const events: GameEvent[] = [];
  for (const e of Array.isArray(raw?.events) ? raw.events : []) {
    const conditions = (Array.isArray(e?.conditions) ? e.conditions : []).map((c: any) => cleanPart(c, SCHEMA.conditions, 'Condition'));
    const actions = (Array.isArray(e?.actions) ? e.actions : []).map((a: any) => cleanPart(a, schemaFor(project.game.mode === '3d').actions, 'Action'));
    // A condition that was dropped would change what the event means, so the whole event goes.
    if (conditions.some((c: any) => c === null) || !conditions.length) { dropped.push(`Left out "${e?.comment ?? 'an event'}" because one of its conditions could not be used`); continue; }
    const kept = actions.filter(Boolean);
    if (!kept.length) { dropped.push(`Left out "${e?.comment ?? 'an event'}" because none of its actions could be used`); continue; }
    events.push({ id: newId(), comment: typeof e.comment === 'string' ? e.comment.slice(0, 120) : undefined, conditions, actions: kept });
  }
  return { events, variables, note: typeof raw?.note === 'string' ? raw.note.slice(0, 300) : '', dropped };
}

/** Ask Claude. The key is sent only to Anthropic. */
export async function askAi(opts: { key: string; model: string; request: string; project: RoarProject; scene: ProjectScene; signal?: AbortSignal }): Promise<AiResult> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal: opts.signal,
    headers: {
      'content-type': 'application/json',
      'x-api-key': opts.key,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: opts.model,
      max_tokens: 2000,
      system: systemPrompt(opts.project, opts.scene),
      messages: [{ role: 'user', content: opts.request }],
    }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const msg = redactKeys(String(body?.error?.message ?? res.statusText)).slice(0, 300);
    if (res.status === 401) throw new Error('That API key was not accepted. Check it in your Claude Console.');
    if (res.status === 429) throw new Error('Too many requests just now. Wait a minute and try again.');
    throw new Error(`The AI could not answer (${res.status}): ${msg}`);
  }
  const data = await res.json();
  const text = (data.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('\n');
  return cleanEvents(parseReply(text), opts.project, opts.scene);
}

/** Hide anything that looks like an API key, so a key never appears in a message, a log or a report. */
export function redactKeys(text: string): string {
  return text.replace(/sk-[A-Za-z0-9_-]{8,}/g, 'sk-…(hidden)');
}
