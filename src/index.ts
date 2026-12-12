/**
 * Roar.js — a friendly web game engine.
 * https://github.com/sukrudurak/roar-engine
  *
 * @packageDocumentation
 * @module roar-engine
 */
export { Game, type GameOptions } from './Game';
export { Scene, type SceneClass, type TextStyle, type TextActor } from './Scene';
export { Actor, type View, type Behaviour, type BehaviourName } from './Actor';
export { Camera2D, type Follow2DOptions } from './Camera2D';
export type { AnimatedActor, SheetOptions, SheetAnimation, Sound, TileMap, TileMapOptions, PhysicsOptions, PhysicsWorld, PhysicsBody, PhysicsBodyOptions } from './types2d';
export { Input, type Pointer } from './Input';
export { Tween, Ease, type EaseFn, type TweenOptions } from './Tween';
export { rand, randInt, pick, clamp, lerp } from './util';
export { playProject, newProject, checkProject, projectNotes, validateProject, PROJECT_FORMAT, PROJECT_VERSION, DEFAULT_TILE_COLORS, DEFAULT_SOLID, type ProjectTiles, type RoarProject, type ProjectScene, type ProjectObject, type ProjectAsset } from './project';
export type { GameEvent, Condition, Action, Op, Value } from './events';
export type { Issue, IssueLevel } from './validate';
export { CONDITION_SCHEMA, ACTION_SCHEMA, schemaFor, KEYS, PROPS, PROPS_3D, OPS, WHERE, isKey, isVarName, isColour, type FieldKind, type FieldSpec, type PartSpec } from './eventschema';
// Roar Motion types (the animation code itself downloads only when first used;
// for web pages without a game, import { animate } from 'roar-engine/motion').
export type { Playable, Timeline, AnimVars, TimelineVars, StaggerVars, Position, Targets } from './motion/Motion';
export type { EaseName } from './motion/eases';


export { VERSION } from './version';

/** Check an event-sheet sum and get a plain reason when it cannot be worked out. */
export { explainExpr, type ExprResult, type ExprValue } from './expr';
