/**
 * The live scene at the top of the front page: Roar's own 3D renderer, running in the visitor's browser.
 * Drag to look round, click a shape to make it jump, and change the time of day with the buttons.
 */
import { Game3D, Scene3D, Ease, type Actor3D, type SkyTime } from 'roar-engine/3d';

const BRAND = { orange: '#F65602', coral: '#FC6D54', lilac: '#CC91F9', mint: '#9EDCAF', peach: '#FE9C53' };

class Stage extends Scene3D {
  private shapes: Actor3D[] = [];
  private busy = new Set<Actor3D>();

  async create() {
    await this.realSky({ time: 'golden', clouds: 0.45 });
    this.fog('#f3c9a0', 34, 90);
    this.ground(80, { color: '#e2d2b4', rough: 0.95 });
    this.bloom(0.45, 0.5, 0.9);

    const gem = this.box(0, 1.25, 0, 1.6, { color: BRAND.orange, metal: 0.25, rough: 0.3 });
    gem.spin.y = 28;
    gem.rx = 35; gem.rz = 35;
    const ring = this.ring(0, 1.25, 0, 2.1, 0.09, { color: BRAND.lilac, metal: 0.9, rough: 0.2 });
    ring.spin.x = 40; ring.spin.y = 16;
    const ball = this.sphere(-2.7, 0.6, 1.4, 0.6, { color: BRAND.mint, metal: 0.2, rough: 0.25 });
    const cone = this.cone(2.6, 0.7, 1.7, 0.6, 1.4, { color: BRAND.peach, rough: 0.5 });
    const pill = this.capsule(2.9, 0.75, -1.6, 0.38, 0.75, { color: BRAND.coral, rough: 0.4 });
    const post = this.cylinder(-2.4, 0.45, -1.9, 0.45, 0.9, { color: '#f4efe9', rough: 0.6 });
    this.shapes = [gem, ball, cone, pill, post];
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.4;
      const cube = this.box(Math.cos(a) * 5.4, 0.2, Math.sin(a) * 5.4, 0.4, { color: [BRAND.mint, BRAND.peach, BRAND.lilac][i % 3], rough: 0.6 });
      cube.ry = i * 31;
      this.shapes.push(cube);
    }

    this.camera.moveTo(6.4, 3.3, 8.2).lookAt(0, 1.1, 0);
    await this.orbit({ x: 0, y: 1.1, z: 0 });
  }

  update() {
    if (!this.input.pointer.pressed) return;
    const hit = this.pick();
    if (!hit || !this.shapes.includes(hit) || this.busy.has(hit)) return;
    // A little hop and a puff of colour: proof that the picture is a running game, not a video.
    this.busy.add(hit);
    const y = hit.y;
    this.burst(hit.x, hit.y + 0.4, hit.z, BRAND.peach, 16);
    this.tween(hit, { y: y + 1.1 }, 0.22, { ease: Ease.outQuad });
    this.after(0.22, () => this.tween(hit, { y }, 0.26, { ease: Ease.inQuad }));
    this.after(0.55, () => this.busy.delete(hit));
  }

  setTime(time: SkyTime) {
    const fog: Partial<Record<SkyTime, string>> = { dawn: '#f0b9a8', midday: '#cfe4f5', golden: '#f3c9a0', night: '#141a2e' };
    this.fog(fog[time] ?? '#cfe4f5', 34, 90);
    return this.realSky({ time, clouds: time === 'night' ? 0.2 : 0.45 });
  }
}

export interface LiveStage {
  renderer: 'webgpu' | 'webgl';
  setTime(time: SkyTime): Promise<void>;
  pause(on: boolean): void;
}

/** Start the scene inside `parent`. Rejects when this browser cannot draw 3D (the page then keeps its still picture). */
export async function startStage(parent: HTMLElement): Promise<LiveStage> {
  const game = new Game3D({ parent });
  await game.start(Stage);
  const scene = () => game.scene as Stage;
  return {
    renderer: game.rendererName,
    setTime: (t) => scene().setTime(t),
    pause: (on) => { game.paused = on; },
  };
}
