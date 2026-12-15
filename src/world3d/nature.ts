/**
 * Living nature for film-look scenes: grass that waves in the wind, falling leaves and cloth (flags, banners,
 * curtains, sails). Downloaded the first time a game uses one of them.
 * @internal
 */
import { mat4, quat, Vec3, colorToLinear } from '../engine3d/math';
import { Geometry, InstancedMesh, Mesh, StandardMaterial, Texture } from '../engine3d/scene';
import { Actor3D, type Vec3Like } from './Actor3D';
import type { Scene3D } from './Scene3D';

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export interface GrassOptions {
  /** Optional generator returning numbers in [0, 1) for repeatable placement. */
  random?: () => number;
  /** Middle of the grass patch (default 0, 0). */
  centre?: { x: number; z: number };
  /** Size of the patch in metres: one number (square) or width and depth (default 40). */
  area?: number | { x: number; z: number };
  /** Number of blades (default 20000). */
  count?: number;
  /** Blade height in metres (default 0.45). */
  height?: number;
  /** Colour at the root and at the tip. */
  color?: number | string;
  tip?: number | string;
  /** How much it waves (default 1). */
  wind?: number;
  /** Skip places where this returns false (paths, water). */
  where?: (x: number, z: number) => boolean;
}

/** One blade: a tapered strip that curves forward, darker at the root. */
function bladeGeometry(root: [number, number, number], tip: [number, number, number]): Geometry {
  const rows = [[0, 0.05, 0], [0.35, 0.04, 0.03], [0.7, 0.025, 0.1]];
  const pos: number[] = [], col: number[] = [], nor: number[] = [];
  const shade = (h: number) => [0, 1, 2].map((k) => root[k] + (tip[k] - root[k]) * h);
  for (const [h, w, z] of rows) {
    pos.push(-w, h, z, w, h, z);
    col.push(...shade(h), 1, ...shade(h), 1);
    nor.push(0, 0.9, 0.44, 0, 0.9, 0.44);
  }
  pos.push(0, 1, 0.22); col.push(...shade(1), 1); nor.push(0, 0.9, 0.44);
  const index = new Uint16Array([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6]);
  const g = new Geometry(new Float32Array(pos), { normal: new Float32Array(nor), index });
  g.color = new Float32Array(col);
  g.colorSize = 4;
  return g;
}

export function makeGrass(scene: Scene3D, o: GrassOptions, own: (g: Geometry) => void): Actor3D {
  const random = o.random ?? Math.random;
  const rnd = (a: number, b: number) => a + random() * (b - a);
  const count = o.count ?? 20000;
  const area = typeof o.area === 'object' ? o.area : { x: o.area ?? 40, z: o.area ?? 40 };
  const c = o.centre ?? { x: 0, z: 0 };
  const h = o.height ?? 0.45;
  const geo = bladeGeometry(colorToLinear(o.color ?? '#2f6b2a') as [number, number, number], colorToLinear(o.tip ?? '#9ccc5a') as [number, number, number]);
  own(geo);
  const mat = new StandardMaterial();
  mat.vertexColors = true;
  mat.doubleSided = true;
  mat.roughness = 0.85;
  mat.sway = 0.22 * (o.wind ?? 1);
  const placed: number[] = [];
  for (let tries = 0; placed.length < count * 5 && tries < count * 4; tries++) {
    const x = c.x + (random() - 0.5) * area.x, z = c.z + (random() - 0.5) * area.z;
    if (o.where && !o.where(x, z)) continue;
    const y = scene.groundAt(x, z) ?? 0;
    placed.push(x, y, z, rnd(0.6, 1.4) * h, random() * Math.PI * 2);
  }
  const n = placed.length / 5;
  const mesh = new InstancedMesh(geo, mat, n);
  const m = mat4.create(), q = quat.create();
  for (let i = 0; i < n; i++) {
    const [x, y, z, s, yaw] = placed.slice(i * 5, i * 5 + 5);
    quat.fromEuler(q, rnd(-0.15, 0.15), yaw, rnd(-0.15, 0.15));
    mat4.compose(m, new Vec3(x, y - 0.02, z), q, new Vec3(s * 1.2, s, s));
    mesh.setMatrixAt(i, m);
    const v = rnd(0.8, 1.15);
    if (!mesh.instanceColor) mesh.instanceColor = new Float32Array(n * 3).fill(1);
    mesh.instanceColor.set([v * rnd(0.92, 1.05), v, v * rnd(0.85, 1)], i * 3);
  }
  const a = scene.add(new Actor3D(mesh));
  a.shadows(false, true);
  return a;
}

export interface LeavesOptions {
  /** Where they fall: the middle and size of the box they fall through. */
  centre?: Vec3Like;
  area?: Vec3Like;
  count?: number;
  /** Leaf colours (autumn by default). */
  colors?: (number | string)[];
  /** Leaf size in metres (default 0.12). */
  size?: number;
  /** Sideways push (default 1). */
  wind?: number;
}

export function makeLeaves(scene: Scene3D, o: LeavesOptions, own: (g: Geometry) => void): Actor3D {
  const count = o.count ?? 220;
  const c = o.centre ?? { x: 0, y: 6, z: 0 }, area = o.area ?? { x: 24, y: 10, z: 24 };
  const size = o.size ?? 0.12, wind = o.wind ?? 1;
  // A leaf: a pointed oval with a little fold down the middle.
  const geo = new Geometry(new Float32Array([0, 0, -1, -0.55, 0.06, -0.2, 0, 0.1, 0.1, 0.5, 0.06, -0.2, 0, 0, 1, -0.35, 0.04, 0.45, 0.35, 0.04, 0.45]),
    { index: new Uint16Array([0, 1, 2, 0, 2, 3, 2, 5, 4, 2, 4, 6, 1, 5, 2, 3, 2, 6]) });
  own(geo);
  const mat = new StandardMaterial();
  mat.doubleSided = true;
  mat.roughness = 0.7;
  const mesh = new InstancedMesh(geo, mat, count);
  const colors = o.colors ?? ['#d9822b', '#c4471f', '#e8b33a', '#9c3a1a', '#b5651d', '#8a9a2c'];
  const st = Array.from({ length: count }, (_, i) => {
    mesh.setColorAt(i, colors[i % colors.length]);
    return {
      p: new Vec3(c.x + (Math.random() - 0.5) * area.x, c.y + (Math.random() - 0.5) * area.y, c.z + (Math.random() - 0.5) * area.z),
      spin: new Vec3(rnd(-3, 3), rnd(-2, 2), rnd(-3, 3)), rot: new Vec3(rnd(0, 6), rnd(0, 6), rnd(0, 6)),
      fall: rnd(0.5, 1.1), phase: rnd(0, 6.28), rest: 0, s: size * rnd(0.7, 1.3),
    };
  });
  const m = mat4.create(), q = quat.create();
  const a = scene.add(new Actor3D(mesh));
  a.shadows(true, true);
  let t = 0;
  a.onUpdate = (dt) => {
    t += dt;
    for (let i = 0; i < count; i++) {
      const l = st[i];
      const ground = scene.groundAt(l.p.x, l.p.z);
      if (l.rest > 0) {
        l.rest -= dt;
        if (l.rest <= 0) { l.p.set(c.x + (Math.random() - 0.5) * area.x, c.y + area.y / 2, c.z + (Math.random() - 0.5) * area.z); }
      } else {
        // Flutter: the fall speed and the sideways drift swing back and forth, like a real leaf.
        const sw = Math.sin(t * 2.2 + l.phase);
        l.p.y -= l.fall * (0.75 + 0.5 * Math.abs(sw)) * dt;
        l.p.x += (sw * 0.9 + 0.6 * wind) * dt;
        l.p.z += (Math.cos(t * 1.7 + l.phase) * 0.6 + 0.25 * wind) * dt;
        l.rot.x += l.spin.x * dt; l.rot.y += l.spin.y * dt; l.rot.z += l.spin.z * dt;
        const floor = ground ?? c.y - area.y / 2;
        if (l.p.y <= floor + 0.02) { l.p.y = floor + 0.02; l.rot.x = 0; l.rot.z = 0; l.rest = rnd(2, 6); }
      }
      quat.fromEuler(q, l.rot.x, l.rot.y, l.rot.z);
      mat4.compose(m, l.p, q, new Vec3(l.s, l.s, l.s));
      mesh.setMatrixAt(i, m);
    }
  };
  return a;
}

export interface ClothOptions {
  /** Constraint passes per substep, 1 to 12. */
  iterations?: number;
  /** Velocity lost per 1/120 second, 0 to 1. */
  damping?: number;
  /** Width and height in metres (default 3 × 2). */
  width?: number;
  height?: number;
  /** Detail: points across (default 24); rows follow the shape. */
  detail?: number;
  color?: number | string;
  /** A picture on it (a flag, a banner): a web address, or a canvas you drew on. */
  texture?: string | HTMLCanvasElement | HTMLImageElement;
  /** Which points are held: 'left' (a flag on a pole), 'top' (a banner or curtain), 'corners' (top two corners) or 'none'. */
  pin?: 'left' | 'top' | 'corners' | 'none';
  /** Wind push (default 1). Change it any time with cloth.wind. */
  wind?: number;
  /** Turn the cloth around the up axis (degrees). */
  turn?: number;
  /** Actors it bumps into (as balls). */
  colliders?: Actor3D[];
}

/** A cloth: points joined by sticks, moved with Verlet steps. */
/** Live controls for a cloth made with scene.cloth(): its solver settings and its pinned points. */
export interface ClothControls {
  /** Constraint passes (1 to 12) and velocity lost per 1/120 second (0 to 1). */
  configure(iterations: number, damping: number): void;
  /** Pin or free one grid point (column and row from the top-left corner). */
  pin(column: number, row: number, held?: boolean): void;
}

/** @internal */
export class Cloth implements ClothControls {
  wind: number;
  windDir = new Vec3(1, 0, 0.35).normalize();
  private iterations = 4;
  private damping = .015;
  configure(iterations: number, damping: number) {
    if (!Number.isInteger(iterations) || iterations < 1 || iterations > 12 ||
        !Number.isFinite(damping) || damping < 0 || damping > 1) throw RangeError('Invalid cloth settings');
    this.iterations = iterations;
    this.damping = damping;
  }
  /** Pin or free one grid point without inheriting stale velocity. */
  pin(column: number, row: number, held = true) {
    if (!Number.isInteger(column) || !Number.isInteger(row) || column<0 || column>=this.cols || row<0 || row>=this.rows)
      throw RangeError('Invalid cloth point');
    const i = row*this.cols+column;
    this.pinned[i] = +held;
    this.prev.set(this.mesh.geometry.position.subarray(i*3,i*3+3), i*3);
  }
  private prev: Float32Array;
  private pinned: Uint8Array;
  private rest: { a: number; b: number; len: number }[] = [];
  private t = 0;
  constructor(readonly mesh: Mesh, private cols: number, private rows: number, pin: string, wind: number, private scene: Scene3D, private colliders: Actor3D[], private origin: Vec3) {
    const p = mesh.geometry.position;
    this.prev = new Float32Array(p);
    this.pinned = new Uint8Array(cols * rows);
    this.wind = wind;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if ((pin === 'left' && c === 0) || (pin === 'top' && r === 0) || (pin === 'corners' && r === 0 && (c === 0 || c === cols - 1))) this.pinned[i] = 1;
      const link = (j: number) => this.rest.push({ a: i, b: j, len: Math.hypot(p[i * 3] - p[j * 3], p[i * 3 + 1] - p[j * 3 + 1], p[i * 3 + 2] - p[j * 3 + 2]) });
      if (c < cols - 1) link(i + 1);
      if (r < rows - 1) link(i + cols);
      if (c < cols - 1 && r < rows - 1) { link(i + cols + 1); this.rest.push({ a: i + 1, b: i + cols, len: this.rest[this.rest.length - 1].len }); }
      if (c < cols - 2) link(i + 2); // bending
      if (r < rows - 2) link(i + cols * 2);
    }
  }

  step(dt: number): void {
    if (!Number.isFinite(dt) || dt<0) throw RangeError('Invalid cloth time');
    if (!dt) return;
    dt = Math.min(dt, 1 / 30);
    this.t += dt;
    const geo = this.mesh.geometry, p = geo.position, n = geo.normal!, prev = this.prev;
    const sub = Math.max(1,Math.ceil(120*dt)), h = dt / sub;
    const retain = (1-this.damping)**(120*h);
    for (let s = 0; s < sub; s++) {
      const gust = this.wind * (0.6 + 0.4 * Math.sin(this.t * 1.3) + 0.25 * Math.sin(this.t * 3.7));
      for (let i = 0; i < this.cols * this.rows; i++) {
        if (this.pinned[i]) continue;
        const k = i * 3;
        // Wind pushes hardest on parts that face it (the cloth's normal), with ripples.
        const ripple = 0.7 + 0.3 * Math.sin(this.t * 6 + (i % this.cols) * 0.5 + Math.floor(i / this.cols) * 0.3);
        const face = Math.abs(n[k] * this.windDir.x + n[k + 1] * this.windDir.y + n[k + 2] * this.windDir.z);
        const push = gust * (0.8 + 0.6 * face) * ripple * 9;
        const ax = this.windDir.x * push, ay = -9.81 + this.windDir.y * push, az = this.windDir.z * push;
        for (let a = 0; a < 3; a++) {
          const cur = p[k + a];
          const acc = a === 0 ? ax : a === 1 ? ay : az;
          p[k + a] += (cur - prev[k + a]) * retain + acc * h * h;
          prev[k + a] = cur;
        }
      }
      for (let it = 0; it < this.iterations; it++) {
        for (const { a, b, len } of this.rest) {
          const ka = a * 3, kb = b * 3;
          const dx = p[kb] - p[ka], dy = p[kb + 1] - p[ka + 1], dz = p[kb + 2] - p[ka + 2];
          const d = Math.hypot(dx, dy, dz) || 1e-6;
          const diff = (d - len) / d;
          const pa = this.pinned[a], pb = this.pinned[b];
          if (pa && pb) continue;
          const wa = pa ? 0 : pb ? 1 : 0.5, wb = pb ? 0 : pa ? 1 : 0.5;
          p[ka] += dx * diff * wa; p[ka + 1] += dy * diff * wa; p[ka + 2] += dz * diff * wa;
          p[kb] -= dx * diff * wb; p[kb + 1] -= dy * diff * wb; p[kb + 2] -= dz * diff * wb;
        }
        this.collide();
      }
    }
    geo.computeNormals();
    geo.computeBounds();
    geo.version++;
  }

  private collide(): void {
    const p = this.mesh.geometry.position, o = this.origin;
    for (let i = 0; i < this.cols * this.rows; i++) {
      if (this.pinned[i]) continue;
      const k = i * 3;
      const wx = p[k] + o.x, wy = p[k + 1] + o.y, wz = p[k + 2] + o.z;
      const g = this.scene.groundAt(wx, wz);
      if (g !== null && wy < g + 0.02) p[k + 1] = g + 0.02 - o.y;
      for (const a of this.colliders) {
        if (!a.alive) continue;
        const r = a.radius + 0.04;
        const dx = wx - a.x, dy = wy - a.y, dz = wz - a.z, d = Math.hypot(dx, dy, dz);
        if (d < r && d > 1e-5) { const f = r / d; p[k] = a.x + dx * f - o.x; p[k + 1] = a.y + dy * f - o.y; p[k + 2] = a.z + dz * f - o.z; }
      }
    }
  }
}

export function makeCloth(scene: Scene3D, x: number, y: number, z: number, o: ClothOptions, own: (g: Geometry) => void): { actor: Actor3D; cloth: Cloth } {
  const w = o.width ?? 3, h = o.height ?? 2;
  const cols = Math.max(4, Math.round(o.detail ?? 24)), rows = Math.max(4, Math.round(cols * (h / w)));
  const turn = ((o.turn ?? 0) * Math.PI) / 180;
  const pos = new Float32Array(cols * rows * 3), uv = new Float32Array(cols * rows * 2);
  const idx: number[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c, u = c / (cols - 1), v = r / (rows - 1);
    const lx = u * w;
    // Points are kept in world-sized units around the actor's spot (x, y, z = the top-left corner).
    pos[i * 3] = Math.cos(turn) * lx; pos[i * 3 + 1] = -v * h; pos[i * 3 + 2] = -Math.sin(turn) * lx + (Math.random() - 0.5) * 0.002;
    uv[i * 2] = u; uv[i * 2 + 1] = 1 - v;
    if (r < rows - 1 && c < cols - 1) idx.push(i, i + cols, i + 1, i + 1, i + cols, i + cols + 1);
  }
  const geo = new Geometry(pos, { uv, index: new Uint32Array(idx) });
  geo.computeNormals();
  own(geo);
  const mat = new StandardMaterial();
  mat.doubleSided = true;
  mat.roughness = 0.9;
  mat.color = o.texture ? [1, 1, 1] : (colorToLinear(o.color ?? '#c0392b') as [number, number, number]);
  if (o.texture) mat.map = typeof o.texture === 'string' ? Texture.fromUrl(o.texture) : new Texture(o.texture);
  const mesh = new Mesh(geo, mat);
  mesh.position.set(x, y, z);
  const actor = scene.add(new Actor3D(mesh));
  actor.shadows(true, true);
  const cloth = new Cloth(mesh, cols, rows, o.pin ?? 'left', o.wind ?? 1, scene, o.colliders ?? [], new Vec3(x, y, z));
  cloth.configure(o.iterations ?? 4,o.damping ?? .015);
  actor.onUpdate = (dt) => cloth.step(dt);
  return { actor, cloth };
}
