/**
 * Physics Playground — real 2D physics in Roar.js.
 * Click or tap to drop shapes. Press D to see the physics outlines, R to reset.
 */
import { Game, Scene, pick, rand } from 'roar-engine';

const COLOURS = ['#FC6D54', '#CC91F9', '#9EDCAF', '#FE9C53', '#F65602'];

class Playground extends Scene {
  debugOn = false;
  count = 0;
  info!: ReturnType<Scene['text']>;

  async create() {
    const physics = await this.physics({ gravity: 980 });

    // Walls and ramps from a tile map without pictures: just colours.
    await this.tilemap({
      size: 40,
      colors: { '#': '#2b2d42' },
      map: [
        '#......................#',
        '#......................#',
        '#......................#',
        '#......................#',
        '#......................#',
        '#......................#',
        '#......................#',
        '#......................#',
        '#......##...........##.#',
        '#......................#',
        '#......................#',
        '#......................#',
        '#......................#',
        '########################',
      ],
    });

    // A tower of crates.
    for (let row = 0; row < 6; row++)
      for (let col = 0; col < 3; col++) await this.crate(640 + col * 42 - (row % 2) * 21, 500 - row * 42);

    // A see-saw: a plank on a fixed pivot.
    const plank = this.rect(260, 470, 260, 14, '#e8e8f0', 4);
    await plank.physics({ density: 2 });
    const pivot = this.circle(260, 500, 16, '#9a9cb0');
    await pivot.physics({ type: 'static' });

    // A moving platform: kinematic bodies follow your code.
    const lift = this.rect(150, 300, 120, 16, '#9EDCAF', 6);
    await lift.physics({ type: 'kinematic' });
    lift.onUpdate = () => { lift.y = 300 + Math.sin(this.game.time * 1.2) * 120; };

    this.info = this.text(this.width / 2, 24, 'Click or tap to drop shapes · D = outlines · R = reset', { fontSize: 18 });
    this.info.fixToScreen();
    physics.debug(this.debugOn);
  }

  async crate(x: number, y: number) {
    const c = this.rect(x, y, 40, 40, pick(COLOURS), 6).tag('thing');
    await c.physics({ friction: 0.7 });
    return c;
  }

  async ball(x: number, y: number) {
    const b = this.circle(x, y, rand(12, 26), pick(COLOURS)).tag('thing');
    await b.physics({ bounce: 0.7 });
    b.onHit = (other) => {
      // Flash when something lands hard.
      if (Math.abs(b.vy) > 300 || other) this.tween(b, { scale: 1.15 }, 0.06, { onDone: () => this.tween(b, { scale: 1 }, 0.12) });
    };
    return b;
  }

  async update() {
    const p = this.pointer;
    if (p.pressed) {
      this.count++;
      if (this.count % 3 === 0) await this.crate(p.x, p.y);
      else await this.ball(p.x, p.y);
    }
    if (this.input.wasPressed('KeyD')) {
      this.debugOn = !this.debugOn;
      (await this.physics()).debug(this.debugOn);
    }
    if (this.input.wasPressed('KeyR')) this.game.go(Playground);
    // Tidy up anything that falls out of the world.
    for (const t of this.withTag('thing')) if (t.y > this.height + 200) t.destroy();
  }
}

const game = new Game({ width: 960, height: 560, background: '#14141f', parent: '#game' });
game.start(Playground);
(window as any).roarGame = game;
