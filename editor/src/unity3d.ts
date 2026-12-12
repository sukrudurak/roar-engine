/**
 * Unity starter export for 3D games: a folder for a Unity 6 3D (URP) project.
 * - Scenes, shapes, colours, models (.glb), lights, 3D text, particles, real physics, the sky and the
 *   camera are rebuilt by a "Roar → Build scenes" menu inside Unity.
 * - Event sheets and Roar.js scripts arrive as comments inside C# classes, ready to rewrite.
 * Roar 3D and Unity both use metres with y up; Roar's z points the other way, so z is turned round here.
 * Pure functions: used by the editor and the tests.
 */
import type { ProjectObject, ProjectScene, RoarProject } from 'roar-engine';
import { PARTICLES, spotTarget } from '../../src/world3d/kinds3d';
import { dataUrlBytes, num, pascal, sentence, str } from './unity';
import CS_Builder3D from './unity/RoarBuilder3D.cs?raw';
import CS_Follow3D from './unity/RoarFollow3D.cs?raw';
import CS_Orbit3D from './unity/RoarOrbit3D.cs?raw';

const DEG = Math.PI / 180;

/** Roar position → Unity (z turned round). */
export function v3(x: number, y: number, z: number): string {
  return `new Vector3(${num(r4(x))}, ${num(r4(y))}, ${num(r4(-z))})`;
}
const r4 = (v: number) => Math.round(v * 1e4) / 1e4 || 0;

/** Roar turn (degrees, XYZ order) → a Unity rotation. Mirroring z flips the x and y parts of the rotation. */
export function unityQuat(rx = 0, ry = 0, rz = 0): [number, number, number, number] {
  const c1 = Math.cos((rx * DEG) / 2), c2 = Math.cos((ry * DEG) / 2), c3 = Math.cos((rz * DEG) / 2);
  const s1 = Math.sin((rx * DEG) / 2), s2 = Math.sin((ry * DEG) / 2), s3 = Math.sin((rz * DEG) / 2);
  const x = s1 * c2 * c3 + c1 * s2 * s3;
  const y = c1 * s2 * c3 - s1 * c2 * s3;
  const z = c1 * c2 * s3 + s1 * s2 * c3;
  const w = c1 * c2 * c3 - s1 * s2 * s3;
  return [-x, -y, z, w];
}
const quat = (o: ProjectObject) => {
  const q = unityQuat(o.rx, o.ry, o.rz).map(r4);
  return q[0] === 0 && q[1] === 0 && q[2] === 0 ? 'Quaternion.identity' : `new Quaternion(${q.map((v) => num(v)).join(', ')})`;
};

const SUN: Record<string, [number, string, number]> = {
  dawn: [4, '#ffb38a', 0.6], morning: [25, '#fff0d8', 1.1], midday: [60, '#ffffff', 1.3], golden: [12, '#ffc070', 1],
  sunset: [3, '#ff8a50', 0.7], blue: [2, '#8aa8ff', 0.3], night: [40, '#9fb4ff', 0.15],
};

/** One scene's event sheet, kept as readable comments inside a C# class. */
function eventsNotes(sceneName: string, ps: ProjectScene, className: string): string {
  const lines = (ps.events ?? []).flatMap((e, i) => [
    `    // ${i + 1}. ${(e.comment || sentence(e)).replace(/\n/g, ' ')}${e.enabled === false ? ' (switched off in Roar)' : ''}`,
    ...e.conditions.map((c) => `    //    when ${JSON.stringify(c)}`),
    ...e.actions.map((x) => `    //    do   ${JSON.stringify(x)}`),
    '',
  ]);
  return `// Event sheet of the 3D scene "${sceneName}", from Roar Engine.
// Each event is written below as a comment: rewrite it in Update() as  if (conditions) { actions }.
using UnityEngine;

namespace RoarGame
{
    public class ${className} : MonoBehaviour
    {
        void Update()
        {
        }
    }

${lines.join('\n')}
}
`;
}

/** A Roar.js script kept as comments, inside a C# class to fill in. */
function scriptStub3D(className: string, objects: string[], code: string): string {
  return `// Roar.js script of: ${objects.join(', ')}
// Roar Engine keeps the original code below as comments. Rewrite it in C# here —
// create() → Start(), update(dt) → Update() with Time.deltaTime, onHit(other) → OnCollisionEnter(Collision c).
// Roar z points the other way: self.z += 1 in Roar is transform.position += new Vector3(0, 0, -1) in Unity.
using UnityEngine;

namespace RoarGame
{
    public class ${className} : MonoBehaviour
    {
        Rigidbody body;

        void Start()
        {
            body = GetComponent<Rigidbody>();
        }

        void Update()
        {
        }
    }

    // ---- Original Roar.js code ----
${code.split('\n').map((l) => `    // ${l}`).join('\n')}
}
`;
}

/** All files of the 3D Unity starter (paths inside the zip). */
export function unity3dFiles(p: RoarProject, note = ''): Record<string, string | Uint8Array> {
  const files: Record<string, string | Uint8Array> = {};
  const R = 'Assets/Roar/';
  files[`${R}Editor/RoarBuilder3D.cs`] = CS_Builder3D;
  files[`${R}Runtime/RoarFollow3D.cs`] = CS_Follow3D;
  files[`${R}Runtime/RoarOrbit3D.cs`] = CS_Orbit3D;

  // Models and sounds.
  const modelPath = new Map<string, string>();
  const taken = new Set<string>();
  for (const a of p.assets) {
    const d = dataUrlBytes(a.url);
    if (!d) continue;
    let base = a.name.replace(/\.[a-z0-9]+$/i, '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'asset';
    while (taken.has(base)) base += '-2';
    taken.add(base);
    if (a.type === 'model') {
      const path = `Assets/Roar/Models/${base}.glb`;
      files[path] = d.bytes;
      modelPath.set(a.id, path);
    } else if (a.type === 'sound') files[`Assets/Resources/RoarSounds/${base}.${d.ext}`] = d.bytes;
    else if (a.type === 'image') files[`Assets/Resources/RoarPictures/${base}.${d.ext}`] = d.bytes;
  }

  // Roar.js scripts → C# stubs (one per different script text).
  const scriptClass = new Map<string, string>();
  const used = new Set<string>();
  const unique = (name: string) => { let n = name, i = 2; while (used.has(n)) n = `${name}${i++}`; used.add(n); return n; };
  const byCode = new Map<string, ProjectObject[]>();
  for (const s of p.scenes) for (const o of s.objects) if (o.script?.trim()) byCode.set(o.script, [...(byCode.get(o.script) ?? []), o]);
  for (const [code, objs] of byCode) {
    const cls = unique(`${pascal(objs[0].name.replace(/\s*\d+$/, ''))}Script`);
    for (const o of objs) scriptClass.set(o.id, cls);
    files[`${R}Scripts/${cls}.cs`] = scriptStub3D(cls, objs.map((o) => o.name), code);
  }

  const builders: string[] = [];
  const sceneFiles: string[] = [];
  for (const s of p.scenes) {
    const sceneFile = s.name.replace(/[^\w\- ]+/g, '').trim() || pascal(s.name, 'Scene');
    sceneFiles.push(sceneFile);
    let eventsClass = '';
    if (s.events?.length) {
      eventsClass = unique(`${pascal(s.name, 'Scene')}Events`);
      files[`${R}Events/${eventsClass}.cs`] = eventsNotes(s.name, s, eventsClass);
    }
    const cam = s.camera3d ?? { x: 6, y: 5, z: 9, look: { x: 0, y: 0.5, z: 0 }, mode: 'fixed' as const };
    const L: string[] = [];
    L.push('        var scene = EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, NewSceneMode.Single);');
    L.push('        var objs = new Dictionary<string, GameObject>();');
    L.push('        GameObject go;');
    L.push(`        var cam = RoarBuilder3D.MakeCamera(${v3(cam.x, cam.y, cam.z)}, ${v3(cam.look.x, cam.look.y, cam.look.z)}, ${s.sky ? 'true' : 'false'}, ${str(s.background || p.game.background || '#8ec5ff')});`);
    const sun = s.sky ? SUN[s.sky.time ?? 'midday'] ?? SUN.midday : ([50, '#ffffff', 1.1] as const);
    L.push(`        RoarBuilder3D.Sun(${num(sun[0])}, 30f, ${str(sun[1])}, ${num(sun[2])});`);
    const sname = str(sceneFile);

    for (const o of s.objects) {
      const sc = o.scale ?? 1;
      const pos = v3(o.x, o.y, o.z ?? 0);
      const mat = `RoarBuilder3D.Mat(${sname}, ${str(o.color ?? '#3ee6b0')}, ${num(o.metal ?? 0)}, ${num(o.rough ?? 0.6)})`;
      L.push(`        // ${o.name.replace(/\n/g, ' ')}`);
      let solid = false;
      switch (o.kind) {
        case 'box':
          L.push(`        go = RoarBuilder3D.Shape("box", ${str(o.name)}, ${pos}, ${quat(o)}, ${v3((o.width ?? 1) * sc, (o.height ?? 1) * sc, -(o.depth ?? 1) * sc)}, ${mat});`);
          solid = true; break;
        case 'sphere': {
          const d = 2 * (o.radius ?? 0.5) * sc;
          L.push(`        go = RoarBuilder3D.Shape("sphere", ${str(o.name)}, ${pos}, ${quat(o)}, ${v3(d, d, -d)}, ${mat});`);
          solid = true; break;
        }
        case 'cylinder': case 'cone': case 'capsule': {
          const r = o.radius ?? (o.kind === 'capsule' ? 0.4 : 0.5), h = o.height ?? 1;
          const y = o.kind === 'cylinder' ? h / 2 : o.kind === 'capsule' ? (h + 2 * r) / 2 : h;
          L.push(`        go = RoarBuilder3D.Shape(${str(o.kind)}, ${str(o.name)}, ${pos}, ${quat(o)}, ${v3(2 * r * sc, y * sc, -2 * r * sc)}, ${mat});`);
          solid = true; break;
        }
        case 'ground': {
          const w = (o.width ?? 40) / 10;
          L.push(`        go = RoarBuilder3D.Shape("ground", ${str(o.name)}, ${pos}, Quaternion.identity, ${v3(w, 1, -w)}, RoarBuilder3D.Mat(${sname}, ${str(o.color ?? '#3a7d44')}, 0f, ${num(o.rough ?? 0.9)}));`);
          solid = true; break;
        }
        case 'model': {
          const path = modelPath.get(o.asset ?? '');
          if (!path) { L.push('        // (no model chosen in Roar)'); continue; }
          L.push(`        go = RoarBuilder3D.MakeModel(${str(o.name)}, ${str(path)}, ${pos}, ${quat(o)}, ${num(sc, 1)});`);
          if (o.animation) L.push(`        // Roar started the animation "${o.animation}": add an Animator in Unity to play it.`);
          break;
        }
        case 'light': {
          const l = o.light ?? {};
          const spot = l.type === 'spot';
          const t = spotTarget(o);
          L.push(`        go = RoarBuilder3D.MakeLight(${str(o.name)}, ${spot}, ${pos}, ${v3(t.x, t.y, t.z)}, ${str(o.color ?? '#fff4d6')}, ${num((l.strength ?? (spot ? 50 : 20)) / 10)}, ${num(spot ? 25 : l.range ?? 20)}, ${num(2 * (l.angle ?? 30))}, ${l.shadows ? 'true' : 'false'});`);
          break;
        }
        case 'text3d':
          L.push(`        go = RoarBuilder3D.MakeText(${str(o.name)}, ${str(o.text ?? 'Hello')}, ${pos}, ${quat(o)}, ${num((o.height ?? 1) * sc, 1)}, ${str(o.color ?? '#ffd23f')});`);
          break;
        case 'particles': {
          const fx = PARTICLES[o.particles?.effect ?? 'snow'] ?? PARTICLES.snow;
          const h = o.height ?? 6;
          const life = Math.abs(fx.speed.y) > 0.5 ? Math.min(20, Math.max(1, h / Math.abs(fx.speed.y))) : 10;
          L.push(`        go = RoarBuilder3D.MakeParticles(${str(o.name)}, ${pos}, ${v3(o.width ?? 10, h, -(o.depth ?? 10))}, ${Math.round(o.particles?.count ?? fx.count)}, ${str(o.color ?? fx.color)}, ${num(fx.size * 2)}, ${v3(fx.speed.x, fx.speed.y, fx.speed.z)}, ${num(r4(life))});`);
          break;
        }
        default:
          continue;
      }
      if (o.body && (solid || o.kind === 'model')) {
        const b = o.body;
        const type = o.kind === 'ground' ? 'static' : b.type ?? 'dynamic';
        L.push(`        RoarBuilder3D.AddPhysics(go, ${str(type)}, ${num(b.bounce ?? 0.2)}, ${num(b.friction ?? 0.5)}, ${num(b.density ?? 1, 1)}, ${b.fixedRotation ? 'true' : 'false'}, ${b.sensor ? 'true' : 'false'});`);
      }
      if (o.tags?.length) L.push(`        // Roar tags: ${o.tags.join(', ')} (add them in Unity's Tags and Layers if you need them)`);
      const cls = scriptClass.get(o.id);
      if (cls) L.push(`        go.AddComponent<RoarGame.${cls}>();`);
      if (o.visible === false) L.push('        go.SetActive(false);');
      L.push(`        objs[${str(o.id)}] = go;`);
    }
    if (cam.mode === 'follow' && cam.follow) L.push(`        if (objs.ContainsKey(${str(cam.follow)})) cam.gameObject.AddComponent<RoarFollow3D>().target = objs[${str(cam.follow)}].transform;`);
    if (cam.mode === 'orbit') L.push(`        cam.gameObject.AddComponent<RoarOrbit3D>().look = ${v3(cam.look.x, cam.look.y, cam.look.z)};`);
    if (eventsClass) L.push(`        new GameObject("Roar Events").AddComponent<RoarGame.${eventsClass}>();`);
    if (s.script?.trim()) {
      const cls = unique(`${pascal(s.name, 'Scene')}SceneScript`);
      files[`${R}Scripts/${cls}.cs`] = scriptStub3D(cls, [`the scene "${s.name}"`], s.script);
      L.push(`        new GameObject("Roar Scene Script").AddComponent<RoarGame.${cls}>();`);
    }
    L.push(`        EditorSceneManager.SaveScene(scene, "Assets/Roar/Scenes/${sceneFile}.unity");`);
    builders.push(`    static void Build${pascal(sceneFile, 'Scene')}${builders.length}()\n    {\n${L.join('\n')}\n    }`);
  }
  const start = Math.max(0, p.scenes.findIndex((s) => s.id === p.startScene));
  const order = [start, ...p.scenes.map((_, i) => i).filter((i) => i !== start)];

  files[`${R}Editor/RoarBuild.cs`] = `// Made by the Roar Engine Unity starter export (3D) for "${p.name}".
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
        AssetDatabase.Refresh();
        RoarBuilder3D.Begin();
        PlayerSettings.defaultScreenWidth = ${Math.round(p.game.width)};
        PlayerSettings.defaultScreenHeight = ${Math.round(p.game.height)};
${p.scenes.map((_, i) => `        Build${pascal(sceneFiles[i], 'Scene')}${i}();`).join('\n')}
        AssetDatabase.SaveAssets();
        var list = new List<EditorBuildSettingsScene>();
${order.map((i) => `        list.Add(new EditorBuildSettingsScene("Assets/Roar/Scenes/${sceneFiles[i]}.unity", true));`).join('\n')}
        EditorBuildSettings.scenes = list.ToArray();
        EditorSceneManager.OpenScene("Assets/Roar/Scenes/${sceneFiles[start]}.unity");
        Debug.Log("[Roar] 3D scenes built. Press Play!");
    }

${builders.join('\n\n')}
}
`;

  const hasModels = modelPath.size > 0;
  files['ROAR-UNITY-GUIDE.md'] = `# ${p.name} — Unity starter (3D)

Made with Roar Engine. This is a **starter**, not a perfect copy: scenes, shapes, colours, models, lights, 3D text,
particles, real physics, the sky and the camera come across; event sheets and Roar.js scripts arrive as comments to
rewrite in C#.
${note}
## How to open it (Unity 6)

1. In **Unity Hub** → **New project** → choose the **Universal 3D** template → Create.
${hasModels ? `2. Your game has models (.glb). Unity reads them with Unity's free **glTFast** package: **Window → Package Manager → + →
   Add package by name…** → type \`com.unity.cloud.gltfast\` → **Add**.
3.` : '2.'} In your computer's file manager, copy the **Assets** folder from this zip **into the new project's folder**
   (say yes to merging folders).
${hasModels ? '4.' : '3.'} Back in Unity wait for it to finish importing, then choose the menu **Roar → Build scenes**.
${hasModels ? '5.' : '4.'} Press **▶ Play**.

## Where things are
- \`Assets/Roar/Scenes\` — the scenes (made by Roar → Build scenes; run it again after changing the Roar files).
- \`Assets/Roar/Events\` — each scene's events, written as comments to rewrite as \`if (conditions) { actions }\`.
- \`Assets/Roar/Scripts\` — your Roar.js scripts as comments inside C# classes, ready to translate.
- \`Assets/Roar/Models\` — your .glb models. \`Assets/Roar/Materials\` — colours and bounce made by the builder.
- \`Assets/Roar/Runtime\` — RoarFollow3D (camera follows) and RoarOrbit3D (drag to turn the camera).

## Roar 3D → Unity cheat sheet
| Roar Engine 3D | Unity |
|---|---|
| metres, y is up | metres, y is up |
| z comes towards you | z goes away from you (the export turns it round) |
| \`self.x += 4 * dt\` | \`transform.position += new Vector3(4f * Time.deltaTime, 0, 0)\` |
| \`self.ry += 90 * dt\` | \`transform.Rotate(0, -90f * Time.deltaTime, 0)\` |
| \`create()\` / \`update(dt)\` / \`onHit(other)\` | \`Start()\` / \`Update()\` / \`OnCollisionEnter(Collision c)\` |
| \`self.body.push(0, 6, 0)\` | \`GetComponent<Rigidbody>().AddForce(0, 6, 0, ForceMode.VelocityChange)\` |
| \`find('Player')\` | \`GameObject.Find("Player")\` |
| bulb / spot light | Point / Spot Light |
| particles (snow, rain…) | Particle System |
`;
  return files;
}
