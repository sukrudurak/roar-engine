/**
 * The gizmo: arrows to move, rings to turn and cubes to stretch an actor with the mouse or a finger,
 * like in a game editor. Drawn on top of everything and always the same size on screen.
 * Downloaded the first time a game calls scene.gizmo().
 * @internal
 */
import { DEG, Vec3 } from '../engine3d/math';
import { Mesh, Node3D, StandardMaterial, shapes, type Camera, type Geometry } from '../engine3d/scene';
import { cameraRay, raycast } from '../engine3d/pick';
import type { Actor3D } from './Actor3D';
import type { CameraDriver } from './Camera3D';

export type GizmoMode = 'move' | 'rotate' | 'scale';
type Axis = 'x' | 'y' | 'z' | 'all';

const COLOURS: Record<Axis, number> = { x: 0xff4d4d, y: 0x3ee66b, z: 0x4d8bff, all: 0xffffff };
const AXES: Record<Exclude<Axis, 'all'>, Vec3> = { x: new Vec3(1, 0, 0), y: new Vec3(0, 1, 0), z: new Vec3(0, 0, 1) };

function material(colour: number, opacity = 1): StandardMaterial {
  const m = new StandardMaterial();
  m.setColor(colour);
  m.unlit = true;
  m.transparent = true;
  m.opacity = opacity;
  m.depthTest = false;                     // always on top
  m.doubleSided = true;
  return m;
}

export class Gizmo {
  readonly root = new Node3D();
  private handles: { mesh: Mesh; axis: Axis; mode: GizmoMode }[] = [];
  private current: GizmoMode;
  private drag?: { axis: Axis; mode: GizmoMode; start: Vec3; s0: number; a0: number; value0: { x: number; y: number; z: number }; plane?: { n: Vec3; u: Vec3; v: Vec3 } };
  private wasEnabled = true;

  constructor(
    private actor: Actor3D,
    private camera: Camera,
    private canvas: HTMLCanvasElement,
    private controls: () => CameraDriver | undefined,
    mode: GizmoMode,
    private onChange?: (actor: Actor3D) => void,
  ) {
    this.current = mode;
    this.build();
    this.mode(mode);
    canvas.addEventListener('pointerdown', this.down, { capture: true });
    window.addEventListener('pointermove', this.move);
    window.addEventListener('pointerup', this.up);
  }

  private add(geo: Geometry, axis: Axis, mode: GizmoMode, rot: [number, number, number], at: [number, number, number], opacity = 1): void {
    const mesh = new Mesh(geo, material(COLOURS[axis], opacity));
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.position.set(at[0], at[1], at[2]);
    this.root.add(mesh);
    this.handles.push({ mesh, axis, mode });
  }

  private build(): void {
    const turn: Record<Exclude<Axis, 'all'>, [number, number, number]> = { x: [0, 0, -Math.PI / 2], y: [0, 0, 0], z: [Math.PI / 2, 0, 0] };
    for (const a of ['x', 'y', 'z'] as const) {
      const d = AXES[a];
      const at = (k: number): [number, number, number] => [d.x * k, d.y * k, d.z * k];
      // Move: a shaft and a cone (plus a fat see-through grip that is easier to catch).
      this.add(shapes.cylinder(0.025, 0.025, 1, 8), a, 'move', turn[a], at(0.5));
      this.add(shapes.cylinder(0, 0.09, 0.25, 16), a, 'move', turn[a], at(1.1));
      this.add(shapes.cylinder(0.12, 0.12, 1.25, 8), a, 'move', turn[a], at(0.62), 0.001);
      // Rotate: a ring around the axis.
      const ringTurn: [number, number, number] = a === 'x' ? [0, Math.PI / 2, 0] : a === 'y' ? [Math.PI / 2, 0, 0] : [0, 0, 0];
      this.add(shapes.torus(1, 0.02, 6, 64), a, 'rotate', ringTurn, [0, 0, 0]);
      this.add(shapes.torus(1, 0.11, 6, 48), a, 'rotate', ringTurn, [0, 0, 0], 0.001);
      // Scale: a shaft and a cube.
      this.add(shapes.cylinder(0.025, 0.025, 1, 8), a, 'scale', turn[a], at(0.5));
      this.add(shapes.box(0.18, 0.18, 0.18), a, 'scale', [0, 0, 0], at(1.05));
      this.add(shapes.cylinder(0.12, 0.12, 1.2, 8), a, 'scale', turn[a], at(0.6), 0.001);
    }
    this.add(shapes.box(0.22, 0.22, 0.22), 'all', 'scale', [0, 0, 0], [0, 0, 0]);
  }

  mode(m: GizmoMode): void {
    this.current = m;
    for (const h of this.handles) h.mesh.visible = h.mode === m;
  }

  /** Follow the actor and stay the same size on screen. Called every frame. */
  update(): void {
    const p = this.actor.obj.worldPosition();
    this.root.position.set(p.x, p.y, p.z);
    const dist = this.camera.worldPosition().sub(p).length();
    const k = Math.max(0.05, dist * Math.tan((this.camera.fov * DEG) / 2) * 0.22);
    this.root.scale.set(k, k, k);
  }

  private ray(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    return cameraRay(this.camera, ((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
  }

  /** Where the pointer's ray passes closest to an axis line through `o` (distance along the axis). */
  private along(e: PointerEvent, o: Vec3, a: Vec3): number {
    const { origin: p, dir: d } = this.ray(e);
    const w0 = o.clone().sub(p);
    const b = a.dot(d), dd = a.dot(w0), ee = d.dot(w0);
    const den = 1 - b * b;
    return Math.abs(den) < 1e-6 ? 0 : (b * ee - dd) / den;
  }

  /** Angle of the pointer around an axis (on the plane through `o`). */
  private angle(e: PointerEvent, o: Vec3, plane: { n: Vec3; u: Vec3; v: Vec3 }): number {
    const { origin: p, dir: d } = this.ray(e);
    const den = plane.n.dot(d);
    if (Math.abs(den) < 1e-6) return 0;
    const t = plane.n.dot(o.clone().sub(p)) / den;
    const hit = p.clone().add(d.clone().scale(t)).sub(o);
    return Math.atan2(hit.dot(plane.v), hit.dot(plane.u));
  }

  private down = (e: PointerEvent) => {
    this.root.updateWorld();
    const hits = raycast(this.root, this.ray(e));
    const h = hits.length ? this.handles.find((x) => x.mesh === hits[0].node) : undefined;
    if (!h) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    const c = this.controls();
    if (c) { this.wasEnabled = c.enabled; c.enabled = false; }
    const a = this.actor;
    const start = a.obj.worldPosition();
    const axis = h.axis;
    const value0 = h.mode === 'move' ? { x: a.x, y: a.y, z: a.z } : h.mode === 'rotate' ? { x: a.rx, y: a.ry, z: a.rz } : { x: a.obj.scale.x, y: a.obj.scale.y, z: a.obj.scale.z };
    let s0 = 0, a0 = 0;
    let plane: { n: Vec3; u: Vec3; v: Vec3 } | undefined;
    if (axis === 'all') s0 = e.clientY;
    else if (h.mode === 'rotate') {
      const n = AXES[axis];
      const u = axis === 'y' ? new Vec3(1, 0, 0) : new Vec3(0, 1, 0);
      const v = n.clone().cross(u);
      plane = { n, u, v };
      a0 = this.angle(e, start, plane);
    } else s0 = this.along(e, start, AXES[axis]);
    this.drag = { axis, mode: h.mode, start, s0, a0, value0, plane };
    this.canvas.setPointerCapture?.(e.pointerId);
  };

  private move = (e: PointerEvent) => {
    const d = this.drag;
    if (!d) return;
    const a = this.actor;
    const size = this.root.scale.x;
    if (d.axis === 'all') {
      const f = Math.max(0.05, 1 + (d.s0 - e.clientY) / 150);
      a.stretch(d.value0.x * f, d.value0.y * f, d.value0.z * f);
    } else if (d.mode === 'move') {
      const s = this.along(e, d.start, AXES[d.axis]) - d.s0;
      a[d.axis] = d.value0[d.axis] + s;
    } else if (d.mode === 'rotate') {
      let delta = (this.angle(e, d.start, d.plane!) - d.a0) / DEG;
      if (e.shiftKey) delta = Math.round(delta / 15) * 15;      // Shift: steps of 15°
      const key = d.axis === 'x' ? 'rx' : d.axis === 'y' ? 'ry' : 'rz';
      a[key] = d.value0[d.axis] + delta;
    } else {
      const s = this.along(e, d.start, AXES[d.axis]) - d.s0;
      const f = Math.max(0.05, 1 + s / size);
      const v = { ...d.value0 };
      v[d.axis] = d.value0[d.axis] * f;
      a.stretch(v.x, v.y, v.z);
    }
    this.onChange?.(a);
  };

  private up = () => {
    if (!this.drag) return;
    this.drag = undefined;
    const c = this.controls();
    if (c) c.enabled = this.wasEnabled;
  };

  dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.down, { capture: true });
    window.removeEventListener('pointermove', this.move);
    window.removeEventListener('pointerup', this.up);
    this.root.removeFromParent();
  }
}
