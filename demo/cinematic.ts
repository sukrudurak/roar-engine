/**
 * Roar Cinematic demo: a small valley filmed like a movie.
 * Everything is Roar's own renderer: painted sky with drifting clouds, storms, water, fire, birds, worn stone,
 * glow, sun rays, colour grading, grain, lenses, rack focus, hand-held sway and shots cut one after another.
 */
import { Game3D, Scene3D, Actor3D, rand, type SkyTime, type Shot } from 'roar-engine/3d';

class Valley extends Scene3D {
  monument!: Actor3D;
  light!: Actor3D;
  stones: Actor3D[] = [];
  playing = false;
  time: SkyTime = 'golden';
  storm = false;
  volume = false;

  async create() {
    const hill = (x: number, z: number) => {
      const d = Math.hypot(x, z);
      return Math.sin(x * 0.09) * Math.cos(z * 0.08) * 2.6 + Math.max(0, d - 26) * 0.16 + Math.max(0, d - 55) ** 1.6 * 0.09
        + Math.sin(x * 0.04 + z * 0.05) * 1.6 - 0.2;
    };
    this.terrain(170, hill, { color: '#5f8f4e', rock: '#6d675e', snow: 9 }, 160);
    this.skyLight('#cfe3ff', '#3b4a2c', 0.35);
    await this.realSky({ time: this.time, sunTurn: 205 });
    await this.water(500, { y: -0.6, waves: 0.6, color: '#0d2f45' });
    this.fog('#e8c9a0', 70, 170);

    // A forest on the lower slopes.
    this.many('cone', 650, () => {
      let x = 0, z = 0;
      do { x = rand(-75, 75); z = rand(-75, 75); } while (Math.hypot(x, z) < 18 || hill(x, z) < -0.3 || hill(x, z) > 7);
      const s = rand(1.6, 3.4);
      return { x, y: hill(x, z) + s * 0.5, z, scale: s, color: Math.random() < 0.5 ? '#2f5d3a' : '#3d6e43' };
    }, { rough: 0.95 });

    // Old standing stones in a ring, with torches on four of them.
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2, r = 7.5;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const h = 2.8 + (i % 3) * 0.5;
      const st = this.box(x, hill(x, z) + h / 2, z, 1, { color: '#8b8478', rough: 0.95, wear: 0.9 }).stretch(0.9, h, 0.6);
      st.ry = (-a * 180) / Math.PI + 90 + rand(-8, 8);
      st.rz = rand(-5, 5);
      this.stones.push(st);
      if (i % 2 === 0 && i < 8) await this.flame(x * 0.86, hill(x, z) + h + 0.05, z * 0.86, { size: 0.7 });
    }
    const baseY = hill(0, 0);
    this.box(0, baseY + 0.4, 0, 1, { color: '#6f685c', rough: 0.9, wear: 1 }).stretch(4, 0.8, 4);
    // An old iron gate with rust, next to the monument.
    this.box(-2.6, baseY + 1.6, 1.2, 1, { color: '#5b5f66', metal: 0.9, rough: 0.35, rust: 0.7, wear: 0.4 }).stretch(0.25, 2.4, 0.25);
    this.box(2.6, baseY + 1.6, 1.2, 1, { color: '#5b5f66', metal: 0.9, rough: 0.35, rust: 0.7, wear: 0.4 }).stretch(0.25, 2.4, 0.25);
    this.monument = await this.text3d('ROAR', 0, baseY + 1.9, 0, { size: 1.6, depth: 0.45, color: '#d9a441', metal: 0.85, rough: 0.28, glow: '#ffb347', glowStrength: 0.15, wear: 0.35 });
    this.light = this.sphere(0, baseY + 4.2, 0, 0.55, { color: '#ffcf6b', metal: 0.2, rough: 0.2, glow: '#ffb347', glowStrength: 2.5 });
    this.light.onUpdate = (_dt, a) => { a.y = baseY + 4.2 + Math.sin(this.game.time * 1.3) * 0.18; };

    // Grass waving round the stones, leaves drifting down and a banner on a pole.
    await this.grass({ area: 34, count: 26000, height: 0.42, color: '#2e5a26', tip: '#a7c95a', where: (x, z) => Math.hypot(x, z) > 2.9 && hill(x, z) > -0.2 });
    await this.leaves({ centre: { x: 0, y: baseY + 6, z: 0 }, area: { x: 26, y: 9, z: 26 }, count: 160 });
    const px = 4.2, pz = -3.4, py = hill(px, pz);
    this.cylinder(px, py + 3.2, pz, 0.07, 6.4, { color: '#3a3128', rough: 0.8 });
    const banner = document.createElement('canvas');
    banner.width = 256; banner.height = 160;
    const g = banner.getContext('2d')!;
    g.fillStyle = '#8f1d1d'; g.fillRect(0, 0, 256, 160);
    g.fillStyle = '#d9a441'; g.fillRect(0, 70, 256, 20);
    g.font = 'bold 54px Georgia, serif'; g.textAlign = 'center'; g.fillText('ROAR', 128, 60); g.fillText('✦', 128, 140);
    await this.cloth(px + 0.07, py + 6.2, pz, { width: 2.6, height: 1.6, pin: 'left', wind: 1, turn: -30, texture: banner });

    this.dust();
    this.flock({ count: 45, centre: { x: 0, y: 16, z: -10 }, area: { x: 60, y: 8, z: 50 } });

    this.camera.lens(24).moveTo(-30, 10, 36).lookAt(0, 2.5, 0);
    await this.cinematic({ grade: 'tealOrange', bars: true, focus: 46, anamorphic: true });
    this.camera.handheld(0.6);
    this.buildUi();
  }

  film(): Shot[] {
    const b = this.monument.y;
    return [
      { caption: 'THE VALLEY', seconds: 5, lens: 24, from: [-40, 14, 46], to: [-26, 9, 34], look: [0, b, 0], focus: 40, handheld: 0.3 },
      { caption: 'AT GOLDEN HOUR', seconds: 4.5, lens: 85, from: [9, b + 0.4, 10], to: [6, b + 0.6, 8], look: [0, b, 0], focus: this.stones[1], handheld: 0.8 },
      { caption: 'SOMETHING WAKES', seconds: 4.5, lens: 50, from: [6, b + 0.2, 8], to: [5, b + 0.5, 6.5], look: [0, b, 0], focus: this.monument, handheld: 0.8 },
      { caption: 'ROAR ENGINE', seconds: 6, lens: 35, from: [0, b + 1, 12], to: [0, b + 2.4, 7], look: [0, b + 1.2, 0], lookTo: this.light, focus: this.monument, handheld: 0.4 },
    ];
  }

  async play() {
    if (this.playing) return;
    this.playing = true;
    await this.shots(this.film());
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
    const sky = () => void this.realSky({ time: this.time, sunTurn: 205, storm: this.storm, volumeClouds: this.volume, cloudShadows: this.volume ? 0.55 : 0 });
    const times: [string, SkyTime][] = [['Dawn', 'dawn'], ['Midday', 'midday'], ['Golden', 'golden'], ['Sunset', 'sunset'], ['Blue hour', 'blue'], ['Night', 'night']];
    for (const [label, time] of times) {
      const b = add('times', label, () => { this.time = time; sky(); }, 'time');
      if (time === 'golden') b.classList.add('on');
    }
    add('weather', 'Clear', () => { this.storm = false; sky(); }, 'weather').classList.add('on');
    add('weather', 'Storm', () => { this.storm = true; sky(); }, 'weather');
    add('weather', '3D clouds', (b) => { this.volume = !this.volume; b.classList.toggle('on', this.volume); sky(); });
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
