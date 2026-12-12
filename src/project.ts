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
import { compile, gameVars, hex, lmsHelper, portal, portalHelper, prepareScripts, safe, showStartError, type ScriptHooks } from './scripting';

export { PROJECT_FORMAT, PROJECT_VERSION, newProject, checkProject, projectNotes, validateProject, LIMITS } from './projectfile';
export type { Issue, IssueLevel } from './projectfile';
export type { RoarProject, ProjectScene, ProjectObject, ProjectAsset, ProjectBody3D, ProjectLight3D, ParticleEffect3D, ProjectTiles, Kind2D, Kind3D } from './projectfile';
export { DEFAULT_TILE_COLORS, DEFAULT_SOLID } from './projectfile';
import { checkProject, DEFAULT_SOLID, DEFAULT_TILE_COLORS, type ProjectAsset, type ProjectObject, type ProjectScene, type RoarProject } from './projectfile';

let eventsModule: Promise<typeof import('./events')> | undefined;

/** Change scene; on a games website this is a natural break for an advert. */
function changeScene(game: Game, next: new () => Scene): void {
  const p = portal();
  // A scene that cannot start is reported by go() and cleared away; the game keeps running.
  void Promise.resolve(p?.between ? p.between(() => game.go(next)) : game.go(next)).catch(() => undefined);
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
      if (ps.script?.trim() || ps.objects.some((o) => o.script?.trim())) await prepareScripts();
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

      // The tile map first, so it is behind everything and solid before anything moves.
      const t = ps.tiles;
      if (t?.rows?.some((r) => /[^. ]/.test(r))) {
        const sheet = t.tileset ? project.assets.find((x) => x.id === t.tileset)?.url : undefined;
        await this.tilemap({ map: t.rows.map((r) => r.replace(/ /g, '.')), size: t.size ?? 32, tiles: sheet, colors: t.colors ?? DEFAULT_TILE_COLORS, solid: t.solid ?? DEFAULT_SOLID });
      }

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
  if (project.game.mode === '3d') throw new Error("[Roar.js] This is a 3D project: play it with playProject3D from 'roar-engine/3d'.");
  const g = project.game;
  const game = new Game({ width: g.width, height: g.height, background: g.background, pixelArt: g.pixelArt, parent: opts.parent });
  const byName = new Map(project.scenes.map((s) => [s.name, s]));
  const first = project.scenes.find((s) => s.id === (opts.scene ?? project.startScene)) ?? project.scenes[0];
  void game.start(sceneFor(project, first, byName)).then(() => {
    opts.onReady?.(game);
    portal()?.ready?.(game);
  }, (e) => showStartError(game.canvas, e));
  return game;
}
