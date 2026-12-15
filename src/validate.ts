/**
 * Checking a project file before it opens or plays. Every part of the file is checked: the game settings, scenes,
 * objects and all their settings (physics, lights, particles, behaviours, cameras, sky, tile maps), assets, variables
 * and event sheets (against the shared schema in eventschema.ts), plus totals so a huge file cannot freeze the editor.
 *
 * Each finding has a level:
 *  - error: the file cannot be used safely (it is refused);
 *  - warning: it opens, but something will not work as meant (for example an event names an object that is not there);
 *  - missing: a picture, sound, model or other optional resource it points to is missing;
 *  - deprecated: an old way of writing something that still works but will change.
 */
import { ACTION_SCHEMA, CONDITION_SCHEMA, OPS, PROPS, PROPS_3D, WHERE, isColour, isKey, isVarName, type PartSpec } from './eventschema';
import { parse } from './expr';
import { PROJECT_FORMAT, PROJECT_VERSION } from './projectformat';

export type IssueLevel = 'error' | 'warning' | 'missing' | 'deprecated';
export interface Issue {
  level: IssueLevel;
  /** Where in the file, in words: Scene "Main", object "Coin 1". */
  where: string;
  message: string;
}

/** Limits that keep a bad or huge file from freezing the editor (generous for real games). */
export const LIMITS = {
  scenes: 200,
  objects: 5000,          // per scene
  totalObjects: 50_000,   // all scenes together
  events: 2000,           // per scene
  totalEvents: 10_000,
  conditionsPerEvent: 50,
  actionsPerEvent: 50,
  assets: 2000,
  assetChars: 40_000_000,       // one asset, as text in the file (about 30 MB of data)
  totalAssetChars: 200_000_000, // all assets (about 150 MB of data)
  script: 200_000,              // one script
  totalScript: 1_000_000,
  text: 10_000,
  expression: 500,
  tileRows: 200,
  tileCols: 400,
  variables: 1000,
  tags: 50,
};

const KINDS_2D = ['rect', 'circle', 'text', 'sprite'];
const KINDS_3D = ['box', 'sphere', 'cylinder', 'cone', 'capsule', 'ground', 'model', 'light', 'text3d', 'particles'];
const BODY_TYPES = ['dynamic', 'static', 'kinematic'];
const SKY_TIMES = ['dawn', 'morning', 'midday', 'golden', 'sunset', 'blue', 'night'];
const PARTICLE_EFFECTS = ['snow', 'rain', 'sparks', 'dust', 'bubbles', 'fire'];
/** Object numbers: [smallest, biggest]. */
const NUMBERS: Record<string, [number, number]> = {
  x: [-1e6, 1e6], y: [-1e6, 1e6], z: [-1e6, 1e6], rx: [-1e5, 1e5], ry: [-1e5, 1e5], rz: [-1e5, 1e5], rotation: [-1e5, 1e5],
  scale: [-1e4, 1e4], alpha: [0, 1], width: [0, 1e5], height: [0, 1e5], depth: [0, 1e5], radius: [0, 1e5],
  fontSize: [1, 2000], cornerRadius: [0, 1e5], metal: [0, 1], rough: [0, 1],
};
/** Behaviour settings: kind of value and range. */
type Opt = ['number', number, number] | ['boolean'] | ['area'];
const BEHAVIOURS: Record<string, Record<string, Opt>> = {
  platformer: { speed: ['number', 0, 1e5], jump: ['number', 0, 1e5], gravity: ['number', -1e5, 1e5], maxFall: ['number', 0, 1e5], accel: ['number', 0, 1e6], friction: ['number', 0, 1e6], jumps: ['number', 0, 100], coyote: ['number', 0, 10], buffer: ['number', 0, 10], controls: ['boolean'], animate: ['boolean'] },
  eightDirection: { speed: ['number', 0, 1e5], controls: ['boolean'], collide: ['boolean'], rotate: ['boolean'], animate: ['boolean'] },
  bullet: { speed: ['number', -1e5, 1e5], angle: ['number', -1e5, 1e5], gravity: ['number', -1e5, 1e5], bounce: ['boolean'], collide: ['boolean'], destroyOffScreen: ['boolean'] },
  wrap: { area: ['area'] },
  fade: { after: ['number', 0, 3600], duration: ['number', 0, 3600], destroy: ['boolean'] },
};
const PHYSICS_2D: Record<string, Opt | ['enum', string[]]> = {
  type: ['enum', BODY_TYPES], shape: ['enum', ['box', 'circle']], bounce: ['number', 0, 10], friction: ['number', 0, 100],
  density: ['number', 0.0001, 1e4], fixedRotation: ['boolean'], sensor: ['boolean'], fast: ['boolean'], gravityScale: ['number', -100, 100], damping: ['number', 0, 1000],
};
const BODY_3D: Record<string, Opt | ['enum', string[]]> = {
  type: ['enum', BODY_TYPES], bounce: ['number', 0, 10], friction: ['number', 0, 100], density: ['number', 0.0001, 1e4],
  fixedRotation: ['boolean'], sensor: ['boolean'], gravityScale: ['number', -100, 100],
};
const LIGHT: Record<string, Opt | ['enum', string[]]> = {
  type: ['enum', ['bulb', 'spot']], strength: ['number', 0, 1e4], range: ['number', 0, 1e4], angle: ['number', 1, 89], shadows: ['boolean'],
};
const CSS_COLOUR_WORDS = /^(#[0-9a-f]{3,8}|[a-z]{3,20}|(rgb|rgba|hsl|hsla)\([\d\s.,%deg/+-]+\))$/i;

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown, max = LIMITS.text): v is string => typeof v === 'string' && v.length <= max;

/** Check every part of a project. Returns all findings (empty = all fine). */
export function validateProject(p: unknown): Issue[] {
  const out: Issue[] = [];
  const add = (level: IssueLevel, where: string, message: string) => { if (out.length < 200) out.push({ level, where, message }); };
  const err = (where: string, message: string) => add('error', where, message);
  const warn = (where: string, message: string) => add('warning', where, message);

  if (!isObj(p) || p.format !== PROJECT_FORMAT) { err('File', 'This is not a Roar project file (format should be "roar-project").'); return out; }
  if (!Number.isInteger(p.version) || p.version < 1) err('File', 'The file version is missing.');
  else if (p.version > PROJECT_VERSION) err('File', `This project was made with a newer Roar Engine (file version ${p.version}). Update Roar Engine to open it.`);
  if (!str(p.name ?? '', 200)) err('Project', 'The project name must be text (at most 200 letters).');

  // Game settings.
  const g = p.game;
  if (!isObj(g)) { err('Game', 'The game settings are missing.'); return out; }
  if (!num(g.width) || !num(g.height) || g.width < 16 || g.height < 16 || g.width > 8192 || g.height > 8192) err('Game', 'The game needs a width and a height between 16 and 8192.');
  if (g.mode !== undefined && g.mode !== '2d' && g.mode !== '3d') err('Game', 'The game mode must be 2d or 3d.');
  const three = g.mode === '3d';
  if (three && p.version < 2) err('Game', 'A 3D project needs file version 2.');
  if (g.gravity !== undefined && (!num(g.gravity) || Math.abs(g.gravity) > 1e5)) err('Game', 'Gravity must be a number between -100,000 and 100,000.');
  if (g.background !== undefined && !(str(g.background, 64) && CSS_COLOUR_WORDS.test(g.background))) warn('Game', 'The background is not a colour such as #1b2a3a; black is used.');
  if (g.pixelArt !== undefined && typeof g.pixelArt !== 'boolean') err('Game', 'pixelArt must be true or false.');

  // Assets.
  const assets: any[] = Array.isArray(p.assets) ? p.assets : [];
  if (p.assets !== undefined && !Array.isArray(p.assets)) err('Assets', 'Assets must be a list.');
  if (assets.length > LIMITS.assets) err('Assets', `Too many assets (at most ${LIMITS.assets}).`);
  const assetById = new Map<string, any>();
  let assetChars = 0;
  for (const a of assets.slice(0, LIMITS.assets)) {
    const where = `Asset "${isObj(a) ? String(a.name).slice(0, 40) : '?'}"`;
    if (!isObj(a) || !str(a.id, 200) || !a.id) { err(where, 'It has no id.'); continue; }
    if (assetById.has(a.id)) err(where, `The id "${a.id}" is used twice.`);
    assetById.set(a.id, a);
    if (!str(a.name, 300)) err(where, 'The name must be text.');
    if (!['image', 'sound', 'model'].includes(a.type)) err(where, 'The type must be image, sound or model.');
    if (typeof a.url !== 'string' || !a.url) { err(where, 'Its data is missing.'); continue; }
    if (a.url.length > LIMITS.assetChars) err(where, 'It is bigger than about 30 MB.');
    if (/^\s*(javascript|vbscript):/i.test(a.url)) err(where, 'That address is not allowed.');
    else if (!/^(data:|blob:|https?:|\.{0,2}\/|[\w-])/i.test(a.url)) err(where, 'Its address is not a file or web address.');
    assetChars += a.url.length;
    for (const k of ['frameWidth', 'frameHeight'] as const) if (a[k] !== undefined && (!Number.isInteger(a[k]) || a[k] < 1 || a[k] > 8192)) err(where, `${k} must be a whole number from 1 to 8192.`);
    if (a.fps !== undefined && (!num(a.fps) || a.fps <= 0 || a.fps > 240)) err(where, 'fps must be a number from 0 to 240.');
    if (a.animations !== undefined) {
      if (!isObj(a.animations)) err(where, 'Animations must be names with frames, such as { "walk": "0-3" }.');
      else for (const [name, frames] of Object.entries(a.animations)) if (typeof frames !== 'string' || !/^\d+(-\d+)?(,\s*\d+(-\d+)?)*$/.test(frames)) err(where, `The animation "${name.slice(0, 30)}" needs frames such as "0-3" or "0,2,4".`);
    }
  }
  if (assetChars > LIMITS.totalAssetChars) err('Assets', 'The assets are bigger than about 150 MB in total.');

  // Variables.
  const varNames = new Set<string>();
  if (p.variables !== undefined) {
    if (!isObj(p.variables)) err('Variables', 'Variables must be names with values.');
    else {
      const entries = Object.entries(p.variables);
      if (entries.length > LIMITS.variables) err('Variables', `Too many variables (at most ${LIMITS.variables}).`);
      for (const [k, v] of entries) {
        if (!isVarName(k)) err('Variables', `"${k.slice(0, 30)}" is not a variable name (letters, digits and _, not starting with a digit).`);
        if (!(num(v) || typeof v === 'string' || typeof v === 'boolean')) err('Variables', `The variable "${k.slice(0, 30)}" must be a number, text or true/false.`);
        varNames.add(k);
      }
    }
  }

  // Scenes.
  if (!Array.isArray(p.scenes) || !p.scenes.length) { err('Scenes', 'The project has no scenes.'); return out; }
  if (p.scenes.length > LIMITS.scenes) err('Scenes', `Too many scenes (at most ${LIMITS.scenes}).`);
  const sceneIds = new Set<string>(), sceneNames = new Set<string>();
  for (const sc of p.scenes) if (isObj(sc) && typeof sc.name === 'string') sceneNames.add(sc.name);
  const sounds = new Set(assets.filter((a) => isObj(a) && a.type === 'sound').map((a) => a.name));
  let totalObjects = 0, totalEvents = 0, totalScript = 0;
  const checkScript = (where: string, s: unknown) => {
    if (s === undefined) return;
    if (!str(s, LIMITS.script)) err(where, `The script must be text of at most ${LIMITS.script.toLocaleString('en-GB')} characters.`);
    else totalScript += s.length;
  };

  for (const sc of p.scenes.slice(0, LIMITS.scenes)) {
    if (!isObj(sc) || !str(sc.id, 200) || !sc.id) { err('Scenes', 'A scene has no id.'); continue; }
    const where = `Scene "${String(sc.name ?? sc.id).slice(0, 40)}"`;
    if (sceneIds.has(sc.id)) err(where, `The id "${sc.id}" is used twice.`);
    sceneIds.add(sc.id);
    if (!str(sc.name, 200)) err(where, 'The name must be text.');
    if (sc.background !== undefined && !(str(sc.background, 64) && CSS_COLOUR_WORDS.test(sc.background))) warn(where, 'The background is not a colour; the game background is used.');
    checkScript(where, sc.script);
    if (!Array.isArray(sc.objects)) { err(where, 'Objects must be a list.'); continue; }
    if (sc.objects.length > LIMITS.objects) err(where, `Too many objects (at most ${LIMITS.objects.toLocaleString('en-GB')} in one scene).`);
    totalObjects += sc.objects.length;

    const ids = new Set<string>(), names = new Set<string>(), tags = new Set<string>();
    for (const o of sc.objects) if (isObj(o)) { if (typeof o.name === 'string') names.add(o.name); if (Array.isArray(o.tags)) for (const t of o.tags) if (typeof t === 'string') tags.add(t); }

    for (const o of sc.objects.slice(0, LIMITS.objects)) {
      if (!isObj(o) || !str(o.id, 200) || !o.id) { err(where, 'An object has no id.'); continue; }
      const ow = `${where}, object "${String(o.name ?? o.id).slice(0, 40)}"`;
      if (ids.has(o.id)) err(ow, `The id "${o.id}" is used twice.`);
      ids.add(o.id);
      if (!str(o.name, 200)) err(ow, 'The name must be text.');
      if (!(three ? KINDS_3D : KINDS_2D).includes(o.kind)) { err(ow, `"${String(o.kind).slice(0, 20)}" is not a kind of ${three ? '3D' : '2D'} object.`); continue; }
      for (const k of ['x', 'y'] as const) if (o[k] === undefined || o[k] === null) err(ow, `${k} is missing (every object needs x and y).`);
      if (o.ormAsset !== undefined) {
        if (!str(o.ormAsset, 200)) err(ow, 'The ORM asset must be an image ID.');
        else if (assetById.get(o.ormAsset)?.type !== 'image') add('missing', ow, 'The ORM image is missing.');
      }
      if (o.shaderGraph !== undefined) {
        const graph = o.shaderGraph;
        if (!isObj(graph) || !str(graph.output, 200) || !Array.isArray(graph.nodes) ||
          !graph.nodes.length || graph.nodes.length > 128 ||
          graph.nodes.some((n: unknown) => !isObj(n) || !str(n.id, 200) || !str(n.kind, 32) ||
            !Array.isArray(n.inputs) || n.inputs.length > 3 || n.inputs.some((id: unknown) => !str(id, 200)) ||
            (n.value !== undefined && (!Array.isArray(n.value) || n.value.length !== 3 || !n.value.every(num)))) ||
          !graph.nodes.some((n: {id:string}) => n.id === graph.output)) err(ow, 'Invalid shader graph.');
      }
      if (three && o.z === undefined) warn(ow, 'z is missing, so 0 is used.');
      for (const [k, [lo, hi]] of Object.entries(NUMBERS)) {
        const v = o[k];
        if (v === undefined) continue;
        if (!num(v)) { err(ow, `${k} must be a number (not ${v === null ? 'empty' : typeof v === 'number' ? String(v) : typeof v}).`); continue; }
        if (v < lo || v > hi) {
          if (k === 'alpha' || k === 'metal' || k === 'rough') warn(ow, `${k} should be between ${lo} and ${hi}; it is kept within that.`);
          else err(ow, `${k} must be between ${lo.toLocaleString('en-GB')} and ${hi.toLocaleString('en-GB')}.`);
        }
      }
      for (const k of ['visible', 'flipX', 'fixed'] as const) if (o[k] !== undefined && typeof o[k] !== 'boolean') err(ow, `${k} must be true or false.`);
      if (o.color !== undefined && !(str(o.color, 64) && CSS_COLOUR_WORDS.test(o.color))) warn(ow, 'The colour is not a colour such as #3ee6b0; a default colour is used.');
      if (o.text !== undefined && !str(o.text)) err(ow, `The text must be at most ${LIMITS.text.toLocaleString('en-GB')} letters.`);
      checkScript(ow, o.script);
      if (o.tags !== undefined && (!Array.isArray(o.tags) || o.tags.length > LIMITS.tags || o.tags.some((t: unknown) => !str(t, 100)))) err(ow, `Tags must be a list of at most ${LIMITS.tags} words.`);

      // Pictures, models and their animations.
      if (o.asset !== undefined && o.asset !== null && o.asset !== '') {
        const a = assetById.get(o.asset);
        if (!a) add('missing', ow, 'Its picture or model is missing.');
        else if (o.kind === 'sprite' && a.type !== 'image') warn(ow, `It shows "${a.name}", which is not a picture.`);
        else if (o.kind === 'model' && a.type !== 'model') warn(ow, `It shows "${a.name}", which is not a 3D model.`);
        else if (o.kind === 'sprite' && typeof o.animation === 'string' && o.animation && isObj(a.animations) && !(o.animation in a.animations)) warn(ow, `The picture has no animation called "${o.animation.slice(0, 30)}".`);
      }
      if (o.animation !== undefined && o.animation !== null && typeof o.animation !== 'string') err(ow, 'The animation must be a name.');

      // Behaviours (2D).
      if (o.behaviours !== undefined) {
        if (!Array.isArray(o.behaviours)) err(ow, 'Behaviours must be a list.');
        else for (const b of o.behaviours) {
          if (!isObj(b) || !(b.name in BEHAVIOURS)) { err(ow, `"${isObj(b) ? String(b.name).slice(0, 20) : '?'}" is not a behaviour. Try: ${Object.keys(BEHAVIOURS).join(', ')}.`); continue; }
          if (three) warn(ow, `Behaviours such as ${b.name} only work in 2D games.`);
          if (b.options !== undefined && !isObj(b.options)) { err(ow, `The ${b.name} settings must be names with values.`); continue; }
          settings(ow, `${b.name} setting`, b.options ?? {}, BEHAVIOURS[b.name]);
        }
      }
      // Physics (2D) and bodies (3D).
      if (o.physics !== undefined && o.physics !== null) {
        if (!isObj(o.physics)) err(ow, 'Physics must be settings.');
        else { if (three) warn(ow, 'physics is for 2D games; 3D games use body.'); settings(ow, 'physics setting', o.physics, PHYSICS_2D); }
      }
      if (o.body !== undefined && o.body !== null) {
        if (!isObj(o.body)) err(ow, 'The body must be settings.');
        else {
          if (!three) warn(ow, 'body is for 3D games; 2D games use physics.');
          if (o.kind === 'light' || o.kind === 'particles') warn(ow, 'Lights and particles cannot have a physics body; it is ignored.');
          settings(ow, 'body setting', o.body, BODY_3D);
        }
      }
      // Lights, particles and 3D text.
      if (o.light !== undefined) {
        if (!isObj(o.light)) err(ow, 'The light must be settings.');
        else settings(ow, 'light setting', o.light, LIGHT);
        if (o.kind !== 'light') warn(ow, 'Only light objects use light settings.');
      }
      if (o.particles !== undefined) {
        if (!isObj(o.particles)) err(ow, 'Particles must be settings.');
        else {
          if (o.particles.effect !== undefined && !PARTICLE_EFFECTS.includes(o.particles.effect)) err(ow, `The particle effect must be one of ${PARTICLE_EFFECTS.join(', ')}.`);
          if (o.particles.count !== undefined && (!Number.isInteger(o.particles.count) || o.particles.count < 1 || o.particles.count > 20000)) err(ow, 'The number of particles must be a whole number from 1 to 20,000.');
        }
      }
    }

    // Camera (2D).
    const cam = sc.camera;
    if (cam !== undefined && cam !== null) {
      if (!isObj(cam)) err(where, 'The camera must be settings.');
      else {
        if (cam.zoom !== undefined && (!num(cam.zoom) || cam.zoom < 0.05 || cam.zoom > 20)) err(where, 'The camera zoom must be between 0.05 and 20.');
        if (cam.follow !== undefined && cam.follow !== '' && !ids.has(cam.follow)) add('missing', where, 'The camera follows an object that is not there.');
        if (cam.bounds !== undefined && !(isObj(cam.bounds) && ['x', 'y', 'width', 'height'].every((k) => num(cam.bounds[k])) && cam.bounds.width > 0 && cam.bounds.height > 0)) err(where, 'The camera bounds need x, y and a width and height above 0.');
      }
    }
    // Camera and sky (3D).
    const c3 = sc.camera3d;
    if (c3 !== undefined && c3 !== null) {
      if (!isObj(c3) || !['x', 'y', 'z'].every((k) => num(c3[k])) || !isObj(c3.look) || !['x', 'y', 'z'].every((k) => num(c3.look[k]))) err(where, 'The 3D camera needs x, y, z and a point to look at (look: x, y, z).');
      else {
        if (c3.mode !== undefined && !['fixed', 'follow', 'orbit'].includes(c3.mode)) err(where, 'The 3D camera mode must be fixed, follow or orbit.');
        if (c3.follow !== undefined && c3.follow !== '' && !ids.has(c3.follow)) add('missing', where, 'The camera follows an object that is not there.');
        if (c3.mode === 'follow' && !c3.follow) warn(where, 'The camera is set to follow, but no object is chosen.');
      }
    }
    if (sc.sky !== undefined && sc.sky !== null) {
      if (!isObj(sc.sky)) err(where, 'The sky must be settings.');
      else {
        if (sc.sky.time !== undefined && !SKY_TIMES.includes(sc.sky.time)) err(where, `The sky time must be one of ${SKY_TIMES.join(', ')}.`);
        if (sc.sky.clouds !== undefined && (!num(sc.sky.clouds) || sc.sky.clouds < 0 || sc.sky.clouds > 1)) err(where, 'Clouds must be between 0 and 1.');
      }
    }
    // Tile map (2D).
    const t = sc.tiles;
    if (t !== undefined && t !== null) {
      if (!isObj(t) || !Array.isArray(t.rows) || t.rows.length > LIMITS.tileRows || t.rows.some((r: unknown) => !str(r, LIMITS.tileCols))) err(where, `The tile map must be at most ${LIMITS.tileRows} rows of ${LIMITS.tileCols} tiles.`);
      else {
        if (three) warn(where, 'Tile maps are for 2D games.');
        if (t.size !== undefined && (!num(t.size) || t.size < 4 || t.size > 512)) err(where, 'The tile size must be 4 to 512 pixels.');
        if (t.tileset !== undefined && t.tileset !== null && t.tileset !== '' && !assetById.has(t.tileset)) add('missing', where, 'The tile picture is missing.');
        if (t.colors !== undefined) {
          if (!isObj(t.colors)) err(where, 'Tile colours must be characters with colours.');
          else for (const [ch, col] of Object.entries(t.colors)) if ([...ch].length !== 1 || !isColour(col)) err(where, `Tile colour "${ch.slice(0, 5)}" needs one character and a colour such as #5a8f4e.`);
        }
        if (t.solid !== undefined && !str(t.solid, 100)) err(where, 'Solid tiles must be text listing the tile characters.');
      }
    }
    // Event sheet.
    if (sc.events !== undefined) {
      if (!Array.isArray(sc.events)) err(where, 'Events must be a list.');
      else {
        if (sc.events.length > LIMITS.events) err(where, `Too many events (at most ${LIMITS.events.toLocaleString('en-GB')} in one scene).`);
        totalEvents += sc.events.length;
        sc.events.slice(0, LIMITS.events).forEach((e: any, n: number) => checkEvent(`${where}, event ${n + 1}`, e, { three, names, tags, sceneNames, sounds, varNames }));
      }
    }
  }
  if (totalObjects > LIMITS.totalObjects) err('Project', `Too many objects in all scenes together (at most ${LIMITS.totalObjects.toLocaleString('en-GB')}).`);
  if (totalEvents > LIMITS.totalEvents) err('Project', `Too many events in all scenes together (at most ${LIMITS.totalEvents.toLocaleString('en-GB')}).`);
  if (totalScript > LIMITS.totalScript) err('Project', `The scripts are too long in total (at most ${LIMITS.totalScript.toLocaleString('en-GB')} characters).`);
  if (!sceneIds.has(p.startScene)) err('Project', 'The start scene does not exist.');
  return out;

  /** Check a group of settings against their kinds and ranges. */
  function settings(where: string, what: string, values: Record<string, any>, spec: Record<string, any>): void {
    for (const [k, v] of Object.entries(values)) {
      const s = spec[k];
      if (!s) { warn(where, `"${k.slice(0, 30)}" is not a ${what} Roar knows; it is ignored.`); continue; }
      if (v === undefined) continue;
      if (s[0] === 'number' && !(num(v) && v >= s[1] && v <= s[2])) err(where, `The ${what} ${k} must be a number between ${s[1].toLocaleString('en-GB')} and ${s[2].toLocaleString('en-GB')}.`);
      if (s[0] === 'boolean' && typeof v !== 'boolean') err(where, `The ${what} ${k} must be true or false.`);
      if (s[0] === 'enum' && !s[1].includes(v)) err(where, `The ${what} ${k} must be one of ${s[1].join(', ')}.`);
      if (s[0] === 'area' && !(isObj(v) && ['x', 'y', 'width', 'height'].every((q) => num(v[q])))) err(where, `The ${what} ${k} needs x, y, width and height.`);
    }
  }

  /** Check one event against the shared schema. */
  function checkEvent(where: string, e: any, ctx: { three: boolean; names: Set<string>; tags: Set<string>; sceneNames: Set<string>; sounds: Set<string>; varNames: Set<string> }): void {
    if (!isObj(e) || !Array.isArray(e.conditions) || !Array.isArray(e.actions)) { err(where, 'An event needs a list of conditions and a list of actions.'); return; }
    if (e.conditions.length > LIMITS.conditionsPerEvent || e.actions.length > LIMITS.actionsPerEvent) err(where, `An event can have at most ${LIMITS.conditionsPerEvent} conditions and ${LIMITS.actionsPerEvent} actions.`);
    if (e.enabled !== undefined && typeof e.enabled !== 'boolean') err(where, 'enabled must be true or false.');
    if (e.comment !== undefined && !str(e.comment, 1000)) err(where, 'The comment must be text.');
    e.conditions.slice(0, LIMITS.conditionsPerEvent).forEach((c: any, i: number) => part(`${where}, condition ${i + 1}`, c, CONDITION_SCHEMA, 'condition', ctx));
    e.actions.slice(0, LIMITS.actionsPerEvent).forEach((a: any, i: number) => part(`${where}, action ${i + 1}`, a, ACTION_SCHEMA, 'action', ctx));
  }

  function part(where: string, x: any, table: Record<string, PartSpec>, what: string, ctx: { three: boolean; names: Set<string>; tags: Set<string>; sceneNames: Set<string>; sounds: Set<string>; varNames: Set<string> }): void {
    if (!isObj(x) || typeof x.type !== 'string') { err(where, `The ${what} has no type.`); return; }
    const spec = Object.prototype.hasOwnProperty.call(table, x.type) ? table[x.type] : undefined;
    if (!spec) { err(where, `"${x.type.slice(0, 30)}" is not ${what === 'action' ? 'an' : 'a'} ${what} Roar knows.`); return; }
    if (spec.modes && !spec.modes.includes(ctx.three ? '3d' : '2d')) warn(where, `"${x.type}" only works in ${spec.modes.join(' and ').toUpperCase()} games, so it does nothing here.`);
    for (const [key, fs] of Object.entries(spec.fields)) {
      const v = x[key];
      if (v === undefined || v === '') { if (!fs.optional) err(where, `"${x.type}" needs ${key}.`); continue; }
      switch (fs.kind) {
        case 'target': case 'object': {
          if (typeof v !== 'string') { err(where, `${key} must be an object name.`); break; }
          const ok = v.startsWith('#') ? ctx.tags.has(v.slice(1)) : ctx.names.has(v) || (fs.kind === 'target' && v === 'self');
          if (!ok) warn(where, `There is no ${v.startsWith('#') ? 'object with the tag' : 'object called'} "${v.replace(/^#/, '').slice(0, 40)}" in this scene, so this does nothing.`);
          break;
        }
        case 'key': if (!isKey(v)) err(where, `"${String(v).slice(0, 20)}" is not a key name.`); break;
        case 'prop': if (!(ctx.three ? PROPS_3D : PROPS).includes(v)) err(where, `"${String(v).slice(0, 20)}" is not a property events can use (${(ctx.three ? PROPS_3D : PROPS).join(', ')}).`); break;
        case 'op': if (!OPS.includes(v)) err(where, `"${String(v).slice(0, 5)}" is not a comparison (${OPS.join(' ')}).`); break;
        case 'where': if (!WHERE.includes(v)) err(where, `${key} must be ${WHERE.join(', ')}.`); break;
        case 'number':
          if (!num(v)) err(where, `${key} must be a number.`);
          else if ((fs.min !== undefined && v < fs.min) || (fs.max !== undefined && v > fs.max)) err(where, `${key} must be between ${fs.min} and ${fs.max}.`);
          break;
        case 'value':
          if (typeof v === 'number') { if (!Number.isFinite(v)) err(where, `${key} must be a real number.`); }
          else if (typeof v === 'string') {
            if (v.length > LIMITS.expression) err(where, `${key} is too long (at most ${LIMITS.expression} characters).`);
            else if (v.trim() !== '' && Number.isNaN(Number(v)) && v !== 'true' && v !== 'false' && isNumberField(x.type, key)) {
              try { parse(v.trim()); } catch (e) { warn(where, `${key} "${v.slice(0, 40)}" is not a number or a sum Roar can work out (${(e as Error).message}), so it is used as text.`); }
            }
          } else if (typeof v !== 'boolean') err(where, `${key} must be a number, text or true/false.`);
          break;
        case 'text': if (!str(v)) err(where, `${key} must be text of at most ${LIMITS.text.toLocaleString('en-GB')} letters.`); break;
        case 'var':
          if (!isVarName(v)) err(where, `"${String(v).slice(0, 30)}" is not a variable name.`);
          else if (!ctx.varNames.has(v)) add('warning', where, `The variable "${v}" is not in the project's variables; it starts at 0.`);
          break;
        case 'scene': if (typeof v !== 'string') err(where, `${key} must be a scene name.`); else if (!ctx.sceneNames.has(v)) add('missing', where, `There is no scene called "${v.slice(0, 40)}".`); break;
        case 'sound': if (typeof v !== 'string') err(where, `${key} must be a sound name.`); else if (!ctx.sounds.has(v)) add('missing', where, `There is no sound called "${v.slice(0, 40)}".`); break;
        case 'color': if (!(typeof v === 'string' && CSS_COLOUR_WORDS.test(v))) warn(where, `${key} is not a colour such as #ffc428; a default colour is used.`); break;
      }
    }
    for (const key of Object.keys(x)) if (key !== 'type' && !(key in spec.fields)) add('warning', where, `"${key.slice(0, 30)}" is not part of "${x.type}"; it is ignored.`);
  }
}

/** Value fields that should hold numbers (or sums), so plain text there is worth a warning. */
function isNumberField(type: string, key: string): boolean {
  return (['set', 'add', 'tween', 'compare'].includes(type) && key === 'value') || (type === 'spawn' && (key === 'x' || key === 'y')) || type === 'addVar';
}

/** What is wrong enough that the file cannot be used (empty = it can be opened and played). */
export function checkProject(p: unknown): string[] {
  return validateProject(p).filter((i) => i.level === 'error').map((i) => `${i.where}: ${i.message}`).slice(0, 12);
}

/** Things worth knowing that do not stop the file opening: warnings, missing pictures or sounds, old settings. */
export function projectNotes(p: unknown): string[] {
  return validateProject(p).filter((i) => i.level !== 'error').map((i) => `${i.where}: ${i.message}`).slice(0, 12);
}
