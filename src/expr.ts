/**
 * Small sums for event sheets: score + 1, self.x + 50, random(1, 6), lives > 0 && !paused.
 * This is a tiny calculator, not JavaScript: it can only do maths, comparisons, read game variables and the
 * object's own values, and call a short list of maths functions. Nothing in a project can reach the page,
 * the network or the browser through it.
 */

export type ExprValue = number | string | boolean;

const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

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

/** Names that are never read from variables or objects. */
const BLOCKED = new Set(['__proto__', 'prototype', 'constructor']);

const TOKEN = /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|([A-Za-z_$][\w$]*)|(===|!==|==|!=|<=|>=|&&|\|\||[-+*/%()<>!?:,.]))/y;

function tokenize(src: string): string[] {
  const out: string[] = [];
  TOKEN.lastIndex = 0;
  let i = 0;
  while (i < src.length) {
    if (/^\s*$/.test(src.slice(i))) break;
    TOKEN.lastIndex = i;
    const m = TOKEN.exec(src);
    if (!m) throw new Error('bad character');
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
  if (src.length > 500) throw new Error('too long');
  const tk = tokenize(src);
  let p = 0;
  const peek = () => tk[p];
  const take = (want?: string) => {
    const t = tk[p++];
    if (t === undefined || (want !== undefined && t !== want)) throw new Error(`expected ${want ?? 'more'}`);
    return t;
  };
  let depth = 0;

  const primary = (): Node => {
    if (++depth > 60) throw new Error('too deep');
    try {
      const t = take();
      if (t === '(') { const n = ternary(); take(')'); return n; }
      if (t === '-' || t === '+' || t === '!' || t === 'not') return { t: 'un', op: t === 'not' ? '!' : t, a: primary() };
      if (/^(\d|\.\d)/.test(t)) return { t: 'num', v: Number(t) };
      if (t[0] === '"' || t[0] === "'") return { t: 'str', v: t.slice(1, -1).replace(/\\(.)/g, '$1') };
      if (t === 'true' || t === 'false') return { t: 'bool', v: t === 'true' };
      if (/^[A-Za-z_$]/.test(t)) {
        if (t === 'self') { take('.'); const prop = take(); if (!/^[A-Za-z]\w*$/.test(prop)) throw new Error('bad name'); return { t: 'self', prop }; }
        if (t === 'Math' && peek() === '.') { take('.'); const fn = take(); return call(fn); }
        if (peek() === '(') return call(t);
        return { t: 'var', name: t };
      }
      throw new Error(`unexpected ${t}`);
    } finally {
      depth--;
    }
  };
  const call = (fn: string): Node => {
    if (!hasOwn(FUNCS, fn)) throw new Error(`unknown ${fn}`);
    take('(');
    const args: Node[] = [];
    if (peek() !== ')') { args.push(ternary()); while (peek() === ',') { take(); args.push(ternary()); } }
    take(')');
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
  if (p !== tk.length) throw new Error('left over');
  return n;
}

class Unknown extends Error {}

const plain = (v: unknown): ExprValue => {
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
  throw new Unknown();
};

/** Work out a tree with these variables and this object. Throws Unknown for names that do not exist. */
export function run(n: Node, vars: Record<string, unknown>, self?: object): ExprValue {
  switch (n.t) {
    case 'num': case 'str': case 'bool': return n.v;
    case 'var':
      if (BLOCKED.has(n.name) || !hasOwn(vars, n.name)) throw new Unknown();
      return plain(vars[n.name]);
    case 'self':
      if (!self || BLOCKED.has(n.prop)) throw new Unknown();
      return plain((self as Record<string, unknown>)[n.prop]);
    case 'call': return FUNCS[n.fn](...n.args.map((a) => Number(run(a, vars, self))));
    case 'un': {
      const a = run(n.a, vars, self);
      return n.op === '!' ? !a : n.op === '-' ? -Number(a) : Number(a);
    }
    case 'if': return run(n.c, vars, self) ? run(n.a, vars, self) : run(n.b, vars, self);
    case 'bin': {
      if (n.op === '&&' || n.op === 'and') { const a = run(n.a, vars, self); return a ? run(n.b, vars, self) : a; }
      if (n.op === '||' || n.op === 'or') { const a = run(n.a, vars, self); return a ? a : run(n.b, vars, self); }
      const a = run(n.a, vars, self), b = run(n.b, vars, self);
      switch (n.op) {
        case '+': return typeof a === 'string' || typeof b === 'string' ? `${a}${b}` : Number(a) + Number(b);
        case '-': return Number(a) - Number(b);
        case '*': return Number(a) * Number(b);
        case '/': return Number(a) / Number(b);
        case '%': return Number(a) % Number(b);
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

/** Trees already read, so each sum is read once (the oldest are forgotten after 500). */
const cache = new Map<string, Node | null>();
const MAX_CACHE = 500;

/** @internal how many sums are remembered (for tests). */
export const cacheSize = () => cache.size;

/**
 * Work out a value. Numbers stay numbers; text that is a sum is worked out; anything else (or a sum that uses
 * a name that does not exist) stays as the text.
 */
export function evaluateExpr(text: string, vars: Record<string, unknown>, self?: object): ExprValue {
  let tree = cache.get(text);
  if (tree === undefined) {
    try { tree = parse(text); } catch { tree = null; }
    if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value!);
    cache.set(text, tree);
  }
  if (!tree) return text;
  try {
    const out = run(tree, vars, self);
    return typeof out === 'number' && !Number.isFinite(out) ? text : out;
  } catch {
    return text;
  }
}
