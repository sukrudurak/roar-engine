/**
 * Lion Leap — a small platformer made with Roar.js.
 * Shows: tile maps, sprite-sheet animations, the platformer behaviour, the camera, sound and screen text.
 * All art and sounds were made for Roar.
 */
import { Game, Scene, type AnimatedActor, type Actor, type Sound, type TileMap, type Behaviour } from 'roar-engine';

const LEVEL = [
  '.........................................................................B',
  '.........................................................................B',
  '.........................................................................B',
  '.........................................................................B',
  '.........................................................................B',
  '.........................................................................B',
  '...............................................C.C.C.....................B',
  '.............................C.C..............BBBBBBB....................B',
  '.......................................................................F.B',
  '..................C.C.C..........BBB......................C.C........====B',
  '.................BBBBBBB........................x.......====....C...=####B',
  '.....C.C.................C.C.C...........C......x...................#####B',
  '..............................x.........===.....x....C.C.C...==..=#######B',
  '..P.........x......................x...=###...x.x...........=##..########B',
  '=======..=====^^^======..=====^^^=====####=========^^^^======###^^#######B',
  '#######..################################################################B',
  '#######..################################################################B',
];

const TILES = { '=': 0, '#': 1, 'B': 2, '^': 3, 'x': 4, 'F': 5 };

class Play extends Scene {
  hero!: AnimatedActor;
  move!: Behaviour;
  map!: TileMap;
  start = { x: 0, y: 0 };
  score = 0;
  coins = 0;
  won = false;
  sfx: Record<string, Sound> = {};
  scoreText!: Actor & { set(v: string | number): void };

  async create() {
    this.map = await this.tilemap({ tiles: './platformer/tiles.png', size: 32, map: LEVEL, key: TILES, solid: '=#Bx' });

    // Clouds drift behind everything.
    for (let i = 0; i < 12; i++) {
      const c = this.circle(i * 220 + 60, 60 + (i % 3) * 40, 26 + (i % 4) * 6, '#ffffff');
      c.alpha = 0.7;
      c.vx = 6 + (i % 3) * 3;
    }

    const p = this.map.find('P')[0];
    this.start = { x: p.x, y: p.y };
    this.hero = await this.spriteSheet(p.x, p.y, './platformer/hero.png', {
      frameWidth: 32, frameHeight: 32, fps: 12,
      animations: { idle: { frames: '0-1', fps: 3 }, run: '2-5', jump: [6], fall: [7] },
    });
    this.hero.hitbox(20, 26);
    this.move = await this.hero.behave('platformer', { speed: 260, jump: 560, jumps: 2 });

    for (const c of this.map.find('C')) {
      const coin = await this.spriteSheet(c.x, c.y, './platformer/coin.png', { frameWidth: 32, frameHeight: 32, fps: 8 });
      coin.hitbox(18).tag('coin');
      this.coins++;
    }
    const f = this.map.find('F')[0];
    const flag = this.rect(f.x, f.y, 24, 64).tag('flag');
    flag.visible = false;

    this.camera.follow(this.hero, { smooth: 0.15, offsetY: -40 });

    for (const name of ['jump', 'coin', 'hurt', 'win']) this.sfx[name] = await this.sound(`./platformer/${name}.wav`, { volume: 0.6 });

    this.scoreText = this.text(16, 22, '', { align: 'left', fontSize: 22, fontWeight: 'bold' });
    this.scoreText.fixToScreen();
    this.text(this.width - 16, 22, '← → move · ↑ / Space jump (twice!)', { align: 'right', fontSize: 15 }).fixToScreen();
    this.updateScore();
  }

  updateScore() {
    this.scoreText.set(`🪙 ${this.score} / ${this.coins}`);
  }

  respawn() {
    this.sfx.hurt.play();
    this.shake(10, 0.3);
    this.burst(this.hero.x, this.hero.y, '#f65602', 16);
    this.hero.x = this.start.x;
    this.hero.y = this.start.y;
    this.hero.vx = this.hero.vy = 0;
  }

  update() {
    const hero = this.hero;
    if (!hero) return;
    if (this.won) {
      if (this.waiting && this.input.anyPressed()) this.game.go(Play);
      return;
    }
    if (this.input.wasPressed('jump')) this.sfx.jump.play({ rate: 0.9 + Math.random() * 0.2 });

    for (const coin of this.withTag('coin')) {
      if (hero.overlaps(coin)) {
        this.burst(coin.x, coin.y, '#ffc428', 8);
        coin.destroy();
        this.score++;
        this.updateScore();
        this.sfx.coin.play();
      }
    }

    // Spikes hurt: check the tile just under the hero's feet.
    const feet = this.map.cellAt(hero.x, hero.y + hero.height / 2 + 2);
    const inside = this.map.cellAt(hero.x, hero.y);
    if (this.map.tileAt(feet.col, feet.row) === '^' || this.map.tileAt(inside.col, inside.row) === '^') this.respawn();
    if (hero.y > this.map.height + 100) this.respawn();

    for (const flag of this.withTag('flag')) {
      if (hero.overlaps(flag)) {
        this.won = true;
        this.move.enabled = false;
        hero.vx = hero.vy = 0;
        hero.play('idle');
        this.sfx.win.play();
        this.rect(this.width / 2, this.height / 2, 560, 150, '#14141f', 20).fixToScreen().alpha = 0.85;
        this.text(this.width / 2, this.height / 2 - 20, 'You made it! 🦁', { fontSize: 48, fontWeight: 'bold' }).fixToScreen();
        this.text(this.width / 2, this.height / 2 + 30, `${this.score} of ${this.coins} coins · tap or press a key to play again`, { fontSize: 18 }).fixToScreen();
        this.after(0.6, () => (this.waiting = true));
      }
    }
  }

  waiting = false;
}

const game = new Game({ width: 960, height: 540, background: '#8ec5ff', parent: '#game', pixelArt: true });
game.start(Play);
(window as any).roarGame = game;

// Touch buttons press the same keys as the keyboard.
for (const b of document.querySelectorAll<HTMLButtonElement>('#pad button')) {
  const key = b.dataset.key!;
  const on = (e: Event) => { e.preventDefault(); game.input.setKey(key, true); };
  const off = (e: Event) => { e.preventDefault(); game.input.setKey(key, false); };
  b.addEventListener('pointerdown', on);
  b.addEventListener('pointerup', off);
  b.addEventListener('pointercancel', off);
  b.addEventListener('pointerleave', off);
}
