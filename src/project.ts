/**
 * Roar projects: one JSON file (plus pictures and sounds) that describes a whole game.
 * The Roar Engine editor saves this format, and playProject() runs it — in the editor's
 * Play button, on a web page, and later in every export.
 */
import { Game } from './Game';
import { Scene } from './Scene';
import type { Actor, BehaviourName } from './Actor';
import type { PhysicsBodyOptions } from './types2d';
import type { Input } from './Input';
import type { GameEvent, Value, EventRunner } from './events';

let eventsModule: Promise<typeof import('./events')> | undefined;

export const PROJECT_FORMAT = 'roar-project';
export const PROJECT_VERSION = 1;

/** A picture or a sound the game uses. url can be a web address or a data: URL. */
export interface ProjectAsset {
  id: string;
  name: string;
  type: 'image' | 'sound';
  url: string;
  /** Sprite sheets: size of one frame. */
  frameWidth?: number;
  frameHeight?: number;
  /** Sprite sheets: named animations, e.g. { idle: '0-1', run: '2-7' }. */
  animations?: Record<string, string>;
  fps?: number;
}

/** One thing in a scene. Rotation is in degrees. */
export interface ProjectObject {
  id: string;
  name: string;
  kind: 'rect' | 'circle' | 'text' | 'sprite';
  x: number;
  y: number;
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
  /** text */
  text?: string;
  fontSize?: number;
  /** sprite: the asset id; animation: which animation to start with */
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

export interface ProjectScene {
  id: string;
  name: string;
  background?: string;
  objects: ProjectObject[];
  camera?: { follow?: string; zoom?: number; bounds?: { x: number; y: number; width: number; height: number } };
  /** Roar.js code for the whole scene: create() and update(dt). */
  script?: string;
  /** Event sheet: "when … → do …" rows, no code needed. */
  events?: GameEvent[];
}

export interface RoarProject {
  format: typeof PROJECT_FORMAT;
  version: number;
  name: string;
  game: { width: number; height: number; background: string; pixelArt?: boolean; gravity?: number };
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
    version: PROJECT_VERSION,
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
  }
  return problems;
}

/** What a script can use. */
interface ScriptHooks {
  create?: () => void | Promise<void>;
  update?: (dt: number) => void;
  onHit?: (other: Actor | null) => void;
}

/**
 * Turn script text into hooks. The code can use: self, scene, input, game, find(name), findAll(tag),
 * goTo(sceneName), asset(name), vars, lms (SCORM) and portal (games websites).
 */
function compile(code: string | undefined, where: string, vars: Record<string, unknown>): ScriptHooks {
  if (!code || !code.trim()) return {};
  const names = Object.keys(vars);
  try {
    const fn = new Function(
      ...names,
      `"use strict";\n${code}\n;return {
        create: typeof create === 'function' ? create : undefined,
        update: typeof update === 'function' ? update : undefined,
        onHit: typeof onHit === 'function' ? onHit : undefined,
      };`,
    );
    return fn(...names.map((n) => vars[n]));
  } catch (e) {
    console.error(`[Roar.js] The script of "${where}" has a mistake: ${(e as Error).message}`);
    return {};
  }
}

/** Run a script hook, and report (once) instead of stopping the game when it fails. */
function safe(where: string, fn: () => unknown, told: Set<string>): void {
  try {
    const r = fn();
    if (r && typeof (r as Promise<unknown>).catch === 'function') (r as Promise<unknown>).catch((e) => report(where, e, told));
  } catch (e) {
    report(where, e, told);
  }
}

function report(where: string, e: unknown, told: Set<string>): void {
  if (told.has(where)) return;
  told.add(where);
  console.error(`[Roar.js] Error in the script of "${where}": ${(e as Error)?.message ?? e}`);
}

function hex(c: string | undefined, fallback: string): string {
  return c && c.trim() ? c : fallback;
}

/** Game-wide variables live on the game, so they last from scene to scene. */
function gameVars(game: Game, project: RoarProject): Record<string, Value> {
  const g = game as Game & { roarVars?: Record<string, Value> };
  return (g.roarVars ??= { ...(project.variables ?? {}) });
}

/** Talks to a learning platform when the game runs inside a SCORM package. */
function lmsHelper() {
  const lms = () => (globalThis as { roarLMS?: { complete(): void; score(raw: number, max?: number): void } }).roarLMS;
  return {
    complete: () => lms()?.complete(),
    score: (raw: number, max?: number) => lms()?.score(raw, max),
  };
}

/**
 * A games website the game is published on (itch.io, Poki, CrazyGames…), set by the export as
 * window.roarPortal. Without one every call does nothing.
 */
interface Portal {
  ready?(game: Game): void;
  gameplayStart?(): void;
  gameplayStop?(): void;
  adBreak?(): Promise<void>;
  rewarded?(): Promise<boolean>;
  happy?(): void;
  between?(go: () => Promise<void>): Promise<void>;
}
const portal = () => (globalThis as { roarPortal?: Portal }).roarPortal;

/** For scripts: talk to the games website. Safe to call anywhere — it does nothing when there is none. */
function portalHelper() {
  return {
    /** The player is playing again (after a menu, pause or game over). */
    gameplayStart: () => portal()?.gameplayStart?.(),
    /** Play has stopped: game over, a menu or a pause. */
    gameplayStop: () => portal()?.gameplayStop?.(),
    /** A natural break: the website may show an advert. The game is paused and quiet until it ends. */
    adBreak: (): Promise<void> => portal()?.adBreak?.() ?? Promise.resolve(),
    /** Offer a reward for watching an advert. Resolves true only if the player earned it. Tell the player first! */
    rewarded: (): Promise<boolean> => portal()?.rewarded?.() ?? Promise.resolve(false),
    /** A big moment (beat a boss, new high score): some websites celebrate it. */
    happy: () => portal()?.happy?.(),
  };
}

/** Change scene; on a games website this is a natural break for an advert. */
function changeScene(game: Game, next: new () => Scene): void {
  const p = portal();
  void (p?.between ? p.between(() => game.go(next)) : game.go(next));
}

/** Build a Scene class from one project scene. */
function sceneFor(project: RoarProject, ps: ProjectScene, byName: Map<string, ProjectScene>): new () => Scene {
  const assets = new Map(project.assets.map((a) => [a.id, a]));
  return class ProjectSceneRun extends Scene {
    private hooks: { where: string; h: ScriptHooks; actor?: Actor }[] = [];
    private told = new Set<string>();
    private named = new Map<string, Actor>();

    /** The name of this scene (used by SCORM reporting). */
    readonly sceneName = ps.name;

    async create() {
      if (ps.background) this.game.app.renderer.background.color = ps.background;
      const needsPhysics = ps.objects.some((o) => o.physics);
      if (needsPhysics) await this.physics({ gravity: project.game.gravity ?? 980 });

      const goTo = (name: string) => {
        const target = byName.get(name);
        if (!target) return console.warn(`[Roar.js] No scene called "${name}".`);
        changeScene(this.game, sceneFor(project, target, byName));
      };
      this.common = {
        scene: this,
        input: this.input as Input,
        game: this.game,
        find: (name: string) => this.named.get(name) ?? null,
        findAll: (tag: string) => this.withTag(tag),
        goTo,
        /** The address of a picture or sound in the project, by its name. */
        asset: (name: string) => project.assets.find((x) => x.name === name)?.url ?? '',
        /** Game-wide variables (also used by event sheets). */
        vars: gameVars(this.game, project),
        /** Report to Moodle or another LMS (SCORM export): lms.complete(), lms.score(7, 10). Does nothing elsewhere. */
        lms: lmsHelper(),
        /** Talk to a games website (itch.io, Poki, CrazyGames export): portal.adBreak(), portal.rewarded(), portal.happy(). Does nothing elsewhere. */
        portal: portalHelper(),
      };

      for (const o of ps.objects) {
        const a = await this.build(o, assets);
        if (!a) continue;
        this.named.set(o.name, a);
      }
      // Behaviours, physics and scripts once everything exists (so find() works everywhere).
      for (const o of ps.objects) {
        const a = this.named.get(o.name);
        if (a) await this.setup(o, a);
      }
      this.hooks.push({ where: `scene ${ps.name}`, h: compile(ps.script, `scene ${ps.name}`, { self: this, ...this.common }) });

      const cam = ps.camera;
      if (cam?.zoom) this.camera.zoom = cam.zoom;
      if (cam?.bounds) this.camera.bounds(cam.bounds.x, cam.bounds.y, cam.bounds.width, cam.bounds.height);
      if (cam?.follow) {
        const target = this.named.get(ps.objects.find((o) => o.id === cam.follow)?.name ?? '');
        if (target) this.camera.follow(target);
      }
      if (ps.events?.some((e) => e.enabled !== false)) {
        eventsModule ??= import('./events');
        const { EventRunner } = await eventsModule;
        this.events = new EventRunner(ps.events, this.eventHost(goTo));
      }
      for (const { where, h } of this.hooks) if (h.create) safe(where, () => h.create!(), this.told);
      this.live = true;
    }

    private common: Record<string, unknown> = {};
    private live = false;
    private objs: Actor[] = [];
    private events?: EventRunner;
    private soundCache = new Map<string, Promise<{ play(): void }>>();

    /** Behaviours, physics and the script of one object. */
    private async setup(o: ProjectObject, a: Actor): Promise<void> {
      for (const b of o.behaviours ?? []) await a.behave(b.name, { ...(b.options ?? {}) });
      if (o.physics) await a.physics({ ...o.physics });
      const h = compile(o.script, o.name, { self: a, ...this.common });
      if (h.onHit) a.onHit = (other) => safe(o.name, () => h.onHit!(other), this.told);
      this.hooks.push({ where: o.name, h, actor: a });
      // Copies made during play start straight away.
      if (h.create && this.live) safe(o.name, () => h.create!(), this.told);
    }

    /** Everything the event sheet needs from this scene. */
    private eventHost(goTo: (name: string) => void) {
      const scene = this;
      return {
        find: (target: string) => (target.startsWith('#') ? scene.withTag(target.slice(1)) : scene.objs.filter((a) => a.alive && a.data.objectName === target)),
        vars: gameVars(scene.game, project),
        input: scene.input,
        pointer: () => scene.pointer,
        screen: { width: scene.width, height: scene.height, toScreen: (x: number, y: number) => scene.camera.toScreen(x, y) },
        spawn: async (name: string, x: number, y: number) => {
          const template = ps.objects.find((o) => o.name === name) ?? project.scenes.flatMap((s2) => s2.objects).find((o) => o.name === name);
          if (!template) { console.warn(`[Roar.js] Cannot make a copy: no object called "${name}".`); return null; }
          const a = await scene.build({ ...template, x, y }, assets);
          if (a) await scene.setup(template, a);
          return a;
        },
        goTo,
        restart: () => changeScene(scene.game, sceneFor(project, ps, byName)),
        shake: (p: number) => scene.shake(p),
        burst: (x: number, y: number, c: string) => scene.burst(x, y, c),
        playSound: (name: string) => {
          const asset = project.assets.find((x) => x.name === name && x.type === 'sound');
          if (!asset) return console.warn(`[Roar.js] No sound called "${name}".`);
          let snd = scene.soundCache.get(name);
          if (!snd) { snd = scene.sound(asset.url); scene.soundCache.set(name, snd); }
          void snd.then((x) => x.play());
        },
        tween: (t: Actor, prop: string, v: number, sec: number) => {
          if (prop === 'rotation') v = (v * Math.PI) / 180;
          scene.tween(t, { [prop]: v }, sec);
        },
        log: (text: string) => console.info(`[Roar.js] ${text}`),
      };
    }

    update(dt: number) {
      for (const { where, h, actor } of [...this.hooks]) {
        if (!h.update || (actor && !actor.alive)) continue;
        safe(where, () => h.update!(dt), this.told);
      }
      this.events?.run(dt);
    }

    private async build(o: ProjectObject, assets: Map<string, ProjectAsset>): Promise<Actor | null> {
      let a: Actor;
      switch (o.kind) {
        case 'rect':
          a = this.rect(o.x, o.y, o.width ?? 64, o.height ?? 64, hex(o.color, '#3ee6b0'), o.cornerRadius ?? 0);
          break;
        case 'circle':
          a = this.circle(o.x, o.y, o.radius ?? 32, hex(o.color, '#fe9c53'));
          break;
        case 'text':
          a = this.text(o.x, o.y, o.text ?? 'Text', { fontSize: o.fontSize ?? 32, fill: hex(o.color, '#ffffff'), fontWeight: 'bold' });
          break;
        case 'sprite': {
          const asset = o.asset ? assets.get(o.asset) : undefined;
          if (!asset) {
            console.warn(`[Roar.js] "${o.name}" has no picture yet.`);
            return null;
          }
          if (asset.frameWidth && asset.frameHeight) {
            const sheet = await this.spriteSheet(o.x, o.y, asset.url, {
              frameWidth: asset.frameWidth,
              frameHeight: asset.frameHeight,
              animations: asset.animations,
              fps: asset.fps,
            });
            if (o.animation && sheet.animations.includes(o.animation)) sheet.play(o.animation);
            a = sheet;
          } else a = await this.sprite(o.x, o.y, asset.url);
          break;
        }
        default:
          return null;
      }
      a.rotation = ((o.rotation ?? 0) * Math.PI) / 180;
      if (o.scale !== undefined && o.scale !== 1) a.scale = o.scale;
      if (o.flipX) a.flipX = true;
      if (o.alpha !== undefined) a.alpha = o.alpha;
      if (o.visible === false) a.visible = false;
      if (o.tags?.length) a.tag(...o.tags);
      if (o.fixed) a.fixToScreen();
      a.data.objectName = o.name;
      this.objs.push(a);
      return a;
    }
  };
}

/**
 * Play a Roar project (the file the Roar Engine editor saves).
 *
 * ```js
 * import { playProject } from 'roar-engine';
 * const project = await (await fetch('my-game.roar.json')).json();
 * const game = playProject(project, { parent: '#game' });
 * ```
 */
export function playProject(project: RoarProject, opts: { parent?: HTMLElement | string; scene?: string; onReady?: (game: Game) => void } = {}): Game {
  const problems = checkProject(project);
  if (problems.length) throw new Error(`[Roar.js] ${problems.join(' ')}`);
  const g = project.game;
  const game = new Game({ width: g.width, height: g.height, background: g.background, pixelArt: g.pixelArt, parent: opts.parent });
  const byName = new Map(project.scenes.map((s) => [s.name, s]));
  const first = project.scenes.find((s) => s.id === (opts.scene ?? project.startScene)) ?? project.scenes[0];
  void game.start(sceneFor(project, first, byName)).then(() => {
    opts.onReady?.(game);
    portal()?.ready?.(game);
  });
  return game;
}
