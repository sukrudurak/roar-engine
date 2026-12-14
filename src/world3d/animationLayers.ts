import { checkWeight, sample, uniqueClip, uniqueJoint, type Track } from '../engine3d/animation';
import { quat, Vec3 } from '../engine3d/math';
import type { Node3D } from '../engine3d/scene';
import type { Actor3D } from './Actor3D';

/** A masked clip that overrides part of the current pose. */
export interface AnimationLayerOptions {
  clip: string;
  /** Unique joint names on the model. Each includes its descendants by default. */
  bones: readonly string[];
  descendants?: boolean;
  /** Blend from the underlying pose (0) to the layer (1). */
  weight?: number;
  /** Positive playback multiplier, independent of the base clip. */
  speed?: number;
  /** Defaults to true. A single play holds its last pose until removed. */
  loop?: boolean;
}

// Save only the channels this layer changes. Reuse the buffers on each frame.
function channel(track: Track) {
  const { node, path } = track;
  const value = new Float32Array(4);
  if (path === 'rotation') {
    const saved = quat.create();
    let useQuaternion = false;
    return {
      draw(time: number, weight: number) {
        useQuaternion = node.useQuaternion;
        saved.set(node.currentQuat());
        sample(track, time, value);
        quat.slerp(node.quaternion, saved, value, weight);
        node.useQuaternion = true;
      },
      restore() {
        node.quaternion.set(saved);
        node.useQuaternion = useQuaternion;
      },
    };
  }
  const vector = path === 'translation' ? node.position : node.scale;
  const saved = new Vec3(),
    target = new Vec3();
  return {
    draw(time: number, weight: number) {
      saved.copy(vector);
      sample(track, time, value);
      vector.lerp(target.set(value[0], value[1], value[2]), weight);
    },
    restore() {
      vector.copy(saved);
    },
  };
}

export function makeLayer(actor: Actor3D, options: AnimationLayerOptions, motionBone?: string) {
  const { bones, weight = 1, speed = 1, loop = true, descendants = true } = options;
  const { duration, tracks } = uniqueClip(actor.clips, options.clip);
  if (!(speed > 0 && Number.isFinite(speed))) throw RangeError('Invalid layer speed');
  checkWeight(weight);
  const mask = new Set<Node3D>();
  for (const name of bones) {
    const joint = uniqueJoint(actor.obj, name);
    if (descendants) joint.traverse((node) => mask.add(node));
    else mask.add(joint);
  }
  const channels = tracks
    .filter(
      (t) =>
        mask.has(t.node) && t.node.matrixAuto && !(t.node.name === motionBone && t.path === 'translation'),
    )
    .map(channel);
  if (!channels.length) throw RangeError('No animated channels in layer mask');
  return { channels, weight, speed, loop, duration, time: 0 };
}

/** @internal Ordered overrides. Restore in reverse so overlapping masks and sparse clips never accumulate. */
export class AnimationLayers {
  private readonly layers = new Map<string, ReturnType<typeof makeLayer>>();
  private readonly drawn: ReturnType<typeof channel>[] = [];

  constructor(
    private readonly actor: Actor3D,
    private readonly motionBone?: string,
  ) {}

  restore = () => {
    while (this.drawn.length) this.drawn.pop()!.restore();
  };

  draw(dt = 0, seek?: number) {
    for (const layer of this.layers.values()) {
      const { duration, weight, speed, loop } = layer;
      const time = seek === undefined ? layer.time + dt * speed : seek * speed;
      layer.time = loop && duration > 0 ? time % duration : Math.min(time, duration);
      if (weight === 0) continue;
      for (const c of layer.channels) {
        c.draw(layer.time, weight);
        this.drawn.push(c);
      }
    }
  }

  play(name: string, options: AnimationLayerOptions) {
    if (!name.trim()) throw RangeError('Expected a layer name');
    const layer = makeLayer(this.actor, options, this.motionBone);
    this.restore();
    this.layers.set(name, layer);
    this.draw();
  }

  weight(name: string, weight: number) {
    const layer = this.layers.get(name);
    if (!layer) throw RangeError('Unknown layer: ' + name);
    checkWeight(weight);
    this.restore();
    layer.weight = weight;
    this.draw();
  }

  stop(name: string) {
    if (!this.layers.has(name)) return;
    this.restore();
    this.layers.delete(name);
    this.draw();
  }

  time(name: string) {
    return this.layers.get(name)?.time;
  }
}
