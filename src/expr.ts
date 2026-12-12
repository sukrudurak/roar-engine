/**
 * Small sums for event sheets: score + 1, self.x + 50, random(1, 6), lives > 0 && !paused.
 * This is a tiny calculator, not JavaScript: it can only do maths, comparisons, read game variables and the
 * object's own values, and call a short list of maths functions. Nothing in a project can reach the page,
 * the network or the browser through it.
 */

export type ExprValue = number | string | boolean;

const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** Limits: characters in a sum, brackets inside each other, characters of text a sum may build. */
export const MAX_LENGTH = 500, MAX_DEPTH = 60, MAX_TEXT = 10_000;

type Node =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'bool'; v: boolean }
  | { t: 'var'; name: string }
  | { t: 'self'; prop: string }
  | { t: 'call'; fn: string; args: Node[] }
  | { t: 'un'; op: string; a: Node }
  | { t: 'bin'; op: string; a: Node; b: Node }
  | { t: 'if'; c: Node; a: Node; b: Node };

/** The functions a sum may use. */
const FUNCS: Record<string, (...a: number[]) => number> = {
  random: (a = 0, b = 1) => {
    const lo = Math.ceil(Math.min(a, b)), hi = Math.floor(Math.max(a, b));
    return lo + Math.floor(Math.random() * (hi - lo + 1));
  },
  round: Math.round, floor: Math.floor, ceil: Math.ceil, abs: Math.abs, sqrt: Math.sqrt,
  min: (...a) => Math.min(...a), max: (...a) => Math.max(...a),
  sin: (d) => Math.sin((d * Math.PI) / 180), cos: (d) => Math.cos((d * Math.PI) / 180),
};

/** How many values each function takes: [fewest, most]. */
const ARGS: Record<string, [number, number]> = {
  random: [0, 2], round: [1, 1], floor: [1, 1], ceil: [1, 1], abs: [1, 1], sqrt: [1, 1],
  min: [1, 20], max: [1, 20], sin: [1, 1], cos: [1, 1],
};

/** Names that are never read from variables or objects. */
const BLOCKED = new Set(['__proto__', 'prototype', 'constructor']);

const TOKEN = /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|([A-Za-z_$][\w$]*)|(===|!==|==|!=|<=|>=|&&|\|\||[-+*/%()<>!?:,.]))/y;

function tokenize(src: string): string[] {
  const out: string[] = [];
  TOKEN.lastIndex = 0;
  let i = 0;
  while (i < src.length) {
    if (/^\s*$/.test(src.slice(i))) break;
    TOKEN.lastIndex = i;
    const m = TOKEN.exec(src);
    if (!m) throw new Error(`"${src.slice(i).trim()[0]}" cannot be used in a sum`);
    out.push(m[1] ?? m[2] ?? m[3] ?? m[4]);
    i = TOKEN.lastIndex;
  }
  return out;
}

const BIN: Record<string, number> = {
  '||': 1, or: 1, '&&': 2, and: 2,
  '==': 3, '!=': 3, '===': 3, '!==': 3,
  '<': 4, '<=': 4, '>': 4, '>=': 4,
  '+': 5, '-': 5, '*': 6, '/': 6, '%': 6,
};

/** Read a sum into a tree. Throws if it is not a sum (then it is plain text). */
export function parse(src: string): Node {
  if (src.length > MAX_LENGTH) throw new Error(`it is longer than ${MAX_LENGTH} characters`);
  const tk = tokenize(src);
  let p = 0;
  const peek = () => tk[p];
  const take = (want?: string) => {
    const t = tk[p++];
    if (t === undefined) throw new Error(want ? `"${want}" is missing at the end` : 'it stops too early');
    if (want !== undefined && t !== want) throw new Error(`"${want}" was expected but "${t}" was found`);
    return t;
  };
  let depth = 0;

  const primary = (): Node => {
    if (++depth > MAX_DEPTH) throw new Error(`it has more than ${MAX_DEPTH} brackets or signs inside each other`);
    try {
      const t = take();
      if (t === '(') { const n = ternary(); take(')'); return n; }
      if (t === '-' || t === '+' || t === '!' || t === 'not') return { t: 'un', op: t === 'not' ? '!' : t, a: primary() };
      if (/^(\d|\.\d)/.test(t)) return { t: 'num', v: Number(t) };
      if (t[0] === '"' || t[0] === "'") return { t: 'str', v: t.slice(1, -1).replace(/\\(.)/g, '$1') };
      if (t === 'true' || t === 'false') return { t: 'bool', v: t === 'true' };
      if (/^[A-Za-z_$]/.test(t)) {
        if (t === 'self') { take('.'); const prop = take(); if (!/^[A-Za-z]\w*$/.test(prop) || BLOCKED.has(prop)) throw new Error(`self.${prop} cannot be read`); return { t: 'self', prop }; }
        if (t === 'Math' && peek() === '.') { take('.'); const fn = take(); return call(fn); }
        if (peek() === '(') return call(t);
        return { t: 'var', name: t };
      }
      throw new Error(`"${t}" is not expected here`);
    } finally {
      depth--;
    }
  };
  const call = (fn: string): Node => {
    if (!hasOwn(FUNCS, fn)) throw new Error(`"${fn}" is not a function you can use (try ${Object.keys(FUNCS).join(', ')})`);
    take('(');
    const args: Node[] = [];
    if (peek() !== ')') { args.push(ternary()); while (peek() === ',') { take(); args.push(ternary()); } }
    take(')');
    const [lo, hi] = ARGS[fn];
    if (args.length < lo || args.length > hi) throw new Error(`${fn}() takes ${lo === hi ? lo : `${lo} to ${hi}`} value${hi === 1 ? '' : 's'}, not ${args.length}`);
    return { t: 'call', fn, args };
  };
  const binary = (min: number): Node => {
    let a = primary();
    for (;;) {
      const op = peek();
      const prec = op !== undefined && hasOwn(BIN, op) ? BIN[op] : 0;
      if (!prec || prec < min) return a;
      take();
      a = { t: 'bin', op, a, b: binary(prec + 1) };
    }
  };
  const ternary = (): Node => {
    const c = binary(1);
    if (peek() !== '?') return c;
    take();
    const a = ternary();
    take(':');
    return { t: 'if', c, a, b: ternary() };
  };

  const n = ternary();
  if (p !== tk.length) throw new Error(`"${tk[p]}" is not expected here`);
  return n;
}

/** A sum that reads well but cannot be worked out now (a name that does not exist, a bad value). */
class Unknown extends Error {}

const plain = (v: unknown, name: string): ExprValue => {
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
  throw new Unknown(`${name} is not a number, text or true/false`);
};
const real = (v: number, what: string): number => {
  if (!Number.isFinite(v)) throw new Unknown(`${what} does not give a real number`);
  return v;
};
const toNum = (v: ExprValue, fn: string): number => {
  const n = typeof v === 'boolean' ? Number(v) : typeof v === 'number' ? v : v.trim() === '' ? NaN : Number(v);
  if (!Number.isFinite(n)) throw new Unknown(`${fn}() needs numbers, not "${v}"`);
  return n;
};

/** Work out a tree with these variables and this object. Throws Unknown for names that do not exist. */
export function run(n: Node, vars: Record<string, unknown>, self?: object): ExprValue {
  switch (n.t) {
    case 'num': case 'str': case 'bool': return n.v;
    case 'var':
      if (BLOCKED.has(n.name) || !hasOwn(vars, n.name)) throw new Unknown(`there is no variable called "${n.name}"`);
      return plain(vars[n.name], `The variable "${n.name}"`);
    case 'self':
      if (!self) throw new Unknown(`self.${n.prop} only works in an event about an object`);
      if (BLOCKED.has(n.prop) || !(n.prop in self)) throw new Unknown(`this object has no ${n.prop}`);
      return plain((self as Record<string, unknown>)[n.prop], `self.${n.prop}`);
    case 'call': {
      const args = n.args.map((a) => toNum(run(a, vars, self), n.fn));
      if (n.fn === 'sqrt' && args[0] < 0) throw new Unknown('sqrt() needs a number that is 0 or more');
      return real(FUNCS[n.fn](...args), `${n.fn}()`);
    }
    case 'un': {
      const a = run(n.a, vars, self);
      if (n.op === '!') return !a;
      return real(n.op === '-' ? -Number(a) : Number(a), `"${n.op}" before text`);
    }
    case 'if': return run(n.c, vars, self) ? run(n.a, vars, self) : run(n.b, vars, self);
    case 'bin': {
      if (n.op === '&&' || n.op === 'and') { const a = run(n.a, vars, self); return a ? run(n.b, vars, self) : a; }
      if (n.op === '||' || n.op === 'or') { const a = run(n.a, vars, self); return a ? a : run(n.b, vars, self); }
      const a = run(n.a, vars, self), b = run(n.b, vars, self);
      switch (n.op) {
        case '+': if (typeof a === 'string' || typeof b === 'string') { const t = `${a}${b}`; if (t.length > MAX_TEXT) throw new Unknown('the text is too long'); return t; }
          return real(Number(a) + Number(b), 'This addition');
        case '-': return real(Number(a) - Number(b), 'This subtraction');
        case '*': return real(Number(a) * Number(b), 'This multiplication');
        case '/': if (Number(b) === 0) throw new Unknown('it divides by zero'); return real(Number(a) / Number(b), 'This division');
        case '%': if (Number(b) === 0) throw new Unknown('it divides by zero (%)'); return real(Number(a) % Number(b), 'This remainder');
        // == and != are friendly for beginners ("5" == 5 is true); === and !== are strict, as in JavaScript.
        case '==': return a == b; // eslint-disable-line eqeqeq
        case '!=': return a != b; // eslint-disable-line eqeqeq
        case '===': return a === b;
        case '!==': return a !== b;
        case '<': return Number(a) < Number(b);
        case '<=': return Number(a) <= Number(b);
        case '>': return Number(a) > Number(b);
        case '>=': return Number(a) >= Number(b);
      }
    }
  }
  throw new Unknown();
}

/** Trees already read, so each sum is read once. The least recently used are forgotten after 500. */
const cache = new Map<string, Node | Error>();
const MAX_CACHE = 500;

function tree(text: string): Node | Error {
  let t = cache.get(text);
  if (t !== undefined) { cache.delete(text); cache.set(text, t); return t; }   // keep recently used sums
  try { t = parse(text); } catch (e) { t = e as Error; }
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value!);
  cache.set(text, t);
  return t;
}

export type ExprResult = { ok: true; value: ExprValue } | { ok: false; reason: string; parsed: boolean };

/**
 * Work out a sum and say why when it cannot be done, in plain words, e.g.
 * explainExpr('coins + 1', {}) → { ok: false, reason: 'there is no variable called "coins"', parsed: true }.
 * parsed is false when the text is not a sum at all (so it is probably meant as words).
 */
export function explainExpr(text: string, vars: Record<string, unknown>, self?: object): ExprResult {
  const t = tree(text);
  if (t instanceof Error) return { ok: false, reason: t.message, parsed: false };
  try {
    const value = run(t, vars, self);
    if (typeof value === 'number' && !Number.isFinite(value)) return { ok: false, reason: 'it does not give a real number', parsed: true };
    return { ok: true, value };
  } catch (e) {
    return { ok: false, reason: (e as Error).message || 'it cannot be worked out', parsed: true };
  }
}

/** @internal how many sums are remembered (for tests). */
export const cacheSize = () => cache.size;

/**
 * Work out a value. Numbers stay numbers; text that is a sum is worked out; anything else (or a sum that uses
 * a name that does not exist) stays as the text.
 */
export function evaluateExpr(text: string, vars: Record<string, unknown>, self?: object): ExprValue {
  const r = explainExpr(text, vars, self);
  return r.ok ? r.value : text;
}
