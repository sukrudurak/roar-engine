/**
 * Coin Catcher — the first game made with Roar.js.
 * Move with arrow keys / A-D, or drag your finger on a phone.
 * Catch coins, avoid the red bombs. You have 3 lives.
 */
import { Game, Scene, Actor, Ease, rand, clamp } from 'roar.js';
import type { Text } from 'pixi.js';

const W = 480;
const H = 800;

const COLOURS = {
  player: 0x3ee6b0, // mint
  coin: 0xffd23f,
  bomb: 0xff4d6d,
  text: 0xffffff,
  dim: 0x8a8aa8,
};

let best = 0;

// ---------------- Title screen ----------------
class Title extends Scene {
  create() {
    this.text(W / 2, 250, 'ROAR.JS', { fontSize: 64, fontWeight: '900', fill: COLOURS.player, letterSpacing: 4 });
    this.text(W / 2, 320, 'Coin Catcher', { fontSize: 36, fontWeight: '700' });
    const hint = this.text(W / 2, 520, 'Tap or press Space to play', { fontSize: 22, fill: COLOURS.dim });
    this.text(W / 2, 600, '← → or drag to move', { fontSize: 18, fill: COLOURS.dim });
    this.text(W / 2, 640, 'Catch coins  •  Avoid bombs', { fontSize: 18, fill: COLOURS.dim });

    const coin = this.circle(W / 2, 430, 26, COLOURS.coin);
    this.tween(coin, { y: 410 }, 0.8, { ease: Ease.inOutQuad });
    this.every(1.6, () => {
      this.tween(coin, { y: 430 }, 0.8, { ease: Ease.inOutQuad });
      this.after(0.8, () => this.tween(coin, { y: 410 }, 0.8, { ease: Ease.inOutQuad }));
    });
    this.every(0.6, () => (hint.alpha = hint.alpha === 1 ? 0.4 : 1));
  }

  update() {
    if (this.input.anyPressed()) this.game.go(Play);
  }
}

// ---------------- Main game ----------------
class Play extends Scene {
  player!: Actor;
  scoreLabel!: ReturnType<Scene['text']>;
  livesLabel!: ReturnType<Scene['text']>;
  score = 0;
  lives = 3;
  speed = 220; // falling speed, grows over time

  create() {
    // Ground line
    this.rect(W / 2, H - 40, W, 4, 0x2a2a40);

    this.player = this.rect(W / 2, H - 80, 90, 22, COLOURS.player, 11).hitbox(90, 22);

    this.scoreLabel = this.text(20, 30, 'Score: 0', { fontSize: 24, fontWeight: '700' });
    (this.scoreLabel.view as Text).anchor.set(0, 0.5); // left aligned
    this.livesLabel = this.text(W - 20, 30, '♥♥♥', { fontSize: 26, fill: COLOURS.bomb });
    (this.livesLabel.view as Text).anchor.set(1, 0.5); // right aligned

    this.every(0.7, () => this.spawn());
    this.every(5, () => (this.speed += 25));
  }

  spawn() {
    const isBomb = Math.random() < 0.25;
    const x = rand(30, W - 30);
    const thing = isBomb
      ? this.circle(x, -30, 20, COLOURS.bomb).tag('bomb')
      : this.circle(x, -30, 16, COLOURS.coin).tag('coin');
    thing.vy = this.speed * rand(0.9, 1.2);
    thing.vx = rand(-30, 30);
    thing.onUpdate = (_dt, self) => {
      if (self.x < 16 || self.x > W - 16) self.vx *= -1;
      if (self.y > H + 40) self.destroy();
    };
  }

  update(dt: number) {
    // Keyboard
    const move = this.input.axisX() * 520;
    this.player.x += move * dt;

    // Touch / mouse: glide towards the finger
    const p = this.input.pointer;
    if (p.down) this.player.x += (p.x - this.player.x) * clamp(dt * 14, 0, 1);

    this.player.keepInside(W, H);

    for (const coin of this.withTag('coin')) {
      if (coin.overlaps(this.player)) {
        this.score++;
        this.scoreLabel.set(`Score: ${this.score}`);
        this.burst(coin.x, coin.y, COLOURS.coin, 12);
        this.player.scale = 1.15;
        this.tween(this.player, { scale: 1 }, 0.25, { ease: Ease.outBack });
        coin.destroy();
      }
    }

    for (const bomb of this.withTag('bomb')) {
      if (bomb.overlaps(this.player)) {
        this.lives--;
        this.livesLabel.set('♥'.repeat(Math.max(0, this.lives)));
        this.burst(bomb.x, bomb.y, COLOURS.bomb, 18);
        this.shake(10, 0.3);
        bomb.destroy();
        if (this.lives <= 0) {
          best = Math.max(best, this.score);
          const final = this.score;
          this.after(0.4, () => this.game.go(new GameOver(final)));
        }
      }
    }
  }
}

// ---------------- Game over ----------------
class GameOver extends Scene {
  constructor(private score: number) {
    super();
  }

  create() {
    this.text(W / 2, 260, 'GAME OVER', { fontSize: 56, fontWeight: '900', fill: COLOURS.bomb });
    const s = this.text(W / 2, 360, `Score: ${this.score}`, { fontSize: 36, fontWeight: '700' });
    s.scale = 0.2;
    this.tween(s, { scale: 1 }, 0.6, { ease: Ease.outElastic });
    this.text(W / 2, 420, `Best: ${best}`, { fontSize: 24, fill: COLOURS.coin });
    this.text(W / 2, 560, 'Tap or press Space to play again', { fontSize: 20, fill: COLOURS.dim });
    this.text(W / 2, H - 40, 'Made with Roar.js', { fontSize: 16, fill: COLOURS.dim });
  }

  private wait = 0.5; // small pause so a held key does not restart instantly

  update(dt: number) {
    this.wait -= dt;
    if (this.wait <= 0 && this.input.anyPressed()) this.game.go(Play);
  }
}

// ---------------- Start ----------------
const game = new Game({ width: W, height: H, background: '#14141f' });
game.start(Title);
