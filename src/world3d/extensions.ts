import type { Look, Scene3D } from './Scene3D';
import type { Actor3D } from './Actor3D';
import type { Camera, DirectionalLight, Mesh, Scene } from '../engine3d/scene';

/** Shared controls available on each rendering backend. */
export interface StageRenderer {
  readonly domElement: HTMLCanvasElement;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  setPixelRatio(ratio: number): void;
  getPixelRatio(): number;
}
export interface CompatibilityNode {
  position: { x: number; y: number; z: number; set(x: number, y: number, z: number): unknown };
  rotation: { x: number; y: number; z: number };
}
export interface CompatibilityStage
  extends Omit<Stage, 'world' | 'camera' | 'light' | 'mesh' | 'box' | 'sphere' | 'effects'> {
  world: CompatibilityNode;
  camera: CompatibilityNode & { fov: number; lookAt(x: number, y: number, z: number): void };
  light(x?: number, y?: number, z?: number, color?: string | number, strength?: number): CompatibilityNode;
  mesh(geometry: unknown, x?: number, y?: number, z?: number, look?: object): CompatibilityNode;
  box(x?: number, y?: number, z?: number, size?: number, look?: Look): CompatibilityNode;
  sphere(x?: number, y?: number, z?: number, radius?: number, look?: Look): CompatibilityNode;
  effects(...passes: unknown[]): Promise<{ render(dt?: number): void }>;
}
export interface Stage {
  world: Scene;
  camera: Camera;
  renderer: StageRenderer;
  add<T>(object: T, x?: number, y?: number, z?: number): T;
  own<T>(object: T): T;
  everyFrame(fn: (dt: number) => void): () => boolean;
  light(x?: number, y?: number, z?: number, color?: string | number, strength?: number): DirectionalLight;
  mesh(geometry: unknown, x?: number, y?: number, z?: number, look?: object): Mesh;
  box(x?: number, y?: number, z?: number, size?: number, look?: Look): Mesh;
  sphere(x?: number, y?: number, z?: number, radius?: number, look?: Look): Mesh;
  effects(...passes: unknown[]): Promise<Stage>;
  draw?: (dt: number) => void;
}
export interface Experiment {
  lesson: {
    title: string;
    question: string;
    equation: string;
    explanation: string;
    initial: number;
    min: number;
    max: number;
    unit: string;
    step: number;
    control: string;
    shader: string;
    clip: string;
  };
  controls: { time: number; speed: number; value: number; yaw: number; playing: boolean };
}

export interface StageOptions {
  backend?: 'native' | 'compatibility';
  width?: number;
  height?: number;
  pixels?: number;
  background?: string | number;
  gpu?: boolean;
}
interface Adapter {
  stage(
    owner: Scene3D,
    x: number,
    y: number,
    z: number,
    options: StageOptions,
  ): Promise<Actor3D & { stage: CompatibilityStage }>;
  tool(name: string): Promise<Record<string, unknown>>;
  adopt(owner: Scene3D, object: unknown, clips?: unknown[]): Promise<Actor3D>;
  advancedSolid(
    owner: Scene3D,
    kind: string,
    x: number,
    y: number,
    z: number,
    args: unknown[],
    look: Look,
  ): Promise<Actor3D>;
  artwork(owner: Scene3D, url: string, x: number, y: number, z: number, look: Look): Promise<Actor3D>;
}
interface Lab {
  experiment(
    scene: Scene3D,
    id: number | string,
    x: number,
    y: number,
    z: number,
    width?: number,
    height?: number,
  ): Promise<Actor3D & Experiment>;
}

// Resolve against the caller's static directory when a bundler moves the 3D chunk.
let extras: URL | undefined;
/** Set a trusted, self-hosted pack directory. Pass null to restore sibling-folder loading. */
export function useRoarExtras(directory: URL | null): void {
  if (
    directory &&
    (!['https:', 'http:', 'file:'].includes(directory.protocol) ||
      !directory.pathname.endsWith('/') ||
      directory.search ||
      directory.hash)
  ) {
    throw new TypeError('Expected an absolute Roar extras directory URL ending in /');
  }
  extras = directory ? new URL(directory.href) : undefined;
}
const load = (path: string) => {
  const file = extras ? new URL(path, extras).href : '../' + path;
  return import(/* @vite-ignore */ file);
};
export async function graphics(): Promise<Adapter> {
  try {
    return await load('graphics/bridge.js');
  } catch (cause) {
    throw Object.assign(
      new Error(
        'Cannot load optional graphics. Install the Roar extras pack and set useRoarExtras() as described in STUDIO.md.',
      ),
      { cause },
    );
  }
}
export async function lab(): Promise<Lab> {
  try {
    return await load('atlas/player.js');
  } catch (cause) {
    throw Object.assign(
      new Error(
        'Cannot load optional atlas lessons. Install the Roar extras pack and set useRoarExtras() as described in STUDIO.md.',
      ),
      { cause },
    );
  }
}
