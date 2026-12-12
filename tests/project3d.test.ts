// The project file: 2D files stay version 1, 3D files are version 2 and must say so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkProject, newProject, PROJECT_VERSION } from '../src/projectfile';

const project3d = () => ({
  format: 'roar-project', version: 2, name: 'Test 3D',
  game: { width: 960, height: 540, background: '#8ec5ff', mode: '3d', gravity: 9.81 },
  assets: [], startScene: 's1',
  scenes: [{ id: 's1', name: 'Main', sky: { time: 'golden' }, camera3d: { x: 4, y: 4, z: 8, look: { x: 0, y: 1, z: 0 } },
    objects: [{ id: 'b', name: 'Box', kind: 'box', x: 0, y: 0.5, z: 0, width: 1, height: 1, depth: 1, body: { type: 'dynamic' } }] }],
});

test('new 2D projects are still file version 1, so older engines can open them', () => {
  const p = newProject();
  assert.equal(p.version, 1);
  assert.equal(p.game.mode, undefined);
  assert.deepEqual(checkProject(p), []);
  assert.equal(PROJECT_VERSION, 2);
});

test('a 3D project passes the check', () => {
  assert.deepEqual(checkProject(project3d()), []);
});

test('a 3D project saved as version 1 is explained, and newer files are refused', () => {
  assert.match(checkProject({ ...project3d(), version: 1 }).join(' '), /3D project needs file version 2/);
  assert.match(checkProject({ ...project3d(), version: 3 }).join(' '), /newer Roar Engine/);
});
