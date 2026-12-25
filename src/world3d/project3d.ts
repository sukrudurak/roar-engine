/**
 * Play a 3D Roar project (game.mode '3d'): the same file the editor saves, with 3D shapes, models, a sky,
 * a camera, real 3D physics and Roar.js scripts. The editor's 3D view builds its objects with buildObject3D too,
 * so what you see while editing is what you get when you press Play.
 */
import {graphMaterial} from '../engine3d/shaderGraph';
import { Mesh } from '../engine3d/scene';
import { Game3D } from './Game3D';
import { Scene3D } from './Scene3D';
import type { Actor3D } from './Actor3D';
import { PARTICLES, spotTarget } from './kinds3d';
import { checkProject, type ProjectAsset, type ProjectObject, type ProjectScene, type RoarProject } from '../projectfile';
import { compile, gameVars, hex, lmsHelper, portal, portalHelper, prepareScripts, safe, showStartError, type ScriptHooks } from '../scripting';
import type { EventHost, EventRunner } from '../events';
import type { Actor } from '../Actor';

let eventsModule: Promise<typeof import('../events')> | undefined;

/** @internal Build one 3D object of a project into a scene (used by the player and by the editor's 3D view). */
export async function buildObject3D(scene: Scene3D, o: ProjectObject, assets: ProjectAsset[]): Promise<Actor3D | null> {
  const ormMap = o.ormAsset ? assets.find(a=>a.id===o.ormAsset && a.type==='image')?.url : undefined;
  const look = { ormMap, color: hex(o.color, '#3ee6b0'), metal: o.metal ?? 0, rough: o.rough ?? 0.6 };
  const z = o.z ?? 0;
  let a: Actor3D;
  switch (o.kind) {
    case 'box':
      a = scene.box(o.x, o.y, z, { x: o.width ?? 1, y: o.height ?? 1, z: o.depth ?? 1 }, look);
      break;
    case 'sphere':
      a = scene.sphere(o.x, o.y, z, o.radius ?? 0.5, look);
      break;
    case 'cylinder':
      a = scene.cylinder(o.x, o.y, z, o.radius ?? 0.5, o.height ?? 1, look);
      break;
    case 'cone':
      a = scene.cone(o.x, o.y, z, o.radius ?? 0.5, o.height ?? 1, look);
      break;
    case 'capsule':
      a = scene.capsule(o.x, o.y, z, o.radius ?? 0.4, o.height ?? 1, look);
      break;
    case 'ground':
      a = scene.ground(o.width ?? 40, { ...look, color: hex(o.color, '#3a7d44'), rough: o.rough ?? 0.9 });
      a.x = o.x; a.y = o.y; a.z = z;
      break;
    case 'model': {
      const asset = assets.find((x) => x.id === o.asset);
      if (!asset) {
        console.warn(`[Roar.js] "${o.name}" has no model yet.`);
        return null;
      }
      // A model kept inside the project is a data: URL with no file ending: name its type for the loader.
      const known = /\.(glb|gltf|fbx|obj)(\?|#|$)/i.test(asset.url);
      a = await scene.model(known ? asset.url : `${asset.url}#model.glb`, o.x, o.y, z);
      if (o.animation && a.animations.includes(o.animation)) a.play(o.animation);
      break;
    }
    case 'light': {
      const l = o.light ?? {};
      const color = hex(o.color, '#fff4d6');
      if (l.type === 'spot') {
        const t = spotTarget(o);
        a = scene.spotlight(o.x, o.y, z, t, { color, strength: l.strength ?? 50, angle: l.angle ?? 30, shadows: l.shadows });
      } else {
        a = scene.bulb(o.x, o.y, z, { color, strength: l.strength ?? 20, range: l.range ?? 20, shadows: l.shadows });
      }
      a.data.light = true;
      if (o.visible === false) a.visible = false;
      if (o.tags?.length) a.tag(...o.tags);
      a.data.objectName = o.name;
      return a;
    }
    case 'text3d':
      a = await scene.text3d(o.text ?? 'Hello', o.x, o.y, z, { ...look, size: o.height ?? 1, depth: o.depth ?? 0.3 });
      break;
    case 'particles': {
      const fx = PARTICLES[o.particles?.effect ?? 'snow'];
      a = scene.particles({
        ...fx,
        count: Math.min(20000, Math.max(1, o.particles?.count ?? fx.count)),
        color: o.color ? hex(o.color, '#ffffff') : fx.color,
        area: { x: o.width ?? 10, y: o.height ?? 6, z: o.depth ?? 10 },
        centre: { x: 0, y: 0, z: 0 },
      });
      // The dots live round the actor, so moving the actor moves the whole effect.
      a.x = o.x; a.y = o.y; a.z = z;
      if (o.visible === false) a.visible = false;
      if (o.tags?.length) a.tag(...o.tags);
      a.data.objectName = o.name;
      return a;
    }
    default:
      return null;
  }
  if (o.shaderGraph && a.obj instanceof Mesh && o.kind !== 'model') {
    try { a.obj.material.meshShader = graphMaterial(o.shaderGraph); }
    catch (e) { console.warn('Invalid shader graph', e); }
  }
  if (o.kind !== 'ground') {
    a.rx = o.rx ?? 0;
    a.ry = o.ry ?? 0;
    a.rz = o.rz ?? 0;
  }
  if (o.scale !== undefined && o.scale !== 1) a.scale = o.scale;
  if (o.alpha !== undefined && o.alpha < 1 && o.kind !== 'model') a.opacity = o.alpha;
  if (o.visible === false) a.visible = false;
  if (o.tags?.length) a.tag(...o.tags);
  a.data.objectName = o.name;
  return a;
}

/** @internal Move a light built by buildObject3D to where the object is now (a spot also points again). */
export function placeLight3D(a: Actor3D, o: ProjectObject): void {
  a.x = o.x; a.y = o.y; a.z = o.z ?? 0;
  const target = (a.obj as unknown as { target?: { position: { set(x: number, y: number, z: number): void } } }).target;
  if (target && o.light?.type === 'spot') { const t = spotTarget(o); target.position.set(t.x, t.y, t.z); }
}

/** @internal Light and sky for a 3D project scene (also used by the editor's 3D view). */
export async function setupWorld3D(scene: Scene3D, project: RoarProject, ps: ProjectScene): Promise<void> {
  if (ps.sky) {
    await scene.realSky({ time: ps.sky.time ?? 'midday', clouds: ps.sky.clouds ?? 0.35 });
  } else {
    scene.sky(ps.background || project.game.background || '#8ec5ff');
    scene.skyLight('#dfefff', '#3a5a40', 0.8);
    scene.sun(8, 16, 6, { strength: 2.2 });
  }
}

/** Build a Scene3D class from one project scene. */
function sceneFor3D(project: RoarProject, ps: ProjectScene, byName: Map<string, ProjectScene>): new () => Scene3D {
  return class ProjectScene3DRun extends Scene3D {
    private hooks: { where: string; h: ScriptHooks; actor?: Actor3D }[] = [];
    private told = new Set<string>();
    private named = new Map<string, Actor3D>();
    private common: Record<string, unknown> = {};
    private live = false;
    private objs: Actor3D[] = [];
    private events?: EventRunner;
    private soundCache = new Map<string, Promise<{ play(): void }>>();
    private texts = new Map<string, { set(v: string): void }>();

    /** The name of this scene (used by SCORM reporting). */
    readonly sceneName = ps.name;

    async create() {
      if (ps.script?.trim() || ps.objects.some((o) => o.script?.trim())) await prepareScripts();
      await setupWorld3D(this, project, ps);
      if (ps.objects.some((o) => o.body)) await this.physics({ gravity: project.game.gravity ?? 9.81 });

      const goTo = (name: string) => {
        const target = byName.get(name);
        if (!target) return console.warn(`[Roar.js] No scene called "${name}".`);
        const next = sceneFor3D(project, target, byName);
        const p = portal();
        void Promise.resolve(p?.between ? p.between(() => this.game.go(next)) : this.game.go(next)).catch(() => undefined);
      };
      this.common = {
        scene: this,
        input: this.input,
        game: this.game,
        find: (name: string) => this.named.get(name) ?? null,
        findAll: (tag: string) => this.withTag(tag),
        goTo,
        asset: (name: string) => project.assets.find((x) => x.name === name)?.url ?? '',
        vars: gameVars(this.game, project),
        lms: lmsHelper(),
        portal: portalHelper(),
      };

      for (const o of ps.objects) {
        const a = await buildObject3D(this, o, project.assets);
        if (a) { this.named.set(o.name, a); this.objs.push(a); }
      }
      // Physics and scripts once everything exists (so find() works everywhere).
      for (const o of ps.objects) {
        const a = this.named.get(o.name);
        if (a) await this.setupObject(o, a);
      }
      if (ps.events?.some((e) => e.enabled !== false)) {
        eventsModule ??= import('../events');
        const { EventRunner } = await eventsModule;
        this.events = new EventRunner(ps.events, this.eventHost(goTo));
      }
      this.hooks.push({ where: `scene ${ps.name}`, h: compile(ps.script, `scene ${ps.name}`, { self: this, ...this.common }) });

      const cam = ps.camera3d ?? { x: 0, y: 4, z: 9, look: { x: 0, y: 0.5, z: 0 } };
      this.camera.moveTo(cam.x, cam.y, cam.z).lookAt(cam.look.x, cam.look.y, cam.look.z);
      if (cam.mode === 'orbit') await this.orbit(cam.look);
      if (cam.mode === 'follow' && cam.follow) {
        const target = this.named.get(ps.objects.find((o) => o.id === cam.follow)?.name ?? '');
        if (target) {
          const back = Math.hypot(cam.x - target.x, cam.z - target.z) || 8;
          this.camera.follow(target, { distance: back, height: Math.max(1, cam.y - target.y) });
        }
      }
      for (const { where, h } of this.hooks) if (h.create) safe(where, () => h.create!(), this.told);
      this.live = true;
    }

    /** Physics and the script of one object (also for copies made during play). */
    private async setupObject(o: ProjectObject, a: Actor3D): Promise<void> {
      if (o.body && o.kind !== 'light' && o.kind !== 'particles') await a.physics({ ...o.body, type: o.kind === 'ground' ? 'static' : o.body.type });
      const h = compile(o.script, o.name, { self: a, ...this.common });
      if (h.onHit) a.onHit = (other) => safe(o.name, () => h.onHit!(other), this.told);
      this.hooks.push({ where: o.name, h, actor: a });
      if (h.create && this.live) safe(o.name, () => h.create!(), this.told);
    }

    /** Everything the event sheet needs from a 3D scene. */
    private eventHost(goTo: (name: string) => void): EventHost {
      const scene = this;
      const as2 = (list: Actor3D[]) => list as unknown as Actor[];
      const as3 = (a: Actor) => a as unknown as Actor3D;
      return {
        find: (target) => as2(target.startsWith('#') ? scene.withTag(target.slice(1)) : scene.objs.filter((a) => a.alive && a.data.objectName === target)),
        vars: gameVars(scene.game, project),
        input: scene.input,
        pointer: () => scene.input.pointer,
        screen: { width: scene.game.width, height: scene.game.height, toScreen: (x, y) => ({ x, y }) },
        spawn: async (name, x, y, z) => {
          const template = ps.objects.find((o) => o.name === name) ?? project.scenes.flatMap((s2) => s2.objects).find((o) => o.name === name);
          if (!template) { console.warn(`[Roar.js] Cannot make a copy: no object called "${name}".`); return null; }
          const o = { ...template, x, y, z: z ?? template.z };
          const a = await buildObject3D(scene, o, project.assets);
          if (!a) return null;
          scene.objs.push(a);
          await scene.setupObject(template, a);
          return a as unknown as Actor;
        },
        goTo,
        restart: () => { void scene.game.go(sceneFor3D(project, ps, byName)).catch(() => undefined); },
        shake: (p) => scene.shake(Math.min(1, p / 25)),
        burst: (x, y, c, z) => scene.burst(x, y, z ?? 0, c),
        playSound: (name) => {
          const asset = project.assets.find((x) => x.name === name && x.type === 'sound');
          if (!asset) return console.warn(`[Roar.js] No sound called "${name}".`);
          let snd = scene.soundCache.get(name);
          if (!snd) { snd = scene.sound(asset.url, { autoplay: false }); scene.soundCache.set(name, snd); }
          void snd.then((x) => x.play());
        },
        tween: (t, prop, v, sec) => { scene.tween(t, { [prop]: v }, sec); },
        log: (text) => console.info(`[Roar.js] ${text}`),
        pick: () => scene.pick() as unknown as Actor | null,
        offScreen: (a) => {
          const c = scene.camera.cam;
          const v = c.view, pr = c.projection, p = as3(a);
          const w = [p.x, p.y, p.z, 1];
          const vv = [0, 1, 2, 3].map((r) => v[r] * w[0] + v[4 + r] * w[1] + v[8 + r] * w[2] + v[12 + r] * w[3]);
          const q = [0, 1, 2, 3].map((r) => pr[r] * vv[0] + pr[4 + r] * vv[1] + pr[8 + r] * vv[2] + pr[12 + r] * vv[3]);
          return q[3] <= 0 || Math.abs(q[0] / q[3]) > 1.15 || Math.abs(q[1] / q[3]) > 1.15;
        },
        jump: (a) => {
          const p = as3(a);
          if (p.body) { if (p.body.onGround) p.body.push(0, 6, 0); }
          else if (p.onGround || !p.gravity) { p.vy = 6; p.gravity = true; }
        },
        showText: (text, where) => {
          let t = scene.texts.get(where);
          if (!t) { t = scene.text(50, where === 'top' ? 8 : where === 'middle' ? 50 : 92, text, { fontSize: where === 'middle' ? 40 : 26, fontWeight: 700 }); scene.texts.set(where, t); }
          t.set(text);
        },
      };
    }

    update(dt: number) {
      for (const { where, h, actor } of [...this.hooks]) {
        if (!h.update || (actor && !actor.alive)) continue;
        safe(where, () => h.update!(dt), this.told);
      }
      // Physics bodies know when they stand on something; events read it as onGround.
      // (Destroyed objects are left out: their bodies are gone.)
      if (this.objs.some((a) => !a.alive)) this.objs = this.objs.filter((a) => a.alive);
      for (const a of this.objs) if (a.body) a.onGround = a.body.onGround;
      this.events?.run(dt);
    }
  };
}

/**
 * Play a 3D Roar project (the file the Roar Engine editor saves for a 3D game).
 *
 * ```js
 * import { playProject3D } from 'roar-engine/3d';
 * const project = await (await fetch('my-game.roar.json')).json();
 * const game = playProject3D(project, { parent: '#game' });
 * ```
 */
export function playProject3D(project: RoarProject, opts: { parent?: HTMLElement | string; scene?: string; onReady?: (game: Game3D) => void } = {}): Game3D {
  const problems = checkProject(project);
  if (problems.length) throw new Error(`[Roar.js] ${problems.join(' ')}`);
  if (project.game.mode !== '3d') throw new Error("[Roar.js] This is a 2D project: play it with playProject from 'roar-engine'.");
  const g = project.game;
  const parent = typeof opts.parent === 'string' ? document.querySelector<HTMLElement>(opts.parent) ?? undefined : opts.parent;
  const game = new Game3D({ width: g.width, height: g.height, background: g.background, parent });
  const byName = new Map(project.scenes.map((s) => [s.name, s]));
  const first = project.scenes.find((s) => s.id === (opts.scene ?? project.startScene)) ?? project.scenes[0];
  void game.start(sceneFor3D(project, first, byName)).then(() => {
    opts.onReady?.(game);
    portal()?.ready?.(game);
  }, (e) => showStartError(game.canvas, e));
  return game;
}
