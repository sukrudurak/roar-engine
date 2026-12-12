/**
 * Automatic checks for event sheets.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventRunner, evaluate, fillText, type GameEvent } from '../src/events';

function actor(name: string, x: number, y: number, tags: string[] = [], w = 20) {
  return {
    name, x, y, vx: 0, vy: 0, rotation: 0, scale: 1, alpha: 1, visible: true, flipX: false, onGround: false,
    width: w, height: w, alive: true, tags: new Set(tags), behaviours: [] as any[], data: { objectName: name },
    text: '',
    set(v: string) { this.text = v; },
    destroy() { this.alive = false; },
    overlaps(o: any) { return this.alive && o.alive && Math.abs(this.x - o.x) * 2 < this.width + o.width && Math.abs(this.y - o.y) * 2 < this.height + o.height; },
  };
}

function world(extra: any[] = []) {
  const all = [actor('Player', 100, 100), actor('Coin', 105, 100, ['coin']), actor('Coin', 300, 100, ['coin']), actor('Score', 0, 0), ...extra];
  const pressed = new Set<string>();
  const log: string[] = [];
  const spawned: any[] = [];
  const host: any = {
    find: (t: string) => all.filter((a) => a.alive && (t.startsWith('#') ? a.tags.has(t.slice(1)) : a.name === t)),
    vars: { score: 0 } as Record<string, any>,
    input: { isDown: (k: string) => pressed.has(k), wasPressed: (k: string) => pressed.has(k), pointer: { x: 0, y: 0, pressed: false } },
    pointer: () => ({ x: 0, y: 0, pressed: false }),
    screen: { width: 800, height: 600, toScreen: (x: number, y: number) => ({ x, y }) },
    spawn: async (name: string, x: number, y: number) => { const a = actor(name, x, y); all.push(a); spawned.push(a); return a; },
    goTo: (s: string) => log.push('goTo ' + s), restart: () => log.push('restart'),
    shake: () => log.push('shake'), burst: () => log.push('burst'), playSound: (n: string) => log.push('sound ' + n),
    tween: () => log.push('tween'), log: (t: string) => log.push(t),
  };
  return { all, host, pressed, log, spawned };
}

test('values: numbers, sums with variables, random and text', () => {
  assert.equal(evaluate('3', {}), 3);
  assert.equal(evaluate('score + 1', { score: 4 }), 5);
  const r = evaluate('random(1, 6)', {}) as number;
  assert.ok(r >= 1 && r <= 6);
  assert.equal(evaluate('hello there', {}), 'hello there');
  assert.equal(fillText('Score: {score} / {score * 2}', { score: 3 }), 'Score: 3 / 6');
});

test('overlap picks only the touched coin; actions change only that one', () => {
  const w = world();
  const ev: GameEvent[] = [{
    id: 'e1',
    conditions: [{ type: 'overlaps', target: 'Player', other: '#coin' }],
    actions: [{ type: 'destroy', target: '#coin' }, { type: 'addVar', name: 'score', value: 1 }, { type: 'setText', target: 'Score', text: 'Score: {score}' }],
  }];
  new EventRunner(ev, w.host).run(1 / 60);
  const coins = w.all.filter((a) => a.name === 'Coin');
  assert.equal(coins[0].alive, false);
  assert.equal(coins[1].alive, true);
  assert.equal(w.host.vars.score, 1);
  assert.equal(w.all[3].text, 'Score: 1');
});

test('start runs once; every N seconds repeats; keys need pressing', () => {
  const w = world();
  const ev: GameEvent[] = [
    { id: 's', conditions: [{ type: 'start' }], actions: [{ type: 'setVar', name: 'lives', value: 3 }] },
    { id: 't', conditions: [{ type: 'every', seconds: 0.5 }], actions: [{ type: 'addVar', name: 'ticks', value: 1 }] },
    { id: 'k', conditions: [{ type: 'keyPressed', key: 'jump' }], actions: [{ type: 'add', target: 'Player', prop: 'y', value: -10 }] },
  ];
  const r = new EventRunner(ev, w.host);
  for (let i = 0; i < 70; i++) r.run(1 / 60); // a little over 1 second
  assert.equal(w.host.vars.lives, 3);
  assert.equal(w.host.vars.ticks, 2);
  assert.equal(w.all[0].y, 100);
  w.host.vars.lives = 1;
  w.pressed.add('jump');
  r.run(1 / 60);
  assert.equal(w.all[0].y, 90);
  assert.equal(w.host.vars.lives, 1, 'start does not run again');
});

test('compare, variable, noneLeft, spawn at an object and go to scene', async () => {
  const w = world();
  const ev: GameEvent[] = [
    { id: 'c', conditions: [{ type: 'compare', target: '#coin', prop: 'x', op: '>', value: 200 }], actions: [{ type: 'set', target: '#coin', prop: 'alpha', value: 0.5 }] },
    { id: 'p', conditions: [{ type: 'variable', name: 'score', op: '>=', value: 0 }, { type: 'chance', percent: 100 }], actions: [{ type: 'spawn', object: 'Spark', at: 'Player', y: -20 }] },
    { id: 'n', conditions: [{ type: 'noneLeft', target: '#enemy' }], actions: [{ type: 'goTo', scene: 'Win' }] },
    { id: 'off', enabled: false, conditions: [], actions: [{ type: 'restart' }] },
  ];
  new EventRunner(ev, w.host).run(1 / 60);
  await Promise.resolve();
  const coins = w.all.filter((a) => a.name === 'Coin');
  assert.equal(coins[0].alpha, 1);
  assert.equal(coins[1].alpha, 0.5);
  assert.equal(w.spawned.length, 1);
  assert.deepEqual([w.spawned[0].x, w.spawned[0].y], [100, 80]);
  assert.ok(w.log.includes('goTo Win'));
  assert.ok(!w.log.includes('restart'), 'disabled events do not run');
});
