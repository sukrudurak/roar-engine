/**
 * The first project people see: a tiny platformer that shows objects, behaviours, physics-free
 * solids and Roar.js scripts working together.
 */
import { PROJECT_FORMAT, PROJECT_VERSION, type RoarProject } from 'roar-engine';

const COIN_SCRIPT = `// Roar.js script — like a C# script on a Unity object.
// You can use: self, scene, input, game, find(name), findAll(tag), goTo(sceneName)

function update(dt) {
  self.scale = 1 + Math.sin(game.time * 5) * 0.12;   // gentle pulse
  const player = find('Player');
  if (player && self.overlaps(player)) {
    scene.burst(self.x, self.y, '#ffc428');
    self.destroy();
    const left = findAll('coin').length;
    find('Score').set(left ? left + ' coins left' : 'All coins! 🦁');
  }
}`;

const PLAYER_SCRIPT = `// Fall off the world? Back to the start.
let startX, startY;

function create() {
  startX = self.x;
  startY = self.y;
}

function update(dt) {
  if (self.y > 900) {
    self.x = startX;
    self.y = startY;
    scene.shake(8);
  }
}`;

export function starterProject(): RoarProject {
  const coins = [380, 460, 540, 700, 780].map((x, i) => ({
    id: `coin-${i + 1}`,
    name: `Coin ${i + 1}`,
    kind: 'circle' as const,
    x,
    y: i < 3 ? 300 : 210,
    radius: 14,
    color: '#ffc428',
    tags: ['coin'],
    script: COIN_SCRIPT,
  }));
  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    name: 'My first Roar game',
    game: { width: 960, height: 540, background: '#8ec5ff', gravity: 980 },
    assets: [],
    startScene: 'scene-main',
    scenes: [
      {
        id: 'scene-main',
        name: 'Main',
        camera: {},
        objects: [
          { id: 'ground', name: 'Ground', kind: 'rect', x: 480, y: 500, width: 960, height: 80, color: '#3a7d44', tags: ['solid'] },
          { id: 'step-1', name: 'Platform', kind: 'rect', x: 460, y: 370, width: 220, height: 24, color: '#9a6b3e', cornerRadius: 6, tags: ['solid'] },
          { id: 'step-2', name: 'Platform 2', kind: 'rect', x: 740, y: 280, width: 180, height: 24, color: '#9a6b3e', cornerRadius: 6, tags: ['solid'] },
          ...coins,
          {
            id: 'player', name: 'Player', kind: 'rect', x: 120, y: 400, width: 36, height: 48, color: '#f65602', cornerRadius: 10,
            tags: ['player'], behaviours: [{ name: 'platformer', options: { speed: 260, jump: 560, jumps: 2 } }], script: PLAYER_SCRIPT,
          },
          { id: 'score', name: 'Score', kind: 'text', x: 480, y: 40, text: 'Collect the coins!', fontSize: 30, color: '#14141f', fixed: true },
        ],
      },
    ],
  };
}
