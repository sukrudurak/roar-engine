/**
 * Orbit controls: drag to spin the camera around a point, scroll or pinch to zoom.
 * Downloaded only when a game calls scene.orbit().
 * Used by the advanced 3D API.
 */
import { Vec3 } from './math';
import type { Camera } from './scene';

export class OrbitControls {
  enabled = true;
  readonly target = new Vec3();
  minDistance = 1;
  maxDistance = 500;
  /** Smoothness of the movement (0 = none). */
  damping = 0.1;

  private theta = 0; // around the vertical axis
  private phi = 1; // from the top
  private radius = 10;
  private dTheta = 0;
  private dPhi = 0;
  private zoom = 1;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinchStart = 0;
  private synced = false;

  constructor(private camera: Camera, private el: HTMLElement) {
    el.addEventListener('pointerdown', this.down);
    window.addEventListener('pointermove', this.move);
    window.addEventListener('pointerup', this.up);
    window.addEventListener('pointercancel', this.up);
    el.addEventListener('wheel', this.wheel, { passive: false });
  }

  /** Read where the camera is now, so control starts from there. */
  private sync(): void {
    const off = this.camera.position.clone().sub(this.target);
    this.radius = Math.max(off.length(), 0.001);
    this.theta = Math.atan2(off.x, off.z);
    this.phi = Math.acos(Math.min(Math.max(off.y / this.radius, -1), 1));
    this.synced = true;
  }

  update(_dt: number): void {
    if (!this.synced) this.sync();
    const k = this.damping > 0 ? this.damping * 2 : 1;
    this.theta += this.dTheta * k;
    this.phi += this.dPhi * k;
    this.dTheta *= 1 - k;
    this.dPhi *= 1 - k;
    this.phi = Math.min(Math.max(this.phi, 0.05), Math.PI - 0.05);
    this.radius = Math.min(Math.max(this.radius * this.zoom, this.minDistance), this.maxDistance);
    this.zoom = 1;
    const s = Math.sin(this.phi);
    this.camera.position.set(
      this.target.x + this.radius * s * Math.sin(this.theta),
      this.target.y + this.radius * Math.cos(this.phi),
      this.target.z + this.radius * s * Math.cos(this.theta),
    );
    this.camera.updateWorld();
    this.camera.lookAt(this.target.x, this.target.y, this.target.z);
  }

  dispose(): void {
    this.el.removeEventListener('pointerdown', this.down);
    window.removeEventListener('pointermove', this.move);
    window.removeEventListener('pointerup', this.up);
    window.removeEventListener('pointercancel', this.up);
    this.el.removeEventListener('wheel', this.wheel);
  }

  private down = (e: PointerEvent) => {
    if (!this.enabled) return;
    if (!this.synced) this.sync();
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) this.pinchStart = this.pinchDistance();
  };

  private move = (e: PointerEvent) => {
    const prev = this.pointers.get(e.pointerId);
    if (!prev || !this.enabled) return;
    if (this.pointers.size === 1) {
      const h = this.el.clientHeight || 600;
      this.dTheta -= ((e.clientX - prev.x) / h) * Math.PI;
      this.dPhi -= ((e.clientY - prev.y) / h) * Math.PI;
    }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) {
      const d = this.pinchDistance();
      if (this.pinchStart > 0 && d > 0) this.zoom *= this.pinchStart / d;
      this.pinchStart = d;
    }
  };

  private up = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    this.pinchStart = 0;
  };

  private wheel = (e: WheelEvent) => {
    if (!this.enabled) return;
    e.preventDefault();
    this.zoom *= e.deltaY > 0 ? 1.1 : 1 / 1.1;
  };

  private pinchDistance(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }
}
