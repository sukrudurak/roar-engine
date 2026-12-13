// The script runner's helpers: games-website and SCORM helpers, safe hooks, reports and start errors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, safe, report, hex, gameVars, lmsHelper, portalHelper, prepareScripts, showStartError } from '../src/scripting';

const quiet = <T>(fn: () => T): T => {
  const err = console.error;
  console.error = () => undefined;
  try { return fn(); } finally { console.error = err; }
};

test('portal helper does nothing without a games website, and calls it when there is one', async () => {
  delete (globalThis as any).roarPortal;
  const p = portalHelper();
  assert.doesNotThrow(() => { p.gameplayStart(); p.gameplayStop(); p.happy(); });
  await p.adBreak();
  assert.equal(await p.rewarded(), false);

  const calls: string[] = [];
  (globalThis as any).roarPortal = {
    gameplayStart: () => calls.push('start'), gameplayStop: () => calls.push('stop'), happy: () => calls.push('happy'),
    adBreak: async () => { calls.push('ad'); }, rewarded: async () => true,
  };
  p.gameplayStart(); p.gameplayStop(); p.happy(); await p.adBreak();
  assert.equal(await p.rewarded(), true);
  assert.deepEqual(calls, ['start', 'stop', 'happy', 'ad']);

  // A website that offers only some calls: the missing ones do nothing.
  (globalThis as any).roarPortal = {};
  await p.adBreak();
  assert.equal(await p.rewarded(), false);
  delete (globalThis as any).roarPortal;
});

test('SCORM helper does nothing outside a learning platform, and reports inside one', () => {
  delete (globalThis as any).roarLMS;
  const lms = lmsHelper();
  assert.doesNotThrow(() => { lms.complete(); lms.score(5, 10); });
  const seen: unknown[] = [];
  (globalThis as any).roarLMS = { complete: () => seen.push('done'), score: (r: number, m?: number) => seen.push([r, m]) };
  lms.score(7, 10); lms.score(3); lms.complete();
  assert.deepEqual(seen, [[7, 10], [3, undefined], 'done']);
  delete (globalThis as any).roarLMS;
});

test('hex keeps a colour and falls back for empty ones', () => {
  assert.equal(hex('#ff0000', '#000'), '#ff0000');
  assert.equal(hex('  ', '#000'), '#000');
  assert.equal(hex(undefined, '#123456'), '#123456');
});

test('game variables are made once per game and copied from the project', () => {
  const game = {};
  const project = { variables: { score: 1 } };
  const v = gameVars(game, project);
  v.score = 5;
  assert.equal(gameVars(game, project).score, 5, 'the same object on the second call');
  assert.equal(project.variables.score, 1, 'the project is not changed');
  assert.deepEqual(gameVars({}, {}), {}, 'a project without variables');
});

test('reports are written once per place, whatever was thrown', () => {
  const told = new Set<string>();
  const lines: string[] = [];
  const err = console.error;
  console.error = (m: string) => lines.push(m);
  try {
    report('Player', new Error('boom'), told);
    report('Player', new Error('again'), told);
    report('Coin', 'plain text', told);
    report('Gem', undefined, told);
  } finally { console.error = err; }
  assert.equal(lines.length, 3);
  assert.match(lines[0], /"Player": boom/);
  assert.match(lines[1], /"Coin": plain text/);
  assert.match(lines[2], /"Gem": undefined/);
});

test('safe() reports errors and failed promises without throwing', async () => {
  const told = new Set<string>();
  quiet(() => safe('A', () => { throw new Error('x'); }, told));
  assert.ok(told.has('A'));
  await quiet(async () => { safe('B', () => Promise.reject(new Error('y')), told); await new Promise((r) => setTimeout(r, 5)); });
  assert.ok(told.has('B'));
  safe('C', () => 42, told);
  assert.ok(!told.has('C'));
});

test('compile: empty scripts, mistakes, and hooks that return promises', async () => {
  await prepareScripts();
  assert.deepEqual(compile('', 'E', {}), {});
  assert.deepEqual(compile('   ', 'E', {}), {});
  assert.deepEqual(quiet(() => compile('function update( {', 'Bad', {})), {});
  const h = compile('async function create() { vars.made = 1; } function onHit(o) { vars.hit = o; }', 'P', { vars: {} as any });
  assert.equal(typeof h.create, 'function');
  assert.equal(h.update, undefined);
  await h.create!();
  h.onHit!('wall');
  // A promise that rejects with an ordinary error keeps that error.
  const r = compile('async function create() { throw new Error("nope"); }', 'P', {});
  await assert.rejects(() => r.create!() as Promise<void>, /nope/);
});

test('showStartError does nothing without a page to show it on', () => {
  assert.doesNotThrow(() => showStartError(undefined, new Error('x')));
  assert.doesNotThrow(() => showStartError({ parentElement: null } as any, new Error('x')));
});
