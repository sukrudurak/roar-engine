// One list of conditions and actions: the editor's sheet, the AI helper and the project check all agree with it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTION_SCHEMA, CONDITION_SCHEMA, schemaFor } from '../src/eventschema';
import { CONDITIONS, ACTIONS } from '../editor/src/EventSheet';
import { SCHEMA } from '../editor/src/ai';
import { validateProject } from '../src/validate';

test('the editor sheet offers exactly the schema\'s conditions and actions, with the same fields', () => {
  assert.deepEqual(Object.keys(CONDITIONS).sort(), Object.keys(CONDITION_SCHEMA).sort());
  assert.deepEqual(Object.keys(ACTIONS).sort(), Object.keys(ACTION_SCHEMA).sort());
  for (const [table, specs] of [[CONDITION_SCHEMA, CONDITIONS], [ACTION_SCHEMA, ACTIONS]] as const) {
    for (const [type, spec] of Object.entries(specs)) {
      const made = (spec as { make: () => Record<string, unknown> }).make();
      assert.equal(made.type, type);
      const fields = Object.keys(made).filter((k) => k !== 'type');
      for (const k of fields) assert.ok(k in (table as Record<string, { fields: object }>)[type].fields, `${type}.${k} is in the schema`);
      for (const [k, f] of Object.entries((table as Record<string, { fields: Record<string, { optional?: boolean }> }>)[type].fields)) if (!f.optional) assert.ok(k in made, `${type} makes ${k}`);
    }
  }
});

test('the AI helper is told exactly the schema', () => {
  assert.deepEqual(Object.keys(SCHEMA.conditions).sort(), Object.keys(CONDITION_SCHEMA).sort());
  assert.deepEqual(Object.keys(SCHEMA.actions).sort(), Object.keys(ACTION_SCHEMA).sort());
  assert.equal(SCHEMA.actions.spawn.at, 'target?');
});

test('2D and 3D games get the right conditions and actions', () => {
  assert.ok('setText' in schemaFor(false).actions && !('showText' in schemaFor(false).actions));
  assert.ok('showText' in schemaFor(true).actions && !('setText' in schemaFor(true).actions));
});

test('every new event made in the sheet is a valid event (after its fields are filled in)', () => {
  const objects = [{ id: 'a', name: 'Hero', kind: 'rect', x: 0, y: 0, tags: ['coin'] }];
  for (const [type, spec] of Object.entries({ ...CONDITIONS, ...ACTIONS })) {
    const part = (spec as { make: () => Record<string, unknown> }).make();
    for (const k of ['target', 'other', 'object', 'at']) if (part[k] === '') part[k] = 'Hero';
    if (part.sound === '') part.sound = 'ding';
    if (part.scene === '') part.scene = 'Main';
    const isCond = type in CONDITIONS;
    const ev = { id: 'e', conditions: isCond ? [part] : [{ type: 'start' }], actions: isCond ? [{ type: 'restart' }] : [part] };
    const p = { format: 'roar-project', version: 1, name: 'T', game: { width: 800, height: 600, background: '#000' }, startScene: 's',
      variables: { score: 0 }, assets: [{ id: 'd', name: 'ding', type: 'sound', url: 'data:,' }],
      scenes: [{ id: 's', name: 'Main', objects, events: [ev] }] };
    const errors = validateProject(p).filter((i) => i.level === 'error');
    assert.deepEqual(errors, [], type);
  }
});
