# Starting, changing and stopping games

What Roar promises when a game starts, changes scene or stops, and the tests that check it.

## What happens

| Moment | 2D (`Game`, `Scene`) | 3D (`Game3D`, `Scene3D`) |
|---|---|---|
| Two scene changes at once | The newest one wins. The others are ended and never shown | The same |
| A scene is left while it is still loading | `scene.signal` is aborted. Pictures, sprite sheets, sounds, tile maps, behaviours and physics that finish later are freed at once and stop with an `AbortError`, so a closed scene never gets new things | The same for models, sounds and physics |
| A scene ends | Its objects, shapes' drawing data, tile maps, timers, tweens, animations, sounds and physics world are freed | Its objects, shapes, pictures, lights, sounds (the audio context is closed), physics, cameras, on-screen text and per-frame jobs are freed |
| `game.destroy()` | Safe at any time: during start-up, while loading and more than once. The canvas, keys, mouse and the graphics context are released | The same, also while WebGPU is starting |
| The graphics cannot start | `start()` fails with a plain message that suggests `renderer: 'webgl'` | WebGPU trouble is never fatal: WebGL 2 keeps drawing |
| Editor Stop | The game in the safe frame is told to `destroy()` itself first (at most 400 ms), then the frame is closed | The same |

You can use `scene.signal` for your own work too, for example `fetch(url, { signal: this.signal })`.
`scene.ended` is `true` once the scene has gone.

## Tested (npm run stress)

`scripts/stress.mjs` opens `demo/stress.html` in real browsers and counts what is left. It does not estimate.

The WebGL counts track every buffer, texture, vertex array, framebuffer, renderbuffer, program and shader from the moment it is made until it is deleted or its context is lost.

Each test run is saved in its own folder, `stress-results/<date-time>/`. The run behind this page is in
[`docs/evidence/pr3-stress-report.json`](evidence/pr3-stress-report.json) (12 December 2026).

That run used software graphics in a test machine: SwiftShader for Chromium and Mesa for Firefox. It was **not on physical phones or graphics cards**.

| Check | Chromium 160 | Firefox | WebKit |
|---|---|---|---|
| 100 scene changes in 2D (150 shapes, text, a sprite, a sound, a tile map, physics every other change) | passed | passed | passed |
| live WebGL objects after change 10 / 50 / 100 (2D) | 15 / 15 / 15 | 15 / 15 / 15 | 15 / 15 / 15 |
| JavaScript memory after change 10 / 50 / 100 (2D) | 13.0 / 13.3 / 13.5 MB | not reported by the browser | not reported |
| 100 scene changes in 3D (60 boxes, a model, physics, a sound) | passed | passed | passed |
| live WebGL objects after change 10 / 50 / 100 (3D) | 329 / 329 / 329 | 329 / 329 / 329 | 329 / 329 / 329 |
| old scenes freed by the garbage collector | 99 of 99 (2D), 99 of 99 (3D) | cannot be forced in this browser | cannot be forced |
| a scene left while loading physics stops its own work | `AbortError` | `AbortError` | `AbortError` |
| 30 2D games and 20 3D games made and destroyed: WebGL objects and contexts left | 0 and 0 | 0 and 0 | 0 and 0 |
| destroyed during WebGPU start-up, and a running WebGPU game destroyed | nothing left (software WebGPU) | WebGPU not offered, WebGL used | WebGPU not offered |
| 100 Play and Stop cycles in the editor: games that started | 100 of 100 | 100 of 100 | 100 of 100 |
| editor memory after cycle 1 / 50 / 100 | 26.7 / 27.2 / 27.3 MB | not reported | not reported |
| game frames left after Stop; editor's console untouched | 0; yes | 0; yes | 0; yes |
| unexpected errors | none | none | none |

## Problems found by these tests and fixed

- **2D shapes kept their drawing data after their scene ended.** Every circle, rectangle and tile ever drawn stayed in memory.
  - Before the fix, 2D memory grew by about 0.6 MB a scene change: 19 → 45 → 78 MB after 10, 50 and 100 changes.
  - Cause: Roar freed scenes with `destroy({ children: true })`. With those options PixiJS 8 keeps each shape's own drawing context.
  - Now Roar also passes `context: true`. Pictures are shared, so they are not freed.
- **Physics that finished starting after its scene ended was never freed** (2D and 3D). This is WebAssembly memory.
- **Sounds, sprites and tile maps that finished loading after their scene ended were added to the dead scene.** A looping sound would keep playing.
- **3D: closing a scene's audio while it was resuming left an unhandled rejection** ("Closed before resume completed" in Firefox).
- **2D: `destroy()` failed when the graphics had not started**, and a game destroyed during start-up could still attach its canvas.
- **Editor Stop in Firefox:** Firefox frees a closed frame's graphics late.
  - Without an explicit `destroy()` its memory rose by about 59 MB a cycle during fast Play and Stop. Now it rises by about 16 MB.
  - Six seconds after the cycles end it falls back to its starting level (about 2,000 → 720 MB). That makes it late collection, not a leak. See [`pr3-browser-memory.log`](evidence/pr3-browser-memory.log).

## Not covered yet

- **Physical devices** (phones, tablets, real graphics cards) and WebGPU on a real graphics card. Planned in the renderer phase (PR 4).
- **Destroying while a model animation plays.** The test model has no animation clips.
- **JavaScript memory in Firefox and WebKit.** It is not measured because those browsers do not report it to pages. Their WebGL counts and checks are measured.
