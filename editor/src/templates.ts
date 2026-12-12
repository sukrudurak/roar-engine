/**
 * Ready games to start from (Roar Engine → New). Each one is a normal project file, so anything in it can be
 * changed: objects, behaviours, scripts and events.
 */
import { newProject, PROJECT_FORMAT, PROJECT_VERSION, type ProjectObject, type RoarProject } from 'roar-engine';
import { starterProject } from './starter';

export interface Template {
  id: string;
  name: string;
  /** One line about the game. */
  about: string;
  /** What it teaches. */
  learn: string;
  colour: string;
  make: () => RoarProject;
}

const base = (name: string, background: string, scene: RoarProject['scenes'][0], variables: Record<string, number> = {}): RoarProject => ({
  format: PROJECT_FORMAT,
  version: PROJECT_VERSION,
  name,
  game: { width: 960, height: 540, background, gravity: 980 },
  assets: [],
  variables,
  startScene: scene.id,
  scenes: [scene],
});

const text = (id: string, name: string, x: number, y: number, t: string, size = 28, color = '#ffffff'): ProjectObject =>
  ({ id, name, kind: 'text', x, y, text: t, fontSize: size, color, fixed: true });

function catcher(): RoarProject {
  return base('Fruit Catcher', '#bfe6ff', {
    id: 'scene-main', name: 'Main', camera: {},
    objects: [
      { id: 'grass', name: 'Grass', kind: 'rect', x: 480, y: 520, width: 960, height: 40, color: '#5cae4f' },
      {
        id: 'basket', name: 'Basket', kind: 'rect', x: 480, y: 470, width: 120, height: 34, color: '#9a6b3e', cornerRadius: 10, tags: ['player'],
        script: `// Move with the arrow keys or A / D, and stay on the screen.
function update(dt) {
  self.x += input.axisX() * 520 * dt;
  self.x = Math.max(60, Math.min(900, self.x));
}`,
      },
      // The ones to copy: they start above the screen and fall (bullet behaviour pointing down).
      { id: 'apple', name: 'Apple', kind: 'circle', x: 480, y: -80, radius: 18, color: '#e8392f', tags: ['fruit'], behaviours: [{ name: 'bullet', options: { speed: 230, angle: 90 } }] },
      { id: 'rock', name: 'Rock', kind: 'circle', x: 300, y: -80, radius: 20, color: '#5b5f66', tags: ['rock'], behaviours: [{ name: 'bullet', options: { speed: 300, angle: 90 } }] },
      text('score', 'Score', 480, 34, 'Catch the apples! Lives: 3', 28, '#14141f'),
    ],
    events: [
      { id: 'ev-start', conditions: [{ type: 'start' }], actions: [{ type: 'setVar', name: 'score', value: 0 }, { type: 'setVar', name: 'lives', value: 3 }] },
      { id: 'ev-apple', comment: 'A new apple every 0.8 seconds', conditions: [{ type: 'every', seconds: 0.8 }, { type: 'variable', name: 'lives', op: '>', value: 0 }], actions: [{ type: 'spawn', object: 'Apple', x: 'random(40, 920)', y: -30 }] },
      { id: 'ev-rock', comment: 'Rocks sometimes', conditions: [{ type: 'every', seconds: 2 }, { type: 'variable', name: 'lives', op: '>', value: 0 }], actions: [{ type: 'spawn', object: 'Rock', x: 'random(40, 920)', y: -30 }] },
      { id: 'ev-catch', comment: 'Catch an apple', conditions: [{ type: 'overlaps', target: 'Basket', other: '#fruit' }], actions: [{ type: 'burst', target: '#fruit', color: '#ffc428' }, { type: 'destroy', target: '#fruit' }, { type: 'addVar', name: 'score', value: 1 }, { type: 'setText', target: 'Score', text: 'Score: {score}   Lives: {lives}' }] },
      { id: 'ev-hit', comment: 'Caught a rock', conditions: [{ type: 'overlaps', target: 'Basket', other: '#rock' }], actions: [{ type: 'destroy', target: '#rock' }, { type: 'shake', power: 10 }, { type: 'addVar', name: 'lives', value: -1 }, { type: 'setText', target: 'Score', text: 'Score: {score}   Lives: {lives}' }] },
      { id: 'ev-over', comment: 'No lives left', conditions: [{ type: 'variable', name: 'lives', op: '<=', value: 0 }], actions: [{ type: 'setText', target: 'Score', text: 'Game over! Score: {score}. Press R to play again' }] },
      { id: 'ev-restart', conditions: [{ type: 'keyPressed', key: 'KeyR' }], actions: [{ type: 'restart' }] },
    ],
  }, { score: 0, lives: 3 });
}

function gemHunt(): RoarProject {
  const walls: ProjectObject[] = [
    [480, 10, 960, 20], [480, 530, 960, 20], [10, 270, 20, 540], [950, 270, 20, 540],
    [250, 160, 300, 24], [700, 160, 24, 220], [320, 380, 24, 220], [640, 400, 300, 24], [820, 300, 200, 24],
  ].map(([x, y, w, h], i) => ({ id: `wall-${i}`, name: i ? `Wall ${i}` : 'Wall', kind: 'rect', x, y, width: w, height: h, color: '#3b3f5c', tags: ['solid'] }));
  const gems: ProjectObject[] = [[120, 90], [420, 90], [860, 90], [160, 460], [500, 300], [860, 460], [560, 470], [760, 230]]
    .map(([x, y], i) => ({ id: `gem-${i}`, name: `Gem ${i + 1}`, kind: 'circle', x, y, radius: 12, color: '#3ee6b0', tags: ['gem'] }));
  return base('Gem Hunt', '#1d2033', {
    id: 'scene-main', name: 'Main', camera: {},
    objects: [
      ...walls,
      ...gems,
      { id: 'hero', name: 'Hero', kind: 'rect', x: 80, y: 270, width: 30, height: 30, color: '#f65602', cornerRadius: 8, tags: ['player'], behaviours: [{ name: 'eightDirection', options: { speed: 240 } }] },
      text('hud', 'Info', 480, 34, 'Find all 8 gems! Time: 30'),
    ],
    events: [
      { id: 'ev-start', conditions: [{ type: 'start' }], actions: [{ type: 'setVar', name: 'time', value: 30 }, { type: 'setVar', name: 'gems', value: 0 }] },
      { id: 'ev-gem', comment: 'Pick up a gem', conditions: [{ type: 'overlaps', target: 'Hero', other: '#gem' }], actions: [{ type: 'burst', target: '#gem', color: '#3ee6b0' }, { type: 'destroy', target: '#gem' }, { type: 'addVar', name: 'gems', value: 1 }] },
      { id: 'ev-clock', comment: 'The clock ticks', conditions: [{ type: 'every', seconds: 1 }, { type: 'variable', name: 'time', op: '>', value: 0 }, { type: 'variable', name: 'gems', op: '<', value: 8 }], actions: [{ type: 'addVar', name: 'time', value: -1 }, { type: 'setText', target: 'Info', text: 'Gems: {gems} / 8   Time: {time}' }] },
      { id: 'ev-win', conditions: [{ type: 'noneLeft', target: '#gem' }], actions: [{ type: 'setText', target: 'Info', text: 'You found them all with {time} seconds left! Press R' }] },
      { id: 'ev-lose', conditions: [{ type: 'variable', name: 'time', op: '<=', value: 0 }], actions: [{ type: 'setText', target: 'Info', text: 'Out of time! Press R to try again' }, { type: 'set', target: 'Hero', prop: 'alpha', value: 0.4 }] },
      { id: 'ev-restart', conditions: [{ type: 'keyPressed', key: 'KeyR' }], actions: [{ type: 'restart' }] },
    ],
  }, { time: 30, gems: 0 });
}

function shooter(): RoarProject {
  return base('Star Shooter', '#0b0f24', {
    id: 'scene-main', name: 'Main', camera: {},
    objects: [
      {
        id: 'ship', name: 'Ship', kind: 'rect', x: 480, y: 480, width: 44, height: 30, color: '#4d8bff', cornerRadius: 8, tags: ['player'],
        script: `// Left and right to fly, and wrap round the edges.
function update(dt) {
  self.x += input.axisX() * 460 * dt;
  if (self.x < -20) self.x = 980;
  if (self.x > 980) self.x = -20;
}`,
      },
      { id: 'laser', name: 'Laser', kind: 'rect', x: 480, y: -200, width: 6, height: 22, color: '#ffe066', tags: ['laser'], behaviours: [{ name: 'bullet', options: { speed: 720, angle: -90 } }] },
      { id: 'enemy', name: 'Enemy', kind: 'circle', x: 300, y: -200, radius: 18, color: '#ff4d6d', tags: ['enemy'], behaviours: [{ name: 'bullet', options: { speed: 140, angle: 90 } }] },
      text('hud', 'Score', 480, 30, 'Space to shoot!'),
    ],
    events: [
      { id: 'ev-start', conditions: [{ type: 'start' }], actions: [{ type: 'setVar', name: 'score', value: 0 }] },
      { id: 'ev-fire', comment: 'Shoot', conditions: [{ type: 'keyPressed', key: 'Space' }], actions: [{ type: 'spawn', object: 'Laser', at: 'Ship', x: 0, y: -26 }] },
      { id: 'ev-enemy', comment: 'Enemies arrive faster as the score grows', conditions: [{ type: 'every', seconds: 0.9 }], actions: [{ type: 'spawn', object: 'Enemy', x: 'random(40, 920)', y: -30 }] },
      { id: 'ev-boom', comment: 'A laser hits an enemy', conditions: [{ type: 'overlaps', target: '#laser', other: '#enemy' }], actions: [{ type: 'burst', target: '#enemy', color: '#ff4d6d' }, { type: 'destroy', target: '#enemy' }, { type: 'destroy', target: '#laser' }, { type: 'addVar', name: 'score', value: 10 }, { type: 'setText', target: 'Score', text: 'Score: {score}' }] },
      { id: 'ev-crash', comment: 'An enemy reaches the ship', conditions: [{ type: 'overlaps', target: 'Ship', other: '#enemy' }], actions: [{ type: 'shake', power: 14 }, { type: 'restart' }] },
    ],
  }, { score: 0 });
}

export const TEMPLATES: Template[] = [
  { id: 'empty', name: 'Empty', about: 'A blank scene.', learn: 'Start from nothing', colour: '#5b5f66', make: () => newProject() },
  { id: 'platformer', name: 'Platformer', about: 'Run, double-jump and collect coins.', learn: 'Behaviours, solids, scripts', colour: '#f65602', make: starterProject },
  { id: 'catcher', name: 'Fruit Catcher', about: 'Catch apples, dodge rocks, keep your lives.', learn: 'Copies, timers, variables', colour: '#e8392f', make: catcher },
  { id: 'gems', name: 'Gem Hunt', about: 'Find every gem in the maze before time runs out.', learn: 'Top-down moving, walls, a clock', colour: '#3ee6b0', make: gemHunt },
  { id: 'shooter', name: 'Star Shooter', about: 'Shoot the enemies before they reach you.', learn: 'Bullets, spawning at an object', colour: '#4d8bff', make: shooter },
];
