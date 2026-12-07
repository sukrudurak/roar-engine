# 🦁 Roar.js

**A friendly web game engine for learners and makers.**
Make 2D and 3D browser games with a few lines of JavaScript. One package, nothing else to install.

> Roar.js is the engine behind **Roar Engine**, part of the [ClassRoar](https://classroar.com) family.
> Status: **v0.2 – 2D + 3D (early preview)**. Things will change.

**▶ Play the demos:** [2D Coin Catcher](https://sukrudurak.github.io/roar-engine/) · [3D Gem Garden](https://sukrudurak.github.io/roar-engine/3d.html) · [3D Toolbox](https://sukrudurak.github.io/roar-engine/toolbox.html)
**📦 npm package:** [roar-engine](https://www.npmjs.com/package/roar-engine) · old address [github.com/sukrudurak/roar.js](https://github.com/sukrudurak/roar.js) points here

---

## Install

On npm, Roar.js is called **roar-engine**:

```bash
npm install roar-engine
```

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

### Extra 3D features — downloaded only when you use them

These live in their own small files. A game downloads a feature **the first time it calls it**,
so a simple game stays small and fast. Try them all in the [3D Toolbox](https://sukrudurak.github.io/roar-engine/toolbox.html).

| Group | Methods |
|---|---|
| ✨ Screen effects | `this.effect(name, options)` and `this.effectOff(name)` with `bloom` (glow), `outline`, `focus` (blur), `ao` (soft shade), `film`, `glitch`, `pixel`, `trail`, `smooth`, `halftone`, `dots`, `vignette`, `sepia`, `rgbShift` |
| 🎮 Controls | `orbit()`, `fly()`, `firstPerson()`, `drag(actors)`, `gizmo(actor)` (move / rotate / scale arrows) — each returns `{ stop() }` |
| 📦 Models | `model(url)` opens `.glb`, `.gltf` (also compressed), `.fbx`, `.obj` (+ `.mtl`), `.stl`, `.ply`; `copy(actor)` clones animated models |
| 🌅 Sky and water | `realSky({ sunHeight, sunTurn, clouds })`, `skybox(url)` for `.hdr` / `.exr` / panorama pictures, `water()`, `mirror()`, `reflections()` |
| 🔤 Text | `text3d('Hello', x, y, z)` real 3D letters, `label(actor, 'Name')` name tags that follow actors |
| 🔊 Sound | `sound(url, { at: actor, loop })` — 3D sound gets quieter far away |
| 🛠️ Tools | `debug()` (FPS, grid, axes), `vr()` (Enter VR button), `exportModel()` (download the world as `.glb` for Blender or Unity) |
| 🧑‍🎓 Advanced | `await this.advanced()` gives the full original 3D toolkit for students who are ready for it |

Built-in and always ready (no download): `terrain(size, heightRule)`, `many(shape, count, place)` for thousands of copies,
`particles()` for snow, rain, stars and sparks, `billboard(picture)`, `line(points)`.

## What is inside (2D)

| Part | What it does |
|---|---|
| `Game` | Creates the canvas, runs the game loop, fits any screen, switches scenes |
| `Scene` | One screen of your game: `create()` and `update(dt)` |
| `Actor` | Anything in the game: movement (`vx`, `vy`), tags, `overlaps()`, `keepInside()` |
| `Input` | Keyboard (`isDown('left')`, `wasPressed('jump')`), mouse and touch (`input.pointer`) |
| Shapes & text | `this.rect()`, `this.circle()`, `this.text(x, y, 'Hi', { align: 'left' })`, `await this.sprite(url)` |
| Time | `this.after(2, fn)`, `this.every(1, fn)` |
| Juice | `this.tween()`, `this.shake()`, `this.burst()` and `Ease` functions |
| Helpers | `rand`, `randInt`, `pick`, `clamp`, `lerp` |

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
- **Phase 1** Animations, tilemaps, physics (Rapier), sound, cameras, behaviours
- **Phase 2** Roar Engine editor in the browser (drag and drop)
- **Phase 3** Event sheets (no-code logic)
- **Phase 4** ✅ 3D mode (early) — next: 3D physics and more model tools
- **Phase 5–6** Templates, AI helper and export to mobile, desktop and Unity

## Credits

Roar.js stands on the shoulders of great open-source work. Its fast 2D drawing comes from
PixiJS (2D) and its 3D drawing comes from Three.js. Both are built into Roar.js so you only install one package.
Ideas also come from Construct 3, GDevelop, PlayCanvas, Phaser and Babylon.js.
See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for their licences.

## Licence

MIT © [Sukru Durak](https://sukrubejan.com)
