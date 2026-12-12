// The AI helper keeps only events the sheet understands, for objects that exist, and reads replies with or without fences.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanEvents, parseReply, systemPrompt, schemaFor } from '../editor/src/ai';

const project: any = {
  format: 'roar-project', version: 1, name: 'T', game: { width: 960, height: 540 }, assets: [{ id: 'a', name: 'ding', type: 'sound', url: '' }],
  variables: { score: 0 }, startScene: 's',
  scenes: [{ id: 's', name: 'Main', objects: [{ id: 'p', name: 'Player', kind: 'rect', x: 0, y: 0, tags: ['player'] }, { id: 'c', name: 'Coin', kind: 'circle', x: 0, y: 0, tags: ['coin'] }, { id: 't', name: 'Score', kind: 'text', x: 0, y: 0 }] }, { id: 'w', name: 'Win', objects: [] }],
};
const scene = project.scenes[0];

test('replies are read with or without a code fence', () => {
  assert.deepEqual(parseReply('```json\n{"events":[]}\n```'), { events: [] });
  assert.deepEqual(parseReply('Here you go: {"events":[], "note":"hi"} Enjoy!'), { events: [], note: 'hi' });
  assert.throws(() => parseReply('Sorry, I cannot.'));
});

test('good events are kept; unknown objects, kinds and fields are dropped with a reason', () => {
  const r = cleanEvents({
    events: [
      { comment: 'Collect', conditions: [{ type: 'overlaps', target: 'Player', other: '#coin' }], actions: [{ type: 'destroy', target: '#coin' }, { type: 'addVar', name: 'score', value: 1 }, { type: 'playSound', sound: 'ding' }, { type: 'setText', target: 'Score', text: 'Score: {score}' }, { type: 'explode', target: 'Player' }] },
      { comment: 'Win', conditions: [{ type: 'variable', name: 'score', op: '>=', value: 5 }], actions: [{ type: 'goTo', scene: 'Win' }] },
      { comment: 'Ghost', conditions: [{ type: 'overlaps', target: 'Ghost', other: 'Player' }], actions: [{ type: 'restart' }] },
      { comment: 'Lives', conditions: [{ type: 'start' }], actions: [{ type: 'setVar', name: 'lives', value: 3 }] },
      { comment: 'Bad op', conditions: [{ type: 'variable', name: 'score', op: '=>', value: 1 }], actions: [{ type: 'restart' }] },
    ],
    variables: { 'bad name': 1, level: 1 },
    note: 'Added coins.',
  }, project, scene);
  assert.equal(r.events.length, 3, 'Collect, Win and Lives are kept');
  assert.equal(r.events[0].actions.length, 4, 'the unknown action is left out of Collect');
  assert.ok(r.dropped.some((d) => d.includes('explode')));
  assert.ok(r.dropped.some((d) => d.includes('Ghost')));
  assert.ok(r.dropped.some((d) => d.includes('=>')));
  assert.deepEqual(r.variables, { level: 1, lives: 0 }, 'new variables are added; bad names are not');
  assert.ok(new Set(r.events.map((e) => e.id)).size === 3, 'every event has its own id');
});

test('the prompt lists every condition and action and the scene objects', () => {
  const p = systemPrompt(project, scene);
  const s2 = schemaFor(false);
  for (const k of [...Object.keys(s2.conditions), ...Object.keys(s2.actions)]) assert.ok(p.includes(`"${k}"`), k);
  assert.ok(!p.includes('"showText"'), '2D games have text objects instead');
  assert.ok(p.includes('"Player"') && p.includes('"coin"') && p.includes('"ding"') && p.includes('"Win"'));
});

test('3D games: the prompt explains metres and y up, offers showText not setText, and 3D properties pass', () => {
  const p3 = { ...project, version: 2, game: { ...project.game, mode: '3d' as const } };
  const prompt = systemPrompt(p3, scene);
  assert.ok(prompt.includes('"showText"') && !prompt.includes('"setText"') && /metres; y is up/.test(prompt));
  const r = cleanEvents({ events: [{ comment: 'spin', conditions: [{ type: 'everyFrame' }], actions: [
    { type: 'add', target: 'Player', prop: 'ry', value: 2 },
    { type: 'setText', target: 'Player', text: 'no' },
    { type: 'showText', text: 'Score: {score}', where: 'top' },
  ] }] }, p3, scene);
  assert.equal(r.events.length, 1);
  assert.deepEqual(r.events[0].actions.map((a) => a.type), ['add', 'showText']);
  assert.ok(r.dropped.some((d) => /setText/.test(d)));
});

test('anything that looks like an API key is hidden in messages', async () => {
  const { redactKeys } = await import('../editor/src/ai');
  assert.equal(redactKeys('bad key sk-ant-api03-AbC_123-xyz in request'), 'bad key sk-…(hidden) in request');
  assert.equal(redactKeys('no key here'), 'no key here');
});
