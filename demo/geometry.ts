import { Game3D, Scene3D, type Actor3D } from 'roar-engine/3d';
import {
  boundsHelper,
  extrude,
  sweep,
  pointCloud,
  thickLine,
  bezier,
  nurbsSurface,
  setInstance,
  type Outline,
} from '../src/geometry';
const tau = 2 * Math.PI;
function circle(radius: number, x = 0, y = 0, count = 40): Outline {
  return Array.from(
    { length: count },
    (_, i) => [x + radius * Math.cos((i * tau) / count), y + radius * Math.sin((i * tau) / count)] as const,
  );
}
const output = document.querySelector('output')!;
const models = document.querySelectorAll<HTMLButtonElement>('[data-model]');
const button = (id: string) => document.getElementById(id) as HTMLButtonElement;
class Lab extends Scene3D {
  private objects: Actor3D[] = [];
  example = 'plate';
  wire = false;
  showBounds = false;
  spinning = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  private angle = 0.48;
  private tilt = 0.3;
  private inputEvents = new AbortController();
  create() {
    this.sky('#101a28');
    this.skyLight('#e3efff', '#b7c8e3', 1.4);
    this.sun(5, 6, 7, { strength: 2.2 });
    this.sun(-5, -2, 3, { strength: 1, color: '#b9daff' });
    for (const el of models)
      el.onclick = () => {
        this.example = el.dataset.model!;
        for (const other of models) other.setAttribute('aria-pressed', String(el === other));
        this.angle = 0.48;
        this.tilt = this.example === 'surface' ? 0.53 : 0.3;
        this.build();
      };
    for (const [id, key] of [
      ['wire', 'wire'],
      ['bounds', 'showBounds'],
      ['spin', 'spinning'],
    ] as const) {
      const el = button(id);
      el.setAttribute('aria-pressed', String(this[key]));
      el.onclick = () => {
        this[key] = !this[key];
        el.setAttribute('aria-pressed', String(this[key]));
        if (key !== 'spinning') this.build();
      };
    }
    const canvas = this.game.canvas;
    const options = { signal: this.inputEvents.signal };
    let x = 0,
      y = 0;
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        canvas.setPointerCapture(e.pointerId);
        x = e.clientX;
        y = e.clientY;
        this.spinning = false;
        button('spin').setAttribute('aria-pressed', 'false');
      },
      options,
    );
    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (!canvas.hasPointerCapture(e.pointerId)) return;
        this.angle -= (e.clientX - x) * 0.009;
        this.tilt = Math.max(-1.45, Math.min(1.45, this.tilt + (e.clientY - y) * 0.009));
        x = e.clientX;
        y = e.clientY;
      },
      options,
    );
    this.build();
    this.update(0);
  }
  private build() {
    for (const obj of this.objects) obj.destroy();
    this.objects = [];
    const look = { color: '#53d7ba', rough: 0.38, metal: 0.18, wireframe: this.wire };
    let main: Actor3D;
    if (this.example === 'plate') {
      const holes = [circle(0.66)];
      for (let i = 0; i < 8; i++)
        holes.push(circle(0.245, 1.31 * Math.cos((tau * i) / 8), 1.31 * Math.sin((tau * i) / 8), 24));
      const geo = extrude({ outer: circle(1.91, 0, 0, 80), holes }, 0.56, 0.075);
      main = this.shape(geo, 0, 0, -0.28, look);
      const studs = this.many('sphere', 8, () => ({ x: 0, y: 0, z: 0 }), { color: '#ffab50' });
      for (let i = 0; i < 8; i++) {
        const t = (tau * (i + 0.5)) / 8;
        setInstance(studs, i, {
          x: 1.31 * Math.cos(t),
          y: 1.31 * Math.sin(t),
          z: 0.28,
          scale: { x: 0.19, y: 0.19, z: 0.12 },
        });
      }
      this.objects.push(studs);
      output.textContent = '9 holes · 8 instances · 0.075 bevel';
    } else if (this.example === 'sweep') {
      const path = bezier([
        { x: -1.65, y: -1, z: 0.6 },
        { x: -2, y: 2, z: -2 },
        { x: 2, y: -2, z: -2 },
        { x: 1.65, y: 1, z: 0.6 },
      ]);
      const geo = sweep({ outer: circle(0.49), holes: [circle(0.325)] }, path, 80);
      main = this.shape(geo, 0, 0, 0, { ...look, color: '#f39652' });
      this.objects.push(
        this.shape(thickLine(path.getSpacedPoints(64), 0.035), 0, 0, 0, { color: '#fff5cb' }),
      );
      output.textContent = 'Hollow section · 80 spans · Bézier';
    } else {
      const axis = { degree: 2, knots: [0, 0, 0, 1, 1, 1] };
      const grid = [-1, 0, 1].map((i) =>
        [-1, 0, 1].map((j) => ({
          x: i * 1.68,
          y: i * j * 1.24,
          z: j * 1.68,
          w: i === 0 && j === 0 ? 2 : 0.75,
        })),
      );
      const sample = nurbsSurface(axis, axis, grid);
      main = this.surface(
        (u, v) => sample(u, 1 - v),
        { ...look, color: '#a69afa', doubleSided: true },
        32,
        32,
      );
      this.objects.push(pointCloud(this, grid.flat(), 0.12, '#ffbf66'));
      for (const row of grid)
        this.objects.push(this.shape(thickLine(row, 0.018), 0, 0, 0, { color: '#ffbf66' }));
      output.textContent = 'Weighted surface · 9 control points';
    }
    this.objects.push(main);
    if (this.showBounds) this.objects.push(boundsHelper(this, main, '#ffcd79'));
  }
  update(dt: number) {
    if (this.spinning) this.angle += dt * 0.23;
    const d = Math.max(6, (5.1 * this.game.height) / this.game.width);
    this.camera
      .moveTo(
        Math.sin(this.angle) * Math.cos(this.tilt) * d,
        Math.sin(this.tilt) * d,
        Math.cos(this.angle) * Math.cos(this.tilt) * d,
      )
      .lookAt(0, 0, 0);
  }
  destroy() {
    this.inputEvents.abort();
    for (const el of [...models, button('wire'), button('bounds'), button('spin')]) el.onclick = null;
  }
}
const game = new Game3D({ renderer: 'webgl', shadows: false });
Object.assign(window, { roarGame: game });
game.start(Lab).catch((error) => {
  output.textContent = 'Unable to build mesh';
  throw error;
});
