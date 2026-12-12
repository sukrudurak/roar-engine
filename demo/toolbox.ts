/**
 * 3D Toolbox — shows the extra 3D features of Roar.js.
 * Nothing extra is downloaded until you press its button.
 */
import { Game3D, Scene3D, Actor3D, rand, type EffectName, type Handle } from 'roar-engine/3d';

const loadedEl = document.getElementById('loaded')!;
const note = (msg: string) => { loadedEl.textContent = msg; };

/** Features still being rebuilt for Roar's own 3D renderer. */
const SOON = new Set<string>([
]);

/** A short "ding" sound made in code (so the demo needs no sound files). */
function dingWav(): string {
  const rate = 22050, secs = 0.4, n = Math.floor(rate * secs);
  const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const s = Math.sin(2 * Math.PI * 880 * t) * Math.exp(-t * 8) * 0.6 + Math.sin(2 * Math.PI * 1320 * t) * Math.exp(-t * 10) * 0.3;
    v.setInt16(44 + i * 2, s * 32767, true);
  }
  let bin = ''; new Uint8Array(buf).forEach((b) => (bin += String.fromCharCode(b)));
  return 'data:audio/wav;base64,' + btoa(bin);
}

/** A small round "icon" picture drawn in code, for the billboard. */
function starIcon(): string {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffd23f'; g.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 26 : 60, a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
  }
  g.fill();
  return c.toDataURL();
}

class Toolbox extends Scene3D {
  hero!: Actor3D;
  cube!: Actor3D;
  balls: Actor3D[] = [];
  control?: Handle;
  debugTools?: Handle;

  async create() {
    // Hills made from a height rule, with water in the valleys.
    const hill = (x: number, z: number) =>
      Math.sin(x * 0.12) * Math.cos(z * 0.1) * 2.2 + Math.sin(x * 0.05 + z * 0.07) * 1.4 + 0.6;
    this.terrain(120, hill, { color: '#5aa35f' });
    this.skyLight('#dff1ff', '#2f5d34', 0.5);
    await this.realSky({ sunHeight: 30, sunTurn: 200 });   // painted sky + matching sunlight with shadows
    await this.water(400, { y: -0.4 });
    await this.reflections(0.6);

    // A forest of 400 trees drawn in one go.
    this.many('cone', 400, () => {
      let x = 0, z = 0;
      do { x = rand(-58, 58); z = rand(-58, 58); } while (Math.hypot(x, z) < 14);
      const s = rand(1.5, 3);
      return { x, y: hill(x, z) + s * 0.5, z, scale: s, color: Math.random() < 0.5 ? '#2e8b57' : '#3c9d63' };
    }, { rough: 0.9 });

    // The stars of the show.
    const title = await this.text3d('ROAR.JS', 0, 6.2, -3, { size: 1.6, depth: 0.5, color: '#3ee6b0', metal: 0.4, rough: 0.25, glow: '#3ee6b0', glowStrength: 0.25 });
    title.data.base = title.y;
    title.onUpdate = (_dt, t) => { t.y = (t.data.base as number) + Math.sin(this.game.time * 1.5) * 0.15; };

    this.hero = this.capsule(-3, hill(-3, 2) + 0.9, 2, 0.45, 0.9, { color: '#ff8a3d' });
    this.hero.gravity = true;
    await this.label(this.hero, 'Hero 🦁');

    this.cube = this.box(3, hill(3, 2) + 0.6, 2, 1.2, { color: '#7b61ff', metal: 0.3, rough: 0.3 });
    await this.label(this.cube, 'Cube', { fontSize: 12 });

    for (let i = 0; i < 3; i++) {
      const b = this.sphere(-1 + i * 1.2, hill(0, 5) + 0.5, 5, 0.45, { color: ['#ff4d6d', '#ffd23f', '#3ee6b0'][i], metal: 0.6, rough: 0.2, glow: ['#ff4d6d', '#ffd23f', '#3ee6b0'][i], glowStrength: 1.5 });
      this.balls.push(b);
    }

    this.billboard(starIcon(), 6, 4, -2, 1.4);
    this.line([{ x: -6, y: 1, z: 4 }, { x: -3, y: 2.5, z: 6 }, { x: 0, y: 1.2, z: 7 }, { x: 3, y: 2.6, z: 6 }, { x: 6, y: 1, z: 4 }], '#ffd23f');
    this.particles({ count: 600, color: '#fff6c8', size: 0.12, area: { x: 30, y: 12, z: 30 }, centre: { x: 0, y: 6, z: 0 }, speed: { x: 0.3, y: -0.4, z: 0 }, glow: true });

    this.camera.moveTo(0, 7, 16).lookAt(0, 3, 0);
    this.control = await this.orbit({ x: 0, y: 3, z: 0 });

    this.buildPanel();
    note('Ready. Nothing extra loaded yet.');
  }

  buildPanel() {
    const add = (parent: string, label: string, fn: (btn: HTMLButtonElement) => void | Promise<void>) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.dataset.feature = label;
      if (SOON.has(label)) { b.classList.add('soon'); b.title = 'Coming soon in Roar\'s own renderer'; }
      b.onclick = async () => {
        if (SOON.has(label)) { note(`${label} is coming soon in Roar's own renderer.`); return; }
        note(`Loading ${label}…`);
        try { await fn(b); note(`${label} ✓`); } catch (e) { note(`${label}: ${(e as Error).message}`); }
      };
      document.getElementById(parent)!.appendChild(b);
    };

    // ---- Effects: toggle on / off ----
    const effects: [EffectName, string, object?][] = [
      ['bloom', 'Glow'], ['outline', 'Outline', { actors: [], color: '#ffd23f' }], ['focus', 'Focus blur', { focus: 16, blur: 1.5 }],
      ['ao', 'Soft shade'], ['film', 'Film grain'], ['glitch', 'Glitch'], ['pixel', 'Pixel art', { size: 5 }],
      ['trail', 'Motion trail'], ['smooth', 'Smooth edges'], ['halftone', 'Comic dots'], ['dots', 'Dot screen'],
      ['vignette', 'Vignette'], ['sepia', 'Old photo'], ['rgbShift', 'RGB shift'],
    ];
    for (const [name, label, opts] of effects) {
      add('effects', label, (btn) => {
        if (btn.classList.toggle('on')) {
          const o: any = { ...(opts ?? {}) };
          if (name === 'outline') o.actors = [this.hero, this.cube, ...this.balls];
          return this.effect(name, o);
        } else this.effectOff(name);
      });
    }

    // ---- Controls: one at a time ----
    const controlBtns: HTMLButtonElement[] = [];
    const useControl = async (btn: HTMLButtonElement, make: () => Promise<Handle>) => {
      this.control?.stop();
      controlBtns.forEach((b) => b.classList.remove('on'));
      btn.classList.add('on');
      this.control = await make();
    };
    add('controls', 'Orbit', (b) => { controlBtns.push(b); return useControl(b, () => this.orbit({ x: 0, y: 3, z: 0 })); });
    add('controls', 'Fly', (b) => { controlBtns.push(b); return useControl(b, () => this.fly({ speed: 8 })); });
    add('controls', 'First person', (b) => { controlBtns.push(b); return useControl(b, () => this.firstPerson()); });
    add('controls', 'Drag balls', async () => { await this.drag(this.balls); });
    let giz: (Handle & { mode(m: 'move' | 'rotate' | 'scale'): void }) | undefined;
    const gizmoBtn = (label: string, m: 'move' | 'rotate' | 'scale') => add('controls', label, async () => {
      giz ??= await this.gizmo(this.cube, m);
      giz.mode(m);
    });
    gizmoBtn('Move cube', 'move');
    gizmoBtn('Turn cube', 'rotate');
    gizmoBtn('Stretch cube', 'scale');

    // ---- World ----
    add('world', 'Dance (timeline)', async () => {
      const startY = this.balls.map((b) => b.y);
      const tl = this.timeline({ defaults: { duration: 0.4, ease: 'power2.out' } });
      tl.to(this.balls, { y: '+=2', ease: 'back.out', stagger: 0.12 })
        .to(this.balls, { ry: '+=360', duration: 0.8, ease: 'power2.inOut', stagger: 0.12 }, '<0.2')
        .to(this.cube, { keyframes: [{ y: '+=2', ry: 90 }, { rx: 180 }, { y: '-=2', ry: 0, rx: 360 }], duration: 1.5 }, '<')
        .to(this.balls, { y: (i: number) => startY[i], ease: 'bounce.out', duration: 0.8, stagger: 0.12 } as any, '>-0.3');
      await tl;
    });
    add('world', 'Mirror', async () => { await this.mirror(0, 2.5, -8, 8, 5); });
    add('world', 'Midday', () => this.realSky({ sunHeight: 60, sunTurn: 200, clouds: 0.3 }).then(() => {}));
    add('world', 'Sunset', () => this.realSky({ sunHeight: 4, sunTurn: 250, clouds: 0.5, haze: 0.6 }).then(() => {}));
    add('world', 'Night', () => this.realSky({ sunHeight: -12, sunTurn: 250, clouds: 0.2 }).then(() => {}));
    add('world', 'Bulb shadows', () => { this.bulb(-1, 3.2, 3.5, { color: '#ffd9a0', strength: 40, range: 18, shadows: true }); });
    add('world', 'Jump hero', () => { if (this.hero.onGround) this.hero.vy = 9; });
    add('world', 'Ding (3D sound)', async () => { const s = await this.sound(dingWav(), { at: this.hero }); s.play(); });

    // ---- Tools ----
    add('tools', 'Debug', async (btn) => {
      if (btn.classList.toggle('on')) this.debugTools = await this.debug();
      else this.debugTools?.stop();
    });
    add('tools', 'Download .glb', () => this.exportModel('roar-toolbox.glb').then(() => {}));
    add('tools', 'VR button', () => this.vr());
    add('tools', '.fbx model', async () => {
      // Left: the .fbx file. Right: the same Blender scene saved as .glb, for comparison.
      await this.model('./models/blender-scene.fbx', -3, 2.2, 7, { scale: 0.7 });
      await this.model('./models/blender-scene.glb', 3, 2.2, 7, { scale: 0.7 });
      note('Left: .fbx from Blender. Right: the same scene as .glb.');
    });
    add('tools', 'Compressed models', async () => {
      // Draco and meshopt: each decoder downloads only now.
      const d = await this.model('./models/shapes-draco.glb', -6, 0, 6, { scale: 0.8 });
      const m = await this.model('./models/shapes-meshopt.glb', 6, 0, 6, { scale: 0.8 });
      note(`Loaded a Draco model (${d.obj.children.length} parts) and a meshopt model (${m.obj.children.length} parts).`);
    });
  }
}

// Add ?renderer=webgpu to the address to try the WebGPU renderer.
const game = new Game3D({ renderer: (new URLSearchParams(location.search).get('renderer') ?? undefined) as 'webgpu' | 'webgl' | 'auto' | undefined });
(window as any).roarGame = game;
game.start(Toolbox);
