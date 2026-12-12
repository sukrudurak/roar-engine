/**
 * Event sheets: game logic without code, like Construct and GDevelop.
 * Each event says "When these conditions are true → do these actions".
 *
 * Targets name the things an event works on:
 *   'Player'  — every object made from the object called Player (copies too)
 *   '#coin'   — every object with the tag coin
 * When a condition picks some objects (e.g. "Player overlaps #coin"), the actions
 * in that event only change the picked ones — just like Construct.
 *
 * Downloaded only when a project uses events.
 */
import type { Actor } from './Actor';
import { evaluateExpr, explainExpr } from './expr';

export type Value = string | number | boolean;

export type Condition =
  | { type: 'start' }
  | { type: 'everyFrame' }
  | { type: 'every'; seconds: number }
  | { type: 'keyPressed'; key: string }
  | { type: 'keyDown'; key: string }
  | { type: 'pointerPressed' }
  | { type: 'clicked'; target: string }
  | { type: 'overlaps'; target: string; other: string }
  | { type: 'compare'; target: string; prop: string; op: Op; value: Value }
  | { type: 'variable'; name: string; op: Op; value: Value }
  | { type: 'onGround'; target: string }
  | { type: 'offScreen'; target: string }
  | { type: 'noneLeft'; target: string }
  | { type: 'chance'; percent: number };

export type Action =
  | { type: 'set'; target: string; prop: string; value: Value }
  | { type: 'add'; target: string; prop: string; value: Value }
  | { type: 'destroy'; target: string }
  | { type: 'spawn'; object: string; at?: string; x?: Value; y?: Value }
  | { type: 'setVar'; name: string; value: Value }
  | { type: 'addVar'; name: string; value: Value }
  | { type: 'setText'; target: string; text: string }
  | { type: 'goTo'; scene: string }
  | { type: 'restart' }
  | { type: 'shake'; power?: number }
  | { type: 'burst'; target: string; color?: string }
  | { type: 'playSound'; sound: string }
  | { type: 'jump'; target: string }
  | { type: 'tween'; target: string; prop: string; value: Value; seconds: number }
  | { type: 'log'; text: string }
  /** Words on the screen (3D games, which have no text objects): 'top', 'middle' or 'bottom'. */
  | { type: 'showText'; text: string; where?: 'top' | 'middle' | 'bottom' };

export type Op = '=' | '!=' | '<' | '<=' | '>' | '>=';

export interface GameEvent {
  id: string;
  /** Turn an event off without deleting it. */
  enabled?: boolean;
  /** A note for people reading the sheet. */
  comment?: string;
  conditions: Condition[];
  actions: Action[];
}

/** What the event runner needs from the game. */
export interface EventHost {
  /** Every live object that matches a target ('Player' or '#coin'). */
  find(target: string): Actor[];
  vars: Record<string, Value>;
  input: { isDown(k: string): boolean; wasPressed(k: string): boolean; pointer: { x: number; y: number; pressed: boolean } };
  /** Pointer position in the world. */
  pointer(): { x: number; y: number; pressed: boolean };
  screen: { width: number; height: number; toScreen(x: number, y: number): { x: number; y: number } };
  /** z is given in 3D games. */
  spawn(object: string, x: number, y: number, z?: number): Promise<Actor | null>;
  goTo(scene: string): void;
  restart(): void;
  shake(power: number): void;
  burst(x: number, y: number, color: string, z?: number): void;
  playSound(name: string): void;
  tween(target: Actor, prop: string, value: number, seconds: number): void;
  log(text: string): void;
  /** 3D games: the object clicked (or null). 2D games check the object's box instead. */
  pick?(): Actor | null;
  /** 3D games: is it out of the camera's view? */
  offScreen?(a: Actor): boolean;
  /** 3D games: make it jump (needs physics). */
  jump?(a: Actor): void;
  /** Words on the screen. */
  showText?(text: string, where: 'top' | 'middle' | 'bottom'): void;
}

// Key names and properties come from the shared event schema (one list for the runtime, the editor and the checks).
import { KEYS, PROPS, PROPS_3D } from './eventschema';
export { KEYS, PROPS, PROPS_3D };

function compare(a: Value, op: Op, b: Value): boolean {
  switch (op) {
    case '=': return a == b; // eslint-disable-line eqeqeq
    case '!=': return a != b; // eslint-disable-line eqeqeq
    case '<': return Number(a) < Number(b);
    case '<=': return Number(a) <= Number(b);
    case '>': return Number(a) > Number(b);
    case '>=': return Number(a) >= Number(b);
  }
}

/** Read a property; rotation is shown in degrees in events. */
function getProp(a: Actor, prop: string): Value {
  if (prop === 'rotation') return (a.rotation * 180) / Math.PI;
  return (a as any)[prop];
}
const BOOL_PROPS = ['visible', 'flipX'];
/** Change a property. Number properties only ever get real numbers (never NaN or Infinity). */
function setProp(a: Actor, prop: string, v: Value | number): void {
  if (!PROPS.includes(prop) && !PROPS_3D.includes(prop)) return;
  if (BOOL_PROPS.includes(prop)) { (a as any)[prop] = v === true || v === 'true' || v === 1; return; }
  const n = Number(v);
  if (!Number.isFinite(n)) return;
  if (prop === 'rotation') a.rotation = (n * Math.PI) / 180;
  else (a as any)[prop] = n;
}

/**
 * Work out a value. Numbers stay numbers; text can be a small sum that uses
 * variables and the object: score + 1, self.x + 50, random(1, 6). Sums are worked out by a tiny
 * calculator (expr.ts), never run as code, so an event sheet cannot do anything but game maths.
 */
export function evaluate(v: Value, vars: Record<string, Value>, self?: Actor): Value {
  if (typeof v !== 'string') return v;
  const t = v.trim();
  if (t === '') return '';
  if (Number.isFinite(Number(t))) return Number(t);
  if (t === 'true' || t === 'false') return t === 'true';
  return evaluateExpr(t, vars, self);
}

/** "Score: {score}" → "Score: 7" */
export function fillText(text: string, vars: Record<string, Value>, self?: Actor): string {
  // One pass from left to right (no regular expression, so long text cannot slow it down).
  let out = '';
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('{', i);
    const close = open < 0 ? -1 : text.indexOf('}', open + 1);
    if (open < 0 || close < 0) { out += text.slice(i); break; }
    out += text.slice(i, open);
    const inner = text.slice(open + 1, close);
    const nested = inner.lastIndexOf('{');
    if (nested >= 0) { out += text.slice(open, open + 1 + nested); out += inner.length - nested - 1 > 0 ? String(evaluate(inner.slice(nested + 1), vars, self)) : '{}'; }
    else out += inner.length ? String(evaluate(inner, vars, self)) : '{}';
    i = close + 1;
  }
  return out;
}

const overlap = (a: Actor, b: Actor) => a !== b && a.alive && b.alive && a.overlaps(b);

export class EventRunner {
  private timers = new Map<string, number>();
  private started = false;
  private warned = new Set<string>();

  /**
   * A value that must be a number (a position, an amount to add, a tween target). Returns undefined, and says
   * why once, when it is not a real number: then the action changes nothing instead of putting NaN into the game.
   */
  private num(v: Value | undefined, what: string, self?: Actor): number | undefined {
    const out = evaluate(v ?? 0, this.host.vars, self);
    const n = typeof out === 'boolean' ? Number(out) : typeof out === 'number' ? out : out.trim() === '' ? NaN : Number(out);
    if (Number.isFinite(n)) return n;
    const key = `${what}|${String(v)}`;
    if (!this.warned.has(key) && this.warned.size < 200) {
      this.warned.add(key);
      const why = typeof v === 'string' ? explainExpr(v.trim(), this.host.vars, self) : null;
      const reason = why && !why.ok ? why.reason : 'it is not a number';
      this.host.log(`Event problem: ${what} "${String(v)}" was not used because ${reason}. Nothing was changed.`);
    }
    return undefined;
  }

  constructor(private events: GameEvent[], private host: EventHost) {}

  /** Run every event once (call every frame). */
  run(dt: number): void {
    const first = !this.started;
    this.started = true;
    for (const ev of this.events) {
      if (ev.enabled === false || !ev.actions.length) continue;
      const picked = new Map<string, Actor[]>();
      if (this.check(ev, dt, first, picked)) this.act(ev, picked);
    }
  }

  private pool(target: string, picked: Map<string, Actor[]>): Actor[] {
    return picked.get(target) ?? this.host.find(target);
  }

  private check(ev: GameEvent, dt: number, first: boolean, picked: Map<string, Actor[]>): boolean {
    const h = this.host;
    if (!ev.conditions.length) return true;
    let i = 0;
    for (const c of ev.conditions) {
      const key = `${ev.id}:${i++}`;
      switch (c.type) {
        case 'start': if (!first) return false; break;
        case 'everyFrame': break;
        case 'every': {
          const t = (this.timers.get(key) ?? 0) + dt;
          if (t < Math.max(0.01, Number(c.seconds) || 1)) { this.timers.set(key, t); return false; }
          this.timers.set(key, t - Math.max(0.01, Number(c.seconds) || 1));
          break;
        }
        case 'keyPressed': if (!h.input.wasPressed(c.key)) return false; break;
        case 'keyDown': if (!h.input.isDown(c.key)) return false; break;
        case 'pointerPressed': if (!h.input.pointer.pressed) return false; break;
        case 'clicked': {
          const p = h.pointer();
          if (!p.pressed) return false;
          const under = h.pick ? h.pick() : undefined;
          const hits = this.pool(c.target, picked).filter((a) => (h.pick ? a === under : Math.abs(a.x - p.x) * 2 <= a.width && Math.abs(a.y - p.y) * 2 <= a.height));
          if (!hits.length) return false;
          picked.set(c.target, hits);
          break;
        }
        case 'overlaps': {
          const as = this.pool(c.target, picked), bs = this.pool(c.other, picked);
          const pa = as.filter((a) => bs.some((b) => overlap(a, b)));
          if (!pa.length) return false;
          const pb = bs.filter((b) => pa.some((a) => overlap(a, b)));
          picked.set(c.target, pa);
          picked.set(c.other, pb);
          break;
        }
        case 'compare': {
          const ok = this.pool(c.target, picked).filter((a) => compare(getProp(a, c.prop), c.op, evaluate(c.value, h.vars, a)));
          if (!ok.length) return false;
          picked.set(c.target, ok);
          break;
        }
        case 'onGround': {
          const ok = this.pool(c.target, picked).filter((a) => a.onGround);
          if (!ok.length) return false;
          picked.set(c.target, ok);
          break;
        }
        case 'offScreen': {
          const ok = this.pool(c.target, picked).filter((a) => {
            if (h.offScreen) return h.offScreen(a);
            const s = h.screen.toScreen(a.x, a.y);
            return s.x < -a.width || s.y < -a.height || s.x > h.screen.width + a.width || s.y > h.screen.height + a.height;
          });
          if (!ok.length) return false;
          picked.set(c.target, ok);
          break;
        }
        case 'noneLeft': if (this.host.find(c.target).length) return false; break;
        case 'variable': if (!compare(h.vars[c.name] ?? 0, c.op, evaluate(c.value, h.vars))) return false; break;
        case 'chance': if (Math.random() * 100 >= Number(c.percent)) return false; break;
      }
    }
    return true;
  }

  private act(ev: GameEvent, picked: Map<string, Actor[]>): void {
    const h = this.host;
    for (const a of ev.actions) {
      try {
        switch (a.type) {
          case 'set': for (const t of this.pool(a.target, picked)) {
            if (BOOL_PROPS.includes(a.prop)) { setProp(t, a.prop, evaluate(a.value, h.vars, t)); continue; }
            const n = this.num(a.value, `set ${a.prop}`, t);
            if (n !== undefined) setProp(t, a.prop, n);
          } break;
          case 'add': for (const t of this.pool(a.target, picked)) {
            const n = this.num(a.value, `add to ${a.prop}`, t);
            if (n !== undefined) setProp(t, a.prop, Number(getProp(t, a.prop)) + n);
          } break;
          case 'destroy': for (const t of this.pool(a.target, picked)) t.destroy(); break;
          case 'spawn': {
            const at = a.at ? this.pool(a.at, picked) : [];
            const places = at.length ? at.map((t) => ({ x: t.x, y: t.y, z: (t as unknown as { z?: number }).z, self: t as Actor | undefined })) : [{ x: this.num(a.x ?? 0, 'spawn x'), y: this.num(a.y ?? 0, 'spawn y'), z: undefined, self: undefined }];
            for (const p of places) {
              const dx = a.at && a.x !== undefined ? this.num(a.x, 'spawn x', p.self) : 0;
              const dy = a.at && a.y !== undefined ? this.num(a.y, 'spawn y', p.self) : 0;
              if (p.x === undefined || p.y === undefined || dx === undefined || dy === undefined) continue;
              void h.spawn(a.object, p.x + dx, p.y + dy, p.z);
            }
            break;
          }
          case 'setVar': h.vars[a.name] = evaluate(a.value, h.vars); break;
          case 'addVar': {
            const n = this.num(a.value, `add to ${a.name}`);
            const old = Number(h.vars[a.name] ?? 0);
            if (n !== undefined && Number.isFinite(old + n)) h.vars[a.name] = old + n;
            break;
          }
          case 'setText': for (const t of this.pool(a.target, picked)) (t as any).set?.(fillText(a.text, h.vars, t)); break;
          case 'goTo': h.goTo(a.scene); return;
          case 'restart': h.restart(); return;
          case 'shake': { const p = Number(a.power ?? 8); h.shake(Number.isFinite(p) ? Math.max(0, Math.min(200, p)) : 8); break; }
          case 'burst': for (const t of this.pool(a.target, picked)) h.burst(t.x, t.y, a.color ?? '#ffffff', (t as unknown as { z?: number }).z); break;
          case 'playSound': h.playSound(a.sound); break;
          case 'jump': for (const t of this.pool(a.target, picked)) (h.jump ? h.jump(t) : t.behaviours.find((b) => b.jump)?.jump?.()); break;
          case 'showText': h.showText?.(fillText(a.text, h.vars), a.where ?? 'top'); break;
          case 'tween': for (const t of this.pool(a.target, picked)) {
            const n = this.num(a.value, `tween ${a.prop}`, t);
            const secs = Number(a.seconds);
            if (n !== undefined) h.tween(t, a.prop, n, Number.isFinite(secs) && secs > 0 ? Math.min(secs, 600) : 0.3);
          } break;
          case 'log': h.log(fillText(a.text, h.vars)); break;
        }
      } catch (e) {
        h.log(`Event problem (${a.type}): ${(e as Error).message}`);
      }
    }
  }
}
