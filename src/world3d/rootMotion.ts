import { sample, type Action, type Clip, type Track } from '../engine3d/animation';
import { Vec3 } from '../engine3d/math';
import type { Node3D } from '../engine3d/scene';
import type { Actor3D, Vec3Like } from './Actor3D';

export interface RootMotionOptions {
  /** Unique name of a translated child node, often the hips or root bone. */
  bone: string;
  /** Local translation channels to extract. Defaults to xz, leaving vertical motion in the pose. */
  axes?: 'x' | 'y' | 'z' | 'xz' | 'xyz';
  /** Handle displacement in the actor parent's coordinates instead of moving the actor automatically. */
  apply?: (delta: Vec3Like) => void;
}

/** @internal Capture the reference pose once, before playback. */
export function rootMotion(actor: Actor3D, { bone, axes = 'xz', apply }: RootMotionOptions) {
  const matches: Node3D[] = [];
  actor.obj.traverse((node) => {
    if (node.name === bone) matches.push(node);
  });
  const root = matches[0];
  if (!bone || matches.length !== 1 || root === actor.obj || !root.matrixAuto)
    throw RangeError('Expected one movable child for root motion: ' + bone);
  if (!['x', 'y', 'z', 'xz', 'xyz'].includes(axes)) throw RangeError('Invalid root motion axes');
  if (actor.physicsDriven && !apply) throw RangeError('Physics-driven actors need a root motion handler');
  const rest = root.position.clone();
  const tracks = new Map<Clip, { track: Track; cycle: Vec3 }>();
  const start = new Float32Array(3),
    end = new Float32Array(3);
  const difference = (track: Track, a: number, b: number) => {
    sample(track, a, start);
    sample(track, b, end);
    return new Vec3(end[0] - start[0], end[1] - start[1], end[2] - start[2]);
  };
  for (const clip of actor.clips) {
    const track = clip.tracks.find((t) => t.node === root && t.path === 'translation');
    if (track) tracks.set(clip, { track, cycle: difference(track, 0, clip.duration) });
  }
  if (!tracks.size) throw RangeError('Missing root translation track: ' + bone);

  return (actions: readonly Action[], seeking: boolean) => {
    const delta = new Vec3();
    let total = 0;
    for (const action of actions) {
      total += action.weight;
      const motion = tracks.get(action.clip);
      if (!motion || seeking || !action.weight) continue;
      // Blend distances, never absolute hip positions from unrelated clips.
      const step = difference(motion.track, action.previous, action.time);
      if (action.wraps) step.add(motion.cycle.clone().scale(action.wraps));
      delta.add(step.scale(action.weight));
    }
    for (const axis of ['x', 'y', 'z'] as const) {
      if (axes.includes(axis)) root.position[axis] = rest[axis];
      else delta[axis] = 0;
    }
    if (seeking || !total) return;
    delta.scale(1 / total);
    // Transform a displacement, excluding translations and the actor's own parent.
    for (let node = root.parent; node; node = node.parent) {
      node.updateMatrix();
      delta.applyMat4Dir(node.matrix);
      if (node === actor.obj) break;
    }
    if (apply) apply(delta);
    else if (!actor.physicsDriven) actor.obj.position.add(delta);
  };
}
