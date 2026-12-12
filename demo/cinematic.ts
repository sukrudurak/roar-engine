/**
 * Roar Cinematic demo: a small valley filmed like a movie.
 * Everything is Roar's own renderer: painted sky, water, glow, sun rays, colour grading, grain,
 * lenses, rack focus, hand-held sway and shots cut one after another.
 */
import { Game3D, Scene3D, Actor3D, rand, type SkyTime } from 'roar-engine/3d';

type Shot = {
  caption: string;
  seconds: number;
  lens: number;
  from: [number, number, number];
  to: [number, number, number];
  look: [number, number, number];
  focus?: () => Actor3D | number;
  handheld?: number;
};

class Valley extends Scene3D {
  monument!: Actor3D;
  lion!: Actor3D;
  stones: Actor3D[] = [];
  playing = false;

  async create() {
    const hill = (x: number, z: number) => {
      const d = Math.hypot(x, z);
      return Math.sin(x * 0.09) * Math.cos(z * 0.08) * 2.6 + Math.max(0, d - 26) * 0.16 + Math.sin(x * 0.04 + z * 0.05) * 1.6 - 0.2;
    };
    this.terrain(160, hill, { color: '#5f8f4e' });
    this.skyLight('#cfe3ff', '#3b4a2c', 0.35);
    await this.realSky({ time: 'golden', sunTurn: 205 });
    await this.water(500, { y: -0.6, waves: 0.6, color: '#0d2f45' });
    this.fog('#e8c9a0', 60, 160);

    // A forest on the far slopes.
    this.many('cone', 650, () => {
      let x = 0, z = 0;
      do { x = rand(-75, 75); z = rand(-75, 75); } while (Math.hypot(x, z) < 18 || hill(x, z) < -0.3);
      const s = rand(1.6, 3.4);
      return { x, y: hill(x, z) + s * 0.5, z, scale: s, color: Math.random() < 0.5 ? '#2f5d3a' : '#3d6e43' };
    }, { rough: 0.95 });

    // Standing stones in a ring, and a monument in the middle.
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2, r = 7.5;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const st = this.box(x, hill(x, z) + 1.4, z, 1, { color: '#8b8478', rough: 0.95 }).stretch(0.9, 2.8 + (i % 3) * 0.5, 0.6);
      st.ry = (-a * 180) / Math.PI + 90 + rand(-8, 8);
      st.rz = rand(-5, 5);
      this.stones.push(st);
    }
    const baseY = hill(0, 0);
    this.box(0, baseY + 0.4, 0, 1, { color: '#6f685c', rough: 0.9 }).stretch(4, 0.8, 4);
    this.monument = await this.text3d('ROAR', 0, baseY + 1.9, 0, { size: 1.6, depth: 0.45, color: '#d9a441', metal: 0.85, rough: 0.28, glow: '#ffb347', glowStrength: 0.15 });
    this.lion = this.sphere(0, baseY + 4.2, 0, 0.55, { color: '#ffcf6b', metal: 0.2, rough: 0.2, glow: '#ffb347', glowStrength: 2.5 });
    this.lion.onUpdate = (_dt, a) => { a.y = baseY + 4.2 + Math.sin(this.game.time * 1.3) * 0.18; };

    // Dust in the evening light.
    this.particles({ count: 500, color: '#ffe2b0', size: 0.05, area: { x: 40, y: 10, z: 40 }, centre: { x: 0, y: 4, z: 0 }, speed: { x: 0.15, y: 0.05, z: 0.1 }, glow: true });

    this.camera.lens(24).moveTo(-30, 10, 36).lookAt(0, 2.5, 0);
    await this.cinematic({ grade: 'tealOrange', bars: true, focus: 46, anamorphic: true });
    this.camera.handheld(0.6);
    this.buildUi();
  }

  shots(): Shot[] {
    const b = this.monument.y;
    return [
      { caption: 'THE VALLEY', seconds: 5, lens: 24, from: [-40, 14, 46], to: [-26, 9, 34], look: [0, b, 0], focus: () => 40, handheld: 0.3 },
      { caption: 'AT GOLDEN HOUR', seconds: 4.5, lens: 85, from: [9, b + 0.4, 10], to: [6, b + 0.6, 8], look: [0, b, 0], focus: () => this.stones[1], handheld: 0.8 },
      { caption: 'SOMETHING WAKES', seconds: 4.5, lens: 50, from: [6, b + 0.2, 8], to: [5, b + 0.5, 6.5], look: [0, b, 0], focus: () => this.monument, handheld: 0.8 },
      { caption: 'ROAR ENGINE', seconds: 6, lens: 35, from: [0, b + 1, 12], to: [0, b + 2.4, 7], look: [0, b + 1.2, 0], focus: () => this.monument, handheld: 0.4 },
    ];
  }

  async play() {
    if (this.playing) return;
    this.playing = true;
    const cap = document.getElementById('caption')!;
    for (const s of this.shots()) {
      this.camera.lens(s.lens).handheld(s.handheld ?? 0.6);
      if (s.focus) this.camera.focusOn(s.focus(), 1.2);
      cap.textContent = s.caption;
      cap.classList.add('show');
      const start = this.game.time;
      await new Promise<void>((done) => {
        const step = () => {
          const t = Math.min(1, (this.game.time - start) / s.seconds);
          const e = t * t * (3 - 2 * t);
          this.camera.moveTo(s.from[0] + (s.to[0] - s.from[0]) * e, s.from[1] + (s.to[1] - s.from[1]) * e, s.from[2] + (s.to[2] - s.from[2]) * e)
            .lookAt(s.look[0], s.look[1], s.look[2]);
          if (t > 0.75) cap.classList.remove('show');
          if (t >= 1) { this.game.onFrame.delete(step); done(); }
        };
        this.game.onFrame.add(step);
      });
    }
    cap.classList.remove('show');
    this.playing = false;
  }

  buildUi() {
    const add = (where: string, label: string, fn: (b: HTMLButtonElement) => void, group?: string) => {
      const b = document.createElement('button');
      b.textContent = label;
      if (group) b.dataset.group = group;
      b.dataset.feature = label;
      b.onclick = () => {
        if (group) document.querySelectorAll<HTMLButtonElement>(`button[data-group="${group}"]`).forEach((x) => x.classList.remove('on'));
        if (group) b.classList.add('on');
        fn(b);
      };
      document.getElementById(where)!.appendChild(b);
      return b;
    };
    add('shots', '▶ Play shots', () => void this.play());
    const grades: [string, string][] = [['Teal & orange', 'tealOrange'], ['Film', 'film'], ['Warm', 'warm'], ['Cool', 'cool'], ['Bleach', 'bleach'], ['Noir', 'noir'], ['Dream', 'dream'], ['None', '']];
    for (const [label, preset] of grades) {
      const b = add('grades', label, () => { if (preset) void this.effect('grade', { preset }); else this.effectOff('grade'); }, 'grade');
      if (preset === 'tealOrange') b.classList.add('on');
    }
    const times: [string, SkyTime][] = [['Dawn', 'dawn'], ['Midday', 'midday'], ['Golden', 'golden'], ['Sunset', 'sunset'], ['Blue hour', 'blue'], ['Night', 'night']];
    for (const [label, time] of times) {
      const b = add('times', label, () => void this.realSky({ time, sunTurn: 205 }), 'time');
      if (time === 'golden') b.classList.add('on');
    }
    let bars = true;
    add('extras', 'Bars', (b) => { bars = !bars; b.classList.toggle('on', bars); if (bars) void this.effect('letterbox', { size: 2.39 }); else this.effectOff('letterbox'); }).classList.add('on');
    let film = true;
    add('extras', 'Film look', (b) => { film = !film; b.classList.toggle('on', film); if (film) void this.cinematic({ grade: 'tealOrange', bars, focus: this.monument, anamorphic: true }); else this.cinematicOff(); }).classList.add('on');
    for (const mm of [24, 50, 85]) add('extras', `${mm} mm`, () => this.camera.lens(mm), 'lens');
  }
}

const game = new Game3D();
(window as any).roarGame = game;
game.start(Valley);
