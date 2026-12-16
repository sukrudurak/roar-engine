// The project check: every part of a file, with the right level (error, warning, missing) and a readable message.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateProject, checkProject, projectNotes, LIMITS, type Issue } from '../src/validate';

const p2 = (): any => ({
  format: 'roar-project', version: 1, name: 'T', game: { width: 800, height: 600, background: '#000000' }, startScene: 's',
  variables: { score: 0 }, assets: [{ id: 'img', name: 'hero.png', type: 'image', url: 'data:image/png;base64,AA', frameWidth: 32, frameHeight: 32, animations: { walk: '0-3' } }, { id: 'snd', name: 'ding', type: 'sound', url: 'data:audio/wav;base64,AA' }],
  scenes: [{ id: 's', name: 'Main', objects: [
    { id: 'a', name: 'Hero', kind: 'sprite', x: 10, y: 20, asset: 'img', animation: 'walk', tags: ['player'], behaviours: [{ name: 'platformer', options: { speed: 300 } }], physics: { type: 'dynamic', bounce: 0.2 } },
    { id: 'b', name: 'Coin', kind: 'circle', x: 50, y: 60, radius: 10, color: '#ffc428', tags: ['coin'] },
  ], events: [{ id: 'e', conditions: [{ type: 'overlaps', target: 'Hero', other: '#coin' }], actions: [{ type: 'addVar', name: 'score', value: 1 }, { type: 'playSound', sound: 'ding' }] }] }],
});
const p3 = (): any => ({
  format: 'roar-project', version: 2, name: 'T3', game: { width: 800, height: 600, background: '#000000', mode: '3d' }, startScene: 's', variables: {}, assets: [],
  scenes: [{ id: 's', name: 'Main', camera3d: { x: 6, y: 5, z: 9, look: { x: 0, y: 0, z: 0 }, mode: 'fixed' }, sky: { time: 'midday', clouds: 0.4 },
    objects: [{ id: 'g', name: 'Ground', kind: 'ground', x: 0, y: 0, z: 0, width: 40, body: { type: 'static' } }, { id: 'l', name: 'Lamp', kind: 'light', x: 0, y: 3, z: 0, light: { type: 'spot', angle: 30 } }, { id: 'p', name: 'Snow', kind: 'particles', x: 0, y: 3, z: 0, particles: { effect: 'snow', count: 1000 } }] }],
});
const has = (issues: Issue[], level: Issue['level'], re: RegExp) => issues.some((i) => i.level === level && re.test(`${i.where}: ${i.message}`));
const expectIssue = (mutate: (p: any) => void, level: Issue['level'], re: RegExp, base = p2) => {
  const p = base(); mutate(p);
  const issues = validateProject(p);
  assert.ok(has(issues, level, re), `expected ${level} ${re} in ${JSON.stringify(issues.map((i) => `${i.level}: ${i.message}`))}`);
};

test('good 2D and 3D projects have no findings at all', () => {
  assert.deepEqual(validateProject(p2()), []);
  assert.deepEqual(validateProject(p3()), []);
});

test('objects: missing, empty, not-a-number and out-of-range numbers are errors', () => {
  expectIssue((p) => { delete p.scenes[0].objects[0].x; }, 'error', /x is missing/);
  expectIssue((p) => { p.scenes[0].objects[0].y = null; }, 'error', /y is missing/);
  expectIssue((p) => { p.scenes[0].objects[0].x = NaN; }, 'error', /x must be a number \(not NaN\)/);
  expectIssue((p) => { p.scenes[0].objects[0].x = Infinity; }, 'error', /x must be a number \(not Infinity\)/);
  expectIssue((p) => { p.scenes[0].objects[1].radius = -5; }, 'error', /radius must be between 0/);
  expectIssue((p) => { p.scenes[0].objects[1].width = '10'; }, 'error', /width must be a number \(not string\)/);
  expectIssue((p) => { p.scenes[0].objects[1].fontSize = 0; }, 'error', /fontSize must be between 1/);
  expectIssue((p) => { p.scenes[0].objects[1].visible = 'yes'; }, 'error', /visible must be true or false/);
  expectIssue((p) => { p.scenes[0].objects[1].alpha = 2; }, 'warning', /alpha should be between 0 and 1/);
  expectIssue((p) => { p.scenes[0].objects[1].color = 'not a colour!'; }, 'warning', /not a colour/);
  expectIssue((p) => { p.scenes[0].objects[1].tags = ['ok', 5]; }, 'error', /Tags must be a list/);
  expectIssue((p) => { delete p.scenes[0].objects[0].z; }, 'warning', /z is missing, so 0 is used/, p3);
});

test('pictures and animations: missing is "missing", the wrong kind and unknown animations are warnings', () => {
  expectIssue((p) => { p.scenes[0].objects[0].asset = 'gone'; }, 'missing', /picture or model is missing/);
  expectIssue((p) => { p.scenes[0].objects[0].asset = 'snd'; }, 'warning', /not a picture/);
  expectIssue((p) => { p.scenes[0].objects[0].animation = 'fly'; }, 'warning', /no animation called "fly"/);
  expectIssue((p) => { p.assets[0].animations = { walk: 'all of them' }; }, 'error', /needs frames such as/);
  expectIssue((p) => { p.assets[0].frameWidth = 0; }, 'error', /frameWidth must be a whole number/);
  expectIssue((p) => { p.assets[0].fps = -1; }, 'error', /fps must be/);
  expectIssue((p) => { p.assets[0].url = 'javascript:alert(1)'; }, 'error', /not allowed/);
  expectIssue((p) => { p.assets.push({ ...p.assets[0] }); }, 'error', /used twice/);
});

test('behaviours, 2D physics and 3D bodies: every setting is checked', () => {
  expectIssue((p) => { p.scenes[0].objects[0].behaviours = [{ name: 'fly' }]; }, 'error', /"fly" is not a behaviour/);
  expectIssue((p) => { p.scenes[0].objects[0].behaviours[0].options.speed = 'fast'; }, 'error', /platformer setting speed must be a number/);
  expectIssue((p) => { p.scenes[0].objects[0].behaviours[0].options.controls = 1; }, 'error', /controls must be true or false/);
  expectIssue((p) => { p.scenes[0].objects[0].behaviours[0].options.wings = 2; }, 'warning', /"wings" is not a platformer setting/);
  expectIssue((p) => { p.scenes[0].objects[0].physics.type = 'floaty'; }, 'error', /physics setting type must be one of dynamic, static, kinematic/);
  expectIssue((p) => { p.scenes[0].objects[0].physics.density = 0; }, 'error', /density must be a number between/);
  expectIssue((p) => { p.scenes[0].objects[0].physics.friction = -1; }, 'error', /friction must be a number between 0/);
  expectIssue((p) => { p.scenes[0].objects[0].physics.gravityScale = 1e6; }, 'error', /gravityScale must be/);
  expectIssue((p) => { p.scenes[0].objects[0].physics.shape = 'star'; }, 'error', /shape must be one of box, circle/);
  expectIssue((p) => { p.scenes[0].objects[0].body.bounce = 'high'; }, 'error', /body setting bounce must be a number/, p3);
  expectIssue((p) => { p.scenes[0].objects[1].body = { type: 'dynamic' }; }, 'warning', /cannot have a physics body/, p3);
});

test('lights, particles, cameras, sky and tile maps', () => {
  expectIssue((p) => { p.scenes[0].objects[1].light.angle = 120; }, 'error', /light setting angle must be a number between 1 and 89/, p3);
  expectIssue((p) => { p.scenes[0].objects[1].light.type = 'laser'; }, 'error', /type must be one of bulb, spot/, p3);
  expectIssue((p) => { p.scenes[0].objects[2].particles.count = 50000; }, 'error', /from 1 to 20,000/, p3);
  expectIssue((p) => { p.scenes[0].objects[2].particles.effect = 'lava'; }, 'error', /particle effect must be one of/, p3);
  expectIssue((p) => { p.scenes[0].camera3d.look = null; }, 'error', /3D camera needs x, y, z and a point to look at/, p3);
  expectIssue((p) => { p.scenes[0].camera3d.mode = 'spin'; }, 'error', /mode must be fixed, follow or orbit/, p3);
  expectIssue((p) => { p.scenes[0].camera3d.follow = 'ghost'; }, 'missing', /follows an object that is not there/, p3);
  expectIssue((p) => { p.scenes[0].sky.time = 'teatime'; }, 'error', /sky time must be one of/, p3);
  expectIssue((p) => { p.scenes[0].sky.clouds = 3; }, 'error', /Clouds must be between 0 and 1/, p3);
  expectIssue((p) => { p.scenes[0].camera = { zoom: 0 }; }, 'error', /zoom must be between 0.05 and 20/);
  expectIssue((p) => { p.scenes[0].camera = { bounds: { x: 0, y: 0, width: -5, height: 10 } }; }, 'error', /bounds need/);
  expectIssue((p) => { p.scenes[0].tiles = { rows: ['##'], colors: { '##': '#fff' } }; }, 'error', /needs one character and a colour/);
  expectIssue((p) => { p.scenes[0].tiles = { rows: ['#'], size: 2 }; }, 'error', /tile size must be 4 to 512/);
  expectIssue((p) => { p.scenes[0].tiles = { rows: ['#'], tileset: 'gone' }; }, 'missing', /tile picture is missing/);
});

test('event sheets are checked against the shared schema', () => {
  const ev = (p: any) => p.scenes[0].events[0];
  expectIssue((p) => { ev(p).actions[0] = { type: 'inventedAction' }; }, 'error', /"inventedAction" is not an action/);
  expectIssue((p) => { ev(p).conditions[0] = { type: 'teleport' }; }, 'error', /"teleport" is not a condition/);
  expectIssue((p) => { delete ev(p).conditions[0].other; }, 'error', /"overlaps" needs other/);
  expectIssue((p) => { ev(p).conditions[0] = { type: 'every', seconds: 0 }; }, 'error', /seconds must be between 0.01 and 3600/);
  expectIssue((p) => { ev(p).conditions[0] = { type: 'chance', percent: 150 }; }, 'error', /percent must be between 0 and 100/);
  expectIssue((p) => { ev(p).conditions[0] = { type: 'compare', target: 'Hero', prop: 'colour', op: '>', value: 1 }; }, 'error', /"colour" is not a property/);
  expectIssue((p) => { ev(p).conditions[0] = { type: 'compare', target: 'Hero', prop: 'x', op: '=>', value: 1 }; }, 'error', /is not a comparison/);
  expectIssue((p) => { ev(p).conditions[0] = { type: 'keyPressed', key: 'press any key' }; }, 'error', /is not a key name/);
  expectIssue((p) => { ev(p).actions[0] = { type: 'setVar', name: '2fast', value: 1 }; }, 'error', /"2fast" is not a variable name/);
  expectIssue((p) => { ev(p).actions[0] = { type: 'setVar', name: 'lives', value: 3 }; }, 'warning', /variable "lives" is not in the project's variables/);
  expectIssue((p) => { ev(p).conditions[0].target = 'Ghost'; }, 'warning', /no object called "Ghost"/);
  expectIssue((p) => { ev(p).conditions[0].other = '#gem'; }, 'warning', /no object with the tag "gem"/);
  expectIssue((p) => { ev(p).actions[1].sound = 'boom'; }, 'missing', /no sound called "boom"/);
  expectIssue((p) => { ev(p).actions[0] = { type: 'goTo', scene: 'Level 9' }; }, 'missing', /no scene called "Level 9"/);
  expectIssue((p) => { ev(p).actions[0] = { type: 'showText', text: 'hi' }; }, 'warning', /only works in 3D games/);
  expectIssue((p) => { ev(p).actions[0] = { type: 'set', target: 'Hero', prop: 'x', value: 'x' + ' + 1'.repeat(200) }; }, 'error', /too long/);
  expectIssue((p) => { ev(p).actions[0] = { type: 'set', target: 'Hero', prop: 'x', value: 'move it left' }; }, 'warning', /not a number or a sum/);
  expectIssue((p) => { ev(p).actions[0] = { type: 'set', target: 'Hero', prop: 'x', value: { evil: 1 } }; }, 'error', /must be a number, text or true\/false/);
  expectIssue((p) => { ev(p).actions[0] = { type: 'addVar', name: 'score', value: 1, extra: 2 }; }, 'warning', /"extra" is not part of "addVar"/);
  expectIssue((p) => { ev(p).conditions = 'x'; }, 'error', /needs a list of conditions and a list of actions/);
  expectIssue((p) => { ev(p).conditions = Array.from({ length: 60 }, () => ({ type: 'start' })); }, 'error', /at most 50 conditions/);
  expectIssue((p) => { ev(p).conditions[0] = { type: 'constructor' }; }, 'error', /"constructor" is not a condition/);
});

test('variables, scenes, totals and limits', () => {
  expectIssue((p) => { p.variables = { 'my score': 1 }; }, 'error', /"my score" is not a variable name/);
  expectIssue((p) => { p.variables = { score: Infinity }; }, 'error', /must be a number, text or true\/false/);
  expectIssue((p) => { p.scenes.push({ ...p.scenes[0] }); }, 'error', /The id "s" is used twice/);
  expectIssue((p) => { p.version = 99; }, 'error', /newer Roar Engine/);
  expectIssue((p) => { p.game.mode = '4d'; }, 'error', /game mode must be 2d or 3d/);
  expectIssue((p) => { p.game.mode = '3d'; }, 'error', /3D project needs file version 2/);
  expectIssue((p) => { p.game.gravity = 'down'; }, 'error', /Gravity must be a number/);
  expectIssue((p) => { p.scenes[0].script = 'x'.repeat(LIMITS.script + 1); }, 'error', /script must be text of at most/);
  expectIssue((p) => {
    const objs = Array.from({ length: 4000 }, (_, i) => ({ id: `o${i}`, name: 'B', kind: 'rect', x: 0, y: 0 }));
    p.scenes = Array.from({ length: 13 }, (_, i) => ({ id: `s${i}`, name: `S${i}`, objects: objs }));
    p.startScene = 's0';
  }, 'error', /Too many objects in all scenes together/);
  expectIssue((p) => { p.scenes = Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, name: `S${i}`, objects: [], script: 'x'.repeat(190_000) })); p.startScene = 's0'; }, 'error', /scripts are too long in total/);
});

test('checkProject lists only errors; projectNotes lists the rest', () => {
  const p = p2();
  p.scenes[0].objects[0].asset = 'gone';
  p.scenes[0].objects[1].x = 'left';
  assert.equal(checkProject(p).length, 1);
  assert.match(checkProject(p)[0], /x must be a number/);
  assert.equal(projectNotes(p).length, 1);
  assert.match(projectNotes(p)[0], /picture or model is missing/);
});

test('random damage to a good file never crashes the check (fuzz)', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const junk = [null, undefined, NaN, Infinity, -1, 0, 1e12, '', 'x', [], {}, true, '__proto__', { constructor: 1 }];
  const paths = (o: any, pre: string[] = []): string[][] => (o && typeof o === 'object' ? Object.keys(o).flatMap((k) => [[...pre, k], ...paths(o[k], [...pre, k])]) : []);
  for (const base of [p2, p3]) {
    const all = paths(base());
    for (let i = 0; i < 1500; i++) {
      const p = base();
      for (let n = 0; n < 3; n++) {
        const path = all[Math.floor(rnd() * all.length)];
        let o = p;
        for (const k of path.slice(0, -1)) o = o?.[k];
        if (o && typeof o === 'object') o[path[path.length - 1]] = junk[Math.floor(rnd() * junk.length)];
      }
      assert.doesNotThrow(() => validateProject(p));
      for (const issue of validateProject(p)) assert.ok(issue.message.length > 5 && ['error', 'warning', 'missing', 'deprecated'].includes(issue.level));
    }
  }
});

test('3D material asset IDs and graph data are checked before opening a project', () => {
  const p = p3(), obj = p.scenes[0].objects[0];
  p.assets = p2().assets;
  obj.ormAsset = 'img';
  obj.shaderGraph = { output: 'result', nodes: [
    { id: 'paint', kind: 'colour', inputs: [], value: [0.2, 0.4, 0.8] },
    { id: 'result', kind: 'invert', inputs: ['paint'] },
  ] };
  assert.deepEqual(validateProject(p), []);
  obj.ormAsset = 'snd';
  assert.ok(has(validateProject(p), 'missing', /ORM image/));
  obj.ormAsset = 4;
  assert.ok(has(validateProject(p), 'error', /ORM asset/));
  for (const bad of [null, {}, { output: 'missing', nodes: obj.shaderGraph.nodes },
    { output: 'x', nodes: [null] }, { output: 'x', nodes: [{ id: 'x', kind: 'colour', inputs: [], value: [0, NaN, 1] }] }]) {
    obj.shaderGraph = bad;
    assert.ok(has(validateProject(p), 'error', /shader graph/));
  }
});
