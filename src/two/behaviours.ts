/**
 * Ready-made behaviours (like Construct and GDevelop): platformer, eightDirection, bullet, wrap, fade.
 * Downloaded the first time a game calls actor.behave().
 * @internal
 */
import type { Actor, Behaviour, BehaviourName } from '../Actor';
import type { Scene } from '../Scene';
import type { TileMap } from '../types2d';

interface Box { left: number; right: number; top: number; bottom: number }

/** Everything that blocks movement: solid tiles and actors tagged 'solid'. */
function blockers(scene: Scene, self: Actor, b: Box): Box[] {
  const out: Box[] = [];
  for (const m of scene.maps as TileMap[]) {
    const s = m.size;
    const c0 = Math.floor((b.left - m.x) / s), c1 = Math.floor((b.right - 1e-6 - m.x) / s);
    const r0 = Math.floor((b.top - m.y) / s), r1 = Math.floor((b.bottom - 1e-6 - m.y) / s);
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const x = m.x + c * s, y = m.y + r * s;
        if (m.isSolidAt(x + s / 2, y + s / 2)) out.push({ left: x, right: x + s, top: y, bottom: y + s });
      }
  }
  for (const a of scene.withTag('solid')) {
    if (a === self) continue;
    const box = boxOf(a);
    if (box.left < b.right && box.right > b.left && box.top < b.bottom && box.bottom > b.top) out.push(box);
  }
  return out;
}

function boxOf(a: Actor, x = a.x, y = a.y): Box {
  const hw = a.width / 2, hh = a.height / 2;
  return { left: x - hw, right: x + hw, top: y - hh, bottom: y + hh };
}

/** Move along one axis and stop at the first solid thing. Returns true if something was hit. */
export function moveAxis(scene: Scene, a: Actor, d: number, axis: 'x' | 'y'): boolean {
  if (!d) return false;
  // Move in small steps so fast actors cannot jump through thin walls.
  const maxStep = Math.max(4, Math.min(a.width, a.height) / 2);
  const steps = Math.ceil(Math.abs(d) / maxStep);
  const part = d / steps;
  for (let i = 0; i < steps; i++) {
    const nx = axis === 'x' ? a.x + part : a.x;
    const ny = axis === 'y' ? a.y + part : a.y;
    const box = boxOf(a, nx, ny);
    const hits = blockers(scene, a, box);
    if (!hits.length) {
      a.x = nx;
      a.y = ny;
      continue;
    }
    if (axis === 'x') a.x = part > 0 ? Math.min(...hits.map((h) => h.left)) - a.width / 2 : Math.max(...hits.map((h) => h.right)) + a.width / 2;
    else a.y = part > 0 ? Math.min(...hits.map((h) => h.top)) - a.height / 2 : Math.max(...hits.map((h) => h.bottom)) + a.height / 2;
    return true;
  }
  return false;
}

/** Is the actor standing on something? */
function touchingBelow(scene: Scene, a: Actor): boolean {
  const b = boxOf(a);
  return blockers(scene, a, { left: b.left + 0.5, right: b.right - 0.5, top: b.bottom, bottom: b.bottom + 1 }).length > 0;
}

function animate(a: Actor, name: string): void {
  const any = a as any;
  if (typeof any.play === 'function' && any.animations?.includes(name)) any.play(name);
}

function hasAnim(a: Actor, name: string): boolean {
  return !!(a as any).animations?.includes(name);
}

abstract class Base implements Behaviour {
  enabled = true;
  abstract readonly name: BehaviourName;
  abstract readonly moves: boolean;
  constructor(protected a: Actor, public options: Record<string, any>) {}
  abstract update(dt: number): void;
  stop(): void {
    const i = this.a.behaviours.indexOf(this);
    if (i >= 0) this.a.behaviours.splice(i, 1);
  }
  protected get scene(): Scene { return this.a.scene; }
}

/** Run, jump and fall, landing on solid tiles and solid actors. */
class Platformer extends Base {
  readonly name = 'platformer' as const;
  readonly moves = true;
  private coyote = 0;
  private buffer = 0;
  private jumpsLeft = 0;

  constructor(a: Actor, o: Record<string, any>) {
    super(a, { speed: 250, jump: 520, gravity: 1400, maxFall: 900, accel: 2400, friction: 2800, jumps: 1, coyote: 0.1, buffer: 0.12, controls: true, animate: true, ...o });
  }

  /** Jump now (for touch buttons or your own keys). */
  jump(): void {
    this.buffer = this.options.buffer || 0.0001;
  }

  update(dt: number): void {
    const o = this.options, a = this.a, input = this.scene.input;
    let dir = 0;
    if (o.controls) {
      dir = input.axisX();
      if (input.wasPressed('jump')) this.jump();
      if (!input.isDown('jump') && a.vy < 0 && !a.onGround) a.vy = Math.max(a.vy, -o.jump * 0.45); // short hop when let go
    }
    // Run left and right.
    if (dir) {
      a.vx += dir * (o.accel || Infinity) * dt;
      a.vx = Math.max(-o.speed, Math.min(o.speed, a.vx));
      if (!o.accel) a.vx = dir * o.speed;
    } else {
      const f = (o.friction || Infinity) * dt;
      a.vx = Math.abs(a.vx) <= f ? 0 : a.vx - Math.sign(a.vx) * f;
    }
    // Jump (with a little forgiveness at ledges).
    this.coyote = a.onGround ? o.coyote : this.coyote - dt;
    this.buffer -= dt;
    if (a.onGround) this.jumpsLeft = o.jumps;
    if (this.buffer > 0) {
      if (this.coyote > 0) {
        a.vy = -o.jump;
        this.coyote = 0;
        this.buffer = 0;
        this.jumpsLeft = o.jumps - 1;
      } else if (this.jumpsLeft > 0 && !a.onGround) {
        a.vy = -o.jump;
        this.buffer = 0;
        this.jumpsLeft--;
      }
    }
    // Fall.
    a.vy = Math.min(a.vy + o.gravity * dt, o.maxFall);
    if (moveAxis(this.scene, a, a.vx * dt, 'x')) a.vx = 0;
    const hitY = moveAxis(this.scene, a, a.vy * dt, 'y');
    if (hitY) a.vy = 0;
    a.onGround = (hitY && a.vy === 0 && touchingBelow(this.scene, a)) || (a.vy >= 0 && touchingBelow(this.scene, a));

    if (o.animate) {
      if (dir) a.flipX = dir < 0;
      if (!a.onGround) animate(a, a.vy < 0 || !hasAnim(a, 'fall') ? 'jump' : 'fall');
      else animate(a, Math.abs(a.vx) > 5 && hasAnim(a, 'run') ? 'run' : 'idle');
    }
  }
}

/** Move in eight directions (top-down games, mazes). */
class EightDirection extends Base {
  readonly name = 'eightDirection' as const;
  readonly moves = true;
  constructor(a: Actor, o: Record<string, any>) {
    super(a, { speed: 200, controls: true, collide: true, rotate: false, animate: true, ...o });
  }
  update(dt: number): void {
    const o = this.options, a = this.a, input = this.scene.input;
    if (o.controls) {
      let x = input.axisX(), y = input.axisY();
      const len = Math.hypot(x, y);
      if (len > 1) { x /= len; y /= len; }
      a.vx = x * o.speed;
      a.vy = y * o.speed;
    }
    if (o.collide) {
      if (moveAxis(this.scene, a, a.vx * dt, 'x')) a.vx = 0;
      if (moveAxis(this.scene, a, a.vy * dt, 'y')) a.vy = 0;
    } else {
      a.x += a.vx * dt;
      a.y += a.vy * dt;
    }
    const moving = Math.abs(a.vx) + Math.abs(a.vy) > 1;
    if (moving && o.rotate) a.rotation = Math.atan2(a.vy, a.vx);
    if (o.animate) {
      if (a.vx && !o.rotate) a.flipX = a.vx < 0;
      animate(a, moving && hasAnim(a, 'walk') ? 'walk' : moving && hasAnim(a, 'run') ? 'run' : 'idle');
    }
  }
}

/** Fly in a straight line (bullets, arrows, cars). */
class Bullet extends Base {
  readonly name = 'bullet' as const;
  readonly moves = true;
  constructor(a: Actor, o: Record<string, any>) {
    super(a, { speed: 400, gravity: 0, bounce: false, collide: true, destroyOffScreen: true, ...o });
    const angle = (this.options.angle ?? (a.rotation * 180) / Math.PI) * (Math.PI / 180);
    a.vx = Math.cos(angle) * this.options.speed;
    a.vy = Math.sin(angle) * this.options.speed;
  }
  update(dt: number): void {
    const o = this.options, a = this.a;
    a.vy += o.gravity * dt;
    if (o.collide) {
      const hx = moveAxis(this.scene, a, a.vx * dt, 'x');
      const hy = moveAxis(this.scene, a, a.vy * dt, 'y');
      if (hx || hy) {
        if (!o.bounce) return a.destroy();
        if (hx) a.vx = -a.vx;
        if (hy) a.vy = -a.vy;
      }
    } else {
      a.x += a.vx * dt;
      a.y += a.vy * dt;
    }
    if (o.gravity || o.bounce) a.rotation = Math.atan2(a.vy, a.vx);
    if (o.destroyOffScreen) {
      const p = this.scene.camera.toScreen(a.x, a.y);
      const m = 100 + Math.max(a.width, a.height);
      if (p.x < -m || p.y < -m || p.x > this.scene.width + m || p.y > this.scene.height + m) a.destroy();
    }
  }
}

/** Leave one side of the screen, come back on the other (like Asteroids). */
class Wrap extends Base {
  readonly name = 'wrap' as const;
  readonly moves = false;
  constructor(a: Actor, o: Record<string, any>) {
    super(a, o);
  }
  update(): void {
    const a = this.a;
    const area = this.options.area ?? { x: 0, y: 0, width: this.scene.width, height: this.scene.height };
    const hw = a.width / 2, hh = a.height / 2;
    if (a.x < area.x - hw) a.x = area.x + area.width + hw;
    else if (a.x > area.x + area.width + hw) a.x = area.x - hw;
    if (a.y < area.y - hh) a.y = area.y + area.height + hh;
    else if (a.y > area.y + area.height + hh) a.y = area.y - hh;
  }
}

/** Fade out (and remove) after a while — sparks, messages, footprints. */
class Fade extends Base {
  readonly name = 'fade' as const;
  readonly moves = false;
  private t = 0;
  private start: number;
  constructor(a: Actor, o: Record<string, any>) {
    super(a, { after: 0, duration: 1, destroy: true, ...o });
    this.start = a.alpha;
  }
  update(dt: number): void {
    const o = this.options;
    this.t += dt;
    const k = Math.min(Math.max((this.t - o.after) / Math.max(o.duration, 0.0001), 0), 1);
    this.a.alpha = this.start * (1 - k);
    if (k >= 1) {
      if (o.destroy) this.a.destroy();
      else this.stop();
    }
  }
}

const KINDS: Record<BehaviourName, new (a: Actor, o: Record<string, any>) => Base> = {
  platformer: Platformer,
  eightDirection: EightDirection,
  bullet: Bullet,
  wrap: Wrap,
  fade: Fade,
};

export function makeBehaviour(a: Actor, name: BehaviourName, options: Record<string, any>): Behaviour {
  const Kind = KINDS[name];
  if (!Kind) throw new Error(`[Roar.js] No behaviour called "${name}". Try: ${Object.keys(KINDS).join(', ')}.`);
  const b = new Kind(a, options);
  // Only one behaviour can move the actor at a time: the newest one wins.
  if (b.moves) for (const old of [...a.behaviours]) if (old.moves) old.stop();
  a.behaviours.push(b);
  return b;
}
