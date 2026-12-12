# The Roar project file (`.roar.json`)

One JSON file describes a whole game: its settings, pictures and sounds, scenes, objects,
behaviours, physics and Roar.js scripts. The Roar Engine editor saves it, `playProject()` runs it,
and every future export (web, mobile, desktop, Unity starter) will read this same file.

```js
import { playProject } from 'roar-engine';
const project = await (await fetch('my-game.roar.json')).json();
playProject(project, { parent: '#game' });
```

## Shape (version 1)

```jsonc
{
  "format": "roar-project",
  "version": 1,
  "name": "My first Roar game",
  "game": { "width": 960, "height": 540, "background": "#8ec5ff", "pixelArt": false, "gravity": 980 },
  "assets": [
    { "id": "asset-1", "name": "hero", "type": "image", "url": "data:image/png;base64,…",
      "frameWidth": 32, "frameHeight": 32, "animations": { "idle": "0-1", "run": "2-5" }, "fps": 12 },
    { "id": "asset-2", "name": "coin", "type": "sound", "url": "data:audio/wav;base64,…" }
  ],
  "startScene": "scene-main",
  "scenes": [
    {
      "id": "scene-main", "name": "Main", "background": "#8ec5ff",
      "camera": { "follow": "player", "zoom": 1 },
      "script": "function update(dt) { }",
      "objects": [
        { "id": "player", "name": "Player", "kind": "rect", "x": 120, "y": 400,
          "width": 36, "height": 48, "color": "#f65602", "cornerRadius": 10,
          "rotation": 0, "scale": 1, "alpha": 1, "visible": true, "fixed": false,
          "tags": ["player"],
          "behaviours": [{ "name": "platformer", "options": { "speed": 260, "jump": 560 } }],
          "physics": null,
          "script": "function update(dt) { if (self.y > 900) self.y = 0; }" }
      ]
    }
  ]
}
```

| Object `kind` | Extra fields |
|---|---|
| `rect` | `width`, `height`, `color`, `cornerRadius` |
| `circle` | `radius`, `color` |
| `text` | `text`, `fontSize`, `color` |
| `sprite` | `asset` (asset id), `animation`, `flipX` |

- Rotation is in **degrees**; positions are the object's centre in pixels.
- Objects are drawn in list order (later = on top).
- `physics` uses the same options as `actor.physics()`; `behaviours` the same as `actor.behave()`.
- Pictures and sounds are stored inside the file as `data:` URLs, so one file holds the whole game.

## Tile maps (2D)

A 2D scene can have `"tiles"`: a level made of squares, drawn behind the objects and painted with **Tiles** in the editor.

```json
"tiles": { "size": 32, "rows": ["......", "..~~..", "######"], "colors": { "#": "#5a8f4e", "~": "#3a8fd8" }, "solid": "#=0123456789" }
```

- Each row is text, one character per tile: `.` is empty, other characters use `colors`.
- `tileset`: the id of a picture asset with tiles side by side, each `size` pixels; the digits `0`–`9` draw those tiles.
- `solid`: the characters that stop players, enemies and bullets (default `#`, `=` and every digit).
- In a script the map is `scene.maps[0]` (`find`, `tileAt`, `setTile`, `isSolidAt`, …).

## Scripts (Roar.js)

Like a C# script on a Unity object. Each object (and each scene) can have code with these functions:

```js
function create() { }        // once, when the scene starts
function update(dt) { }      // every frame; dt = seconds since the last frame
function onHit(other) { }    // physics objects: bumped into another actor (or a wall: null)
```

Inside a script you can use:

| Name | What it is |
|---|---|
| `self` | This object (an Actor) — or the scene, in a scene script |
| `scene` | The scene: `burst()`, `shake()`, `after()`, `tween()`, `to()`, `sound()`, `camera`… |
| `input` | Keys, mouse and touch: `isDown('left')`, `wasPressed('jump')`, `axisX()` |
| `game` | The game: `time`, `paused` |
| `find(name)` | Another object by its name |
| `findAll(tag)` | Every object with a tag |
| `goTo(sceneName)` | Change scene |
| `asset(name)` | The address of a picture or sound, e.g. `await scene.sound(asset('coin'))` |
| `vars` | Game-wide variables, e.g. `vars.score += 1` |
| `lms` | In a SCORM package: `lms.score(7, 10)`, `lms.complete()` (does nothing elsewhere) |
| `portal` | On a games website (itch.io, Poki, CrazyGames export): `portal.adBreak()`, `portal.rewarded()`, `portal.happy()`, `portal.gameplayStop()`, `portal.gameplayStart()` (does nothing elsewhere) |

A mistake in a script is reported once (in the editor's Play console) and the game keeps running.

## Event sheets (no code)

Each scene can have `events`: rows that read like sentences — *When* these conditions are true → *Do* these actions.
Game-wide `variables` (for example `{ "score": 0, "lives": 3 }`) live in the project and last from scene to scene.

```jsonc
"variables": { "score": 0 },
"events": [
  { "id": "ev-coin", "comment": "Collect a coin",
    "conditions": [{ "type": "overlaps", "target": "Player", "other": "#coin" }],
    "actions": [
      { "type": "destroy", "target": "#coin" },
      { "type": "addVar", "name": "score", "value": 1 },
      { "type": "setText", "target": "Score", "text": "Coins: {score}" }
    ] }
]
```

**Targets:** an object's name (`"Player"`) means that object and all its copies; `"#coin"` means every object with the tag coin.
When a condition picks objects (touches, compare, clicked, on the ground, off screen), the actions in that event only change the picked ones.

**Values** can be numbers, words, or small sums with variables and the object: `score + 1`, `self.x + 50`, `random(1, 6)`.
In text, `{score}` shows a variable.

| Conditions | Actions |
|---|---|
| `start`, `everyFrame`, `every` (seconds) | `set`, `add` (property: x, y, vx, vy, rotation°, scale, alpha, visible, flipX) |
| `keyPressed`, `keyDown` (key), `pointerPressed`, `clicked` (target) | `destroy`, `spawn` (copy of an object, at a target or x/y), `jump`, `tween` (glide) |
| `overlaps` (target, other), `compare` (target, prop, op, value) | `setVar`, `addVar`, `setText` |
| `onGround`, `offScreen`, `noneLeft` (target) | `burst`, `shake`, `playSound` (sound asset name) |
| `variable` (name, op, value), `chance` (percent) | `goTo` (scene name), `restart`, `log` |

Events run every frame after the scripts. The event code downloads only when a project uses events.

## 3D projects (version 2)

A 3D game is the same file with `"version": 2` and `"game": { "mode": "3d" }`. Sizes and positions are in **metres**,
**y is up**, and turning is in degrees. 2D projects stay version 1, so older engines still open them.

```js
import { playProject3D } from 'roar-engine/3d';
const project = await (await fetch('my-3d-game.roar.json')).json();
playProject3D(project, { parent: '#game' });
```

```jsonc
{
  "format": "roar-project", "version": 2, "name": "Coin Run 3D",
  "game": { "width": 960, "height": 540, "background": "#8ec5ff", "gravity": 9.81, "mode": "3d" },
  "assets": [{ "id": "a1", "name": "hero", "type": "model", "url": "data:model/gltf-binary;base64,…" }],
  "startScene": "main",
  "scenes": [{
    "id": "main", "name": "Main",
    "sky": { "time": "golden", "clouds": 0.3 },
    "camera3d": { "x": 0, "y": 5, "z": 9, "look": { "x": 0, "y": 0.8, "z": 0 }, "mode": "follow", "follow": "hero" },
    "objects": [
      { "id": "ground", "name": "Ground", "kind": "ground", "x": 0, "y": 0, "z": 0, "width": 40, "color": "#5a8f4e" },
      { "id": "crate", "name": "Crate", "kind": "box", "x": 0, "y": 3, "z": 0, "width": 1, "height": 1, "depth": 1,
        "ry": 30, "color": "#c8783c", "metal": 0, "rough": 0.6, "body": { "type": "dynamic", "bounce": 0.3 } },
      { "id": "hero", "name": "Hero", "kind": "model", "x": 2, "y": 0, "z": 0, "asset": "a1", "animation": "Walk" }
    ]
  }]
}
```

| 3D `kind` | Extra fields |
|---|---|
| `box` | `width`, `height`, `depth` |
| `sphere` | `radius` |
| `cylinder`, `cone`, `capsule` | `radius`, `height` |
| `ground` | `width` (it is square) |
| `model` | `asset` (a `"type": "model"` asset, a `.glb`), `animation` |
| `light` | `light`: `type` (`bulb` shines all round, `spot` is a beam pointing down, aimed with `rx` and `ry`), `strength`, `range` (bulb), `angle` (spot, degrees), `shadows`; `color` |
| `text3d` | `text`, `height` (size of the letters), `depth` (thickness) |
| `particles` | `particles`: `effect` (snow, rain, sparks, dust, bubbles or fire) and `count`; `width`, `height`, `depth` = the box the dots fill round `x`, `y`, `z`; `color` (optional) |

- Every 3D object: `x`, `y`, `z`, `rx` (tilt), `ry` (turn), `rz` (roll), `scale`, `color`, `metal` and `rough` (0–1),
  `alpha`, `visible`, `tags`, `script`. Lights and particles have no physics; the editor shows them as a glowing dot
  and a wire box so you can click them, but those markers are not in the game.
- `body`: real 3D physics with the same options as `actor.physics()` in 3D (`type`: dynamic, static or kinematic;
  `bounce`, `friction`, `density`, `fixedRotation`, `sensor`). In a script, `self.body.push(0, 6, 0)` jumps.
- Scene `sky`: a real sky (`time`: dawn, morning, midday, golden, sunset, blue or night; `clouds` 0–1). Without one,
  the scene colour with soft light and a sun.
- Scene `camera3d`: where the game camera starts and what it looks at; `mode` fixed, follow (an object's id) or
  orbit (the player turns it with the mouse).
- Scripts work as in 2D (`self`, `scene`, `input`, `find`, `findAll`, `vars`, `goTo` …), with 3D actors.
- **Event sheets** work in 3D too. Properties are `x`, `y`, `z`, `vx`, `vy`, `vz`, `rx`, `ry`, `rz`, `scale` and
  `visible`. 3D games have no text objects, so they use the action `showText` (`text`, `where`: top, middle or
  bottom) instead of `setText`. *Is clicked* picks the object under the mouse, *is off the screen* means out of the
  camera's view, and *jumps* pushes an object with physics up when it stands on something.
- 3D games export in every way, including a Unity 3D starter (see [Exporting](EXPORT.md)).

## How files are checked

Every file is checked before it opens or plays (`validateProject()` in `src/validate.ts`; the editor, the players and
the AI helper all use it). Each finding has a level:

| Level | Meaning | Example |
|---|---|---|
| **error** | The file is refused, with a plain reason | an object without `x`, a number that is `NaN`, an unknown event type, a light angle of 120° |
| **warning** | It opens, but something will not work as meant | an event names an object that is not in the scene, `alpha` above 1, a behaviour setting Roar does not know |
| **missing** | A picture, sound, model, scene or camera target it points to is not there | a sprite whose picture was deleted |
| **deprecated** | An old way of writing something that still works (none at the moment) | |

Event sheets are checked against the shared schema in `src/eventschema.ts` (fields, ranges such as `chance` 0–100 and
`every` 0.01–3600 seconds, comparisons, key names, variable names, 2D/3D only). Limits (`LIMITS`): 200 scenes,
5,000 objects a scene and 50,000 in all, 2,000 events a scene and 10,000 in all, 50 conditions and 50 actions an event,
scripts of 200,000 characters (1,000,000 in all), values of 500 characters, about 30 MB an asset and 150 MB in all.
