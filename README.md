# 🦁 Roar.js

**A friendly web game engine for learners and makers.**
Make browser games with a few lines of JavaScript. One package, nothing else to install.

> Roar.js is the engine behind **Roar Engine**, part of the [ClassRoar](https://classroar.com) family.
> Status: **v0.1 – Phase 0 (early preview)**. Things will change.

**▶ Play the demo:** https://sukrudurak.github.io/roar-engine/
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

## What is inside (Phase 0)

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
- **Phase 4** 3D mode with Three.js
- **Phase 5–6** Templates, AI helper and export to mobile, desktop and Unity

## Credits

Roar.js stands on the shoulders of great open-source work. Its fast 2D drawing comes from
PixiJS, which is built into Roar.js so you only install one package.
Ideas also come from Construct 3, GDevelop, PlayCanvas, Phaser, Three.js and Babylon.js.
See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for their licences.

## Licence

MIT © [Sukru Durak](https://sukrubejan.com)
