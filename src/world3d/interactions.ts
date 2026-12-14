import { DEG, Vec3 } from '../engine3d/math';
import type { Actor3D, Vec3Like } from './Actor3D';

import type { PhysicalGrip } from './physics3d';

type Prop = Pick<Actor3D, 'x' | 'y' | 'z' | 'ry'>;
type Hold = { attach?: () => PhysicalGrip | undefined };
type Target = { object: Prop; radius?: number };
export type InteractionTarget = Target &
  (
    | (Hold & { kind: 'carry'; width: number; hands?: 'both' | 'left' | 'right' })
    | (Hold & { kind: 'push'; width: number; depth: number })
    | { kind: 'seat' }
    | {
        kind: 'door';
        width: number;
        angle?: number;
        /** Character radius plus half the door thickness in metres. Enables a swept clearance check. */
        clearance?: number;
      }
  );
export interface InteractionPose {
  kind: InteractionTarget['kind'];
  weight: number;
  left?: Vec3Like;
  right?: Vec3Like;
}
const offset = (p: Vec3Like, yaw: number, side: number, up: number, front: number) =>
  new Vec3(
    p.x + Math.cos(yaw) * side + Math.sin(yaw) * front,
    p.y + up,
    p.z - Math.sin(yaw) * side + Math.cos(yaw) * front,
  );
const smooth = (t: number) => t * t * (3 - 2 * t);

/** World-space props with optional dynamic grips. Call update after moving the character. */
export class CharacterInteractions {
  private targets: InteractionTarget[] = [];
  private open = new Set<Prop>();
  private hold?: PhysicalGrip;
  private active?: InteractionTarget;
  private start = new Vec3();
  private origin = new Vec3();
  private yaw = 0;
  private approachYaw = 0;
  private elapsed = 0;
  private fading?: InteractionPose;
  constructor(
    private readonly actor: Prop,
    targets: readonly InteractionTarget[],
    private readonly blend = 0.24,
  ) {
    if (!Number.isFinite(blend) || blend <= 0) throw RangeError('Invalid interaction blend');
    const seen = new Set<Prop>([actor]);
    for (const t of targets) {
      const p = t.object;
      if (
        seen.has(p) ||
        ![p.x, p.y, p.z, p.ry, t.radius ?? 1.25].every(Number.isFinite) ||
        (t.radius ?? 1.25) <= 0 ||
        ('width' in t && !(Number.isFinite(t.width) && t.width > 0)) ||
        (t.kind === 'push' && !(Number.isFinite(t.depth) && t.depth > 0)) ||
        (t.kind === 'door' &&
          (!Number.isFinite(t.angle ?? 90) || !Number.isFinite(t.clearance ?? 0) || (t.clearance ?? 0) < 0))
      )
        throw RangeError('Invalid interaction target');
      seen.add(p);
      this.targets.push(t);
    }
  }
  get current() {
    return this.active;
  }
  /** Closest prop in a 120 degree field of view, measured from the character's feet. */
  get nearby() {
    const a = this.actor,
      yaw = a.ry * DEG;
    let best: InteractionTarget | undefined,
      distance = Infinity;
    for (const t of this.targets) {
      const p = t.object,
        dx = p.x - a.x,
        dz = p.z - a.z,
        d = Math.hypot(dx, dz);
      if (
        d >= distance ||
        d > (t.radius ?? 1.25) ||
        Math.abs(p.y - a.y) > 1.8 ||
        dx * Math.sin(yaw) + dz * Math.cos(yaw) < d * 0.5
      )
        continue;
      best = t;
      distance = d;
    }
    return best;
  }
  /** Test the whole sweep, including both ends and the arc traced by the outer edge. */
  private obstructed(t: Extract<InteractionTarget, { kind: 'door' }>) {
    if (!t.clearance) return false;
    const yaw = t.object.ry * DEG;
    const hinge = offset(t.object, yaw, -t.width / 2, 0, 0);
    const x = this.actor.x - hinge.x, z = this.actor.z - hinge.z;
    const angle = (this.open.has(t.object) ? -1 : 1) * (t.angle ?? 90) * DEG;
    const full = Math.PI * 2;
    const turn = (Math.atan2(-z, x) - yaw) * Math.sign(angle);
    const inside = angle !== 0 && ((turn % full) + full) % full <= Math.abs(angle);
    if (inside) return Math.hypot(x, z) < t.width + t.clearance;
    const distance = (a: number) => {
      const dx = Math.cos(a), dz = -Math.sin(a);
      const along = Math.max(0, Math.min(t.width, x * dx + z * dz));
      return Math.hypot(x - along * dx, z - along * dz);
    };
    return Math.min(distance(yaw), distance(yaw + angle)) < t.clearance;
  }
  get prompt() {
    const t = this.active ?? this.nearby;
    if (!t) return '';
    if (t.kind === 'door') {
      if (this.active) return '';
      if (this.obstructed(t)) return 'Step clear';
      return this.open.has(t.object) ? 'Close door' : 'Open door';
    }
    if (t.kind === 'seat') return this.active ? 'Stand up' : 'Sit down';
    if (t.kind === 'push') return this.active ? 'Let go' : 'Push or pull';
    return this.active ? 'Put down' : 'Pick up';
  }
  /** Toggle a nearby interaction. Doors finish their swing before accepting another input. */
  use() {
    if (this.active?.kind === 'door') return false;
    if (this.active) {
      if (this.hold) {
        this.hold.release();
        this.hold = undefined;
      } else if (this.active.kind === 'carry') this.active.object.y = this.start.y;
      if (this.active.kind === 'seat') this.leaveSeat();
      this.active = undefined;
      return true;
    }
    const t = this.nearby;
    if (!t || (t.kind === 'door' && this.obstructed(t))) return false;
    if ('attach' in t && t.attach) {
      const hold = t.attach();
      if (!hold?.active) return false;
      this.hold = hold;
    }
    this.start.copy(t.object);
    this.origin.copy(this.actor);
    this.yaw = t.object.ry;
    this.elapsed = 0;
    if (t.kind === 'seat') {
      this.approachYaw = this.actor.ry;
      this.actor.ry = t.object.ry;
      this.actor.x = t.object.x;
      this.actor.z = t.object.z;
    }
    this.active = t;
    this.fading = undefined;
    return true;
  }
  private leaveSeat() {
    this.actor.x = this.origin.x;
    this.actor.z = this.origin.z;
    this.actor.ry = this.approachYaw;
  }
  /** Cancel unfinished movement before a teleport. Completed door swings are preserved. */
  reset() {
    if (this.hold) {
      this.hold.release();
      this.hold = undefined;
    } else if (this.active) {
      if (this.active.kind === 'seat') this.leaveSeat();
      const p = this.active.object;
      p.x = this.start.x;
      p.y = this.start.y;
      p.z = this.start.z;
      p.ry = this.yaw;
    }
    this.active = this.fading = undefined;
  }
  update(dt: number): InteractionPose | undefined {
    if (!Number.isFinite(dt) || dt < 0 || dt > 1) throw RangeError('Invalid interaction time');
    if (this.hold && !this.hold.active) {
      this.active = undefined;
      this.hold = undefined;
    }
    const t = this.active;
    if (!t) {
      if (this.fading) {
        this.fading = { ...this.fading, weight: this.fading.weight - dt / this.blend };
        if (this.fading.weight <= 0) this.fading = undefined;
      }
      return this.fading;
    }
    this.elapsed += dt;
    const a = this.actor,
      p = t.object,
      yaw = a.ry * DEG;
    const weight = smooth(Math.min(1, this.elapsed / this.blend));
    const pose: InteractionPose = { kind: t.kind, weight };
    if (t.kind === 'carry') {
      if (!this.hold) {
        const side = t.hands === 'left' ? 0.2 : t.hands === 'right' ? -0.2 : 0;
        const goal = offset(a, yaw, side, 1.05, 0.42);
        const at = this.start.clone().lerp(goal, weight);
        p.x = at.x;
        p.y = at.y;
        p.z = at.z;
        p.ry =
          this.yaw +
          (Math.atan2(Math.sin(yaw - this.yaw * DEG), Math.cos(yaw - this.yaw * DEG)) * weight) / DEG;
      }
      if (t.hands !== 'right') pose.left = offset(p, p.ry * DEG, t.width / 2, 0, 0);
      if (t.hands !== 'left') pose.right = offset(p, p.ry * DEG, -t.width / 2, 0, 0);
    } else if (t.kind === 'push') {
      if (!this.hold) {
        p.x = this.start.x + a.x - this.origin.x;
        p.z = this.start.z + a.z - this.origin.z;
      }
      const span = Math.min(0.23, t.width * 0.4);
      pose.left = offset(p, yaw, span, 0, -t.depth / 2);
      pose.right = offset(p, yaw, -span, 0, -t.depth / 2);
    } else if (t.kind === 'door') {
      const phase = Math.min(1, this.elapsed / (this.blend * 3));
      const wasOpen = this.open.has(p);
      const hinge = offset(this.start, this.yaw * DEG, -t.width / 2, 0, 0);
      p.ry = this.yaw + (wasOpen ? -1 : 1) * (t.angle ?? 90) * smooth(Math.min(1, phase * 1.5));
      const centre = offset(hinge, p.ry * DEG, t.width / 2, 0, 0);
      p.x = centre.x;
      p.z = centre.z;
      pose.right = offset(hinge, p.ry * DEG, t.width * 0.9, 0, 0);
      pose.weight = Math.min(weight, smooth(Math.min(1, (1 - phase) * 3)));
      if (phase === 1) {
        if (wasOpen) this.open.delete(p);
        else this.open.add(p);
        this.active = undefined;
      }
    }
    this.fading = pose.weight ? pose : undefined;
    return this.fading;
  }
}
