# Roar Engine 0.3.0 — published 12 December 2026

Everything since 0.2.0 (published the same morning).

## Checks done (12 December 2026)

- `npm run check`, `npm test` (58 tests), `npm run build`, `npm run demo:build`: all pass
- Roar Rig tests (`python rig/tests/test_rig.py`): all pass, including characters turned 90°, 180° and 270°
- No other companies' names in the public type files (`dist/index.d.ts`, `dist/3d.d.ts`)
- `npm publish --dry-run`: 144 files, 6.8 MB download (18.6 MB unpacked). The Gradio client used by the Roar Create page
  is on the demo site only, not in the package
- Every WebGPU stage compared with WebGL picture by picture (see [the WebGPU plan](WEBGPU-PLAN.md))

Published to npm on 12 December 2026 (approved by Sukru with his security key; npm held it as staged first).

## Releasing from now on (no npm sign-in)

Set up on 12 December 2026: npm trusts the GitHub workflow `.github/workflows/publish-npm.yml` (trusted publishing).

1. Bump `version` in `package.json` and `VERSION` in `src/index.ts`, push
2. Publish a GitHub release `vX.Y.Z` — the workflow tests, builds and **stages** the version on npm
3. Approve it at npmjs.com → Account settings → Staged Packages (security key)

The workflow may only stage, never publish straight away (the safer setting). npm asks for one publish through the
workflow before 14 December 2026 to confirm the connection.

## Release notes

**Roar Engine 0.3.0 — WebGPU for 3D, by default.** `npm install roar-engine`

### ⚡ WebGPU is now the default for 3D

- `new Game3D()` draws with **WebGPU** wherever the browser runs it on a real graphics card, and with WebGL 2
  everywhere else. `renderer: 'webgl'` keeps the old way; `renderer: 'webgpu'` asks for WebGPU even when it would
  run on the processor alone. `game.rendererName` says which one is drawing
- Everything works on WebGPU now:
  - water, mirrors, fire and bulb shadows
  - all 18 screen effects and `cinematic()`
  - real 3D clouds and cloud shadows
- Each one was checked against WebGL picture by picture (0.2–4.6 of 255 apart)
- VR still runs on WebGL 2: on a VR headset, `scene.vr()` switches the running game over first and keeps glow and
  screen effects
- Cloud shadows now fall in the same places on every graphics card (they used a random number that each card
  rounded differently). **This moves them on WebGL too**, so check any scene where you placed them by eye

### 🪄 Roar Create (new, on the demo site)

- [Roar Create](https://sukrudurak.github.io/roar-engine/create.html): a picture of a character in a T-pose becomes a
  3D character that walks and waves
- The picture goes to Microsoft's free **TRELLIS** on Hugging Face, straight from your browser. Without an account
  that is about two models a day per internet connection; TRELLIS.2 needs a Hugging Face PRO token
- **Roar Rig** then adds the bones on your own computer; the rigged file plays Idle, Walk and Wave

### 🦴 Roar Rig

- Turns characters to face the front by itself; image-to-3D tools often hand them back sideways
  (`--keep-facing` switches this off)
- `--height 1.8` scales a character to game size first; image-to-3D models come out about 1 m tall

### Upgrading from 0.2.0

- Nothing to change in your code. To keep a 3D game on WebGL exactly as before: `new Game3D({ renderer: 'webgl' })`
