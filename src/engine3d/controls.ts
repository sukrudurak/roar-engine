/**
 * Camera and pointer controls: first person, fly and drag.
 * Downloaded only when a game calls scene.firstPerson(), scene.fly() or scene.drag().
 * Used by the advanced 3D API.
 */
import { Vec3 } from './math';
import type { Camera, Node3D } from './scene';
import { cameraRay, raycast } from './pick';

/** Keys the look controls listen to. Arrow keys and WASD both work. */
interface Keys {
  isDown(name: string): boolean;
}

export interface LookOptions {
  /** Units per second. */
  speed: number;
  /** true = free flying, false = walk on the ground. */
  fly: boolean;
  /** Eye height above the ground when walking. */
  eyeHeight: number;
  /** How high the ground is at a spot (null = no ground). */
  groundAt: (x: number, z: number) => number | null;
}

/**
 * Look around with the mouse (or by dragging on touch screens) and move with WASD / arrows.
 * Click the game to lock the mouse; press Esc to get it back.
 */
export class LookControls {
  enabled = true;
  /** Unused by look controls; kept so every camera driver looks the same. */
  readonly target = new Vec3();
  private yaw = 0;
  private pitch = 0;
  private dragging?: { id: number; x: number; y: number };
  private readonly sensitivity = 0.0025;

  constructor(private camera: Camera, private el: HTMLElement, private keys: Keys, private opts: LookOptions) {
    // Start looking the same way the camera already looks.
    camera.updateWorld();
    const m = camera.worldMatrix;
    const fx = -m[8], fy = -m[9], fz = -m[10];
    this.yaw = Math.atan2(-fx, -fz);
    this.pitch = Math.asin(Math.max(-1, Math.min(1, fy)));
    el.addEventListener('click', this.lock);
    el.addEventListener('pointerdown', this.down);
    window.addEventListener('pointermove', this.move);
    window.addEventListener('pointerup', this.up);
    window.addEventListener('pointercancel', this.up);
    document.addEventListener('mousemove', this.mouse);
  }

  update(dt: number): void {
    if (!this.enabled) return;
    const k = this.keys;
    const fwd = (k.isDown('up') ? 1 : 0) - (k.isDown('down') ? 1 : 0);
    const side = (k.isDown('right') ? 1 : 0) - (k.isDown('left') ? 1 : 0);
    let rise = 0;
    if (this.opts.fly) rise = (k.isDown('KeyE') || k.isDown('Space') ? 1 : 0) - (k.isDown('KeyQ') || k.isDown('ShiftLeft') ? 1 : 0);

    const p = this.camera.position;
    const step = this.opts.speed * dt * (k.isDown('ShiftLeft') && !this.opts.fly ? 1.8 : 1);
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    if (this.opts.fly) {
      // Fly where you look, including up and down.
      const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
      p.x += (-sy * cp * fwd + cy * side) * step;
      p.y += (sp * fwd + rise) * step;
      p.z += (-cy * cp * fwd - sy * side) * step;
    } else {
      // Walk on the ground: forward stays flat.
      const len = Math.hypot(fwd, side) || 1;
      p.x += ((-sy * fwd + cy * side) / len) * step;
      p.z += ((-cy * fwd - sy * side) / len) * step;
      const g = this.opts.groundAt(p.x, p.z);
      if (g !== null) p.y = g + this.opts.eyeHeight;
    }

    const cp = Math.cos(this.pitch);
    this.camera.updateWorld();
    this.camera.lookAt(p.x - sy * cp, p.y + Math.sin(this.pitch), p.z - cy * cp);
  }

  dispose(): void {
    this.el.removeEventListener('click', this.lock);
    this.el.removeEventListener('pointerdown', this.down);
    window.removeEventListener('pointermove', this.move);
    window.removeEventListener('pointerup', this.up);
    window.removeEventListener('pointercancel', this.up);
    document.removeEventListener('mousemove', this.mouse);
    if (document.pointerLockElement === this.el) document.exitPointerLock?.();
  }

  private turn(dx: number, dy: number): void {
    this.yaw -= dx * this.sensitivity;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - dy * this.sensitivity));
  }

  private lock = () => {
    if (this.enabled && document.pointerLockElement !== this.el) {
      try { void (this.el.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {}); } catch { /* not allowed here */ }
    }
  };

  // Mouse look while the pointer is locked.
  private mouse = (e: MouseEvent) => {
    if (this.enabled && document.pointerLockElement === this.el) this.turn(e.movementX, e.movementY);
  };

  // Drag to look (touch screens, or when the mouse is not locked).
  private down = (e: PointerEvent) => {
    if (document.pointerLockElement === this.el) return;
    this.dragging = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };

  private move = (e: PointerEvent) => {
    const d = this.dragging;
    if (!d || d.id !== e.pointerId || !this.enabled) return;
    this.turn(e.clientX - d.x, e.clientY - d.y);
    d.x = e.clientX;
    d.y = e.clientY;
  };

  private up = (e: PointerEvent) => {
    if (this.dragging?.id === e.pointerId) this.dragging = undefined;
  };
}

export interface DragOptions<T> {
  /** The things that can be picked up, each with its 3D object. */
  items: () => T[];
  node: (item: T) => Node3D;
  /** The whole world, so its positions are up to date before testing. */
  world: Node3D;
  onStart?: (item: T) => void;
  onDrag?: (item: T) => void;
  onDrop?: (item: T) => void;
}

/**
 * Press on an object and drag it across the floor (it keeps its height).
 */
export class DragControls<T> {
  enabled = true;
  /** True while something is being dragged (other controls should pause). */
  active = false;
  private held?: { item: T; id: number; y: number; offset: Vec3 };

  constructor(private camera: Camera, private el: HTMLElement, private opts: DragOptions<T>) {
    el.addEventListener('pointerdown', this.down, { capture: true });
    window.addEventListener('pointermove', this.move);
    window.addEventListener('pointerup', this.up);
    window.addEventListener('pointercancel', this.up);
  }

  dispose(): void {
    this.el.removeEventListener('pointerdown', this.down, { capture: true });
    window.removeEventListener('pointermove', this.move);
    window.removeEventListener('pointerup', this.up);
    window.removeEventListener('pointercancel', this.up);
  }

  private ray(e: PointerEvent) {
    const r = this.el.getBoundingClientRect();
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1;
    const ny = -(((e.clientY - r.top) / r.height) * 2 - 1);
    return cameraRay(this.camera, nx, ny);
  }

  /** Where the ray meets the flat level y (or null). */
  private onLevel(e: PointerEvent, y: number): Vec3 | null {
    const r = this.ray(e);
    if (Math.abs(r.dir.y) < 1e-6) return null;
    const t = (y - r.origin.y) / r.dir.y;
    if (t < 0) return null;
    return r.origin.clone().add(r.dir.clone().scale(t));
  }

  private down = (e: PointerEvent) => {
    if (!this.enabled) return;
    this.opts.world.updateWorld();
    const ray = this.ray(e);
    let best: { item: T; distance: number } | undefined;
    for (const item of this.opts.items()) {
      const hit = raycast(this.opts.node(item), ray)[0];
      if (hit && (!best || hit.distance < best.distance)) best = { item, distance: hit.distance };
    }
    if (!best) return;
    const n = this.opts.node(best.item);
    const at = this.onLevel(e, n.position.y);
    const offset = at ? n.position.clone().sub(at) : new Vec3();
    offset.y = 0;
    this.held = { item: best.item, id: e.pointerId, y: n.position.y, offset };
    this.active = true;
    // Stop orbit controls spinning the camera while we drag.
    e.stopImmediatePropagation();
    this.opts.onStart?.(best.item);
  };

  private move = (e: PointerEvent) => {
    const h = this.held;
    if (!h || h.id !== e.pointerId) return;
    const at = this.onLevel(e, h.y);
    if (!at) return;
    const p = this.opts.node(h.item).position;
    p.x = at.x + h.offset.x;
    p.z = at.z + h.offset.z;
    this.opts.onDrag?.(h.item);
  };

  private up = (e: PointerEvent) => {
    const h = this.held;
    if (!h || h.id !== e.pointerId) return;
    this.held = undefined;
    this.active = false;
    this.opts.onDrop?.(h.item);
  };
}
