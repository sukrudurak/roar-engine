<p align="center">
  <img src="https://raw.githubusercontent.com/sukrudurak/roar-engine/main/brand/roar-js-logo.png" alt="Roar.js logo" width="200">
  &nbsp;&nbsp;&nbsp;
  <img src="https://raw.githubusercontent.com/sukrudurak/roar-engine/main/brand/roar-engine-logo.png" alt="Roar Engine logo" width="200">
</p>

# Roar.js

**Unified development build** · [Native features and optional migration guide](STUDIO.md) · [Open the native gallery over HTTP](studio.html)

The Scene3D API includes native procedural geometry, mesh export and live stages. Run the gallery without Three.js. Roar Lab lessons and specialised graphics add-ons require separate preparation. These changes are under review and are unpublished.

[![Tests](https://github.com/sukrudurak/roar-engine/actions/workflows/ci.yml/badge.svg)](https://github.com/sukrudurak/roar-engine/actions/workflows/ci.yml)
[![CodeQL](https://github.com/sukrudurak/roar-engine/actions/workflows/codeql.yml/badge.svg)](https://github.com/sukrudurak/roar-engine/actions/workflows/codeql.yml)
[![Deploy](https://github.com/sukrudurak/roar-engine/actions/workflows/pages.yml/badge.svg)](https://github.com/sukrudurak/roar-engine/actions/workflows/pages.yml)
[![npm](https://img.shields.io/npm/v/roar-engine)](https://www.npmjs.com/package/roar-engine)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue)](LICENSE)

**A friendly web game engine for everyone.**
Make 2D and 3D browser games with a few lines of JavaScript. One package, nothing else to install.

**Who it is for:** developers, hobbyists and vibe coders, AI code agents and the tools they drive,
teachers and students. Short, plain method names make it quick to write by hand and easy for an AI to get right.

> **Roar.js on Roar Engine is like C# on Unity:** you write your game's code with Roar.js, and Roar Engine is the full engine you build it in
> ([open the editor](https://sukrudurak.github.io/roar-engine/editor/), early preview). Part of the [ClassRoar](https://classroar.com) family.
> Status: **v0.3 – 2D + 3D (early preview)**. Things will change.

**🛠️ Open the editor:** [Roar Engine editor](https://sukrudurak.github.io/roar-engine/editor/) — build 2D and 3D scenes, add behaviours, physics, events and Roar.js scripts, then press Play.

**📘 Start here:** [Your first 2D game](docs/guides/FIRST-GAME-2D.md) · [Your first 3D game](docs/guides/FIRST-GAME-3D.md) — 10 minutes each, no code.

**📚 For coders:** the [API reference](https://sukrudurak.github.io/roar-engine/api/) lists every class, method and option.

**▶ Play the demos:** [Geometry Lab](https://sukrudurak.github.io/roar-engine/geometry.html) · [Highland Lake](https://sukrudurak.github.io/roar-engine/landscape.html) · [2D Coin Catcher](https://sukrudurak.github.io/roar-engine/coin.html) · [2D Platformer](https://sukrudurak.github.io/roar-engine/platformer.html) · [Physics Playground](https://sukrudurak.github.io/roar-engine/physics.html) · [3D Gem Garden](https://sukrudurak.github.io/roar-engine/3d.html) · [3D Toolbox](https://sukrudurak.github.io/roar-engine/toolbox.html) · [Motion](https://sukrudurak.github.io/roar-engine/motion.html)
**📦 npm package:** [roar-engine](https://www.npmjs.com/package/roar-engine) · old address [github.com/sukrudurak/roar.js](https://github.com/sukrudurak/roar.js) points here

---

## Install

On npm, Roar.js is called **roar-engine**:

```bash
npm install roar-engine
```

## Light by design 🪶

Roar.js only downloads what your game actually uses.

| Always included (small) | Downloaded only when you first use it |
|---|---|
| 2D: game loop, scenes, shapes, text, input, tweens, camera | Roar Motion (`to`, `from`, `timeline`...), sprite sheets, tile maps, sound, behaviours, physics |
| 3D (`roar-engine/3d`): Roar's own renderer, shapes, lights, camera, shadows, glow, gravity, picking | 3D extras: the model loader, orbit controls, the advanced toolkit |

2D games never load the 3D engine, because it lives in `roar-engine/3d` (checked by building a game in a fresh project).

## Roar Engine — the editor (early)

Build games in the browser, nothing to install: [open the editor](https://sukrudurak.github.io/roar-engine/editor/).

- **Scene view:** click to select, drag to move, pull the corner to resize, scroll to zoom, right-drag or Space to look around, snap to grid.
- **Objects:** boxes, balls, text and pictures (sprite sheets with animations). Drag pictures from your computer straight in.
- **Inspector:** position, look, tags, ready-made behaviours, real physics and a **Roar.js script** for each object — like C# scripts on Unity objects.
- **Events tab (no code):** rows like *When Player touches #coin → Destroy #coin, Add 1 to score*. Game-wide variables, picking like Construct, sums such as `score + 1`, `{score}` in text.
- **New → templates:** start from a ready game (Platformer, Fruit Catcher, Gem Hunt, Star Shooter) or an empty scene.
- **Describe it (AI):** write *"when the player touches a coin, add 1 to score"* and Claude writes the events with your own API key; you see them first, and anything that does not fit the scene is left out with a reason.
- **Scenes:** several scenes, a start scene, camera follow and zoom, scene scripts.
- **Play / Stop** runs the real engine inside the editor; script mistakes appear in a console strip.
- **Export:** a web game `.zip` (itch.io, any website, offline), an **installable phone app (PWA)**, one HTML file, embed code, **ready packs for itch.io, Poki and CrazyGames** (with advert breaks between scenes), a **phone app project** (Android app and iPhone test build), a **desktop app project** (Windows, Mac, Linux) — both built free on GitHub — a **Moodle SCORM package** that sends scores to the gradebook, or a **Unity 6 starter** where event sheets become C#. A step-by-step Export Guide helps — see [exporting](docs/EXPORT.md).
- **Undo / redo**, keyboard shortcuts (Delete, Ctrl+D, arrows, Ctrl+S, Ctrl+Enter), **autosave** in your browser, **Save / Open** `.roar.json` files.

One project file holds the whole game: see [the project format](docs/PROJECT-FORMAT.md). Run it on any page with `playProject(project)`.

## Your first game (15 lines)

```js
import { Game, Scene } from 'roar-engine';

class Play extends Scene {
  create() {
    this.player = this.circle(400, 300, 24, 0x3ee6b0);
    this.label = this.text(400, 40, 'Use the arrow keys!');
  }

  update(dt) {
    this.player.x += this.input.axisX() * 300 * dt;
    this.player.y += this.input.axisY() * 300 * dt;
    this.player.keepInside(this.width, this.height);
  }
}

new Game({ width: 800, height: 600 }).start(Play);
```

## Your first 3D game

Import 3D from `roar-engine/3d` (2D-only games stay small):

```js
import { Game3D, Scene3D } from 'roar-engine/3d';

class Play extends Scene3D {
  create() {
    this.sky('#9fd3ff');
    this.skyLight();
    this.sun(10, 20, 10);              // sunlight with shadows
    this.ground(50);                   // a floor to stand on
    this.player = this.sphere(0, 1, 0, 0.6, { color: '#3ee6b0', metal: 0.3 });
    this.player.gravity = true;
    this.camera.follow(this.player);
  }

  update(dt) {
    this.player.vx = this.input.axisX() * 6;
    this.player.vz = this.input.axisY() * 6;
    if (this.input.wasPressed('jump') && this.player.onGround) this.player.vy = 9;
  }
}

new Game3D().start(Play);
```

### What 3D can do

| Part | What it does |
|---|---|
| `Game3D` | Fills the page (or a fixed size), runs the loop, switches scenes, resizes for phones |
| Shapes | `box`, `sphere`, `cylinder`, `cone`, `capsule`, `ring`, `panel`, `ground` |
| Looks | `{ color, texture, repeat, metal, rough, glow, opacity, wireframe, unlit, shadows }` |
| Models | `await this.model('hero.glb', x, y, z)` and its animations: `actor.play('Run')` |
| Lights | `ambient`, `skyLight`, `sun` (shadows), `bulb`, `spotlight` |
| World | `sky(colour)`, `fog()`, `reflections()`, `bloom()` glow effect |
| Camera | `camera.moveTo`, `lookAt`, `follow(actor)`, `fov`, `shake`, and `orbit()` to drag and look around |
| Actor3D | `x y z`, `vx vy vz`, rotation in degrees (`rx ry rz`), `spin`, `gravity`, `bounce`, `onGround`, `overlaps`, `distanceTo`, `faceTowards`, `moveForward`, `glow`, `color`, `opacity` |
| Picking | `this.pick()` = the actor under the mouse or finger, `this.pickGround()` = the spot on the floor |
| On-screen text | `this.text(x%, y%, 'Score: 0', { align })` with `.set()`, `.show()`, `.hide()` |
| Also | `after`, `every`, `tween`, `burst` (3D particles), `withTag`, the same `input` as 2D |

### Roar's own 3D renderer

Roar.js 3D draws everything with **its own renderer** (WebGL 2), written for Roar. There is no other 3D library inside.
It gives you lit materials (metal and roughness), soft shadows, sky light, fog, glow, picture textures,
thousands of copies in one go, particles, billboards, `.glb` / `.gltf` models with their animations and smooth cross-fades.

### Extra 3D features

A game downloads the bigger extras **the first time it calls them**, so a simple game stays small and fast.
Try them in the [3D Toolbox](https://sukrudurak.github.io/roar-engine/toolbox.html).

| Group | Ready now | Still coming |
|---|---|---|
| ✨ Screen effects | `bloom()` or `effect(name, options)`: `bloom` (glow), `outline`, `focus` (depth of field), `ao` (soft shade), `film`, `glitch`, `pixel`, `trail`, `smooth`, `halftone`, `dots`, `vignette`, `sepia`, `rgbShift` — mix as many as you like; `effectOff(name)` | |
| 🎬 Film look | `cinematic({ grade, bars, focus, grain })` in one call; extra effects `grade` (film, tealOrange, warm, cool, bleach, noir, dream), `godRays`, `motionBlur`, `chromatic`, `letterbox`; `camera.lens(35)`, `camera.focusOn(actor)` (rack focus), `camera.handheld()`; `realSky({ time: 'golden' })`; `game.renderFrames({ fps, seconds })` for films; `shots([...])` camera shot lists with captions; `realSky({ storm: true })` (dark clouds, lightning, rain) with live drifting clouds; `flame()` fire with flickering light; `flock()` flying birds; `dust()`; Look `{ wear, rust }`; `terrain(..., { snow, rock })`; `realSky({ volumeClouds: true, cloudShadows: 0.5 })` (real 3D clouds lit by the sun, shadows drifting over the ground); `grass({ area, count })` waving in the wind; `leaves()` fluttering down; `cloth(x, y, z, { pin, wind, texture })` flags, banners and curtains | cloth that tears |
| 🧱 Physics | `await this.physics()`, then `await actor.physics({ type, shape, bounce, friction, density, fixedRotation, sensor })` → `velocity`, `setVelocity()`, `push()`, `spin()`, `onGround`; `actor.onHit = (other) => …`; terrain and ground are solid; `world.ray(from, dir)`, `world.debug()`; `pointerRay()` for throwing and aiming. Joints: `await this.join(a, b, 'hinge' | 'ball' | 'slider' | 'spring' | 'rope' | 'glue', { at, axis, limits })` → `motor()`, `moveTo()`, `value`; cars: `await this.car(x, y, z)` → `drive(throttle, steer)`, `brake()`, `speed`, `flip()`. Real 3D physics (Rapier 3D, 1.6 MB compressed, only for games that use it) | ragdolls |
| 🎮 Controls | `orbit()` (drag to spin, scroll or pinch to zoom), `firstPerson()` (mouse look, WASD, Shift runs, walks on terrain), `fly()` (E / Space up, Q / Shift down), `drag(actors)` (pick up and slide things; they follow hills), `gizmo(actor, 'move' \| 'rotate' \| 'scale')` (editor arrows, rings and cubes) — each returns `{ stop() }` | |
| 📦 Models | `model(url)` opens `.glb` and `.gltf` (with animations and skins, also Draco or meshopt compressed), `.fbx` (meshes, materials, packed pictures; centimetre files become metres), `.obj`, `.stl` (3D printing) and `.ply` (scanners, with colours); `copy(actor)` clones animated models. Each reader and decoder downloads only when needed | `.fbx` skins and animations, `.ktx2` pictures |
| 🌅 Sky and light | `sky()`, `fog()`, `skyLight()`, `sun()`, `bulb()` (with `shadows: true` for shadows in every direction), `spotlight()`, `reflections()`, `realSky({ sunHeight, sunTurn, clouds, haze })` (painted sky, sunset and night, with a matching sun), `skybox(url)` (360° photo), `water()` (waves, reflections, sun sparkle), `mirror()` (real reflections) | |
| 🔤 Text | `text(x, y, 'Score')` on screen, `label(actor, 'Name')` name tags that follow actors, `text3d('Hello', x, y, z, { size, depth, font })` real 3D letters | |
| 🔊 Sound | `sound(url, { at: actor, loop })` — 3D sound gets quieter far away | |
| 🛠️ Tools | `debug()` (FPS, grid, axes), `exportModel('my-world.glb')` (save the world for Blender, Unity, Godot…), `vr()` (Enter VR button for headsets), `advanced()` (Roar's own engine pieces for full control) | |

Coming-soon methods already exist, so games keep running: they show a short note in the console and do nothing harmful.

Built-in and always ready (no download): `terrain(size, heightRule)`, `many(shape, count, place)` for thousands of copies,
`particles()` for snow, rain, stars and sparks, `billboard(picture)`, `line(points)`.

## Roar Motion — animation made easy (2D and 3D)

Every scene can animate anything: actors, 3D objects, plain objects and even web-page elements.

```js
// Simple: go somewhere, then wait for it to finish
await this.to(coin, { y: 100, duration: 1, ease: 'bounce.out' });

// From: start somewhere else and arrive where it is now
this.from(title, { alpha: 0, y: -50, ease: 'back.out' });

// Many things at once, one after another (stagger)
this.to(cards, { y: '+=20', stagger: { each: 0.1, from: 'center' }, yoyo: true, repeat: -1 });

// A timeline: put animations in order, overlap them, add labels
const tl = this.timeline({ defaults: { duration: 0.5, ease: 'power2.out' } });
tl.to(door, { x: 200 })
  .to(hero, { x: 300 }, '-=0.2')        // overlap by 0.2 s
  .label('boom')
  .to(boss, { scale: 2 }, 'boom+=0.5')  // half a second after the label
  .call(() => this.shake(10));

tl.pause(); tl.reverse(); tl.progress(0.5); tl.timeScale(0.25); // full control
```

| Feature | How |
|---|---|
| Eases | `'linear'`, `'power1'`–`'power4'`, `'sine'`, `'expo'`, `'circ'`, `'back'`, `'elastic'`, `'bounce'` with `.in`, `.out` or `.inOut`, and `'steps(5)'` |
| Repeat | `repeat: 3` (or `-1` forever), `yoyo: true`, `repeatDelay` |
| Relative values | `x: '+=50'`, `y: '-=20'` |
| A value per target | `x: (i) => i * 40` |
| Keyframes | `keyframes: [{ y: 100 }, { rotation: 3 }, { y: 0 }]` |
| Motion path | `path: [{ x: 100, y: 50 }, { x: 200, y: 0 }], autoRotate: true` (works with `x, y, z` in 3D too) |
| Timeline positions | `'<'` with the previous one · `'>'` after it · `'+=1'` · `'-=0.5'` · `'label'` · `'label+=1'` |
| Controls | `play`, `pause`, `resume`, `reverse`, `restart`, `seek`, `progress`, `timeScale`, `kill`, `await` |
| Web pages | `import { animate } from 'roar-engine/motion'` then `animate(element, { x: 100, rotation: 45, opacity: 0.5 })` |

Animations belong to their scene: when the game is paused or the scene changes, they pause or stop too.

**Light by design:** the animation code downloads the first time a scene calls `to()`, `from()`, `fromTo()` or `timeline()`.
Until it arrives, Roar remembers your calls and plays them a moment later (`from()` jumps to its start values straight away, so nothing flashes).
Want it ready before the first animation? `await this.motionReady()` in `create()`.

## What is inside (2D)

| Part | What it does |
|---|---|
| `Game` | Creates the canvas, runs the game loop, fits any screen, switches scenes; `paused` and `muted` (every sound off) |
| `Scene` | One screen of your game: `create()` and `update(dt)` |
| `Actor` | Anything in the game: movement (`vx`, `vy`), tags, `overlaps()`, `keepInside()` |
| `Input` | Keyboard (`isDown('left')`, `wasPressed('jump')`), mouse and touch (`input.pointer`) |
| Shapes & text | `this.rect()`, `this.circle()`, `this.text(x, y, 'Hi', { align: 'left' })`, `await this.sprite(url)` |
| Time | `this.after(2, fn)`, `this.every(1, fn)` |
| Juice | `this.tween()`, `this.shake()`, `this.burst()` and `Ease` functions |
| Helpers | `rand`, `randInt`, `pick`, `clamp`, `lerp` |

### 2D extras — downloaded only when you use them

```js
// A level from rows of text: digits or your own key draw tiles, other letters are markers.
const map = await this.tilemap({
  tiles: 'tiles.png', size: 32, key: { '=': 0, '#': 1 },
  map: ['..........C....',
        '..P.....=====..',
        '================'],
});

// An animated hero from a sprite sheet.
const p = map.find('P')[0];
const hero = await this.spriteSheet(p.x, p.y, 'hero.png', {
  frameWidth: 32, frameHeight: 32, animations: { idle: '0-1', run: '2-5', jump: [6], fall: [7] },
});
await hero.behave('platformer', { speed: 250, jump: 520, jumps: 2 }); // runs, jumps and picks animations
this.camera.follow(hero);                                              // the level scrolls

const coin = await this.sound('coin.wav');
coin.play();
```

| Part | What it does |
|---|---|
| `this.camera` | `follow(actor, { smooth, offsetX, offsetY, deadzone })`, `zoom`, `bounds(x, y, w, h)`, `shake()`, `toWorld()` / `toScreen()`. `this.pointer` gives the mouse in world position. `actor.fixToScreen()` keeps scores and buttons still |
| `await this.spriteSheet(x, y, url, { frameWidth, frameHeight, animations })` | Animations as `'0-5'`, `'0,2,4'`, `[8]` or `{ frames, fps, loop }`; `play(name)`, `stop()`, `showFrame(n)`, `onAnimationEnd`, `flipX` |
| `await this.tilemap(...)` | Rows of text, numbers or a [Tiled](https://www.mapeditor.org/) `.json` map; `find('C')`, `tileAt`, `setTile`, `isSolidAt`, `cellAt`, `objects`; no picture? use `colors: { '#': '#5a3' }` |
| `await actor.behave(name, options)` | `platformer` (double jump, ledge forgiveness, short hops), `eightDirection`, `bullet`, `wrap`, `fade`. Solid tiles and actors tagged `'solid'` block them. `behaviour.enabled`, `behaviour.options`, `behaviour.stop()` |
| `await this.sound(url, { loop, volume })` | `play({ volume, rate })`, `stop()`, `volume(v)` |
| `await actor.physics({ type, bounce, friction, density, fixedRotation, sensor, fast })` | Real physics: falls, bounces, slides and stacks. `'dynamic'` (default), `'static'` (walls) or `'kinematic'` (lifts your code moves). Solid tiles become walls. `onHit(other)`, `push(x, y)`, `setVelocity()`, `spin()`. Set `actor.x` or `actor.vx` as normal and physics follows |
| `await this.physics({ gravity })` | The physics world: `gravity`, `paused`, `debug()` to see every shape. About 1.3 MB (compressed), downloaded only by games that use physics |
| `input.setKey('left', true)` | Press keys from your own on-screen touch buttons |

### Friendly key names

`left` `right` `up` `down` `jump` `action` — they work with arrow keys and WASD.
You can also use real key codes like `KeyE` or `Space`.

## Run the demo yourself

```bash
git clone https://github.com/sukrudurak/roar-engine.git
cd roar-engine
npm install
npm run dev
```

## Roadmap

- **Phase 0** ✅ Game loop, scenes, shapes, input, tweens, demo game
- **Phase 1** ✅ Sprite-sheet animations, tile maps, sound, camera, behaviours, real 2D physics
- **Phase 2** ✅ Roar Engine editor in the browser (early): scene view, objects, inspector, assets, behaviours, physics, scripts, Play; **3D games** ✅ (New → 3D: a real 3D view with move / turn / size handles, shapes, `.glb` models, sky, game camera, 3D physics and scripts, played by `playProject3D`), with lights, 3D text, particles, 3D event sheets and every export including a Unity 3D starter with **tile maps** painted in the 2D editor
- **Phase 3** ✅ Event sheets (no-code logic) in the editor
- **Phase 4** ✅ 3D mode on Roar's own renderer: every effect, sky, water, mirror, 3D text, gizmo, VR, .glb export and real 3D physics with joints and cars ([demo](https://sukrudurak.github.io/roar-engine/physics3d.html)), compressed .glb and .fbx ✅
- **Phase 4b** 🎬 Roar Cinematic — part 1 ✅ film look (`cinematic()`, grading, sun rays, motion blur, lens fringes, bars), lenses, rack focus, hand-held camera, time-of-day skies, frame-by-frame film rendering ([demo](https://sukrudurak.github.io/roar-engine/cinematic.html)); part 2 ✅ shot lists, live clouds and storms with lightning, fire, flocks, dust, worn and rusty surfaces, snow lines; part 3 ✅ real 3D clouds, cloud shadows, grass, falling leaves and cloth — see [the plan](docs/CINEMATIC-PLAN.md)
- **Phase 6** ✅ Web, PWA, single file, games websites (itch.io, Poki, CrazyGames with advert breaks), Moodle (SCORM); app *projects* for phones (Android/iPhone) and desktops (Windows/Mac/Linux) and a Unity 6 starter (event sheets become C#). The phone apps and the desktop installers are built on GitHub's runners. Running them on real devices, and opening the Unity starter in Unity, are **unverified**; see [what is verified](docs/FEATURES.md#exports)
- **Phase 5** ✅ templates and the AI helper (*Describe it*) in the editor — later: cloud save
- **Phase 7** 🦴 Roar Rig — stage 1 ✅ automatic humanoid rigging (`python rig/roar_rig.py auto hero.glb -o hero-rigged.glb`, Mixamo bone names, Idle/Walk/Wave, `actor.showSkeleton()`; [demo](https://sukrudurak.github.io/roar-engine/rig.html), [how](rig/README.md)); next: fingers, IK, retargeting, creatures
- **Phase 8** ⚡ WebGPU with automatic WebGL 2 fallback — 2D ✅ (`new Game({ renderer: 'auto' })`, `game.rendererName`); 3D ✅ (WebGPU by default, `'webgl'` to opt out: shapes, models, characters, lights, shadows, bulb shadows, fog, painted sky, water, mirrors, fire, particles, sprites, glow, all screen effects, 3D clouds and cloud shadows; VR switches to WebGL on headsets) — see [the plan](docs/WEBGPU-PLAN.md)
- **Phase 9** 🪄 Roar Create — stage 1 ✅ a T-pose picture becomes a 3D model (free TRELLIS by Microsoft, called from your browser; TRELLIS.2 with a PRO token), Roar Rig adds the bones on your computer (`--height 1.8`), and it plays Idle, Walk and Wave ([try it](https://sukrudurak.github.io/roar-engine/create.html), [plan](docs/ROAR-CREATE-PLAN.md))

## Quality and support

- **Tested on every change:**
  - unit tests, with a coverage floor;
  - end-to-end, editor and real-input tests in Chromium, Firefox and WebKit (as built for Linux by Playwright, with software graphics), plus phone screen profiles;
  - lifecycle stress tests, renderer pictures and every export;
  - a clean-consumer install, a size budget, security audits and Roar Rig.
- **Not tested on real phones, Macs or graphics cards yet.** See [what is tested](docs/TESTING.md), [how ready each feature is](docs/FEATURES.md) and the [quality report](docs/QUALITY.md).
- **Measured speed:** [PERFORMANCE.md](docs/PERFORMANCE.md) · check any device at the [device check](https://sukrudurak.github.io/roar-engine/check.html)
  and [performance](https://sukrudurak.github.io/roar-engine/bench.html) pages.
- **Which browsers, versions and changes to expect:** [SUPPORT.md](docs/SUPPORT.md). **Security:** [SECURITY.md](SECURITY.md).

## Privacy

Roar collects nothing: no accounts, adverts or tracking, and projects stay in your browser. The optional AI helper and Roar Create send things to Anthropic and Hugging Face only when you press their buttons — see [Privacy](docs/PRIVACY.md).

## Credits

Roar.js stands on the shoulders of great open-source work. Its fast 2D drawing comes from
PixiJS and its 2D and 3D physics from Rapier, both built into Roar.js so you only install one package. The 3D renderer is Roar's own code;
it learned a lot from Three.js and Babylon.js, and uses well-known published methods: the ACES filmic
curve fit by Stephen Hill, Brian Karis's split-sum reflection approximation and the Möller–Trumbore ray test.
Ideas also come from Construct 3, GDevelop, PlayCanvas and Phaser, and Roar Cinematic follows the film methods described in
Michael Heina's threejs-cinematic-skill-for-agents (ideas only; no code was copied). The style of Roar Motion
(to / from / timelines / stagger) is inspired by GSAP; Roar Motion is its own code under the MIT licence.
See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for their licences.

## Brand

Roar.js and Roar Engine belong to the Roar family: four products, each with the same white lion on an orange paw
and four pads that show what it is about.

| Product | Purpose | Message |
|---|---|---|
| [ClassRoar](https://classroar.com) | Learning through play | *Making learning an experience rather than an obligation.* |
| Thrift | Smarter AI, fewer resources | *Think smarter. Spend less. Achieve more. Together we roar.* |
| **Roar.js** — the code library | `</>` code · stacked layers (reusable parts) · feather (light by design) · pointer (interaction) | *Build lighter. Create smarter. Interact naturally. Small code, big roar.* |
| **Roar Engine** — the full engine | 3D cube · character (animation) · camera frustum · monitor and phone (every device) | *Build once. Roar everywhere.* |

**Four products. Four different purposes. One shared identity.**

Logos and the lion-only icon are in [`brand/`](brand/). The logos are © Sukru Durak and are not covered by the MIT licence of the code.

## Licence

MIT © [Sukru Durak](https://sukrubejan.com)
