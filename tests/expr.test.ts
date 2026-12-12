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

// ---- Stabilisation programme, phase 3: the full list of cases ----
import { explainExpr, MAX_LENGTH } from '../src/expr';
import { EventRunner } from '../src/events';

const ok = (t: string, v: Record<string, unknown> = vars, s?: object) => { const r = explainExpr(t, v, s); assert.ok(r.ok, `${t}: ${!r.ok && r.reason}`); return r.ok ? r.value : undefined; };
const bad = (t: string, re: RegExp, v: Record<string, unknown> = vars, s?: object) => { const r = explainExpr(t, v, s); assert.ok(!r.ok, `${t} should fail`); if (!r.ok) assert.match(r.reason, re, t); };

test('arithmetic, precedence, brackets, negative, decimal and scientific numbers', () => {
  assert.equal(ok('1 + 2 * 3'), 7);
  assert.equal(ok('(1 + 2) * 3'), 9);
  assert.equal(ok('10 - 4 - 3'), 3);          // left to right
  assert.equal(ok('100 / 10 / 5'), 2);
  assert.equal(ok('2 * 3 % 4'), 2);
  assert.equal(ok('-3 + 5'), 2);
  assert.equal(ok('--3'), 3);
  assert.equal(ok('-(2 + 3) * 2'), -10);
  assert.equal(ok('0.1 + 0.2 > 0.3'), true);
  assert.equal(ok('.5 * 4'), 2);
  assert.equal(ok('1e3 + 1'), 1001);
  assert.equal(ok('2E2'), 200);
  assert.equal(ok('1.5e-1 * 10'), 1.5);
  assert.equal(ok('((((((1))))))'), 1);
});

test('booleans, short-circuit, conditional expressions and text', () => {
  assert.equal(ok('true && false'), false);
  assert.equal(ok('true and true'), true);
  assert.equal(ok('false or 5'), 5);
  assert.equal(ok('not paused'), true);
  assert.equal(ok('!0'), true);
  assert.equal(ok('lives > 2 ? 1 : 2'), 1);
  assert.equal(ok('score > 100 ? "a" : score > 5 ? "b" : "c"'), 'b');   // nested, right to left
  // the side that is not needed is never worked out, so its unknown name does not matter
  assert.equal(ok('false && nothere > 1'), false);
  assert.equal(ok('true || nothere'), true);
  assert.equal(ok('true ? 1 : nothere'), 1);
  assert.equal(ok('"a" + 1 + 2'), 'a12');
  assert.equal(ok('1 + 2 + "a"'), '3a');
  assert.equal(ok("'it\\'s' + \" ok\""), "it's ok");
});

test('strict and friendly equality, as the programme asks', () => {
  assert.equal(ok('5 == "5"'), true);
  assert.equal(ok('5 === "5"'), false);
  assert.equal(ok('5 !== "5"'), true);
  assert.equal(ok('5 != "5"'), false);
  assert.equal(ok('true == 1'), true);
  assert.equal(ok('true === 1'), false);
  assert.equal(ok('"" == 0'), true);
  assert.equal(ok('name === "Ada"'), true);
});

test('maths functions and their arguments', () => {
  assert.equal(ok('abs(-4)'), 4);
  assert.equal(ok('floor(2.9) + ceil(2.1)'), 5);
  assert.equal(ok('min(4, 2, 8)'), 2);
  assert.equal(ok('max(1, score)'), 7);
  assert.equal(ok('round(sin(90))'), 1);
  assert.equal(ok('round(cos(180))'), -1);
  assert.equal(ok('sqrt(16)'), 4);
  assert.equal(ok('random(3, 3)'), 3);
  bad('sqrt(-1)', /sqrt\(\) needs a number that is 0 or more/);
  bad('abs()', /abs\(\) takes 1 value, not 0/);
  bad('round(1, 2)', /round\(\) takes 1 value, not 2/);
  bad('random(1, 2, 3)', /random\(\) takes 0 to 2 values, not 3/);
  bad('abs(name)', /abs\(\) needs numbers, not "Ada"/);
  bad('max("")', /needs numbers/);
  bad('pow(2, 3)', /"pow" is not a function you can use/);
  bad('Math.random.call(1)', /"\(" was expected but "\." was found/);
});

test('division by zero and other non-numbers never come out', () => {
  bad('1 / 0', /divides by zero/);
  bad('5 % 0', /divides by zero/);
  bad('score / (lives - 3)', /divides by zero/);
  bad('1e308 * 10', /does not give a real number/);
  bad('1e308 + 1e308', /does not give a real number/);
  bad('-name', /before text/);
  bad('name * 2', /multiplication does not give a real number/);
  bad('Infinity', /no variable called "Infinity"/);
  bad('NaN + 1', /no variable called "NaN"/);
  assert.equal(evaluate('Infinity', vars), 'Infinity');   // stays text: never the number Infinity
  assert.equal(evaluate('-Infinity', vars), '-Infinity');
  assert.equal(evaluate('1e999', vars), '1e999');
});

test('invalid sums, unknown names, nesting and length give a clear reason', () => {
  bad('coins + 1', /no variable called "coins"/);
  bad('self.x', /only works in an event about an object/);
  bad('self.speed', /this object has no speed/, vars, self);
  bad('1 +', /stops too early/);
  bad('(1 + 2', /"\)" is missing/);
  bad('1 2', /"2" is not expected here/);
  bad('a = 1', /"=" cannot be used in a sum/);
  bad('score @ 2', /"@" cannot be used/);
  bad(`${'('.repeat(70)}1${')'.repeat(70)}`, /more than 60 brackets/);
  bad(`${'-'.repeat(70)}1`, /more than 60 brackets or signs/);
  bad('1+'.repeat(260) + '1', new RegExp(`longer than ${MAX_LENGTH} characters`));
  const r = explainExpr('Game over', vars);
  assert.ok(!r.ok && !r.parsed, 'plain words are not a sum');
  assert.ok(!explainExpr('coins + 1', vars).ok && (explainExpr('coins + 1', vars) as { parsed: boolean }).parsed);
});

test('unauthorised properties cannot be read, from variables or the object', () => {
  const v = Object.assign(Object.create({ secret: 1 }), { score: 1 });
  bad('secret', /no variable called "secret"/, v);          // inherited, not the project's own
  bad('constructor', /no variable/);
  bad('toString', /no variable/);
  bad('hasOwnProperty', /no variable/);
  bad('self.constructor', /cannot be read/, vars, self);
  bad('self.__proto__', /cannot be read/, vars, self);
  bad('self.prototype', /cannot be read/, vars, self);
  bad('self.toString', /not a number, text or true\/false/, vars, self);
  bad('self.scene', /no scene|not a number/, vars, { scene: {} });
  bad('valueOf', /not a number, text or true\/false/, { valueOf: () => 1 } as unknown as Record<string, unknown>);   // a function is never called
  bad('"x" + "y".length', /"\." is not expected|"\." cannot/);
  bad('this', /no variable called "this"/);
});

test('text built by a sum is limited', () => {
  const v = { t: 'x'.repeat(6000) };
  bad('t + t', /text is too long/, v);
});

test('cache: least recently used sums are forgotten first, and the limit holds', () => {
  for (let i = 0; i < 600; i++) evaluateExpr(`score + ${i}`, vars);
  assert.equal(cacheSize(), 500);
  // keep one sum in use while many new ones arrive: it must stay remembered (and still be right)
  for (let i = 0; i < 2000; i++) { evaluateExpr(`lives * ${i}`, vars); assert.equal(evaluateExpr('score * 1000', vars), 7000); }
  assert.equal(cacheSize(), 500);
});

test('fuzz: random token soup never throws, never runs code and never returns NaN or Infinity', () => {
  let seed = 11;
  const rnd = (n: number) => { seed = (seed * 16807) % 2147483647; return seed % n; };
  const bits = ['1', '0', '-', '+', '*', '/', '%', '(', ')', '?', ':', '!', '&&', '||', '==', '===', '!=', '!==', '<', '>=',
    'score', 'name', 'self.x', 'self.constructor', 'random(', 'sqrt(', 'max(', ',', '"a"', '1e308', '.5', 'true', 'nothere',
    'constructor', '__proto__', 'Math.', 'fetch(', '`', ';', '=', '[', ']', '{', '}', 'globalThis', '\\'];
  const g = globalThis as Record<string, unknown>;
  for (let i = 0; i < 20000; i++) {
    const text = Array.from({ length: 1 + rnd(12) }, () => bits[rnd(bits.length)]).join(rnd(2) ? ' ' : '');
    let out: unknown;
    assert.doesNotThrow(() => { out = evaluateExpr(text, vars, self); }, text);
    if (typeof out === 'number') assert.ok(Number.isFinite(out), `${text} gave ${out}`);
    else assert.ok(typeof out === 'string' || typeof out === 'boolean', `${text} gave ${typeof out}`);
  }
  assert.equal(vars.score, 7);
  assert.equal(g.fetchCalled, undefined);
});

test('property: sums of plain numbers match ordinary arithmetic', () => {
  let seed = 5;
  const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 3000; i++) {
    const a = Math.round((rnd() - 0.5) * 2000) / 10, b = Math.round((rnd() - 0.5) * 2000) / 10 || 1, c = Math.round(rnd() * 100);
    assert.equal(ok(`${a} + ${b} * ${c}`), a + b * c);
    assert.equal(ok(`(${a} - ${b}) / ${b}`), (a - b) / b);
    assert.equal(ok(`${a} < ${b} ? ${a} : ${b}`), Math.min(a, b));
    assert.equal(ok(`${a} >= ${b} && ${c} > 50`), a >= b && c > 50);
  }
});

test('events never put NaN or Infinity into an object, and say why once', () => {
  const logs: string[] = [];
  const hero = { x: 10, y: 20, vx: 0, vy: 0, rotation: 0, scale: 1, alpha: 1, visible: true, alive: true, behaviours: [] } as any;
  const tweens: number[] = [], spawns: number[][] = [];
  const host = {
    vars: { score: 1 } as Record<string, any>, find: () => [hero], goTo() {}, restart() {}, shake() {}, burst() {}, playSound() {},
    tween: (_t: unknown, _p: string, v: number) => tweens.push(v), spawn: (_o: string, x: number, y: number) => { spawns.push([x, y]); },
    log: (t: string) => logs.push(t), input: { isDown: () => false, wasPressed: () => false, pointer: { pressed: false } },
  } as any;
  const act = (actions: any[]) => new EventRunner([{ id: 'e', conditions: [{ type: 'start' }], actions }], host).run(1 / 60);
  act([{ type: 'set', target: 'Hero', prop: 'x', value: '1 / 0' }, { type: 'set', target: 'Hero', prop: 'x', value: '1 / 0' }]);
  act([{ type: 'add', target: 'Hero', prop: 'y', value: 'coins + 1' }]);
  act([{ type: 'set', target: 'Hero', prop: 'rotation', value: 'Infinity' }]);
  act([{ type: 'set', target: 'Hero', prop: 'alpha', value: 'hello' }]);
  act([{ type: 'addVar', name: 'score', value: 'sqrt(-4)' }]);
  act([{ type: 'tween', target: 'Hero', prop: 'x', value: 'nope', seconds: 1 }]);
  act([{ type: 'spawn', object: 'Hero', x: '1 / 0', y: 5 }]);
  assert.deepEqual([hero.x, hero.y, hero.rotation, hero.alpha, host.vars.score], [10, 20, 0, 1, 1]);
  assert.deepEqual(tweens, []);
  assert.deepEqual(spawns, []);
  assert.ok(logs.some((l) => /set x "1 \/ 0" was not used because it divides by zero\. Nothing was changed\./.test(l)), logs.join('\n'));
  assert.ok(logs.some((l) => /add to y "coins \+ 1" was not used because there is no variable called "coins"/.test(l)));
  assert.ok(logs.some((l) => /add to score "sqrt\(-4\)".*0 or more/.test(l)));
  assert.equal(logs.filter((l) => l.includes('set x "1 / 0"')).length, 1, 'said once, not every frame');
  // good values still work
  act([{ type: 'set', target: 'Hero', prop: 'x', value: 'self.x + 5' }, { type: 'addVar', name: 'score', value: 2 }, { type: 'spawn', object: 'Hero', x: 'score * 10', y: 4 }]);
  assert.equal(hero.x, 15);
  assert.equal(host.vars.score, 3);
  assert.deepEqual(spawns, [[30, 4]]);
});
