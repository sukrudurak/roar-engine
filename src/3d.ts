/**
 * Roar.js 3D — import from 'roar-engine/3d'.
 * https://github.com/sukrudurak/roar-engine
  *
 * @packageDocumentation
 * @module roar-engine/3d
 */
export { Game3D, type Game3DOptions } from './world3d/Game3D';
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
  type CinematicOptions,
  type SkyTime,
  type Shot,
  type ParticleOptions,
} from './world3d/Scene3D';
export { AnimationController, type AnimationState } from './world3d/AnimationController';
export type { RootMotionOptions } from './world3d/rootMotion';
export type { AnimationLayerOptions } from './world3d/animationLayers';
export type { BlendPoint } from './world3d/blendTree';
export type { AnimationMarker } from './world3d/animationMarkers';
export type { AnimationCondition, AnimationTransition, AnimationMachineOptions } from './world3d/animationMachine';
export { Actor3D, type Vec3 } from './world3d/Actor3D';
export type { GrassOptions, LeavesOptions, ClothOptions, ClothControls } from './world3d/nature';
export type { PhysicsLinkGroup, FloatOptions, PressureGate, PressureGateOptions, Ragdoll, RagdollSkeleton, RagdollPose, GripOptions, PhysicalGrip, Body3D, Body3DOptions, PhysicsWorld3D, Physics3DOptions, Joint3D, Joint3DOptions, JointKind, Car3D, CarOptions } from './world3d/physics3d';
export type { LoadBudget } from './engine3d/fetchfile';
export { Camera3D, type FollowOptions } from './world3d/Camera3D';
export { Input, type Pointer } from './Input';
export { Tween, Ease, type EaseFn, type TweenOptions } from './Tween';
export { rand, randInt, pick, clamp, lerp } from './util';
// Roar Motion types (the animation code itself downloads only when first used;
// for web pages without a game, import { animate } from 'roar-engine/motion').
export type { Playable, Timeline, AnimVars, TimelineVars, StaggerVars, Position, Targets } from './motion/Motion';
export type { EaseName } from './motion/eases';

export { playProject3D } from './world3d/project3d';
export type { RoarProject, ProjectScene, ProjectObject, ProjectAsset, ProjectBody3D, ProjectLight3D, ParticleEffect3D, Kind3D } from './projectfile';
export { VERSION } from './version';
export type { TriangleBuffer } from './engine3d/buffer';
export { useRoarExtras, type CompatibilityStage, type StageRenderer, type Stage, type StageOptions, type Experiment } from './world3d/extensions';
export type { MeshFormat } from './engine3d/meshExport';
export type { ControlPoint, SplineAxis, Path3D } from './engine3d/curves';
export type { Finish } from './engine3d/finish';
export { CharacterRig, type ReachOptions, type RetargetOptions } from './world3d/CharacterRig';

export type { CharacterTraversal, TraversalZone, CharacterCamera, CharacterCameraOptions, CharacterShot, PhysicsCharacter, CharacterInput, CharacterOptions, CharacterState } from './world3d/physics3d';
