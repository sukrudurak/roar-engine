/**
 * Loop guard for Roar.js scripts: a loop that never ends (while (true) {} or a for loop that forgets to count up)
 * would freeze the whole page. Before a script runs, every loop in it gets a small time check: a loop that has been
 * running for more than LOOP_LIMIT_MS without finishing is stopped with a friendly error, and the game carries on.
 * The script is read with a real JavaScript parser (acorn), so strings, comments and regular expressions are safe.
 * @internal
 */
import { parse } from 'acorn';

/** How long one loop may run in one go before Roar stops it. */
export const LOOP_LIMIT_MS = 1500;

/** The error a stopped loop throws (scripts see it as a normal Error). */
export class LoopTooLong extends Error {
  constructor() {
    super(`A loop ran for more than ${LOOP_LIMIT_MS / 1000} seconds without finishing, so Roar stopped it. Check that the loop's condition can become false (for example that a counter goes up).`);
    this.name = 'LoopTooLong';
  }
}

/** The helpers the instrumented code calls: start(), when a loop begins, and tick(id) on every turn of the loop. */
export function loopHelpers(): { start: () => number[]; tick: (g: number[]) => void } {
  const now = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now();
  return {
    start: () => [now(), 0],
    tick: (g) => {
      // Look at the clock only every 256 turns, so loops stay fast.
      if ((++g[1] & 255) === 0 && now() - g[0] > LOOP_LIMIT_MS) throw new LoopTooLong();
    },
  };
}

type Node = { type: string; start: number; end: number; [k: string]: any };

const LOOPS = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement']);

/**
 * Put a time check into every loop of a script. Returns the new code, or null when the code cannot be read
 * (then the normal error message for the mistake is shown instead).
 */
export function guardLoops(code: string, start = '__roarLoopStart', tick = '__roarLoopTick'): string | null {
  let ast: Node;
  try {
    ast = parse(code, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true }) as unknown as Node;
  } catch {
    return null;
  }
  const edits: { at: number; text: string; close: boolean; seq: number }[] = [];
  const add = (at: number, text: string) => edits.push({ at, text, close: text === ' }', seq: edits.length });
  let n = 0;
  const visit = (node: Node, parent: Node | null): void => {
    if (LOOPS.has(node.type)) {
      const id = `__roarG${n++}`;
      // Wrap the loop (with its labels, if any) in a block that starts its clock.
      let outer = node, p = parent;
      while (p && p.type === 'LabeledStatement' && p.body === outer) { outer = p; p = (p as any).__parent ?? null; }
      add(outer.start, `{ const ${id} = ${start}(); `);
      add(outer.end, ' }');
      // Every turn of the loop ticks the clock.
      const body = node.body as Node;
      if (body.type === 'BlockStatement') add(body.start + 1, ` ${tick}(${id});`);
      else { add(body.start, `{ ${tick}(${id}); `); add(body.end, ' }'); }
    }
    for (const key of Object.keys(node)) {
      if (key === '__parent') continue;
      const v = node[key];
      if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === 'string') { c.__parent = node; visit(c, node); } }
      else if (v && typeof v.type === 'string' && typeof v.start === 'number') { v.__parent = node; visit(v, node); }
    }
  };
  visit(ast, null);
  if (!edits.length) return code;
  // Apply from the end so earlier positions stay right. Text added at the same place ends up in front of what was
  // added there before, so at one place: openings first (inner ones before outer ones), closing braces last.
  edits.sort((a, b) => b.at - a.at || Number(a.close) - Number(b.close) || b.seq - a.seq);
  let out = code;
  for (const e of edits) out = out.slice(0, e.at) + e.text + out.slice(e.at);
  return out;
}
