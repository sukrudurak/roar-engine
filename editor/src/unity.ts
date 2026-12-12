/**
 * Unity starter export: turns a Roar project into a folder for a Unity 6 2D project.
 * - Scenes, objects, pictures, sounds, behaviours, physics and the camera are rebuilt by a
 *   "Roar → Build scenes" menu inside Unity.
 * - Event sheets become readable C# scripts (one per scene).
 * - Roar.js scripts are kept as comments in C# stubs, ready to translate by hand.
 * Pure functions: used by the editor and by the compile check on GitHub.
 */
import type { Action, Condition, GameEvent, ProjectObject, RoarProject } from 'roar-engine';
import CS_Roar from './unity/Roar.cs?raw';
import CS_RoarObject from './unity/RoarObject.cs?raw';
import CS_RoarSpark from './unity/RoarSpark.cs?raw';
import CS_RoarPlatformer from './unity/RoarPlatformer.cs?raw';
import CS_RoarEightDirection from './unity/RoarEightDirection.cs?raw';
import CS_RoarBullet from './unity/RoarBullet.cs?raw';
import CS_RoarWrap from './unity/RoarWrap.cs?raw';
import CS_RoarFade from './unity/RoarFade.cs?raw';
import CS_RoarCamera from './unity/RoarCamera.cs?raw';
import CS_RoarSheet from './unity/RoarSheet.cs?raw';

// Unity can only link a component to a script whose file name matches its class,
// so every component lives in its own file.
const RUNTIME_FILES: Record<string, string> = {
  Roar: CS_Roar,
  RoarObject: CS_RoarObject,
  RoarSpark: CS_RoarSpark,
  RoarPlatformer: CS_RoarPlatformer,
  RoarEightDirection: CS_RoarEightDirection,
  RoarBullet: CS_RoarBullet,
  RoarWrap: CS_RoarWrap,
  RoarFade: CS_RoarFade,
  RoarCamera: CS_RoarCamera,
  RoarSheet: CS_RoarSheet,
};
import BUILDER from './unity/RoarBuilder.cs?raw';

export const str = (s: unknown) => JSON.stringify(String(s ?? ''));
export const num = (n: unknown, d = 0) => {
  const v = Number(n);
  return `${Number.isFinite(v) ? v : d}f`;
};
/** A safe C# class name from any text. */
export function pascal(s: string, fallback = 'Thing'): string {
  const p = s.normalize('NFKD').replace(/[^\w ]+/g, ' ').split(/[\s_]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join('');
  const out = p.replace(/^[^A-Za-z_]+/, '');
  return out || fallback;
}

function value(v: unknown, self = 'null'): string {
  return `Roar.Value(${str(v)}, ${self})`;
}

function condition(c: Condition, key: string): string {
  switch (c.type) {
    case 'start': return 'first';
    case 'everyFrame': return 'true';
    case 'every': return `Roar.Every(${str(key)}, ${num(c.seconds, 1)})`;
    case 'keyPressed': return `Roar.Key(${str(c.key)}, true)`;
    case 'keyDown': return `Roar.Key(${str(c.key)}, false)`;
    case 'pointerPressed': return 'Input.GetMouseButtonDown(0)';
    case 'clicked': return `Roar.Clicked(picked, ${str(c.target)})`;
    case 'overlaps': return `Roar.Overlaps(picked, ${str(c.target)}, ${str(c.other)})`;
    case 'compare': return `Roar.Filter(picked, ${str(c.target)}, o => Roar.Compare(Roar.GetProp(o, ${str(c.prop)}), ${str(c.op)}, ${value(c.value, 'o')}))`;
    case 'onGround': return `Roar.Filter(picked, ${str(c.target)}, o => o.onGround)`;
    case 'offScreen': return `Roar.Filter(picked, ${str(c.target)}, o => Roar.OffScreen(o))`;
    case 'noneLeft': return `Roar.Find(${str(c.target)}).Count == 0`;
    case 'variable': return `Roar.Compare(Roar.GetVar(${str(c.name)}), ${str(c.op)}, ${value(c.value)})`;
    case 'chance': return `UnityEngine.Random.value * 100f < ${num(c.percent, 50)}`;
  }
  return 'false /* unknown condition */';
}

function each(target: string, body: string): string {
  return `foreach (var t in new List<RoarObject>(picked.Get(${str(target)}))) ${body}`;
}

function action(a: Action): string {
  switch (a.type) {
    case 'set': return each(a.target, `Roar.SetProp(t, ${str(a.prop)}, ${value(a.value, 't')});`);
    case 'add': return each(a.target, `Roar.SetProp(t, ${str(a.prop)}, Roar.ToNumber(Roar.GetProp(t, ${str(a.prop)})) + Roar.Num(${str(a.value)}, t));`);
    case 'destroy': return each(a.target, 'Roar.Destroy(t);');
    case 'spawn':
      return a.at
        ? each(a.at, `Roar.Spawn(${str(a.object)}, Roar.RoarX(t) + Roar.Num(${str(a.x ?? 0)}, t), Roar.RoarY(t) + Roar.Num(${str(a.y ?? 0)}, t));`)
        : `Roar.Spawn(${str(a.object)}, Roar.Num(${str(a.x ?? 0)}), Roar.Num(${str(a.y ?? 0)}));`;
    case 'setVar': return `Roar.SetVar(${str(a.name)}, ${value(a.value)});`;
    case 'addVar': return `Roar.AddVar(${str(a.name)}, Roar.Num(${str(a.value)}));`;
    case 'setText': return each(a.target, `Roar.SetText(t, Roar.Fill(${str(a.text)}, t));`);
    case 'goTo': return `{ Roar.GoTo(${str(a.scene)}); return; }`;
    case 'restart': return '{ Roar.Restart(); return; }';
    case 'shake': return `Roar.Shake(${num(a.power, 8)});`;
    case 'burst': return each(a.target, `Roar.Burst(t, ${str(a.color ?? '#ffffff')});`);
    case 'playSound': return `Roar.PlaySound(${str(a.sound)});`;
    case 'jump': return each(a.target, 'Roar.Jump(t);');
    case 'tween': return each(a.target, `Roar.Glide(this, t, ${str(a.prop)}, Roar.Num(${str(a.value)}, t), ${num(a.seconds, 0.3)});`);
    case 'log': return `Debug.Log(Roar.Fill(${str(a.text)}));`;
  }
  return '// (unknown action)';
}

export function sentence(e: GameEvent): string {
  const c = e.conditions.map((x) => x.type).join(' and ') || 'always';
  const a = e.actions.map((x) => x.type).join(', ');
  return `${c} → ${a}`;
}

/** One scene's event sheet as a readable C# script. */
export function eventsScript(p: RoarProject, sceneName: string, events: GameEvent[], className: string): string {
  const vars = Object.entries(p.variables ?? {})
    .map(([k, v]) => `            Roar.SetVarDefault(${str(k)}, ${typeof v === 'number' ? `${v}f` : typeof v === 'boolean' ? (v ? '1f' : '0f') : str(v)});`)
    .join('\n');
  const blocks = events.map((e, i) => {
    const conds = e.conditions.map((c, ci) => condition(c, `${className}:${e.id}:${ci}`));
    const head = `        // ${i + 1}. ${(e.comment || sentence(e)).replace(/\n/g, ' ')}${e.enabled === false ? ' (switched off in Roar)' : ''}`;
    if (e.enabled === false || !e.actions.length) return `${head}\n`;
    const acts = e.actions.map((a) => `                ${action(a)}`).join('\n');
    return `${head}
        {
            var picked = new Picked();
            if (${conds.length ? conds.join('\n                && ') : 'true'})
            {
${acts}
            }
        }
`;
  });
  return `// Event sheet of the scene "${sceneName}", turned into C# by Roar Engine.
// Each block is one event: "if (conditions) { actions }". Objects picked by a condition
// (for example by "touches") are the only ones the actions change — like in Roar Engine.
using System.Collections.Generic;
using UnityEngine;
using RoarEngine;

namespace RoarGame
{
    public class ${className} : MonoBehaviour
    {
        bool first = true;

        void Awake()
        {
${vars || '            // (no variables)'}
        }

        void Update()
        {
${blocks.join('\n').split('\n').map((l) => (l ? `    ${l}` : l)).join('\n')}            first = false;
        }
    }
}
`;
}

/** A Roar.js script kept as comments, inside a C# class to fill in. */
function scriptStub(className: string, objects: string[], code: string): string {
  const commented = code.split('\n').map((l) => `    // ${l}`).join('\n');
  return `// Roar.js script of: ${objects.join(', ')}
// Roar Engine keeps the original code below as comments. Rewrite it in C# here —
// create() → Start(), update(dt) → Update() with Time.deltaTime, onHit(other) → OnCollisionEnter2D.
using UnityEngine;
using RoarEngine;

namespace RoarGame
{
    public class ${className} : MonoBehaviour
    {
        RoarObject self;

        void Start()
        {
            self = GetComponent<RoarObject>();
        }

        void Update()
        {
        }
    }

    // ---- Original Roar.js code ----
${commented}
}
`;
}

export function dataUrlBytes(url: string): { bytes: Uint8Array; ext: string } | null {
  const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(url);
  if (!m) return null;
  const mime = m[1];
  const ext = ({ 'model/gltf-binary': 'glb', 'application/octet-stream': 'glb', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'png', 'image/gif': 'gif', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/ogg': 'ogg' } as Record<string, string>)[mime] ?? 'bin';
  const raw = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return { bytes, ext };
}

const BEHAVIOUR_CLASS: Record<string, string> = { platformer: 'RoarPlatformer', eightDirection: 'RoarEightDirection', bullet: 'RoarBullet', wrap: 'RoarWrap', fade: 'RoarFade' };
const BEHAVIOUR_FIELDS: Record<string, Record<string, string>> = {
  platformer: { speed: 'speed', jump: 'jump', gravity: 'gravity', jumps: 'jumps' },
  eightDirection: { speed: 'speed', rotate: 'rotate' },
  bullet: { speed: 'speed', angle: 'angle', bounce: 'bounce' },
  wrap: {},
  fade: { after: 'after', duration: 'duration', destroy: 'destroyAtEnd' },
};

function sheetFrames(spec: string | undefined): number[] {
  if (!spec) return [0];
  const out: number[] = [];
  for (const part of spec.split(',')) {
    const m = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(part);
    if (m) for (let i = +m[1]; i <= +m[2]; i++) out.push(i);
    else if (part.trim()) out.push(Number(part));
  }
  return out.filter((n) => Number.isFinite(n));
}

/** All files of the Unity starter (paths inside the zip). */
export function unityFiles(p: RoarProject, shapes: { square: Uint8Array; circle: Uint8Array }, note = ''): Record<string, string | Uint8Array> {
  const files: Record<string, string | Uint8Array> = {};
  const R = 'Assets/Roar/';
  for (const [name, code] of Object.entries(RUNTIME_FILES)) files[`${R}Runtime/${name}.cs`] = code;
  files[`${R}Editor/RoarBuilder.cs`] = BUILDER;
  files['Assets/Resources/RoarSprites/roar-square.png'] = shapes.square;
  files['Assets/Resources/RoarSprites/roar-circle.png'] = shapes.circle;

  // Pictures and sounds.
  const spriteFile = new Map<string, string>();
  const taken = new Set<string>();
  const prepare: string[] = [];
  for (const a of p.assets) {
    const d = dataUrlBytes(a.url);
    if (!d) continue;
    let base = a.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'asset';
    while (taken.has(base)) base += '-2';
    taken.add(base);
    if (a.type === 'image') {
      const file = `${base}.${d.ext}`;
      files[`Assets/Resources/RoarSprites/${file}`] = d.bytes;
      spriteFile.set(a.id, file);
      prepare.push(`        RoarBuilder.PrepareSprite(${str(file)}, ${p.game.pixelArt ? 'true' : 'false'}, ${a.frameWidth ?? 0}, ${a.frameHeight ?? 0}, false);`);
    } else files[`Assets/Resources/RoarSounds/${a.name}.${d.ext}`] = d.bytes;
  }

  // Roar.js scripts → C# stubs (one per different script text).
  const scriptClass = new Map<string, string>();
  const usedClasses = new Set<string>();
  const unique = (name: string) => { let n = name, i = 2; while (usedClasses.has(n)) n = `${name}${i++}`; usedClasses.add(n); return n; };
  const byCode = new Map<string, ProjectObject[]>();
  for (const s of p.scenes) for (const o of s.objects) if (o.script?.trim()) byCode.set(o.script, [...(byCode.get(o.script) ?? []), o]);
  for (const [code, objs] of byCode) {
    const cls = unique(`${pascal(objs[0].name.replace(/\s*\d+$/, ''))}Script`);
    for (const o of objs) scriptClass.set(o.id, cls);
    files[`${R}Scripts/${cls}.cs`] = scriptStub(cls, objs.map((o) => o.name), code);
  }

  // Scenes: events → C#, and the builder that makes the Unity scenes.
  const sceneBuilders: string[] = [];
  const sceneNames: string[] = [];
  const g = p.game;
  for (const s of p.scenes) {
    const sceneFile = s.name.replace(/[^\w\- ]+/g, '').trim() || pascal(s.name, 'Scene');
    sceneNames.push(sceneFile);
    let eventsClass = '';
    if (s.events?.length) {
      eventsClass = unique(`${pascal(s.name, 'Scene')}Events`);
      files[`${R}Events/${eventsClass}.cs`] = eventsScript(p, s.name, s.events, eventsClass);
    }
    const lines: string[] = [];
    lines.push(`        var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);`);
    lines.push(`        var cam = RoarBuilder.MakeCamera(${num(g.width)}, ${num(g.height)}, ${str(s.background || g.background)});`);
    lines.push(`        var templates = new GameObject("Roar Templates");`);
    lines.push(`        GameObject go;`);
    const objectLines = (o: ProjectObject, order: number, parent: string) => {
      const kind = o.kind;
      const fontPx = o.fontSize ?? 32;
      const w = kind === 'rect' ? o.width ?? 64 : kind === 'circle' ? (o.radius ?? 32) * 2 : kind === 'text' ? (o.text ?? '').length * fontPx * 0.6 : 0;
      const h = kind === 'rect' ? o.height ?? 64 : kind === 'circle' ? (o.radius ?? 32) * 2 : kind === 'text' ? fontPx : 0;
      const colour = o.color ?? (kind === 'rect' ? '#3ee6b0' : kind === 'circle' ? '#fe9c53' : '#ffffff');
      const sprite = kind === 'sprite' ? spriteFile.get(o.asset ?? '') ?? '' : '';
      const out: string[] = [];
      out.push(`        go = RoarBuilder.Make(${str(kind)}, ${str(o.name)}, ${num(o.x)}, ${num(o.y)}, ${num(w)}, ${num(h)}, ${str(colour)}, ${str(sprite)}, ${order}, ${num(o.rotation ?? 0)}, ${num(o.scale ?? 1, 1)}, ${num(o.alpha ?? 1, 1)}, ${o.visible === false ? 'false' : 'true'}, new string[] { ${(o.tags ?? []).map(str).join(', ')} }, ${parent});`);
      if (kind === 'text') out.push(`        go.GetComponent<TextMesh>().text = ${str(o.text ?? '')};`);
      if (o.flipX) out.push('        go.GetComponent<SpriteRenderer>().flipX = true;');
      const asset = p.assets.find((a) => a.id === o.asset);
      if (kind === 'sprite' && asset?.frameWidth && asset.frameHeight && sprite) {
        const anim = o.animation && asset.animations?.[o.animation] ? asset.animations[o.animation] : Object.values(asset.animations ?? {})[0];
        out.push(`        RoarBuilder.Animate(go, ${str(sprite)}, new int[] { ${sheetFrames(anim).join(', ')} }, ${num(asset.fps ?? 10, 10)});`);
      }
      if ((o.tags ?? []).includes('solid')) out.push('        RoarBuilder.Solid(go);');
      for (const b of o.behaviours ?? []) {
        const cls = BEHAVIOUR_CLASS[b.name];
        if (!cls) continue;
        if (b.name === 'platformer' || b.name === 'eightDirection' || b.name === 'bullet') out.push('        RoarBuilder.Body(go);');
        out.push(`        { var b = go.AddComponent<${cls}>();`);
        for (const [k, field] of Object.entries(BEHAVIOUR_FIELDS[b.name] ?? {})) {
          const v = b.options?.[k];
          if (v === undefined) continue;
          out.push(`          b.${field} = ${typeof v === 'boolean' ? String(v) : k === 'jumps' ? String(Math.round(Number(v))) : num(v)};`);
        }
        out.push('        }');
      }
      if (o.physics) {
        const ph = o.physics;
        out.push(`        RoarBuilder.Physics(go, ${str(ph.type ?? 'dynamic')}, ${num(ph.bounce ?? 0.2)}, ${num(ph.friction ?? 0.5)}, ${num(ph.density ?? 1, 1)}, ${ph.fixedRotation ? 'true' : 'false'}, ${ph.sensor ? 'true' : 'false'});`);
      }
      const sc = scriptClass.get(o.id);
      if (sc) out.push(`        go.AddComponent<RoarGame.${sc}>();`);
      return out;
    };
    s.objects.forEach((o, i) => {
      lines.push(`        // ${o.name}`);
      lines.push(...objectLines(o, i, o.fixed ? 'cam.transform' : 'null'));
      if (s.camera?.follow === o.id) lines.push('        cam.GetComponent<RoarCamera>().follow = go.transform;');
    });
    lines.push('        // Hidden copies of every object, for "Make a copy" events.');
    s.objects.forEach((o, i) => { lines.push(...objectLines(o, i, 'templates.transform')); lines.push('        go.SetActive(false);'); });
    if (eventsClass) lines.push(`        new GameObject("Roar Events").AddComponent<RoarGame.${eventsClass}>();`);
    if (s.camera?.zoom && s.camera.zoom !== 1) lines.push(`        cam.orthographicSize /= ${num(s.camera.zoom, 1)};`);
    lines.push(`        EditorSceneManager.SaveScene(scene, "Assets/Roar/Scenes/${sceneFile}.unity");`);
    sceneBuilders.push(`    static void Build${pascal(sceneFile, 'Scene')}${sceneBuilders.length}()\n    {\n${lines.join('\n')}\n    }`);
  }
  const start = p.scenes.findIndex((s) => s.id === p.startScene);
  const order = [Math.max(0, start), ...p.scenes.map((_, i) => i).filter((i) => i !== Math.max(0, start))];

  files[`${R}Editor/RoarBuild.cs`] = `// Made by the Roar Engine Unity starter export for "${p.name}".
// In Unity choose the menu  Roar → Build scenes  to make the scenes from your Roar project.
using System.Collections.Generic;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using RoarEngine;

public static class RoarBuild
{
    [MenuItem("Roar/Build scenes")]
    public static void Build()
    {
        if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
        System.IO.Directory.CreateDirectory("Assets/Roar/Scenes");
        RoarBuilder.PrepareSprite("roar-square.png", false, 0, 0, true);
        RoarBuilder.PrepareSprite("roar-circle.png", false, 0, 0, true);
${prepare.join('\n')}
        AssetDatabase.Refresh();
        PlayerSettings.defaultScreenWidth = ${Math.round(g.width)};
        PlayerSettings.defaultScreenHeight = ${Math.round(g.height)};
${p.scenes.map((_, i) => `        Build${pascal(sceneNames[i], 'Scene')}${i}();`).join('\n')}
        var list = new List<EditorBuildSettingsScene>();
${order.map((i) => `        list.Add(new EditorBuildSettingsScene("Assets/Roar/Scenes/${sceneNames[i]}.unity", true));`).join('\n')}
        EditorBuildSettings.scenes = list.ToArray();
        EditorSceneManager.OpenScene("Assets/Roar/Scenes/${sceneNames[Math.max(0, start)]}.unity");
        Debug.Log("[Roar] Scenes built. Press Play!");
    }

${sceneBuilders.join('\n\n')}
}
`;

  files['ROAR-UNITY-GUIDE.md'] = `# ${p.name} — Unity starter

Made with Roar Engine. This is a **starter**, not a perfect copy: scenes, objects, pictures, sounds,
behaviours, physics, the camera and event sheets come across; Roar.js scripts arrive as comments to rewrite in C#.
Tile maps do not come across yet: rebuild them with Unity's Tilemap tools.
${note}
## How to open it (Unity 6)

1. In **Unity Hub** → **New project** → choose the **Universal 2D** (or **2D**) template → Create.
2. Close nothing: in your computer's file manager, copy the **Assets** folder from this zip **into the new project's folder**
   (say yes to merging folders).
3. Back in Unity wait for it to finish importing, then choose the menu **Roar → Build scenes**.
4. Press **▶ Play**.

## Where things are
- \`Assets/Roar/Scenes\` — the scenes (made by Roar → Build scenes; run it again after changing the Roar files).
- \`Assets/Roar/Events\` — each scene's event sheet as C#: \`if (conditions) { actions }\`.
- \`Assets/Roar/Scripts\` — your Roar.js scripts as comments inside C# classes, ready to translate.
- \`Assets/Roar/Runtime\` — small helpers (Roar.cs), RoarObject and the behaviours (platformer, 8 directions, bullet, wrap, fade), one file each.
- \`Assets/Resources\` — pictures and sounds.

## Roar → Unity cheat sheet
| Roar Engine | Unity |
|---|---|
| pixels, y goes down | units (100 pixels = 1 unit), y goes up |
| \`actor.x += 200 * dt\` | \`transform.position += new Vector3(2f * Time.deltaTime, 0, 0)\` |
| \`create()\` / \`update(dt)\` | \`Start()\` / \`Update()\` |
| \`input.isDown('left')\` | \`Roar.Key("left", false)\` or \`Input.GetKey(KeyCode.LeftArrow)\` |
| \`find('Player')\` | \`Roar.Find("Player")[0]\` or \`GameObject.Find("Player")\` |
| \`vars.score\` | \`Roar.GetVar("score")\` |
| \`scene.burst(x, y)\` | \`Roar.Burst(obj, "#ffc428")\` |
`;
  return files;
}
