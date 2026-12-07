/**
 * Roar.js — a friendly web game engine.
 * https://github.com/sukrudurak/roar-engine
 */
export { Game, type GameOptions } from './Game';
export { Scene, type SceneClass, type TextStyle, type TextActor } from './Scene';
export { Actor, type View } from './Actor';
export { Input, type Pointer } from './Input';
export { Tween, Ease, type EaseFn, type TweenOptions } from './Tween';
export { rand, randInt, pick, clamp, lerp } from './util';

export const VERSION = '0.2.0';
