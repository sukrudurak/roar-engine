/**
 * 3D physics demo: real falling, bouncing, stacking and pushing with Rapier 3D, built into Roar.js.
 * A tower of crates, a ramp, see-saws on hinges, a door, a chain, a wrecking ball, a lift, a car you can drive,
 * a player you steer, balls you throw and a goal zone (a sensor).
 */
import { Game3D, Scene3D, Actor3D, rand, type Body3D, type PhysicsWorld3D, type Car3D, type Joint3D } from 'roar-engine/3d';

class Playground extends Scene3D {
  player!: Actor3D;
  body!: Body3D;
  phys!: PhysicsWorld3D;
  status!: HTMLElement;
  crates: Actor3D[] = [];
  balls: Actor3D[] = [];
  myCar!: Car3D;
  driving = false;
  door!: Joint3D;
  lift!: Joint3D;
  wreck!: Body3D;

  async create() {
    const hill = (x: number, z: number) => Math.sin(x * 0.08) * Math.cos(z * 0.07) * 1.6 + Math.max(0, Math.hypot(x, z) - 30) * 0.25;
    this.terrain(110, hill, { color: '#5aa35f' }, 110);
    this.skyLight('#dff1ff', '#2f5d34', 0.6);
    await this.realSky({ time: 'morning', sunTurn: 140, clouds: 0.3 });
    this.status = document.getElementById('status')!;
    this.phys = await this.physics();

    // A tower of crates (dynamic boxes, stacked).
    for (let level = 0; level < 6; level++) {
      for (let i = 0; i < 6 - level; i++) {
        const x = 8 + (i - (5 - level) / 2) * 1.05, z = -6;
        const c = this.box(x, hill(x, z) + 0.55 + level * 1.02, z, 1, { color: level % 2 ? '#c98b4a' : '#b5763a', rough: 0.85, wear: 0.4 });
        await c.physics({ friction: 0.7, density: 0.6 });
        this.crates.push(c);
      }
    }
    // A ramp and two see-saws (static and hinged-free boxes).
    const ramp = this.box(-6, hill(-6, -4) + 1, -4, { x: 3, y: 0.3, z: 7 }, { color: '#7b61ff', rough: 0.5 });
    ramp.rx = -16;
    await ramp.physics({ type: 'static' });
    for (const x of [-14, 18]) {
      const pivot = this.cylinder(x, hill(x, 6) + 0.4, 6, 0.4, 2, { color: '#555' });
      pivot.rz = 90; pivot.ry = 90;
      await pivot.physics({ type: 'static' });
      const plank = this.box(x, hill(x, 6) + 1.0, 6, { x: 6, y: 0.2, z: 1.4 }, { color: '#d9a441', rough: 0.6 });
      await plank.physics({ density: 0.5 });
      // A real hinge on top of the pivot: it tips but never slides off.
      await this.join(plank, null, 'hinge', { at: { x, y: hill(x, 6) + 0.9, z: 6 }, axis: 'z', limits: [-22, 22] });
    }
    await this.joints(hill);
    // The goal: a gold ring and a sensor zone inside it.
    const gx = -20, gz = -18, gy = hill(gx, gz);
    const ring = this.ring(gx, gy + 1.4, gz, 1.3, 0.15, { color: '#ffd23f', metal: 0.9, rough: 0.25, glow: '#ffb347', glowStrength: 0.5 });
    ring.spin.y = 60;
    const zone = this.box(gx, gy + 1.2, gz, { x: 2.2, y: 2.4, z: 2.2 }, { opacity: 0.12, color: '#ffd23f' });
    await zone.physics({ type: 'static', sensor: true });
    zone.onHit = (other) => { if (other === this.player) this.say('🏆 You reached the ring!'); };

    // The player: a capsule that never tips over.
    this.player = this.capsule(0, hill(0, 10) + 2, 10, 0.45, 0.9, { color: '#ff8a3d' });
    await this.label(this.player, 'Lion 🦁');
    this.body = await this.player.physics({ fixedRotation: true, friction: 0.2, density: 2 });
    this.player.onHit = (o) => { if (o && this.crates.includes(o)) this.say('Crash! 📦'); };
    this.camera.follow(this.player, { distance: 11, height: 6, smooth: 0.08 });

    this.buttons();
  }

  /** Door, chain, wrecking ball, lift and car. */
  async joints(hill: (x: number, z: number) => number) {
    // A door in a frame: a hinge with a motor (button "Open door").
    const dx = 2, dz = -16, dy = hill(dx, dz);
    for (const side of [-1, 1]) {
      const post = this.box(dx + side * 1.15, dy + 1.6, dz, { x: 0.3, y: 3.2, z: 0.3 }, { color: '#6b4f3a' });
      await post.physics({ type: 'static' });
    }
    const top = this.box(dx, dy + 3.35, dz, { x: 2.6, y: 0.3, z: 0.3 }, { color: '#6b4f3a' });
    await top.physics({ type: 'static' });
    const door = this.box(dx, dy + 1.7, dz, { x: 1.8, y: 2.9, z: 0.12 }, { color: '#3e8ed0', rough: 0.4 });
    await door.physics({ density: 0.4 });
    this.door = await this.join(door, null, 'hinge', { at: { x: dx - 0.92, y: dy + 1.7, z: dz }, axis: 'y', limits: [-110, 110] });

    // A chain of links (ball joints) hanging from a beam, with a weight on the end.
    const cx = -8, cz = -14, cy = hill(cx, cz) + 7;
    const beam = this.box(cx, cy + 0.2, cz, { x: 3, y: 0.4, z: 0.4 }, { color: '#555', metal: 0.8, rough: 0.3 });
    await beam.physics({ type: 'static' });
    let prev: Actor3D = beam;
    for (let i = 0; i < 8; i++) {
      const link = this.capsule(cx, cy - 0.45 - i * 0.6, cz, 0.12, 0.35, { color: '#c0c6cc', metal: 0.9, rough: 0.25 });
      await link.physics({ density: 2 });
      await this.join(link, prev, 'ball', { at: { x: cx, y: cy - 0.15 - i * 0.6, z: cz } });
      prev = link;
    }
    const weight = this.sphere(cx, cy - 5.2, cz, 0.45, { color: '#ff4d6d', metal: 0.3 });
    await weight.physics({ density: 3 });
    await this.join(weight, prev, 'ball', { at: { x: cx, y: cy - 4.75, z: cz } });

    // A wrecking ball on a rope next to the crate tower (button "Swing").
    const wx = 8, wz = -1, wy = hill(wx, wz) + 9;
    const crane = this.box(wx, wy, wz, { x: 0.5, y: 0.5, z: 0.5 }, { color: '#ffb347' });
    await crane.physics({ type: 'static' });
    const pole = this.box(wx + 2, (wy + hill(wx + 2, wz)) / 2, wz, { x: 0.4, y: wy - hill(wx + 2, wz), z: 0.4 }, { color: '#ffb347' });
    await pole.physics({ type: 'static' });
    const arm = this.box(wx + 1, wy, wz, { x: 2.2, y: 0.3, z: 0.3 }, { color: '#ffb347' });
    await arm.physics({ type: 'static' });
    const ball = this.sphere(wx, wy - 5, wz, 0.9, { color: '#33333d', metal: 0.9, rough: 0.35 });
    this.wreck = await ball.physics({ density: 6 });
    await this.join(ball, crane, 'rope', { length: 5 });

    // A lift: a platform on a slider that goes up and down by itself.
    const lx = 22, lz = -12, ly = hill(lx, lz) + 0.4;
    const lift = this.box(lx, ly, lz, { x: 3, y: 0.3, z: 3 }, { color: '#3ee6b0', rough: 0.4 });
    await lift.physics({ density: 3 });
    this.lift = await this.join(lift, null, 'slider', { axis: 'y', limits: [0, 5] });
    let up = true;
    this.every(4, () => { this.lift.moveTo(up ? 5 : 0, 4); up = !up; });
    this.lift.moveTo(0, 4);

    // A car with springy wheels (C to get in and out).
    this.myCar = await this.car(14, hill(14, 20) + 1.5, 20, { color: '#ff5a3c' });
    this.myCar.body.ry = 180;
  }

  say(text: string) {
    this.status.textContent = text;
    this.after(1.6, () => { if (this.status.textContent === text) this.status.textContent = ''; });
  }

  async throwBall() {
    const r = this.pointerRay();
    const b = this.sphere(r.origin.x + r.dir.x * 1.5, r.origin.y + r.dir.y * 1.5, r.origin.z + r.dir.z * 1.5, 0.35,
      { color: ['#ff4d6d', '#3ee6b0', '#4d8bff', '#ffd23f'][this.balls.length % 4], metal: 0.2, rough: 0.3 });
    const body = await b.physics({ bounce: 0.5, density: 3, fast: true });
    body.setVelocity(r.dir.x * 26, r.dir.y * 26 + 2, r.dir.z * 26);
    this.balls.push(b);
    if (this.balls.length > 40) this.balls.shift()!.destroy();
  }

  toggleDrive() {
    this.driving = !this.driving;
    this.camera.follow(this.driving ? this.myCar.body : this.player, this.driving ? { distance: 9, height: 4, smooth: 0.1, behind: true } : { distance: 11, height: 6, smooth: 0.08 });
    this.say(this.driving ? '🚗 Driving: arrows steer, Space brakes, R flips' : '🦁 Walking again');
  }

  update() {
    if (this.input.wasPressed('KeyC')) this.toggleDrive();
    const ax = this.input.axisX(), az = this.input.axisY();
    if (this.driving) {
      if (this.input.isDown('Space')) this.myCar.brake(); else this.myCar.drive(-az, ax);
      if (this.input.wasPressed('KeyR')) this.myCar.flip();
      this.body.setVelocity(0, this.body.velocity.y, 0);
      if (this.input.pointer.pressed && (this.input.pointer.y > 0)) void this.throwBall();
      return;
    }
    this.myCar.drive(0, 0);
    // Walk: set the speed directly, keep the falling speed from physics.
    const v = this.body.velocity;
    this.body.setVelocity(ax * 7, v.y, az * 7);
    if (this.input.wasPressed('Space') && this.body.onGround) this.body.push(0, 7, 0);
    if (this.input.pointer.pressed && (this.input.pointer.y > 0)) void this.throwBall();
    if (this.player.y < -20) { this.player.moveTo(0, 6, 10); this.body.setVelocity(0, 0, 0); }
  }

  buttons() {
    const box = document.getElementById('buttons')!;
    const add = (label: string, fn: (b: HTMLButtonElement) => void) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.dataset.feature = label;
      b.onclick = (e) => { e.stopPropagation(); fn(b); };
      box.appendChild(b);
    };
    add('Rain of balls', async () => {
      for (let i = 0; i < 30; i++) {
        const b = this.sphere(rand(-6, 14), 14 + rand(0, 8), rand(-12, 4), rand(0.25, 0.5), { color: ['#ff4d6d', '#3ee6b0', '#4d8bff', '#ffd23f'][i % 4] });
        await b.physics({ bounce: 0.6 });
        this.balls.push(b);
      }
    });
    add('Drive the car (C)', () => this.toggleDrive());
    add('Open door', (b) => { b.classList.toggle('on'); this.door.moveTo(b.classList.contains('on') ? 95 : 0, 2); });
    add('Swing', () => this.wreck.push(0, 2, -18));
    add('Low gravity', (b) => { b.classList.toggle('on'); this.phys.gravity = b.classList.contains('on') ? 2 : 9.81; });
    add('Show shapes', (b) => { b.classList.toggle('on'); this.phys.debug(b.classList.contains('on')); });
    add('Restart', () => void this.game.go(Playground));
  }
}

// Add ?renderer=webgpu to the address to try the WebGPU renderer.
const game = new Game3D({ renderer: (new URLSearchParams(location.search).get('renderer') ?? undefined) as 'webgpu' | 'webgl' | 'auto' | undefined });
(window as any).roarGame = game;
game.start(Playground);
