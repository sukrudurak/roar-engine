/**
 * The event sheet: game logic without code. Each row reads like a sentence:
 * "When Player overlaps #coin → Destroy #coin, Add 1 to score".
 */
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import type { Action, Condition, GameEvent, Value } from 'roar-engine';
import { newId, type Editor } from './store';
import { AiHelper } from './AiHelper';

type Field = { key: string; kind: 'target' | 'object' | 'key' | 'prop' | 'op' | 'value' | 'text' | 'scene' | 'sound' | 'var' | 'color' | 'number' | 'where' };
type Spec = { label: string; group: string; parts: (string | Field)[]; make: () => any };

const t = (key = 'target'): Field => ({ key, kind: 'target' });

export const CONDITIONS: Record<Condition['type'], Spec> = {
  start: { label: 'Scene starts', group: 'Time', parts: ['Scene starts'], make: () => ({ type: 'start' }) },
  everyFrame: { label: 'Every frame', group: 'Time', parts: ['Every frame'], make: () => ({ type: 'everyFrame' }) },
  every: { label: 'Every … seconds', group: 'Time', parts: ['Every', { key: 'seconds', kind: 'number' }, 'seconds'], make: () => ({ type: 'every', seconds: 1 }) },
  keyPressed: { label: 'Key pressed', group: 'Keyboard and mouse', parts: ['Key', { key: 'key', kind: 'key' }, 'is pressed'], make: () => ({ type: 'keyPressed', key: 'jump' }) },
  keyDown: { label: 'Key held down', group: 'Keyboard and mouse', parts: ['Key', { key: 'key', kind: 'key' }, 'is held down'], make: () => ({ type: 'keyDown', key: 'right' }) },
  pointerPressed: { label: 'Click or tap anywhere', group: 'Keyboard and mouse', parts: ['Click or tap anywhere'], make: () => ({ type: 'pointerPressed' }) },
  clicked: { label: 'Object clicked', group: 'Keyboard and mouse', parts: [t(), 'is clicked or tapped'], make: () => ({ type: 'clicked', target: '' }) },
  overlaps: { label: 'Object touches object', group: 'Objects', parts: [t(), 'touches', t('other')], make: () => ({ type: 'overlaps', target: '', other: '' }) },
  compare: { label: 'Compare a property', group: 'Objects', parts: [t(), { key: 'prop', kind: 'prop' }, { key: 'op', kind: 'op' }, { key: 'value', kind: 'value' }], make: () => ({ type: 'compare', target: '', prop: 'y', op: '>', value: 600 }) },
  onGround: { label: 'Is on the ground', group: 'Objects', parts: [t(), 'is on the ground'], make: () => ({ type: 'onGround', target: '' }) },
  offScreen: { label: 'Is off the screen', group: 'Objects', parts: [t(), 'is off the screen'], make: () => ({ type: 'offScreen', target: '' }) },
  noneLeft: { label: 'None left', group: 'Objects', parts: ['No', t(), 'left'], make: () => ({ type: 'noneLeft', target: '' }) },
  variable: { label: 'Compare a variable', group: 'Variables', parts: ['Variable', { key: 'name', kind: 'var' }, { key: 'op', kind: 'op' }, { key: 'value', kind: 'value' }], make: () => ({ type: 'variable', name: 'score', op: '>=', value: 10 }) },
  chance: { label: 'Random chance', group: 'Variables', parts: [{ key: 'percent', kind: 'number' }, '% chance'], make: () => ({ type: 'chance', percent: 50 }) },
};

export const ACTIONS: Record<Action['type'], Spec> = {
  set: { label: 'Set a property', group: 'Objects', parts: ['Set', t(), { key: 'prop', kind: 'prop' }, 'to', { key: 'value', kind: 'value' }], make: () => ({ type: 'set', target: '', prop: 'x', value: 0 }) },
  add: { label: 'Add to a property', group: 'Objects', parts: ['Add', { key: 'value', kind: 'value' }, 'to', t(), { key: 'prop', kind: 'prop' }], make: () => ({ type: 'add', target: '', prop: 'x', value: 10 }) },
  destroy: { label: 'Destroy', group: 'Objects', parts: ['Destroy', t()], make: () => ({ type: 'destroy', target: '' }) },
  spawn: { label: 'Make a copy', group: 'Objects', parts: ['Make a copy of', { key: 'object', kind: 'object' }, 'at', t('at'), '+ x', { key: 'x', kind: 'value' }, 'y', { key: 'y', kind: 'value' }], make: () => ({ type: 'spawn', object: '', at: '', x: 0, y: 0 }) },
  jump: { label: 'Jump (platformer)', group: 'Objects', parts: [t(), 'jumps'], make: () => ({ type: 'jump', target: '' }) },
  tween: { label: 'Glide a property', group: 'Objects', parts: ['Glide', t(), { key: 'prop', kind: 'prop' }, 'to', { key: 'value', kind: 'value' }, 'in', { key: 'seconds', kind: 'number' }, 's'], make: () => ({ type: 'tween', target: '', prop: 'scale', value: 1.5, seconds: 0.3 }) },
  setText: { label: 'Set text', group: 'Objects', parts: ['Set text of', t(), 'to', { key: 'text', kind: 'text' }], make: () => ({ type: 'setText', target: '', text: 'Score: {score}' }) },
  setVar: { label: 'Set a variable', group: 'Variables', parts: ['Set', { key: 'name', kind: 'var' }, 'to', { key: 'value', kind: 'value' }], make: () => ({ type: 'setVar', name: 'score', value: 0 }) },
  addVar: { label: 'Add to a variable', group: 'Variables', parts: ['Add', { key: 'value', kind: 'value' }, 'to', { key: 'name', kind: 'var' }], make: () => ({ type: 'addVar', name: 'score', value: 1 }) },
  burst: { label: 'Sparkle burst', group: 'Effects', parts: ['Sparkle burst at', t(), 'colour', { key: 'color', kind: 'color' }], make: () => ({ type: 'burst', target: '', color: '#ffc428' }) },
  shake: { label: 'Shake the screen', group: 'Effects', parts: ['Shake the screen, power', { key: 'power', kind: 'number' }], make: () => ({ type: 'shake', power: 8 }) },
  playSound: { label: 'Play a sound', group: 'Effects', parts: ['Play sound', { key: 'sound', kind: 'sound' }], make: () => ({ type: 'playSound', sound: '' }) },
  goTo: { label: 'Go to a scene', group: 'Scenes', parts: ['Go to scene', { key: 'scene', kind: 'scene' }], make: () => ({ type: 'goTo', scene: '' }) },
  restart: { label: 'Restart the scene', group: 'Scenes', parts: ['Restart the scene'], make: () => ({ type: 'restart' }) },
  log: { label: 'Show a message (console)', group: 'Scenes', parts: ['Show message', { key: 'text', kind: 'text' }], make: () => ({ type: 'log', text: 'Score is {score}' }) },
  showText: { label: 'Show text on the screen', group: 'Effects', parts: ['Show', { key: 'text', kind: 'text' }, 'at the', { key: 'where', kind: 'where' }], make: () => ({ type: 'showText', text: 'Coins: {coins}', where: 'top' }) },
};

/** What 3D games cannot use (they have no text objects or platformer behaviour), and what only they use. */
const ONLY_2D = new Set(['setText']);
const ONLY_3D = new Set(['showText']);
const forMode = (specs: Record<string, Spec>, three: boolean) =>
  Object.fromEntries(Object.entries(specs).filter(([k]) => (three ? !ONLY_2D.has(k) : !ONLY_3D.has(k))));

const KEYS = ['left', 'right', 'up', 'down', 'jump', 'action', 'Space', 'Enter', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyE', 'KeyQ', 'KeyR', 'ShiftLeft'];
const PROPS = ['x', 'y', 'vx', 'vy', 'rotation', 'scale', 'alpha', 'visible', 'flipX'];
const PROPS_3D = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'rx', 'ry', 'rz', 'scale', 'visible'];
const OPS = ['=', '!=', '<', '<=', '>', '>='];

function Picker({ ed, field, value, onChange }: { ed: Editor; field: Field; value: any; onChange: (v: any) => void }) {
  const p = ed.project!, s = ed.scene!;
  const sel = (opts: string[], labels?: Record<string, string>) => (
    <select className={`ev-in ${!value && value !== 0 ? 'empty' : ''}`} value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
      {!opts.includes(value) && <option value={value ?? ''}>{value || '— choose —'}</option>}
      {opts.map((o) => <option key={o} value={o}>{labels?.[o] ?? o}</option>)}
    </select>
  );
  switch (field.kind) {
    case 'target': {
      const names = [...new Set(s.objects.map((o) => o.name))];
      const tags = [...new Set(s.objects.flatMap((o) => o.tags ?? []))].map((x) => `#${x}`);
      return sel([...names, ...tags], Object.fromEntries(tags.map((x) => [x, `${x} (every ${x.slice(1)})`])));
    }
    case 'object': return sel([...new Set(p.scenes.flatMap((x) => x.objects.map((o) => o.name)))]);
    case 'key': return sel(KEYS);
    case 'prop': return sel(p.game.mode === '3d' ? PROPS_3D : PROPS);
    case 'where': return sel(['top', 'middle', 'bottom']);
    case 'op': return sel(OPS);
    case 'scene': return sel(p.scenes.map((x) => x.name));
    case 'sound': return sel(p.assets.filter((a) => a.type === 'sound').map((a) => a.name));
    case 'var': return sel(Object.keys(p.variables ?? {}));
    case 'color': return <input className="ev-in colour" type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff'} onChange={(e) => onChange(e.target.value)} />;
    case 'number': return <input className="ev-in num" type="number" value={value ?? 0} onChange={(e) => onChange(Number(e.target.value))} />;
    default:
      return <input className="ev-in" size={Math.max(4, String(value ?? '').length + 1)} value={String(value ?? '')} title="A number, a word, or a sum like score + 1" onChange={(e) => onChange(e.target.value)} />;
  }
}

function Sentence({ ed, spec, item, onChange }: { ed: Editor; spec: Spec; item: any; onChange: (key: string, v: Value) => void }) {
  return (
    <span className="sentence">
      {spec.parts.map((part, i) => (typeof part === 'string' ? <span key={i}>{part}</span> : <Picker key={i} ed={ed} field={part} value={item[part.key]} onChange={(v) => onChange(part.key, v)} />))}
    </span>
  );
}

function AddMenu({ specs, label, onPick }: { specs: Record<string, Spec>; label: string; onPick: (type: string) => void }) {
  const groups = [...new Set(Object.values(specs).map((s) => s.group))];
  return (
    <select className="ev-add" value="" onChange={(e) => e.target.value && onPick(e.target.value)} aria-label={label}>
      <option value="">{label}</option>
      {groups.map((g) => (
        <optgroup key={g} label={g}>
          {Object.entries(specs).filter(([, s]) => s.group === g).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
        </optgroup>
      ))}
    </select>
  );
}

export function EventSheet({ ed }: { ed: Editor }) {
  const p = ed.project!;
  const three = p.game.mode === '3d';
  const s = ed.scene!;
  const events = s.events ?? [];
  const change = (fn: (list: GameEvent[]) => void, key?: string) =>
    ed.update((pp) => { const sc = pp.scenes.find((x) => x.id === s.id)!; sc.events ??= []; fn(sc.events); }, key);

  const vars = p.variables ?? {};
  const setVars = (fn: (v: Record<string, Value>) => void, key?: string) => ed.update((pp) => { pp.variables ??= {}; fn(pp.variables); }, key);

  return (
    <div className="eventsheet" data-testid="event-sheet">
      <div className="ev-vars">
        <span className="ev-head">Variables</span>
        {Object.entries(vars).map(([name, value]) => (
          <span className="var-chip" key={name}>
            <b>{name}</b> starts at
            <input value={String(value)} onChange={(e) => setVars((v) => { const n = Number(e.target.value); v[name] = e.target.value !== '' && !Number.isNaN(n) ? n : e.target.value; }, `var-${name}`)} />
            <button className="icon" title="Remove" onClick={() => setVars((v) => { delete v[name]; })}><X size={12} /></button>
          </span>
        ))}
        <button className="small" onClick={() => {
          const name = window.prompt('Name of the new variable (for example score, lives, level):', 'score')?.trim();
          if (name && /^[A-Za-z_]\w*$/.test(name)) setVars((v) => { if (!(name in v)) v[name] = 0; });
          else if (name) window.alert('Use letters, numbers and _ only, starting with a letter.');
        }}><Plus size={13} /> Variable</button>
      </div>
      <AiHelper ed={ed} />

      {!events.length && (
        <div className="ev-empty">
          <p><b>Events</b> make things happen without code: <i>When</i> something is true → <i>Do</i> something.</p>
          <p>Example: <span className="ev-chip cond">Player touches #coin</span> → <span className="ev-chip act">Destroy #coin</span> <span className="ev-chip act">Add 1 to score</span></p>
        </div>
      )}

      {events.map((ev, i) => (
        <div className={`ev-row ${ev.enabled === false ? 'off' : ''}`} key={ev.id} data-testid="event-row">
          <div className="ev-side">
            <span className="ev-num">{i + 1}</span>
            <input type="checkbox" title="On / off" checked={ev.enabled !== false} onChange={(e) => change((l) => { l[i].enabled = e.target.checked; })} />
          </div>
          <div className="ev-body">
            <input className="ev-comment" placeholder="Note (optional)…" value={ev.comment ?? ''} onChange={(e) => change((l) => { l[i].comment = e.target.value; }, `evc-${ev.id}`)} />
            <div className="ev-cols">
              <div className="ev-when">
                <span className="ev-label">When</span>
                {!ev.conditions.length && <span className="hint">always (every frame)</span>}
                {ev.conditions.map((c, ci) => (
                  <div className="ev-chip cond" key={ci}>
                    <Sentence ed={ed} spec={CONDITIONS[c.type]} item={c} onChange={(k, v) => change((l) => { (l[i].conditions[ci] as any)[k] = v; }, `ev-${ev.id}-c${ci}-${k}`)} />
                    <button className="icon" title="Remove" onClick={() => change((l) => { l[i].conditions.splice(ci, 1); })}><X size={12} /></button>
                  </div>
                ))}
                <AddMenu specs={CONDITIONS} label="+ condition" onPick={(type) => change((l) => { l[i].conditions.push(CONDITIONS[type as Condition['type']].make()); })} />
              </div>
              <div className="ev-do">
                <span className="ev-label">Do</span>
                {ev.actions.map((a, ai) => (
                  <div className="ev-chip act" key={ai}>
                    <Sentence ed={ed} spec={ACTIONS[a.type]} item={a} onChange={(k, v) => change((l) => { (l[i].actions[ai] as any)[k] = v; }, `ev-${ev.id}-a${ai}-${k}`)} />
                    <button className="icon" title="Remove" onClick={() => change((l) => { l[i].actions.splice(ai, 1); })}><X size={12} /></button>
                  </div>
                ))}
                <AddMenu specs={forMode(ACTIONS, three)} label="+ action" onPick={(type) => change((l) => { l[i].actions.push(ACTIONS[type as Action['type']].make()); })} />
              </div>
            </div>
          </div>
          <div className="ev-tools">
            <button className="icon" title="Move up" disabled={i === 0} onClick={() => change((l) => { [l[i - 1], l[i]] = [l[i], l[i - 1]]; })}><ArrowUp size={14} /></button>
            <button className="icon" title="Move down" disabled={i === events.length - 1} onClick={() => change((l) => { [l[i + 1], l[i]] = [l[i], l[i + 1]]; })}><ArrowDown size={14} /></button>
            <button className="icon" title="Delete event" onClick={() => change((l) => { l.splice(i, 1); })}><Trash2 size={14} /></button>
          </div>
        </div>
      ))}
      <button className="ev-new" data-testid="add-event" onClick={() => change((l) => { l.push({ id: newId('ev'), conditions: [], actions: [] }); })}><Plus size={15} /> Add event</button>
      <p className="hint">Targets: an object's name works on that object and all its copies; <b>#tag</b> works on every object with that tag. When a condition picks objects (like “touches”), the actions only change those.</p>
    </div>
  );
}
