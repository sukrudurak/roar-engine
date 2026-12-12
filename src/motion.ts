/**
 * Roar Motion on its own — import from 'roar-engine/motion'.
 * Use it to animate web pages, menus and anything else, without a game.
  *
 * @packageDocumentation
 * @module roar-engine/motion
 */
export { Motion, motion, animate, Playable, Anim, Timeline } from './motion/Motion';
export type { AnimVars, TimelineVars, StaggerVars, Position, Targets } from './motion/Motion';
export { getEase, EASE_FAMILIES, type EaseName, type EaseFn } from './motion/eases';
