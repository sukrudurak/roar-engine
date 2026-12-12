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

test('a spot light points straight down until it is tilted and turned', async () => {
  const { spotTarget } = await import('../src/world3d/kinds3d');
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);
  const down = spotTarget({ x: 1, y: 5, z: 2 });
  near(down.x, 1); near(down.y, -5); near(down.z, 2);
  const tilted = spotTarget({ x: 0, y: 5, z: 0, rx: 90 });   // tilt 90°: points along -z
  near(tilted.y, 5); near(tilted.z, -10);
  const turned = spotTarget({ x: 0, y: 5, z: 0, rx: 90, ry: 90 });   // then turn 90°: along -x
  near(turned.x, -10); near(turned.z, 0);
});

test('every particle effect has its own settings and 3D lights, text and particles are valid objects', async () => {
  const { PARTICLES } = await import('../src/world3d/kinds3d');
  assert.deepEqual(Object.keys(PARTICLES).sort(), ['bubbles', 'dust', 'fire', 'rain', 'snow', 'sparks']);
  const p = project3d();
  p.scenes[0].objects.push(
    { id: 'l', name: 'Lamp', kind: 'light', x: 0, y: 3, z: 0, light: { type: 'spot', strength: 50 } } as any,
    { id: 't', name: 'Title', kind: 'text3d', x: 0, y: 0, z: 0, text: 'ROAR', height: 1, depth: 0.3 } as any,
    { id: 'p', name: 'Snow', kind: 'particles', x: 0, y: 3, z: 0, width: 10, height: 6, depth: 10, particles: { effect: 'snow' } } as any,
  );
  assert.deepEqual(checkProject(p), []);
});

test('a 2D scene can carry a painted tile map', () => {
  const p = newProject();
  p.scenes[0].tiles = { size: 32, rows: ['....', '.~~.', '####'], colors: { '#': '#5a8f4e', '~': '#3a8fd8' }, solid: '#' };
  assert.deepEqual(checkProject(p), []);
  assert.equal(p.version, 1);
});
