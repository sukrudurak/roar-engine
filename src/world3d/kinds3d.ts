/**
 * Plain numbers for the 3D light and particle objects in project files (no drawing here, so tests can check them).
 */
import type { ParticleEffect3D, ProjectObject } from '../projectfile';

/** @internal The ready particle effects (speeds in metres a second). */
export const PARTICLES: Record<ParticleEffect3D, { count: number; color: string; size: number; speed: { x: number; y: number; z: number }; glow: boolean }> = {
  snow: { count: 1500, color: '#ffffff', size: 0.08, speed: { x: 0.3, y: -1.2, z: 0 }, glow: false },
  rain: { count: 2500, color: '#aab6c8', size: 0.05, speed: { x: -1, y: -16, z: 0 }, glow: false },
  sparks: { count: 400, color: '#ffb347', size: 0.07, speed: { x: 0, y: 2.5, z: 0 }, glow: true },
  dust: { count: 500, color: '#ffe2b0', size: 0.045, speed: { x: 0.15, y: 0.04, z: 0.1 }, glow: true },
  bubbles: { count: 300, color: '#bfe8ff', size: 0.12, speed: { x: 0, y: 1, z: 0 }, glow: false },
  fire: { count: 800, color: '#ff6a1a', size: 0.1, speed: { x: 0, y: 3, z: 0 }, glow: true },
};

/** @internal Where a spot light points: straight down, turned by the object's tilt (rx) and turn (ry). */
export function spotTarget(o: Pick<ProjectObject, 'x' | 'y' | 'z' | 'rx' | 'ry'>): { x: number; y: number; z: number } {
  const rx = ((o.rx ?? 0) * Math.PI) / 180, ry = ((o.ry ?? 0) * Math.PI) / 180;
  // Down (0, -1, 0) tilted about x, then turned about y.
  const dy = -Math.cos(rx), dz0 = -Math.sin(rx);
  const dx = dz0 * Math.sin(ry), dz = dz0 * Math.cos(ry);
  const L = 10;
  return { x: o.x + dx * L, y: o.y + dy * L, z: (o.z ?? 0) + dz * L };
}

