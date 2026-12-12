/**
 * Types for the 2D extras. The code for each extra downloads only when a game first uses it.
 */
import type { Actor } from './Actor';

/** How one animation in a sprite sheet is made. */
export type SheetAnimation =
  /** Frame numbers, e.g. [0, 1, 2, 3] */
  | number[]
  /** A range or a list as text, e.g. '0-5' or '0,2,4' */
  | string
  | { frames: number[] | string; fps?: number; loop?: boolean };

export interface SheetOptions {
  /** Width of one frame in pixels. */
  frameWidth: number;
  /** Height of one frame in pixels. */
  frameHeight: number;
  /** Named animations, e.g. { idle: '0-1', run: '2-7', jump: [8] }. Frames count left to right, top to bottom from 0. */
  animations?: Record<string, SheetAnimation>;
  /** Frames per second (default 10). */
  fps?: number;
  /** Space around and between frames in the picture (pixels). */
  margin?: number;
  spacing?: number;
  /** Size on screen (default 1). */
  scale?: number;
}

/** An actor made from a sprite sheet. */
export interface AnimatedActor extends Actor {
  /** Play an animation by name. Calling it again with the same name keeps it going. */
  play(name: string, opts?: { loop?: boolean; speed?: number; restart?: boolean }): this;
  /** Freeze on the current frame. */
  stop(): this;
  /** Show one frame number from the sheet. */
  showFrame(frame: number): this;
  /** The animation playing now ('' when none). */
  readonly animation: string;
  /** Names of every animation. */
  readonly animations: string[];
  /** Called when an animation that does not loop reaches its end. */
  onAnimationEnd?: (name: string) => void;
}

/** A sound you can play, stop and change. */
export interface Sound {
  play(opts?: { volume?: number; rate?: number }): void;
  stop(): void;
  /** 0 = silent, 1 = normal. */
  volume(v: number): void;
}

export interface TileMapOptions {
  /**
   * The level as rows of text, e.g.
   * ['..........', '..C...C...', '###..#####'].
   * Each character is one tile. Digits 0–9 draw that tile from the tileset picture.
   * Other characters are markers (empty) that you can find() — handy for 'P' player or 'C' coin.
   */
  map: string[] | number[][];
  /** Size of one tile in pixels. */
  size: number;
  /** The tileset picture: all tiles side by side (and in rows), each `size` pixels. */
  tiles?: string;
  /** Which character draws which tile number, e.g. { '#': 0, '=': 1, '^': 2 }. */
  key?: Record<string, number>;
  /** No picture? Draw coloured blocks instead, e.g. { '#': '#5a3', '=': '#963' }. */
  colors?: Record<string, number | string>;
  /** Characters (or tile numbers) that block movement. Default: every drawn tile. */
  solid?: string | number[];
  /** Top-left corner of the map in the world (default 0, 0). */
  x?: number;
  y?: number;
}

/** A grid of tiles: a level for a platformer, a maze, a dungeon... */
export interface TileMap {
  /** Size of the whole map in pixels. */
  readonly width: number;
  readonly height: number;
  readonly cols: number;
  readonly rows: number;
  readonly size: number;
  readonly x: number;
  readonly y: number;
  /** Things placed in a Tiled map (object layers): name, type, x, y, width, height, properties. */
  readonly objects: { name: string; type: string; x: number; y: number; width: number; height: number; properties: Record<string, unknown> }[];
  /** Centre points (in pixels) of every tile with this character or tile number. */
  find(what: string | number): { x: number; y: number; col: number; row: number }[];
  /** The character or tile number at a column and row ('' / -1 = empty or outside). */
  tileAt(col: number, row: number): string | number;
  /** Change one tile, e.g. break a block: map.setTile(4, 2, '.'). */
  setTile(col: number, row: number, what: string | number): void;
  /** Is there a solid tile at this point (in pixels)? */
  isSolidAt(x: number, y: number): boolean;
  /** Column and row of a point in pixels. */
  cellAt(x: number, y: number): { col: number; row: number };
  /** Remove the map. */
  destroy(): void;
}

export interface PhysicsOptions {
  /** Pull down in pixels per second² (default 980). Use 0 for space or top-down games. */
  gravity?: number;
  /** Pixels in one physics metre (default 50). Bigger = things feel lighter. */
  scale?: number;
}

/** The physics world of a scene. */
export interface PhysicsWorld {
  /** Pull down in pixels per second². */
  gravity: number;
  /** Stop and start the physics. */
  paused: boolean;
  /** Draw the outline of every physics shape (handy while building). */
  debug(on?: boolean): void;
}

export interface PhysicsBodyOptions {
  /** 'dynamic' falls and bounces (default), 'static' never moves (floors, walls), 'kinematic' moves only when your code moves it (lifts, platforms). */
  type?: 'dynamic' | 'static' | 'kinematic';
  /** 'box' or 'circle'. Default: circles for this.circle(), boxes for everything else. */
  shape?: 'box' | 'circle';
  /** 0 = no bounce, 1 = super bouncy (default 0.2). */
  bounce?: number;
  /** 0 = ice, 1 = rubber (default 0.5). */
  friction?: number;
  /** Heavier things push lighter things (default 1). */
  density?: number;
  /** Never tip over or spin (good for players). */
  fixedRotation?: boolean;
  /** Feels hits (onHit) but nothing bumps into it (coins, goals, trigger zones). */
  sensor?: boolean;
  /** For very fast things, so they never pass through walls. */
  fast?: boolean;
  /** 0 = floats, 1 = normal, 2 = falls twice as fast. */
  gravityScale?: number;
  /** Slows movement down, like air or water (default 0). */
  damping?: number;
}

/** A physics body on an actor. Change actor.x, actor.y, actor.vx or actor.vy as normal; physics follows. */
export interface PhysicsBody {
  readonly type: 'dynamic' | 'static' | 'kinematic';
  /** Speed in pixels per second. */
  readonly velocity: { x: number; y: number };
  setVelocity(x: number, y: number): void;
  /** A kick: adds this much speed (pixels per second), e.g. push(0, -500) to jump. */
  push(x: number, y: number): void;
  /** Spin in degrees per second. */
  spin(degreesPerSecond: number): void;
  /** Take the actor out of physics again. */
  remove(): void;
}
