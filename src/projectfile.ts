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
const KINDS_2D = ['rect', 'circle', 'text', 'sprite'];
const KINDS_3D = ['box', 'sphere', 'cylinder', 'cone', 'capsule', 'ground', 'model', 'light', 'text3d', 'particles'];
/** Numbers an object may have, and how big they may be. */
const NUMBERS: Record<string, number> = {
  x: 1e6, y: 1e6, z: 1e6, rx: 1e5, ry: 1e5, rz: 1e5, rotation: 1e5, scale: 1e4, alpha: 1,
  width: 1e5, height: 1e5, depth: 1e5, radius: 1e5, fontSize: 2000, cornerRadius: 1e5, metal: 1, rough: 1,
};
/** Limits that keep a bad or huge file from freezing the editor. */
export const LIMITS = { scenes: 200, objects: 5000, events: 2000, assets: 2000, assetChars: 40_000_000, script: 200_000, text: 10_000, tileRows: 200, tileCols: 400 };

/**
 * Check a project file before it is opened or played. Returns what is wrong in plain words (empty = fine).
 * It checks the shape of everything: scenes, objects, assets, events and tile maps, that numbers are real
 * numbers within sensible limits, that ids are unique and that pictures, sounds and models exist.
 */
export function checkProject(p: any): string[] {
  const problems: string[] = [];
  const bad = (msg: string) => { if (problems.length < 12) problems.push(msg); };
  const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
  const str = (v: unknown, max = LIMITS.text) => typeof v === 'string' && v.length <= max;

  if (!isObj(p) || p.format !== PROJECT_FORMAT) return ['This is not a Roar project file (format should be "roar-project").'];
  if (typeof p.version !== 'number' || !Number.isInteger(p.version) || p.version < 1) bad('The file version is missing.');
  else if (p.version > PROJECT_VERSION) bad(`This project was made with a newer Roar Engine (version ${p.version}).`);
  if (!str(p.name ?? '', 200)) bad('The project name is not text.');

  const g = p.game;
  if (!isObj(g) || !Number.isFinite(g.width) || !Number.isFinite(g.height) || g.width < 16 || g.height < 16 || g.width > 8192 || g.height > 8192) bad('The game needs a width and a height between 16 and 8192.');
  else {
    if (g.mode !== undefined && g.mode !== '3d' && g.mode !== '2d') bad('The game mode must be 2d or 3d.');
    if (g.mode === '3d' && p.version < 2) bad('A 3D project needs file version 2.');
    if (g.gravity !== undefined && !Number.isFinite(g.gravity)) bad('Gravity must be a number.');
    if (g.background !== undefined && !str(g.background, 64)) bad('The game background must be a colour.');
  }
  const three = isObj(g) && g.mode === '3d';

  // Assets: pictures, sounds and models (kept inside the file or next to it).
  const assetIds = new Set<string>();
  if (p.assets !== undefined && !Array.isArray(p.assets)) bad('Assets must be a list.');
  const assets: any[] = Array.isArray(p.assets) ? p.assets : [];
  if (assets.length > LIMITS.assets) bad(`Too many assets (most ${LIMITS.assets}).`);
  let chars = 0;
  for (const a of assets.slice(0, LIMITS.assets)) {
    const where = `Asset "${isObj(a) ? String(a.name).slice(0, 40) : '?'}"`;
    if (!isObj(a) || !str(a.id, 200) || !a.id) { bad(`${where}: it has no id.`); continue; }
    if (assetIds.has(a.id)) bad(`${where}: the id "${a.id}" is used twice.`);
    assetIds.add(a.id);
    if (!['image', 'sound', 'model'].includes(a.type)) bad(`${where}: the type must be image, sound or model.`);
    if (typeof a.url !== 'string' || a.url.length > LIMITS.assetChars) bad(`${where}: it is missing or bigger than 30 MB.`);
    else if (/^\s*(javascript|vbscript):/i.test(a.url)) bad(`${where}: that address is not allowed.`);
    else chars += a.url.length;
  }
  if (chars > 5 * LIMITS.assetChars) bad('The assets are bigger than about 150 MB in total.');

  // Variables.
  if (p.variables !== undefined) {
    if (!isObj(p.variables)) bad('Variables must be names with values.');
    else for (const [k, v] of Object.entries(p.variables)) if (!['number', 'string', 'boolean'].includes(typeof v) || (typeof v === 'number' && !Number.isFinite(v))) bad(`The variable "${k.slice(0, 40)}" must be a number, text or true/false.`);
  }

  // Scenes.
  if (!Array.isArray(p.scenes) || !p.scenes.length) { bad('The project has no scenes.'); return problems; }
  if (p.scenes.length > LIMITS.scenes) bad(`Too many scenes (most ${LIMITS.scenes}).`);
  const sceneIds = new Set<string>();
  for (const sc of p.scenes.slice(0, LIMITS.scenes)) {
    if (!isObj(sc) || !str(sc.id, 200) || !sc.id) { bad('A scene has no id.'); continue; }
    const where = `Scene "${String(sc.name ?? sc.id).slice(0, 40)}"`;
    if (sceneIds.has(sc.id)) bad(`${where}: the id "${sc.id}" is used twice.`);
    sceneIds.add(sc.id);
    if (!str(sc.name, 200)) bad(`${where}: the name is not text.`);
    if (sc.script !== undefined && !str(sc.script, LIMITS.script)) bad(`${where}: the script is not text or is too long.`);
    if (!Array.isArray(sc.objects)) { bad(`${where}: objects must be a list.`); continue; }
    if (sc.objects.length > LIMITS.objects) bad(`${where}: too many objects (most ${LIMITS.objects}).`);
    const ids = new Set<string>();
    for (const o of sc.objects.slice(0, LIMITS.objects)) {
      if (!isObj(o) || !str(o.id, 200) || !o.id) { bad(`${where}: an object has no id.`); continue; }
      const ow = `${where}, object "${String(o.name ?? o.id).slice(0, 40)}"`;
      if (ids.has(o.id)) bad(`${ow}: the id "${o.id}" is used twice.`);
      ids.add(o.id);
      if (!str(o.name, 200)) bad(`${ow}: the name is not text.`);
      if (!(three ? KINDS_3D : KINDS_2D).includes(o.kind)) bad(`${ow}: "${String(o.kind).slice(0, 20)}" is not a ${three ? '3D' : '2D'} kind of object.`);
      // Every object needs a place: x and y are required. Other numbers may be left out (they have defaults),
      // but if they are there they must be real numbers.
      for (const k of ['x', 'y'] as const) if (typeof o[k] !== 'number') bad(`${ow}: ${k} is missing (every object needs x and y).`);
      for (const [k, max] of Object.entries(NUMBERS)) {
        const v = o[k];
        if (v === undefined) continue;
        if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > max) bad(`${ow}: ${k} must be a number between -${max} and ${max}.`);
      }
      if (o.text !== undefined && !str(o.text)) bad(`${ow}: the text is not text or is too long.`);
      if (o.script !== undefined && !str(o.script, LIMITS.script)) bad(`${ow}: the script is not text or is too long.`);
      if (o.tags !== undefined && (!Array.isArray(o.tags) || o.tags.some((t: unknown) => !str(t, 100)))) bad(`${ow}: tags must be a list of words.`);
      if (o.behaviours !== undefined && (!Array.isArray(o.behaviours) || o.behaviours.some((b: unknown) => !isObj(b) || typeof b.name !== 'string'))) bad(`${ow}: behaviours must be a list.`);
      for (const k of ['physics', 'body', 'light', 'particles'] as const) if (o[k] !== undefined && o[k] !== null && !isObj(o[k])) bad(`${ow}: ${k} must be settings.`);
    }
    // Event sheets.
    if (sc.events !== undefined) {
      if (!Array.isArray(sc.events)) bad(`${where}: events must be a list.`);
      else {
        if (sc.events.length > LIMITS.events) bad(`${where}: too many events (most ${LIMITS.events}).`);
        sc.events.slice(0, LIMITS.events).forEach((e: any, n: number) => {
          const ok = (l: unknown) => Array.isArray(l) && l.length <= 50 && l.every((x) => isObj(x) && typeof x.type === 'string');
          if (!isObj(e) || !ok(e.conditions) || !ok(e.actions)) bad(`${where}: event ${n + 1} needs lists of conditions and actions.`);
        });
      }
    }
    // Tile map.
    const t = sc.tiles;
    if (t !== undefined && t !== null) {
      if (!isObj(t) || !Array.isArray(t.rows) || t.rows.length > LIMITS.tileRows || t.rows.some((r: unknown) => !str(r, LIMITS.tileCols))) bad(`${where}: the tile map must be at most ${LIMITS.tileRows} rows of ${LIMITS.tileCols} tiles.`);
      else {
        if (t.size !== undefined && (!Number.isFinite(t.size) || t.size < 4 || t.size > 512)) bad(`${where}: the tile size must be 4 to 512 pixels.`);
        if (t.colors !== undefined && !isObj(t.colors)) bad(`${where}: tile colours must be characters with colours.`);
      }
    }
  }
  if (!sceneIds.has(p.startScene)) bad('The start scene does not exist.');
  return problems;
}


/**
 * Things in a project that will not stop it opening but are worth knowing: objects whose picture or model
 * is missing, a tile picture that is missing, a camera that follows an object that is gone.
 * (Call checkProject first.)
 */
export function projectNotes(p: RoarProject): string[] {
  const notes: string[] = [];
  const assetIds = new Set((p.assets ?? []).map((a) => a.id));
  for (const sc of p.scenes) {
    const ids = new Set(sc.objects.map((o) => o.id));
    for (const o of sc.objects) if (o.asset && !assetIds.has(o.asset)) notes.push(`Scene "${sc.name}", object "${o.name}": its picture or model is missing.`);
    if (sc.tiles?.tileset && !assetIds.has(sc.tiles.tileset)) notes.push(`Scene "${sc.name}": the tile picture is missing.`);
    const follow = sc.camera?.follow ?? sc.camera3d?.follow;
    if (follow && !ids.has(follow)) notes.push(`Scene "${sc.name}": the camera follows an object that is not there.`);
  }
  return notes.slice(0, 12);
}
