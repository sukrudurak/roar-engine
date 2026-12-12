/**
 * Roar Rig demo: two characters rigged automatically by rig/roar_rig.py (one in a T-pose, one in an A-pose),
 * playing the Idle, Walk and Wave animations it made. Show bones draws their skeletons on top.
 */
import { Game3D, Scene3D, type Actor3D } from 'roar-engine/3d';

class RigShow extends Scene3D {
  heroes: Actor3D[] = [];
  async create() {
    this.sky('#1a1d2b');
    this.ground(30, { color: '#2a2e40' });
    this.skyLight('#cfe3ff', '#2a2e40', 0.7);
    this.sun(4, 8, 6, { strength: 2.2 });
    for (const [file, x] of [['t-pose', -1.2], ['a-pose', 1.2]] as const) {
      const h = await this.model(`./models/rig/${file}-hero-rigged.glb`, x, 0, 0);
      h.play('Idle');
      this.heroes.push(h);
    }
    this.camera.moveTo(0, 1.6, 5.2).lookAt(0, 0.95, 0);
    this.orbit({ x: 0, y: 0.95, z: 0 });
    this.ui();
    const reports = await Promise.all(['t-pose', 'a-pose'].map((f) => fetch(`./models/rig/${f}-hero-report.json`).then((r) => r.json())));
    document.getElementById('report')!.textContent = reports.map((r) =>
      `${r.input}: ${r.pose}, ${r.bones} bones, ${r.vertices} points, ${r.seconds} s\n  weights ok: ${r.weights.vertices_over_4 === 0 && r.weights.sums_not_1 === 0}, warnings: ${r.warnings.length}`).join('\n');
  }

  ui() {
    const box = document.getElementById('buttons')!;
    const anims: HTMLButtonElement[] = [];
    const add = (label: string, fn: (b: HTMLButtonElement) => void) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.dataset.feature = label;
      b.onclick = () => fn(b);
      box.appendChild(b);
      return b;
    };
    for (const name of ['Idle', 'Walk', 'Wave']) {
      const b = add(name, () => { this.heroes.forEach((h) => h.play(name, { fade: 0.25 })); anims.forEach((x) => x.classList.toggle('on', x === b)); });
      anims.push(b);
      if (name === 'Idle') b.classList.add('on');
    }
    let bones = false;
    add('Show bones', (b) => { bones = !bones; b.classList.toggle('on', bones); this.heroes.forEach((h) => void h.showSkeleton(bones)); });
  }
}

// Add ?renderer=webgpu to the address to try the WebGPU renderer.
const game = new Game3D({ renderer: (new URLSearchParams(location.search).get('renderer') ?? undefined) as 'webgpu' | 'webgl' | 'auto' | undefined });
(window as any).roarGame = game;
game.start(RigShow);
