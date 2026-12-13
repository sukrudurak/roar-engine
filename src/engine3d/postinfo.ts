/**
 * The names, order and settings of the screen effects, shared by the WebGL chain (post.ts)
 * and the WebGPU chain (gpu/effects.ts). Kept tiny so neither renderer pulls in the other's shaders.
 * Internal to Roar. (No stripping tag here: it attached to the import below and left PostOptions.meshes pointing at
 * a type that was not in the published types.)
 */
import type { Mesh } from './scene';

export interface PostOptions {
  strength?: number;
  radius?: number;
  color?: [number, number, number];
  meshes?: Mesh[];
  focus?: number;
  blur?: number;
  size?: number;
  grey?: boolean;
  /** focus: oval (anamorphic) blur. */
  anamorphic?: boolean;
  /** grade: a ready look. */
  preset?: string;
}

/** The order effects run in. */
export const ORDER = ['ao', 'ssr', 'godRays', 'focus', 'motionBlur', 'outline', 'trail', 'smooth', 'pixel', 'chromatic', 'rgbShift', 'glitch', 'dots', 'halftone', 'grade', 'posterise', 'invert', 'sepia', 'film', 'vignette', 'letterbox'] as const;

/** Colour grading looks: saturation, contrast, warmth, tint, shadows (lift) and highlights (gain). */
export const GRADES: Record<string, { sat: number; contrast: number; warm: number; tint: number; lift: [number, number, number]; gain: [number, number, number] }> = {
  film:        { sat: 0.95, contrast: 1.08, warm: 0.03, tint: 0, lift: [0.02, 0.02, 0.03], gain: [1, 0.99, 0.96] },
  tealOrange:  { sat: 1.1, contrast: 1.12, warm: 0.0, tint: 0, lift: [0.0, 0.035, 0.06], gain: [1.06, 0.98, 0.88] },
  warm:        { sat: 1.05, contrast: 1.05, warm: 0.1, tint: 0.01, lift: [0.03, 0.015, 0.0], gain: [1.04, 1.0, 0.9] },
  cool:        { sat: 0.95, contrast: 1.06, warm: -0.1, tint: 0, lift: [0.0, 0.015, 0.04], gain: [0.94, 0.99, 1.06] },
  bleach:      { sat: 0.55, contrast: 1.25, warm: 0, tint: 0, lift: [0.02, 0.02, 0.02], gain: [1, 1, 1] },
  noir:        { sat: 0.0, contrast: 1.35, warm: 0, tint: 0, lift: [0.0, 0.0, 0.0], gain: [1, 1, 1] },
  dream:       { sat: 0.85, contrast: 0.9, warm: 0.04, tint: 0.03, lift: [0.08, 0.06, 0.09], gain: [1, 0.97, 1] },
};
export type PostName = (typeof ORDER)[number];

/** Keep invalid trace lengths and blending weights out of the shader uniforms. */
export function validateReflection({ radius = 12, strength = 0.35 }: Pick<PostOptions, 'radius' | 'strength'>) {
  if (!Number.isFinite(radius) || radius <= 0 || !Number.isFinite(strength) || strength < 0 || strength > 1)
    throw RangeError('SSR needs a positive radius and strength between 0 and 1');
}
