/**
 * Featherfall — a flight game made with Roar.js.
 * Glide down Amber Vale, collect the feathers and reach the beacon.
 *
 * An original game: its code, world and bird were written for Roar's own 3D renderer.
 * Inspired by Aerie by gokayfem (https://github.com/gokayfem), a flight game made with Three.js.
 *
 * Steer: drag with the mouse or a finger, arrow keys or WASD, or a controller's left stick.
 * Flap: Space (A on a controller). Fast flight: Shift (right trigger). Pause: Esc (Start).
 */
import { Game3D, Scene3D, type Actor3D } from 'roar-engine/3d';

const DEG = Math.PI / 180;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------------------------------------------------------------------------------------------
// The valley: a winding river between hills, 840 m from the start to the beacon.
// ---------------------------------------------------------------------------------------------
const WORLD = 1000;            // the land is a square this wide (metres)
const START_Z = 400, END_Z = -440;
const ROUTE = START_Z - END_Z;
const FEATHERS = 24;

/** Where the river is (x) at a given z. */
const riverX = (z: number) => Math.sin(z * 0.011) * 62 + Math.sin(z * 0.027 + 1.3) * 18;

/** Smooth random hills (value noise, written for this game). */
function hash(x: number, z: number) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise(x: number, z: number) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const fx = x - xi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  return lerp(lerp(hash(xi, zi), hash(xi + 1, zi), u), lerp(hash(xi, zi + 1), hash(xi + 1, zi + 1), u), v);
}
function landHeight(x: number, z: number) {
  const d = Math.abs(x - riverX(z));
  const wall = clamp((d - 14) / 95, 0, 1);
  const rise = wall * wall * (3 - 2 * wall);
  const hills = noise(x * 0.012, z * 0.012) * 26 + noise(x * 0.045, z * 0.045) * 7;
  const bed = -2.2 * (1 - clamp(d / 14, 0, 1));
  return bed + 1.2 + rise * (34 + hills) + noise(x * 0.09, z * 0.09) * 1.4 * (0.3 + rise);
}

// ---------------------------------------------------------------------------------------------
// Settings (kept in this browser) and what the player is asking for right now.
// ---------------------------------------------------------------------------------------------
interface Settings { invertMouse: boolean; invertStick: boolean }
const settings: Settings = { invertMouse: false, invertStick: false };
try {
  Object.assign(settings, JSON.parse(localStorage.getItem('featherfall.settings') ?? '{}'));
} catch { /* private mode: the defaults are used */ }
function saveSettings() {
  try { localStorage.setItem('featherfall.settings', JSON.stringify(settings)); } catch { /* not saved, still works */ }
}

/** Drag steering: where the mouse or finger is, measured from where it went down (-1 to 1). */
const drag = { on: false, touch: false, x: 0, y: 0, ox: 0, oy: 0 };
/** On-screen buttons for touch screens. */
const touchKeys = { flap: false, fast: false };
let padStartWas = false;

type FlightState = 'Glide' | 'Climb' | 'Dive' | 'Flap' | 'Boost';

// ---------------------------------------------------------------------------------------------
// The game scene
// ---------------------------------------------------------------------------------------------
class Vale extends Scene3D {
  // The bird is three nested parts, so turning, tilting and banking stay independent.
  private bird!: Actor3D;      // position and heading
  private tilt!: Actor3D;      // nose up or down
  private bank!: Actor3D;      // lean into turns
  private wingL!: Actor3D;
  private wingR!: Actor3D;
  private feathers: Actor3D[] = [];
  private beacon!: Actor3D;

  private heading = 0;         // degrees; 0 looks along -z
  private pitch = 0;           // degrees; positive is nose up
  private roll = 0;
  private speed = 15;
  private lift = 0;            // extra upward speed from a flap
  private flapClock = 0;       // seconds since the last flap
  private stamina = 1;
  private wing = 0;            // wing beat phase
  private camPos = { x: 0, y: 0, z: 0 };
  state: FlightState = 'Glide';
  found = 0;
  elapsed = 0;
  done = false;

  async create() {
    await this.realSky({ time: 'golden', clouds: 0.5, haze: 0.5 });
    this.fog('#f2c9a2', 90, 520);
    this.terrain(WORLD, landHeight, { color: '#6f9a4a', rock: '#8a7a66', rough: 1 }, 200);
    await this.water(WORLD, { color: '#2f7fa0', y: 0.25, waves: 0.6 });
    this.plantTrees();
    this.makeBird();
    this.placeFeathers();

    const bx = riverX(END_Z);
    this.beacon = this.cylinder(bx, landHeight(bx, END_Z) + 30, END_Z, 1.1, 60, { color: '#ffd9a0', glow: '#ffb060', glowStrength: 1.6, opacity: 0.55, shadows: false });
    const top = this.ring(bx, 26, END_Z, 9, 0.35, { color: '#ffe2b0', glow: '#ffb060', glowStrength: 1.4, shadows: false });
    top.rx = 90; top.spin.z = 20;

    this.reset();
  }

  private plantTrees() {
    // Deterministic places, so the valley is the same on every visit.
    let n = 0;
    for (let i = 0; i < 1200 && n < 150; i++) {
      const x = (hash(i, 7) - 0.5) * (WORLD - 120);
      const z = (hash(i, 19) - 0.5) * (WORLD - 120);
      const d = Math.abs(x - riverX(z));
      if (d < 20 || d > 150) continue;
      const y = landHeight(x, z);
      if (y < 1.2) continue;
      const h = 7 + hash(i, 31) * 9;
      const green = ['#3f7d3a', '#4f8f3f', '#356c3d', '#6d9440'][i % 4];
      this.cylinder(x, y + h * 0.18, z, 0.35 + h * 0.02, h * 0.4, { color: '#6b4a32', rough: 1 });
      this.cone(x, y + h * 0.62, z, h * 0.26, h * 0.8, { color: green, rough: 1 });
      n++;
    }
  }

  private makeBird() {
    const cream = { color: '#f6e7cf', rough: 0.7 }, amber = { color: '#f65602', rough: 0.6 }, peach = { color: '#fe9c53', rough: 0.6 }, dark = { color: '#3a2418', rough: 0.8 };
    const body = this.capsule(0, 0, 0, 0.34, 0.9, cream); body.rx = 90;
    const head = this.sphere(0, 0.16, -0.78, 0.27, cream);
    const beak = this.cone(0, 0.12, -1.1, 0.09, 0.26, { color: '#ffb23f', rough: 0.5 }); beak.rx = -90;
    const eyeL = this.sphere(-0.16, 0.24, -0.92, 0.05, dark), eyeR = this.sphere(0.16, 0.24, -0.92, 0.05, dark);
    const tail = this.box(0, 0.02, 0.95, 1, peach); tail.stretch(0.55, 0.06, 0.8);
    const tailTip = this.box(0, 0.02, 1.4, 1, amber); tailTip.stretch(0.75, 0.05, 0.35);
    const wing = (side: 1 | -1) => {
      const inner = this.box(side * 0.75, 0, 0, 1, peach); inner.stretch(1.3, 0.07, 0.85);
      const outer = this.box(side * 1.85, 0, 0.1, 1, amber); outer.stretch(1.1, 0.05, 0.6);
      const tip = this.box(side * 2.55, 0, 0.22, 1, dark); tip.stretch(0.5, 0.04, 0.36);
      return this.group(side * 0.25, 0.08, -0.05, inner, outer, tip);
    };
    this.wingL = wing(-1); this.wingR = wing(1);
    this.bank = this.group(0, 0, 0, body, head, beak, eyeL, eyeR, tail, tailTip, this.wingL, this.wingR);
    this.tilt = this.group(0, 0, 0, this.bank);
    this.bird = this.group(0, 0, 0, this.tilt);
    this.bank.scale = 1.25;
  }

  private placeFeathers() {
    for (const f of this.feathers) f.destroy();
    this.feathers = [];
    for (let i = 0; i < FEATHERS; i++) {
      const z = START_Z - 45 - (i / FEATHERS) * (ROUTE - 80);
      const x = riverX(z) + Math.sin(i * 1.7) * 9;
      const y = 9 + (Math.sin(i * 0.9) * 0.5 + 0.5) * 16;
      const quill = this.sphere(0, 0, 0, 0.5, { color: '#ffe9c4', glow: '#ffb060', glowStrength: 1.3, shadows: false });
      quill.stretch(0.22, 1.5, 0.75);
      const f = this.group(x, y, z, quill);
      f.spin.y = 120; f.rz = 20;
      f.hitRadius(2.6);
      this.feathers.push(f);
    }
  }

  reset() {
    this.heading = 0; this.pitch = 0; this.roll = 0; this.speed = 15; this.lift = 0; this.stamina = 1;
    this.found = 0; this.elapsed = 0; this.done = false; this.state = 'Glide';
    const x = riverX(START_Z);
    this.bird.moveTo(x, 22, START_Z);
    this.camPos = { x, y: 26, z: START_Z + 10 };
    this.placeFeathers();
    this.aimCamera(1);
    hud.feathers(0);
  }

  /** What the player asks for: steer (-1 left to 1 right), climb (-1 dive to 1 climb), flap and fast. */
  private read() {
    let steer = this.input.axisX();
    let climb = (this.input.isDown('ArrowUp') || this.input.isDown('KeyW') ? 1 : 0) - (this.input.isDown('ArrowDown') || this.input.isDown('KeyS') ? 1 : 0);
    let flap = this.input.isDown('Space');
    let fast = this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight');

    if (drag.on) {
      steer += drag.x;
      // Dragging up climbs; the invert settings swap it (one for the mouse, one for touch and controllers).
      const flip = drag.touch ? settings.invertStick : settings.invertMouse;
      climb += flip ? -drag.y : drag.y;
    }
    flap ||= touchKeys.flap; fast ||= touchKeys.fast;

    const pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p && p.connected);
    if (pad) {
      const dead = (v: number) => (Math.abs(v) < 0.15 ? 0 : v);
      steer += dead(pad.axes[0] ?? 0);
      const y = dead(pad.axes[1] ?? 0);              // pushing the stick forward gives a negative number
      climb += settings.invertStick ? y : -y;
      flap ||= !!pad.buttons[0]?.pressed;
      fast ||= !!(pad.buttons[7]?.pressed || pad.buttons[1]?.pressed);
      const start = !!pad.buttons[9]?.pressed;
      if (start && !padStartWas) ui.togglePause();
      padStartWas = start;
    }
    return { steer: clamp(steer, -1, 1), climb: clamp(climb, -1, 1), flap, fast };
  }

  update(frame: number) {
    // On a slow computer a frame can last a long time. The flight is worked out in small steps (1/30 s at most,
    // up to 4 a frame), so a dive never jumps through the ground and the game simply runs slower instead.
    const span = Math.min(frame, 4 / 30);
    const steps = Math.max(1, Math.ceil(span * 30));
    for (let i = 0; i < steps && !this.done; i++) this.fly(span / steps);
    this.aimCamera(span);
  }

  private fly(dt: number) {
    const want = this.read();
    this.elapsed += dt;
    this.flapClock += dt;

    // Turn, tilt and bank towards what was asked for.
    this.heading -= want.steer * 62 * dt;
    this.pitch = lerp(this.pitch, want.climb * 34, ease(4, dt));
    this.roll = lerp(this.roll, -want.steer * 38, ease(5, dt));

    // Speed: diving gains it, climbing spends it, and the air slowly brings it back to a glide.
    const fast = want.fast && this.stamina > 0.02;
    this.speed += (-11 * Math.sin(this.pitch * DEG) - 0.35 * (this.speed - 15) + (fast ? 16 : 0)) * dt;
    this.speed = clamp(this.speed, 7, 44);
    this.stamina = clamp(this.stamina + (fast ? -0.3 : 0.14) * dt, 0, 1);

    // Flapping: a push upwards a few times a second.
    const flapping = want.flap && this.flapClock > 0.42;
    if (flapping) { this.flapClock = 0; this.lift = 7.5; this.speed = Math.min(44, this.speed + 1.5); }
    this.lift = lerp(this.lift, 0, ease(2.2, dt));

    // Move.
    const p = this.pitch * DEG, h = this.heading * DEG;
    const fx = -Math.sin(h) * Math.cos(p), fy = Math.sin(p), fz = -Math.cos(h) * Math.cos(p);
    let x = this.bird.x + fx * this.speed * dt;
    let y = this.bird.y + (fy * this.speed + this.lift - 1.4) * dt;   // a glide always sinks a little
    let z = this.bird.z + fz * this.speed * dt;

    // The land, the water and the edge of the world push back gently.
    const floor = Math.max(landHeight(x, z), 0.25) + 1.3;
    if (y < floor) { y = lerp(y, floor + 0.4, ease(8, dt)); this.speed = Math.max(9, this.speed - 14 * dt); this.pitch = Math.max(this.pitch, 6); }
    y = Math.min(y, 120);
    const edge = WORLD / 2 - 40;
    if (Math.abs(x) > edge || Math.abs(z) > edge) {
      const home = Math.atan2(-(riverX(z) - x), -(clamp(z, -edge + 60, edge - 60) - z)) / DEG;
      let turn = home - this.heading; turn = ((turn + 540) % 360) - 180;
      this.heading += clamp(turn, -120 * dt, 120 * dt);
      x = clamp(x, -edge - 6, edge + 6); z = clamp(z, -edge - 6, edge + 6);
    }
    this.bird.moveTo(x, y, z);
    this.bird.ry = this.heading; this.tilt.rx = this.pitch; this.bank.rz = this.roll;

    // Wings: slow beats in a glide, strong ones when flapping.
    const beat = this.flapClock < 0.4 ? 1 : 0.16;
    this.wing += dt * (this.flapClock < 0.4 ? 16 : 3);
    const up = Math.sin(this.wing) * 34 * beat + 6;
    this.wingL.rz = -up; this.wingR.rz = up;

    // Feathers and the beacon.
    for (let i = this.feathers.length - 1; i >= 0; i--) {
      const f = this.feathers[i];
      if (f.distanceTo(this.bird) < 2.8) {
        this.burst(f.x, f.y, f.z, '#ffd08a', 18);
        f.destroy(); this.feathers.splice(i, 1);
        hud.feathers(++this.found);
      }
    }
    if (z < END_Z + 12 && Math.hypot(x - this.beacon.x, z - END_Z) < 26) { this.done = true; ui.finish(this.found, this.elapsed); }

    const st: FlightState = fast ? 'Boost' : this.flapClock < 0.4 ? 'Flap' : this.pitch > 8 ? 'Climb' : this.pitch < -8 ? 'Dive' : 'Glide';
    if (st !== this.state) { this.state = st; hud.state(st); }
    hud.frame(this.speed, this.stamina, clamp((START_Z - z) / ROUTE, 0, 1));
  }

  /** A chase camera: behind and above the bird, wider when fast. */
  private aimCamera(dt: number) {
    const h = this.heading * DEG;
    const bx = this.bird.x, by = this.bird.y, bz = this.bird.z;
    const back = 7.6 + (this.speed - 15) * 0.12;
    const tx = bx + Math.sin(h) * back, ty = by + 3.1 - this.pitch * 0.045, tz = bz + Math.cos(h) * back;
    const k = dt >= 1 ? 1 : ease(5, dt);
    this.camPos.x = lerp(this.camPos.x, tx, k); this.camPos.y = lerp(this.camPos.y, Math.max(ty, landHeight(tx, tz) + 1.5), k); this.camPos.z = lerp(this.camPos.z, tz, k);
    this.camera.fov = lerp(this.camera.fov, 58 + (this.speed - 15) * 0.55, ease(3, Math.min(dt, 0.1)));
    this.camera.moveTo(this.camPos.x, this.camPos.y, this.camPos.z).lookAt(bx - Math.sin(h) * 7, by + 0.8 + this.pitch * 0.06, bz - Math.cos(h) * 7);
  }
}

// ---------------------------------------------------------------------------------------------
// The page round the game: HUD, pause window, settings, touch buttons
// ---------------------------------------------------------------------------------------------
const hud = {
  feathers(n: number) { $('count').textContent = `${n} / ${FEATHERS}`; },
  state(s: FlightState) { $('state').textContent = s; },
  frame(speed: number, stamina: number, progress: number) {
    $('speed').textContent = String(Math.round(speed * 3.6));
    $('stamina').style.transform = `scaleX(${stamina.toFixed(3)})`;
    $('progress').style.transform = `scaleX(${progress.toFixed(4)})`;
    $('distance').textContent = `${(progress * ROUTE / 1000).toFixed(2)} / ${(ROUTE / 1000).toFixed(2)} km`;
  },
};

let game: Game3D | undefined;
const scene = () => game?.scene as Vale | undefined;

const ui = {
  playing: false,
  show(id: 'title' | 'pause' | 'finish' | null) {
    for (const p of ['title', 'pause', 'finish']) $(p).hidden = p !== id;
    this.playing = id === null;
    if (game) game.paused = !this.playing;
    document.body.classList.toggle('playing', this.playing);
    if (id) ($(id).querySelector('button') as HTMLElement | null)?.focus();
    else $('game').focus();
  },
  togglePause() {
    if (!game || !$('title').hidden || !$('finish').hidden) return;
    this.show(this.playing ? 'pause' : null);
  },
  finish(found: number, seconds: number) {
    $('result').textContent = `${found} of ${FEATHERS} feathers in ${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
    this.show('finish');
  },
};

function toggleButton(id: string, key: keyof Settings) {
  const b = $(id);
  const paint = () => b.setAttribute('aria-pressed', String(settings[key]));
  b.addEventListener('click', () => { settings[key] = !settings[key]; saveSettings(); paint(); });
  paint();
}
toggleButton('invert-mouse', 'invertMouse');
toggleButton('invert-stick', 'invertStick');

$('begin').addEventListener('click', () => ui.show(null));
$('resume').addEventListener('click', () => ui.show(null));
$('pause-btn').addEventListener('click', () => ui.togglePause());
$('controls').addEventListener('click', () => { if (game) ui.show('pause'); });
for (const id of ['restart', 'again']) $(id).addEventListener('click', () => { scene()?.reset(); ui.show(null); });
$('full').addEventListener('click', () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.().catch(() => undefined); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); ui.togglePause(); } });
// Keys pressed on a button or link belong to that button (Space and Enter press it), not to the game.
addEventListener('keydown', (e) => { if (e.key !== 'Escape' && (e.target as HTMLElement | null)?.closest?.('button, a')) e.stopPropagation(); }, true);
document.addEventListener('visibilitychange', () => { if (document.hidden && ui.playing) ui.show('pause'); });

// Drag steering on the game itself (mouse, pen or finger).
const area = $('game');
const RANGE = 110; // pixels of drag for full steering
area.addEventListener('pointerdown', (e) => {
  if (!ui.playing) return;
  drag.on = true; drag.touch = e.pointerType === 'touch'; drag.ox = e.clientX; drag.oy = e.clientY; drag.x = drag.y = 0;
  area.setPointerCapture?.(e.pointerId);
});
area.addEventListener('pointermove', (e) => {
  if (!drag.on) return;
  drag.x = clamp((e.clientX - drag.ox) / RANGE, -1, 1);
  drag.y = clamp(-(e.clientY - drag.oy) / RANGE, -1, 1);
});
const endDrag = () => { drag.on = false; drag.x = drag.y = 0; };
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) area.addEventListener(ev, endDrag);
addEventListener('blur', () => { endDrag(); touchKeys.flap = touchKeys.fast = false; });

for (const [id, key] of [['touch-flap', 'flap'], ['touch-fast', 'fast']] as const) {
  const b = $(id);
  const set = (on: boolean) => (e: Event) => { e.preventDefault(); touchKeys[key] = on; b.classList.toggle('held', on); };
  b.addEventListener('pointerdown', set(true));
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, set(false));
}

// Start.
(async () => {
  try {
    game = new Game3D({ parent: area });
    await game.start(Vale);
    game.paused = true;
    (window as unknown as { roarGame: Game3D }).roarGame = game;
    $('loading').hidden = true;
    ui.show('title');
  } catch (e) {
    $('loading').textContent = `Featherfall could not start: ${String((e as Error)?.message ?? e).replace('[Roar.js] ', '')}`;
  }
})();
