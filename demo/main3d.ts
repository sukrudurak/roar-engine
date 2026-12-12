/**
 * Gem Garden 3D — the first 3D game made with Roar.js.
 * Move: arrow keys / WASD, or tap the ground. Jump: Space.
 * Collect 12 golden rings, avoid the red spikes. You have 3 lives.
 */
import { Game3D, Scene3D, Actor3D, Ease, rand, clamp, type HudText } from 'roar-engine/3d';

const C = {
  player: '#3ee6b0',
  gem: '#ffd23f',
  spike: '#ff4d6d',
  sky: '#9fd3ff',
};
const WORLD = 26; // half size of the play area
const GOAL = 12;
let best: number | null = null;

/** A grass picture drawn in code (shows how textures work). */
function grassTexture(): string {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#4c9a52';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2200; i++) {
    g.fillStyle = Math.random() < 0.5 ? '#5aae5f' : '#3f8746';
    g.fillRect(Math.random() * 256, Math.random() * 256, 2, 4);
  }
  return c.toDataURL();
}

/** Lights, sky and floor shared by every scene. */
function buildWorld(s: Scene3D) {
  s.sky(C.sky);
  s.fog(C.sky, 30, 75);
  s.skyLight('#dff1ff', '#2f5d34', 1.2);
  s.sun(12, 22, 8, { strength: 2.4, area: 32 });
  s.reflections(0.5);
  s.bloom(0.7, 0.5, 0.8);
  s.ground(90, { texture: grassTexture(), repeat: 18 });
}

async function plantTrees(s: Scene3D, count: number) {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rand(-0.15, 0.15);
    const r = rand(WORLD + 2, WORLD + 9);
    const tree = await s.model('./models/tree.glb', Math.cos(a) * r, 0, Math.sin(a) * r, { scale: rand(1.2, 2) });
    tree.ry = rand(0, 360);
  }
}

// ---------------- Title ----------------
class Title extends Scene3D {
  async create() {
    buildWorld(this);
    await plantTrees(this, 18);
    const gem = this.ring(0, 2, 0, 1.2, 0.3, { color: C.gem, metal: 0.8, rough: 0.2, glow: C.gem, glowStrength: 0.6 });
    gem.spin.y = 70;
    this.sphere(0, 0.6, 0, 0.6, { color: C.player, metal: 0.3, rough: 0.2 });
    this.camera.moveTo(0, 4, 10).lookAt(0, 1.5, 0);
    this.orbit({ x: 0, y: 1.5, z: 0 });

    this.text(50, 18, 'ROAR.JS 3D', { fontSize: 54, color: C.player, fontWeight: 900 });
    this.text(50, 27, 'Gem Garden', { fontSize: 32 });
    const hint = this.text(50, 78, 'Tap or press Space to play', { fontSize: 22 });
    this.text(50, 86, 'Arrows / WASD or tap the ground to move  •  Space to jump', { fontSize: 15 });
    this.text(50, 91, `Collect ${GOAL} rings  •  Avoid red spikes  •  Drag to look around`, { fontSize: 15 });
    let on = true;
    this.every(0.6, () => ((on = !on) ? hint.show() : hint.hide()));
  }

  update() {
    if (this.input.wasPressed('action')) this.game.go(Play);
    // A quick tap starts the game; a long press-and-drag only spins the camera.
    if (this.input.pointer.pressed) this.tapStart = this.game.time;
    if (!this.input.pointer.down && this.tapStart >= 0) {
      if (this.game.time - this.tapStart < 0.25) this.game.go(Play);
      this.tapStart = -1;
    }
  }
  private tapStart = -1;
}

// ---------------- Play ----------------
class Play extends Scene3D {
  player!: Actor3D;
  score = 0;
  lives = 3;
  clock = 0;
  hurtTimer = 0;
  target: { x: number; z: number } | null = null;
  scoreText!: HudText;
  livesText!: HudText;
  timeText!: HudText;

  async create() {
    buildWorld(this);
    await plantTrees(this, 26);

    // Low walls show the edge of the garden.
    for (const [x, z, w, d] of [[0, -WORLD, WORLD * 2, 0.6], [0, WORLD, WORLD * 2, 0.6], [-WORLD, 0, 0.6, WORLD * 2], [WORLD, 0, 0.6, WORLD * 2]]) {
      this.box(x, 0.3, z, { x: w, y: 0.6, z: d }, { color: '#c9b79c', rough: 0.9 });
    }

    this.player = this.sphere(0, 0.6, 0, 0.6, { color: C.player, metal: 0.3, rough: 0.25 });
    this.player.gravity = true;
    this.player.bounce = 0.3;

    for (let i = 0; i < GOAL; i++) this.spawnGem();
    for (let i = 0; i < 4; i++) this.spawnSpike();
    this.every(9, () => this.spawnSpike());

    this.camera.follow(this.player, { distance: 11, height: 8, smooth: 0.08 });

    this.scoreText = this.text(3, 5, `Rings: 0 / ${GOAL}`, { align: 'left', fontSize: 24 });
    this.livesText = this.text(97, 5, '♥♥♥', { align: 'right', fontSize: 28, color: C.spike });
    this.timeText = this.text(50, 11, '0.0 s', { fontSize: 20 });
  }

  spawnGem() {
    const gem = this.ring(rand(-WORLD + 3, WORLD - 3), 1.2, rand(-WORLD + 3, WORLD - 3), 0.55, 0.16, {
      color: C.gem, metal: 0.9, rough: 0.15, glow: C.gem, glowStrength: 0.7,
    }).tag('gem');
    gem.spin.y = 120;
    const baseY = gem.y;
    const offset = rand(0, 6);
    gem.onUpdate = (_dt, g) => { g.y = baseY + Math.sin(this.game.time * 2.5 + offset) * 0.25; };
  }

  spawnSpike() {
    let x = 0, z = 0;
    do { x = rand(-WORLD + 3, WORLD - 3); z = rand(-WORLD + 3, WORLD - 3); }
    while (Math.hypot(x - this.player.x, z - this.player.z) < 10);
    const spike = this.cone(x, 0.7, z, 0.55, 1.4, { color: C.spike, rough: 0.35, glow: C.spike, glowStrength: 0.25 }).tag('spike');
    spike.hitRadius(0.6);
    spike.scale = 0.01;
    this.tween(spike, { scale: 1 }, 0.6, { ease: Ease.outBack });
    const speed = rand(1.6, 2.6);
    spike.onUpdate = (dt, s) => {
      s.faceTowards(this.player);
      s.moveForward(speed * dt);
      s.x = clamp(s.x, -WORLD + 1, WORLD - 1);
      s.z = clamp(s.z, -WORLD + 1, WORLD - 1);
    };
  }

  update(dt: number) {
    this.clock += dt;
    this.timeText.set(`${this.clock.toFixed(1)} s`);
    const p = this.player;

    // --- Move: keyboard ---
    let mx = this.input.axisX();
    let mz = this.input.axisY();
    if (mx || mz) this.target = null;

    // --- Move: tap / click the ground ---
    if (this.input.pointer.down) {
      const spot = this.pickGround();
      if (spot) this.target = { x: spot.x, z: spot.z };
    }
    if (this.target) {
      const dx = this.target.x - p.x;
      const dz = this.target.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.3) this.target = null;
      else { mx = dx / d; mz = dz / d; }
    }

    const speed = 7;
    const len = Math.hypot(mx, mz) || 1;
    p.vx = (mx / len) * speed;
    p.vz = (mz / len) * speed;
    // Roll the ball the way it moves.
    p.rx += (p.vz / 0.6) * dt * 57.3;
    p.rz -= (p.vx / 0.6) * dt * 57.3;

    if (this.input.wasPressed('jump') && p.onGround) p.vy = 9;

    p.x = clamp(p.x, -WORLD + 1, WORLD - 1);
    p.z = clamp(p.z, -WORLD + 1, WORLD - 1);

    // --- Rings ---
    for (const gem of this.withTag('gem')) {
      if (gem.overlaps(p)) {
        this.score++;
        this.scoreText.set(`Rings: ${this.score} / ${GOAL}`);
        this.burst(gem.x, gem.y, gem.z, C.gem, 18);
        gem.destroy();
        if (this.score >= GOAL) this.after(0.6, () => this.game.go(new End(true, this.clock)));
      }
    }

    // --- Spikes ---
    this.hurtTimer -= dt;
    for (const spike of this.withTag('spike')) {
      if (this.hurtTimer <= 0 && spike.overlaps(p)) {
        this.lives--;
        this.hurtTimer = 1.2;
        this.livesText.set('♥'.repeat(Math.max(0, this.lives)));
        this.burst(spike.x, 1, spike.z, C.spike, 22);
        this.shake(0.5, 0.35);
        spike.destroy();
        p.vy = 7;
        if (this.lives <= 0) this.after(0.6, () => this.game.go(new End(false, this.clock)));
      }
    }
    // Flash while hurt.
    p.visible = this.hurtTimer <= 0 || Math.floor(this.hurtTimer * 10) % 2 === 0;
  }
}

// ---------------- End ----------------
class End extends Scene3D {
  constructor(private won: boolean, private seconds: number) {
    super();
  }

  async create() {
    buildWorld(this);
    await plantTrees(this, 18);
    const trophy = this.won
      ? this.ring(0, 2, 0, 1.3, 0.35, { color: C.gem, metal: 0.9, rough: 0.15, glow: C.gem, glowStrength: 0.8 })
      : this.cone(0, 1.2, 0, 0.9, 2.2, { color: C.spike, glow: C.spike, glowStrength: 0.3 });
    trophy.spin.y = 60;
    trophy.scale = 0.1;
    this.tween(trophy, { scale: 1 }, 0.8, { ease: Ease.outElastic });
    this.camera.moveTo(0, 4, 9).lookAt(0, 1.5, 0);
    this.orbit({ x: 0, y: 1.5, z: 0 });

    if (this.won && (best === null || this.seconds < best)) best = this.seconds;
    this.text(50, 20, this.won ? 'YOU DID IT!' : 'GAME OVER', { fontSize: 52, fontWeight: 900, color: this.won ? C.gem : C.spike });
    this.text(50, 30, this.won ? `Time: ${this.seconds.toFixed(1)} s` : 'The spikes got you', { fontSize: 28 });
    if (best !== null) this.text(50, 37, `Best time: ${best.toFixed(1)} s`, { fontSize: 20, color: C.gem });
    this.text(50, 82, 'Tap or press Space to play again', { fontSize: 20 });
    this.text(50, 92, 'Made with Roar.js', { fontSize: 14 });
  }

  private wait = 0.6;
  update(dt: number) {
    this.wait -= dt;
    if (this.wait <= 0 && (this.input.wasPressed('action') || this.input.pointer.pressed)) this.game.go(Play);
  }
}

// Add ?renderer=webgpu to the address to try the WebGPU renderer.
const game = new Game3D({ renderer: (new URLSearchParams(location.search).get('renderer') ?? undefined) as 'webgpu' | 'webgl' | 'auto' | undefined });
(window as any).roarGame = game; // handy for debugging in the browser console
game.start(Title);
