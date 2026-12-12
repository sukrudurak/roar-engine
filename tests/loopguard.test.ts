// Scripts cannot freeze the page with a loop that never ends; normal loops work exactly as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guardLoops, loopHelpers, LOOP_LIMIT_MS } from '../src/loopguard';
import { compile, prepareScripts, safe } from '../src/scripting';

/** Run guarded code and return what it returns (or throws). */
function run(code: string): unknown {
  const g = guardLoops(code);
  assert.ok(g !== null, 'the code can be read');
  const h = loopHelpers();
  return new Function('__roarLoopStart', '__roarLoopTick', g!)(h.start, h.tick);
}

test('normal loops give the same results as before', () => {
  const cases = [
    'let s = 0; for (let i = 0; i < 10; i++) s += i; return s;',
    'let s = 0, i = 0; while (i < 5) { s += i; i++; } return s;',
    'let i = 0; do i++; while (i < 7); return i;',
    'let s = ""; for (const c of "abc") s += c; return s;',
    'let s = []; for (const k in { a: 1, b: 2 }) s.push(k); return s.join();',
    'let n = 0; outer: for (let i = 0; i < 5; i++) { for (let j = 0; j < 5; j++) { if (j === 2) continue outer; if (i === 3) break outer; n++; } } return n;',
    'let n = 0; if (true) for (let i = 0; i < 3; i++) n++; return n;',
    'let n = 0; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) n++; return n;',
    'const t = "while (true) {} // for(;;)"; /* while(true){} */ const r = /for\\(;;\\)/; return t.length + String(r).length;',
    'let n = 0; switch (1) { case 1: while (n < 4) n++; } return n;',
    'const f = (a) => { let s = 0; for (const x of a) s += x; return s; }; return f([1, 2, 3]);',
  ];
  for (const c of cases) assert.deepEqual(run(c), new Function(c)(), c);
});

test('loops that never end are stopped with a friendly error', () => {
  for (const c of ['while (true) {}', 'for (;;) {}', 'do {} while (true);', 'for (let i = 0; i < 10; i--) {}', 'let x = 1; while (x) x = 1;', 'a: while (true) { continue a; }']) {
    const t0 = Date.now();
    assert.throws(() => run(c), /ran for more than/, c);
    assert.ok(Date.now() - t0 < LOOP_LIMIT_MS + 1000, `stopped in time: ${c}`);
  }
});

test('code with a mistake is left alone so the normal error message is shown', () => {
  assert.equal(guardLoops('while (true {'), null);
});

test('in a game, a stuck update() is reported once and switched off; the rest keeps working', async () => {
  await prepareScripts();
  const self = { x: 0 };
  const hooks = compile('function update(dt) { self.x += 1; if (self.x === 2) { while (true) {} } }', 'Hero', { self });
  const told = new Set<string>();
  const said: string[] = [];
  const err = console.error; console.error = (m: string) => { said.push(m); };
  try {
    for (let i = 0; i < 5; i++) safe('Hero', () => hooks.update?.(0.016), told);
  } finally { console.error = err; }
  assert.equal(self.x, 2);                     // ran, got stuck once, then stayed switched off
  assert.equal(said.length, 1);
  assert.match(said[0], /loop ran for more than .* update\(\) is switched off/);
  const other = compile('function update() { self.x = 100; }', 'Coin', { self });
  other.update?.(0.016);
  assert.equal(self.x, 100);
});
