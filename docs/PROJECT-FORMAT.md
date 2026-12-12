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
