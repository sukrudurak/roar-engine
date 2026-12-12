// Event sheet sums are worked out by a tiny calculator, never run as code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateExpr, cacheSize } from '../src/expr';
import { evaluate, fillText } from '../src/events';

const vars = { score: 7, lives: 3, name: 'Ada', paused: false };
const self = { x: 100, y: 50 };

test('sums, comparisons, variables, self and maths functions work like before', () => {
  assert.equal(evaluateExpr('score + 1', vars), 8);
  assert.equal(evaluateExpr('self.x + 50', vars, self), 150);
  assert.equal(evaluateExpr('(score + 3) * 2 - 1', vars), 19);
  assert.equal(evaluateExpr('score % 2', vars), 1);
  assert.equal(evaluateExpr('lives > 0 && !paused', vars), true);
  assert.equal(evaluateExpr('score >= 10 ? "win" : "keep going"', vars), 'keep going');
  assert.equal(evaluateExpr("'Hi ' + name", vars), 'Hi Ada');
  assert.equal(evaluateExpr('max(score, 10)', vars), 10);
  assert.equal(evaluateExpr('Math.round(2.6)', vars), 3);
  for (let i = 0; i < 50; i++) { const r = evaluateExpr('random(1, 6)', vars) as number; assert.ok(r >= 1 && r <= 6 && Number.isInteger(r)); }
  assert.equal(evaluate('-0.12', vars), -0.12);
  assert.equal(fillText('Score: {score}   Lives: {lives}', vars), 'Score: 7   Lives: 3');
});

test('plain words and unknown names stay as text', () => {
  assert.equal(evaluateExpr('Game over', vars), 'Game over');
  assert.equal(evaluateExpr('KeyR', vars), 'KeyR');
  assert.equal(evaluateExpr('coins + 1', vars), 'coins + 1');
  assert.equal(evaluateExpr('self.x', vars), 'self.x');   // no object here
});

test('an event sheet cannot run code or reach the browser', () => {
  const g = globalThis as Record<string, unknown>;
  const tries = [
    'fetch("https://example.com")', 'alert(1)', 'constructor.constructor("return 1")()', 'self.constructor',
    'score.constructor', '__proto__', 'globalThis', 'window.location', 'this', 'eval("1")', 'Function("x")',
    '(() => 1)()', 'score = 99', 'localStorage.getItem("k")', 'self.__proto__', 'Math.constructor', 'random.call(1)',
    `${'('.repeat(200)}1${')'.repeat(200)}`, 'a'.repeat(600),
  ];
  g.hacked = false;
  for (const t of tries) {
    const out = evaluateExpr(t, vars, self);
    assert.equal(out, t, `left as text: ${t.slice(0, 40)}`);
  }
  assert.equal(vars.score, 7);
  assert.equal(g.hacked, false);
});

test('the calculator remembers at most 500 sums', () => {
  for (let i = 0; i < 1200; i++) evaluateExpr(`score + ${i}`, vars);
  assert.ok(cacheSize() <= 500);
});

test('text with {sums} is filled in one pass, and odd braces stay as they are', () => {
  assert.equal(fillText('Score: {score} / {lives}', vars), 'Score: 7 / 3');
  assert.equal(fillText('{score + 1} coins', vars), '8 coins');
  assert.equal(fillText('no sums here', vars), 'no sums here');
  assert.equal(fillText('half {open', vars), 'half {open');
  assert.equal(fillText('empty {} braces', vars), 'empty {} braces');
  assert.equal(fillText('a {b {score}', vars), 'a {b 7');
  const t0 = performance.now();
  fillText('{'.repeat(50000), vars);
  fillText(`${'{a'.repeat(20000)}}`, vars);
  assert.ok(performance.now() - t0 < 200, 'long odd text is still quick');
});

test('=== and !== are strict; == stays friendly; a single = is not a sum', () => {
  const v = { n: 5, s: '5' };
  assert.equal(evaluateExpr('n === 5', v), true);
  assert.equal(evaluateExpr('s === 5', v), false);
  assert.equal(evaluateExpr('s == 5', v), true);
  assert.equal(evaluateExpr('s = 5', v), 's = 5');   // = would be assignment in JavaScript: left as text
  assert.equal(evaluateExpr('s !== 5', v), true);
  assert.equal(evaluateExpr('s != 5', v), false);
  assert.equal(evaluateExpr('n !== 5', v), false);
});
