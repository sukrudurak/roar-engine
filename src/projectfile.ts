/**
 * The Roar project file: its types, a starter project and a check that explains what is wrong.
 * Kept free of the renderers, so the 2D and the 3D players can both use it without loading the other.
 */
import type { BehaviourName } from './Actor';
import type { PhysicsBodyOptions } from './types2d';
import type { GameEvent, Value } from './events';

export const PROJECT_FORMAT = 'roar-project';
/** The newest file version this engine reads. 2D projects are saved as 1; 3D projects (game.mode '3d') as 2. */
export const PROJECT_VERSION = 2;

/** A picture or a sound the game uses. url can be a web address or a data: URL. */
export interface ProjectAsset {
  id: string;
  name: string;
  type: 'image' | 'sound' | 'model';
  url: string;
  /** Sprite sheets: size of one frame. */
  frameWidth?: number;
  frameHeight?: number;
  /** Sprite sheets: named animations, e.g. { idle: '0-1', run: '2-7' }. */
  animations?: Record<string, string>;
  fps?: number;
}

/** The tile kinds the editor offers before you add a tileset. */
export const DEFAULT_TILE_COLORS: Record<string, string> = { '#': '#5a8f4e', '=': '#8a5a3c', '~': '#3a8fd8', '^': '#c9c9d6' };
/** Tiles that block by default. */
export const DEFAULT_SOLID = '#=0123456789';

/** The kinds of object in a 2D scene. */
export type Kind2D = 'rect' | 'circle' | 'text' | 'sprite';
/** The kinds of object in a 3D scene (sizes in metres). */
export type Kind3D = 'box' | 'sphere' | 'cylinder' | 'cone' | 'capsule' | 'ground' | 'model' | 'light' | 'text3d' | 'particles';

/** 3D light: a bulb shines all round; a spot shines one way (down, turned by tilt and turn). */
export interface ProjectLight3D {
  type?: 'bulb' | 'spot';
  /** Brightness (bulb default 20, spot default 50). */
  strength?: number;
  /** Bulb: how far the light reaches in metres (default 20). */
  range?: number;
  /** Spot: how wide the beam is in degrees (default 30). */
  angle?: number;
  shadows?: boolean;
}

/** The ready particle effects for 3D (they fill a box of width × height × depth). */
export type ParticleEffect3D = 'snow' | 'rain' | 'sparks' | 'dust' | 'bubbles' | 'fire';

/** Real 3D physics for one object (the same options as actor.physics() in 3D). */
export interface ProjectBody3D {
  type?: 'dynamic' | 'static' | 'kinematic';
  bounce?: number;
  friction?: number;
  density?: number;
  fixedRotation?: boolean;
  sensor?: boolean;
  gravityScale?: number;
}

/** One thing in a scene. Rotation is in degrees. 2D: x, y in pixels. 3D: x, y, z in metres, y is up. */
export interface ProjectObject {
  id: string;
  name: string;
  kind: Kind2D | Kind3D;
  x: number;
  y: number;
  /** 3D: forward and back. */
  z?: number;
  /** 3D: tilt forward (x), turn (y) and roll (z), in degrees. */
  rx?: number;
  ry?: number;
  rz?: number;
  /** 3D box: depth. */
  depth?: number;
  /** 3D: 0 = plastic, 1 = metal. */
  metal?: number;
  /** 3D: 0 = shiny, 1 = matte. */
  rough?: number;
  /** 3D: real physics. */
  body?: ProjectBody3D | null;
  /** 3D light. */
  light?: ProjectLight3D;
  /** 3D particles: which effect and how many dots. */
  particles?: { effect?: ParticleEffect3D; count?: number };
  rotation?: number;
  scale?: number;
  alpha?: number;
  visible?: boolean;
  /** rect */
  width?: number;
  height?: number;
  cornerRadius?: number;
  /** circle */
  radius?: number;
  /** rect, circle and text colour */
  color?: string;
  /** text and 3D text (3D text: height = size of the letters, depth = thickness) */
  text?: string;
  fontSize?: number;
  /** sprite and model: the asset id; animation: which animation to start with */
  asset?: string;
  animation?: string;
  flipX?: boolean;
  tags?: string[];
  behaviours?: { name: BehaviourName; options?: Record<string, any> }[];
  /** Real physics (null or missing = none). */
  physics?: PhysicsBodyOptions | null;
  /** Stay still on the screen when the camera moves (scores, buttons). */
  fixed?: boolean;
  /** Roar.js code for this object: functions create(), update(dt) and onHit(other). */
  script?: string;
}

/**
 * 2D: a tile map painted in the editor, drawn behind the objects. Each row is text, one character per tile:
 * '.' is empty, a digit 0–9 draws that tile from the tileset picture, other characters use `colors`.
 */
export interface ProjectTiles {
  /** Size of one tile in pixels (default 32). */
  size?: number;
  rows: string[];
  /** Colours for drawn characters, e.g. { '#': '#5a8f4e', '~': '#3a8fd8' }. */
  colors?: Record<string, string>;
  /** Id of a picture asset holding the tiles side by side (for the digits 0–9). */
  tileset?: string;
  /** Characters that stop players and bullets (default '#=' and every digit). */
  solid?: string;
}

export interface ProjectScene {
  id: string;
  name: string;
  background?: string;
  objects: ProjectObject[];
  camera?: { follow?: string; zoom?: number; bounds?: { x: number; y: number; width: number; height: number } };
  /** 2D: a tile map (a level made of squares) behind the objects. */
  tiles?: ProjectTiles | null;
  /** 3D: where the camera starts and how it moves. */
  camera3d?: {
    x: number; y: number; z: number;
    /** The point it looks at. */
    look: { x: number; y: number; z: number };
    /** 'fixed' stays put, 'follow' follows an object (follow = its id), 'orbit' lets the player turn round with the mouse. */
    mode?: 'fixed' | 'follow' | 'orbit';
    follow?: string;
  };
  /** 3D: the sky (a real sky with sun and clouds), or none for a plain colour with soft light. */
  sky?: { time?: 'dawn' | 'morning' | 'midday' | 'golden' | 'sunset' | 'blue' | 'night'; clouds?: number } | null;
  /** Roar.js code for the whole scene: create() and update(dt). */
  script?: string;
  /** Event sheet: "when … → do …" rows, no code needed. */
  events?: GameEvent[];
}

export interface RoarProject {
  format: typeof PROJECT_FORMAT;
  version: number;
  name: string;
  game: {
    width: number; height: number; background: string; pixelArt?: boolean;
    /** 2D: pixels per second²; 3D: metres per second² (default 9.8). */
    gravity?: number;
    /** '3d' for a 3D game (played by playProject3D from 'roar-engine/3d'). */
    mode?: '2d' | '3d';
  };
  assets: ProjectAsset[];
  scenes: ProjectScene[];
  /** id of the first scene. */
  startScene: string;
  /** Game-wide variables and their starting values (score, lives…), used by events and scripts. */
  variables?: Record<string, Value>;
}

/** A small, valid project to start from. */
export function newProject(name = 'My game'): RoarProject {
  return {
    format: PROJECT_FORMAT,
    version: 1,
    name,
    game: { width: 960, height: 540, background: '#14141f', gravity: 980 },
    assets: [],
    scenes: [{ id: 'scene-1', name: 'Main', objects: [] }],
    startScene: 'scene-1',
  };
}

/** Check a project file and explain clearly what is wrong. */
export function checkProject(p: any): string[] {
  const problems: string[] = [];
  if (!p || p.format !== PROJECT_FORMAT) problems.push('This is not a Roar project file (format should be "roar-project").');
  else {
    if (typeof p.version !== 'number' || p.version > PROJECT_VERSION) problems.push(`This project was made with a newer Roar Engine (version ${p.version}).`);
    if (!Array.isArray(p.scenes) || !p.scenes.length) problems.push('The project has no scenes.');
    else if (!p.scenes.some((s: any) => s.id === p.startScene)) problems.push('The start scene does not exist.');
    if (!p.game || !(p.game.width > 0) || !(p.game.height > 0)) problems.push('The game needs a width and a height.');
    if (p.game?.mode === '3d' && p.version < 2) problems.push('A 3D project needs file version 2.');
  }
  return problems;
}

