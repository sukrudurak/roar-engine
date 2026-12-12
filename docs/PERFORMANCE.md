# Performance

Measured, not guessed. Anyone can measure their own device at **https://sukrudurak.github.io/roar-engine/bench.html**
(add `#run&repeats=3` to the address to start straight away and repeat every test three times). Press **Copy results** and add
them to an issue to grow this page.

## How it is measured (since the stabilisation programme)

- **"Holds 60 fps"** means two things, measured over a 1.5-second window after 30 warm-up frames:
  - the **average is at least 59 frames a second** (frames average 16.95 ms or less);
  - **at most 1% of frames took longer than 25 ms**, that is, missed a refresh on a 60 Hz screen.
- **Ramp tests** add objects (doubling while there is plenty of room) until the scene no longer holds 60 fps. They then halve the gap three times by removing and adding objects. The result is the most objects that held 60 fps, and the first count that did not.
- **Fixed tests** measure one scene (shadows, lights, screen effects, a large picture, animated characters, a large scene) over the same window.
- **Every result records:**
  - frames per second: average, median and 1% low (the average of the slowest 1% of frames);
  - the 95th and 99th percentile frame times;
  - the share of frames over 25 ms;
  - **CPU time per frame** (inside the engine's frame: game logic and drawing commands);
  - **draw calls and triangles per frame**, counted by wrapping the WebGL and WebGPU draw functions;
  - live textures, memory (where the browser reports it) and the number of objects.
- **Not measured:** GPU time. Browsers rarely offer the timer queries needed, so CPU time is measured instead.
- **Reproducible:**
  - seeded random numbers, so every run builds the same scenes;
  - repeated runs (`repeats`), with the median and every run kept;
  - recorded with each result: screen size, device pixel ratio, renderer, graphics adapter (and whether it is **software**), processor threads, memory, browser and the method.
- `npm run bench` runs the page in Playwright and saves each run in its own folder, `bench-results/<date-time>/`.

## Correction to earlier figures

The figures published for version 0.3.2 were measured on an Intel UHD laptop (Windows, Chrome 158):
25,500 sprites, 2,375 2D physics boxes, 775 3D boxes and 630 3D physics boxes "at 60 fps". They were also repeated in QUALITY.md, DEVICES.md and RELEASE-0.3.2.md.

They used the **old rule: frames under 18.5 ms on average**. That is about 54 fps, and it lets stutter through. They are therefore **too high, by an unknown amount**, and they are withdrawn.

They have to be measured again **on the same laptop** with the page above. Numbers from another machine cannot replace them.

## Results on the test machine (software graphics)

12 December 2026, Chromium 160 in Playwright, **SwiftShader (software graphics, no graphics card)**, 2 processor threads, 1280 × 800, device pixel ratio 1.
Three runs; the median and every run are shown. Full data: [`docs/evidence/pr6-bench-final.json`](evidence/pr6-bench-final.json).

These numbers describe a slow, shared test machine. **They are not what a real computer or phone will show.** They are kept to follow changes over time on the same machine.

| Test | Result (median; every run) |
|---|---|
| 2D: moving sprites | **1,500** held 60 fps (1,500, 1,500, 1,500); 1,700 did not |
| 2D physics: falling boxes | **1,075** held (875, 1,075, 1,075). The bracket overlaps between runs, which shows how noisy this machine is |
| 3D WebGL 2, WebGPU, 3D physics, instancing, particles (ramp tests) | 0: this machine does not reach 60 fps in 3D even with an empty scene (WebGL 2 about 47 fps, WebGPU about 17 fps) |
| 3D: 300 boxes, shadows off / on | 39.4 / 29.7 fps (301 / 601 draw calls) |
| 3D: 300 boxes and 8 coloured lights | 23.2 fps |
| 3D: 300 boxes with bloom, outline and film | 18.0 fps |
| 3D: 4 boxes with a 4096 × 4096 picture | 36.5 fps |
| 3D: 20 animated characters | 6.2 fps (about 395,000 triangles a frame) |
| 3D: large scene, 5,000 still objects | 4.6 fps (10,001 draw calls a frame) |
| 3D WebGPU: 300 boxes, shadows on | 8.7 fps |
| 3D: scene loading, 2,000 objects (`go()` to first picture) | 87 ms (62, 87, 101) |
| Asset loading: Blender .glb 31 KB / Draco 9 KB / meshopt 21 KB / rigged character 319 KB | 36 / 20 / 13 / 18 ms |
| 3D WebGL 2: time to first picture | 12 ms |
| 3D WebGPU: time to first picture | 1,359 ms (starting the software WebGPU adapter) |
| 2D: time to first picture | 95 ms in the first run, about 3.3 s in the next two. The 2D renderer asks for a WebGPU adapter first, and with software WebGPU switched on that request was slow. Not investigated further, because this setting is unusual |

## Bottlenecks found and what was changed

Profiling the 5,000-object scene showed where the processor time goes. It went into **graphics calls made for every object**:

| Call | Share of the time |
|---|---|
| `uniformMatrix4fv` | 37% |
| `vertexAttrib4f` | 25% |
| `uniform3fv` | 7% |
| Roar's own scene logic | about 6% |

The renderer re-sent values for every object that are the same for the whole frame:
- the camera matrices, exposure and camera position;
- **every light**, worked out again for each object;
- fog, environment and shadow settings;
- three default vertex values, which never change.

**The change:**
- these values are sent once per shader program per drawing pass;
- the lights are worked out once per pass;
- the default vertex values are set once per graphics context;
- the normal matrix reuses one array instead of making a new one for every object.

The pictures are unchanged: all 18 reference pictures in `npm run renderers` still match exactly (0%).

**Measured effect** (A/B test, the renderer's `render()` alone, median of 20 calls, two rounds each, same machine):

| Scene | Before | After |
|---|---|---|
| 300 boxes and 8 lights | 3.7 / 4.7 ms | **1.5 / 2.3 ms** (about 2–2.5 times less) |
| 5,000 still objects | 46.2 / 42.1 ms | **38.3 / 34.9 ms** (about 17% less) |
| 1,000 objects | 7.2 / 5.4 ms | 7.4 / 8.3 ms (no measurable difference: within this machine's noise) |

What is left in large scenes is mostly **two draw calls per separate object** (shadow and colour). For many copies of the same thing (grass, crowds, stars, bricks) use `scene.many()`, `scene.flock()` or `scene.particles()`, which draw all of them in one call.

## No comparisons with other engines

This page makes no claims against Three.js, Babylon.js, Godot, Unity or any other engine, because no controlled side-by-side comparison has been done.

## Download size

What a finished game downloads (gzip), from `npm run size`, which also fails the build if these grow past their limits:

| | Size |
|---|---|
| A 2D game (exported player, no physics) | about 200 KB |
| A 3D game (exported player, no physics) | about 240 KB |
| With 2D physics / 3D physics | about 1.45 MB / 1.85 MB (the physics engine is WebAssembly) |
| `import { Game } from 'roar-engine'` first file | about 6 KB; the rest loads only when a feature is used |
