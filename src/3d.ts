/**
 * Roar.js 3D — import from 'roar-engine/3d'.
 * https://github.com/sukrudurak/roar-engine
 */
export { Game3D, type Game3DOptions } from './three/Game3D';
export {
  Scene3D,
  type Scene3DClass,
  type Look,
  type HudStyle,
  type HudText,
  type Sound,
  type Handle,
  type EffectName,
  type EffectOptions,
  type ParticleOptions,
} from './three/Scene3D';
export { Actor3D, type Vec3 } from './three/Actor3D';
export { Camera3D, type FollowOptions } from './three/Camera3D';
export { Input, type Pointer } from './Input';
export { Tween, Ease, type EaseFn, type TweenOptions } from './Tween';
export { rand, randInt, pick, clamp, lerp } from './util';
// Roar Motion types (the animation code itself downloads only when first used;
// for web pages without a game, import { animate } from 'roar-engine/motion').
export type { Playable, Timeline, AnimVars, TimelineVars, StaggerVars, Position, Targets } from './motion/Motion';
export type { EaseName } from './motion/eases';


export const VERSION = '0.2.0';
