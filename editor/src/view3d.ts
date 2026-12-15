/**
 * The editor's 3D view: the real Roar 3D engine showing the scene as the game will (same builder as Play),
 * with an orbiting editor camera, click-to-select and the move / turn / size gizmo.
 * Downloaded only when a 3D project is open.
 */
import { Game3D, Scene3D, type Actor3D } from 'roar-engine/3d';
import type { ProjectObject, ProjectScene, RoarProject } from 'roar-engine';
import { buildObject3D, placeLight3D, setupWorld3D } from '../../src/world3d/project3d';

export type GizmoMode = 'move' | 'rotate' | 'scale';

export interface ViewCallbacks {
  /** The user clicked an object (or empty space: null). */
  onSelect(id: string | null): void;
  /** The gizmo changed an object. `live` is true while dragging (merge into one undo step). */
  onChange(id: string, change: Partial<ProjectObject>): void;
}

/** What makes an object need building again (anything else is just moved). */
const buildKey = (o: ProjectObject) => JSON.stringify([o.kind, o.asset, o.width, o.height, o.depth, o.radius, o.color, o.metal, o.ormAsset, o.shaderGraph, o.rough, o.alpha, o.animation, o.text, o.light, o.particles]);
/** Lights and particles cannot be clicked, so the edit view shows a marker for them (not in the game). */
const MARKED = new Set(['light', 'particles']);
const worldKey = (p: RoarProject, s: ProjectScene) => JSON.stringify([s.id, s.sky ?? null, s.background ?? '', p.game.background]);

class EditView extends Scene3D {
  byId = new Map<string, { a: Actor3D; key: string; real?: Actor3D }>();
  selectedId: string | null = null;
  mode: GizmoMode = 'move';
  private gizmoStop?: () => void;
  private gizmoOn?: Actor3D;
  private queue: Promise<void> = Promise.resolve();
  private pendingScale?: { id: string; a: Actor3D };

  constructor(
    private project: RoarProject,
    private ps: ProjectScene,
    private cb: ViewCallbacks,
    private start?: { pos: [number, number, number]; target: [number, number, number] },
  ) {
    super();
  }

  async create() {
    await setupWorld3D(this, this.project, this.ps);
    const cam = this.ps.camera3d ?? { x: 6, y: 5, z: 9, look: { x: 0, y: 0.5, z: 0 } };
    const pos = this.start?.pos ?? [cam.x, cam.y, cam.z];
    const target = this.start?.target ?? [cam.look.x, cam.look.y, cam.look.z];
    this.camera.moveTo(pos[0], pos[1], pos[2]).lookAt(target[0], target[1], target[2]);
    await this.orbit({ x: target[0], y: target[1], z: target[2] });
    await this.doSync(this.project, this.ps);
    // A size change is written when the mouse is let go (sizes rebuild the shape).
    const up = () => this.commitScale();
    window.addEventListener('pointerup', up);
    this.cleanupsAdd(() => window.removeEventListener('pointerup', up));
  }

  private cleanupsAdd(fn: () => void) {
    (this as unknown as { cleanups: (() => void)[] }).cleanups.push(fn);
  }

  /** Where the editor camera is and what it looks at (to restart the view, or to set the game camera). */
  view(): { pos: [number, number, number]; target: [number, number, number] } {
    const p = this.camera.cam.position;
    const t = (this.camera.orbitControls as unknown as { target: { x: number; y: number; z: number } } | undefined)?.target ?? { x: 0, y: 0, z: 0 };
    return { pos: [p.x, p.y, p.z], target: [t.x, t.y, t.z] };
  }

  sync(project: RoarProject, ps: ProjectScene): Promise<void> {
    this.queue = this.queue.then(() => this.doSync(project, ps)).catch((e) => console.warn('[Roar Engine] 3D view:', e));
    return this.queue;
  }

  private async doSync(project: RoarProject, ps: ProjectScene) {
    this.project = project;
    this.ps = ps;
    const seen = new Set<string>();
    for (const o of ps.objects) {
      seen.add(o.id);
      const key = buildKey(o);
      let entry = this.byId.get(o.id);
      if (!entry || entry.key !== key) {
        entry?.a.destroy();
        entry?.real?.destroy();
        this.byId.delete(o.id);
        const built = await buildObject3D(this, o, project.assets);
        if (!built) continue;
        let a = built, real: Actor3D | undefined;
        if (MARKED.has(o.kind)) {
          real = built;
          a = o.kind === 'light'
            ? this.sphere(o.x, o.y, o.z ?? 0, 0.2, { color: o.color ?? '#fff4d6', glow: o.color ?? '#fff4d6', glowStrength: 2, unlit: true, shadows: false })
            : this.box(o.x, o.y, o.z ?? 0, { x: o.width ?? 10, y: o.height ?? 6, z: o.depth ?? 10 }, { color: o.color ?? '#9fd8ff', wireframe: true, unlit: true, shadows: false });
          if (o.kind === 'light') { a.rx = o.rx ?? 0; a.ry = o.ry ?? 0; }
        }
        a.data.editorId = o.id;
        entry = { a, key, real };
        this.byId.set(o.id, entry);
      } else if (this.pendingScale?.id !== o.id) {
        const a = entry.a;
        a.x = o.x; a.y = o.y; a.z = o.z ?? 0;
        if (o.kind !== 'ground') { a.rx = o.rx ?? 0; a.ry = o.ry ?? 0; a.rz = o.rz ?? 0; }
        if (!MARKED.has(o.kind)) a.scale = o.scale ?? 1;
        a.visible = o.visible !== false;
        if (entry.real && o.kind === 'light') placeLight3D(entry.real, o);
        else if (entry.real) { const r = entry.real; r.x = o.x; r.y = o.y; r.z = o.z ?? 0; r.visible = o.visible !== false; }
      }
    }
    for (const [id, e] of this.byId) if (!seen.has(id)) { e.a.destroy(); e.real?.destroy(); this.byId.delete(id); }
    await this.attachGizmo();
  }

  async select(id: string | null) {
    this.selectedId = id;
    await this.queue;
    await this.attachGizmo();
  }

  async setMode(m: GizmoMode) {
    this.mode = m;
    this.gizmoOn = undefined;   // rebuild it in the new mode
    await this.attachGizmo();
  }

  /** Keep the gizmo on the selected object (it moves to the new one when an object is rebuilt). */
  private async attachGizmo() {
    const a = this.selectedId ? this.byId.get(this.selectedId)?.a : undefined;
    if (a === this.gizmoOn && this.gizmoStop) return;
    this.gizmoStop?.();
    this.gizmoStop = undefined;
    this.gizmoOn = a;
    if (!a) return;
    const id = this.selectedId!;
    const o = this.ps.objects.find((x) => x.id === id);
    // Ground does not turn; a bulb does not turn or grow; particles do not turn (their box grows).
    const still = o?.kind === 'ground' || o?.kind === 'particles' || (o?.kind === 'light' && o.light?.type !== 'spot');
    let mode: GizmoMode = still && this.mode === 'rotate' ? 'move' : this.mode;
    if (o?.kind === 'light' && mode === 'scale') mode = 'move';
    const g = await this.gizmo(a, mode, (act) => {
      if (mode === 'move') this.cb.onChange(id, { x: r2(act.x), y: r2(act.y), z: r2(act.z) });
      else if (mode === 'rotate') this.cb.onChange(id, { rx: r1(act.rx), ry: r1(act.ry), rz: r1(act.rz) });
      else this.pendingScale = { id, a: act };
    });
    this.gizmoStop = g.stop;
  }

  /** Turn a stretch from the size handles into the object's own sizes. */
  private commitScale() {
    const p = this.pendingScale;
    if (!p) return;
    this.pendingScale = undefined;
    const o = this.ps.objects.find((x) => x.id === p.id);
    if (!o) return;
    const base = o.scale ?? 1;
    const s = p.a.obj.scale;
    const kx = s.x / base, ky = s.y / base, kz = s.z / base;
    const c: Partial<ProjectObject> = {};
    if (o.kind === 'box') Object.assign(c, { width: r2((o.width ?? 1) * kx), height: r2((o.height ?? 1) * ky), depth: r2((o.depth ?? 1) * kz) });
    else if (o.kind === 'ground') c.width = r2((o.width ?? 40) * Math.max(kx, ky));
    else if (o.kind === 'particles') Object.assign(c, { width: r2((o.width ?? 10) * kx), height: r2((o.height ?? 6) * ky), depth: r2((o.depth ?? 10) * kz) });
    else if (o.kind === 'text3d') Object.assign(c, { height: r2((o.height ?? 1) * ky), depth: r2((o.depth ?? 0.3) * kz) });
    else if (o.kind === 'sphere') c.radius = r2((o.radius ?? 0.5) * (kx + ky + kz) / 3);
    else if (o.kind === 'cylinder' || o.kind === 'cone' || o.kind === 'capsule') Object.assign(c, { radius: r2((o.radius ?? 0.5) * (kx + kz) / 2), height: r2((o.height ?? 1) * ky) });
    else c.scale = r2(base * (kx + ky + kz) / 3);
    this.cb.onChange(p.id, c);
  }

  /** The object under the mouse (by its project id). */
  pickId(): string | null {
    const a = this.pick();
    return (a?.data.editorId as string | undefined) ?? null;
  }
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Start the 3D view in a box on the page. */
export async function createView3D(parent: HTMLElement, project: RoarProject, scene: ProjectScene, cb: ViewCallbacks) {
  const game = new Game3D({ parent, background: project.game.background });
  let view = new EditView(project, scene, cb);
  let key = worldKey(project, scene);
  await game.start(view);
  (window as unknown as { roarEditView: unknown }).roarEditView = { game, get view() { return view; } };

  // A click without dragging selects (the gizmo keeps its own drags to itself).
  let downAt: { x: number; y: number } | null = null;
  const down = (e: PointerEvent) => { if (e.button === 0) downAt = { x: e.clientX, y: e.clientY }; };
  const up = (e: PointerEvent) => {
    if (!downAt) return;
    const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
    downAt = null;
    if (moved < 5) cb.onSelect(view.pickId());
  };
  game.canvas.addEventListener('pointerdown', down);
  game.canvas.addEventListener('pointerup', up);

  return {
    /** The project changed: show it (a new sky or another scene rebuilds the whole view). */
    async sync(p: RoarProject, s: ProjectScene) {
      const k = worldKey(p, s);
      if (k !== key) {
        key = k;
        const keep = s.id === view['ps'].id ? view.view() : undefined;
        const selected = view.selectedId;
        view = new EditView(p, s, cb, keep);
        view.selectedId = selected;
        await game.go(view);
        return;
      }
      await view.sync(p, s);
    },
    select: (id: string | null) => view.select(id),
    setMode: (m: GizmoMode) => view.setMode(m),
    /** Where the editor camera is now. */
    cameraNow: () => view.view(),
    destroy: () => {
      game.canvas.removeEventListener('pointerdown', down);
      game.canvas.removeEventListener('pointerup', up);
      void game.destroy();
    },
  };
}

export type View3D = Awaited<ReturnType<typeof createView3D>>;
