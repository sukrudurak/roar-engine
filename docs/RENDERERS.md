# Graphics: WebGPU and WebGL 2

Roar draws 3D with its own renderer, which can use WebGPU or WebGL 2. 2D games use WebGL (or WebGPU) through the bundled 2D renderer.
This page says how the renderer is chosen, what happens when graphics fail, and what has been measured.

> **Important:** every result here comes from a test machine with *software* graphics: SwiftShader in Chromium (WebGL 2 and WebGPU) and Mesa in Firefox and WebKit.
> None of it was run on physical phones, tablets or graphics cards. Real devices are still to be tested (ROAR-017, see the end of this page).

## How the graphics system is chosen

| `renderer` option | What Roar does |
|---|---|
| `'auto'` (default) | WebGPU if the browser offers it on a **real graphics card**, otherwise WebGL 2. WebGPU drawn by the processor alone is slower than WebGL |
| `'webgpu'` | WebGPU whenever the browser offers it (software too), otherwise WebGL 2 |
| `'webgl'` | Always WebGL 2 |

- **WebGPU is tried first.** No WebGL 2 context is made and thrown away. Before this change, Roar always made a WebGL 2 context first. A browser with WebGPU but no WebGL 2 could not start a 3D game at all.
- **Anything that asks for the renderer before the choice is made starts WebGL 2 at once.** This covers `game.renderer` and `game.canvas`, so old code keeps working.
- **WebGPU trouble is never fatal.** All of these lead to WebGL 2:
  - WebGPU missing;
  - the adapter request refused, throwing, or returning nothing;
  - the device request refused.

## When graphics fail

| What happens | What Roar does |
|---|---|
| The WebGPU device is lost (driver reset) | It switches to WebGL 2. The scene, its glow and its screen effects carry on |
| Entering VR | It switches to WebGL 2 (headsets need it) |
| The WebGL 2 context is lost | It waits. When the browser gives the graphics back, it builds a fresh renderer and carries on with the same scene. If they do not come back within 3 seconds, it tries anyway, and keeps trying for about a minute |
| One frame throws an error | The game keeps going. The first 3 errors are reported in the console |
| `game.destroy()` while WebGPU is still starting | Nothing is left: the canvas is removed and a WebGPU device that arrives late is destroyed |

## Measured (npm run renderers)

`scripts/renderers.mjs` opens `demo/renderers.html` in real browsers. Each run is saved in its own folder, `renderer-results/<date-time>/`. The run behind this page is in
[`docs/evidence/pr4-renderer-report.json`](evidence/pr4-renderer-report.json) (12 December 2026, Chromium 160, Playwright's Firefox and WebKit).

### Reliability

| Check | Chromium | Firefox | WebKit |
|---|---|---|---|
| WebGPU missing / adapter refused / adapter throws / no adapter / device refused → WebGL 2 draws, exactly 1 WebGL context made | passed (5 of 5) | passed (5 of 5) | passed (5 of 5) |
| destroyed while WebGPU is starting | nothing left | nothing left | nothing left |
| WebGPU game starts without making a WebGL context | 0 WebGL contexts | no WebGPU in this browser | no WebGPU in this browser |
| switch from WebGPU to WebGL 2 (device lost, VR) | the scene carries on and draws | no WebGPU | no WebGPU |
| WebGL context lost, then given back | waits, then draws the same scene again | the same | the same |
| WebGL context lost for good | new graphics after 3 seconds, the scene draws | the same | the same |
| picking (worked out by the processor, so the same with both renderers) | passed | passed | passed |

### Features: reference pictures and the two renderers compared

Each feature is drawn in a small fixed scene:
- with exact time steps and a seeded random, so the same browser draws the same picture every time (checked: 0% change between two runs, for every feature);
- compared with a reference picture in `tests/visual/chromium/`;
- in Chromium, also drawn with WebGPU and compared with the WebGL 2 picture.

A pixel counts as different when a colour channel is more than 32 (of 255) away. A picture fails its reference when more than 2% of its pixels differ.

| Feature | WebGL 2 | WebGPU | WebGL 2 vs WebGPU (pixels that differ) | Status |
|---|---|---|---|---|
| Lighting (sun, bulb, spotlight, ambient) | ✓ | ✓ | 0.18% | Supported in both |
| Shadows | ✓ | ✓ | 0.02% | Supported in both |
| Materials (metal, roughness, rust, wear) | ✓ | ✓ | 0.23% | Supported in both |
| Transparency | ✓ | ✓ | 0.07% | Supported in both |
| Textures and filtering | ✓ | ✓ | 0.07% | Supported in both |
| Skeletal animation | ✓ | ✓ | 0.61% | Supported in both |
| Models (glTF, Draco, meshopt) | ✓ | ✓ | 0.36% | Supported in both |
| Instancing (`scene.many`) | ✓ | ✓ | 2.26% | Supported in both. Small edge differences between the renderers |
| Particles | ✓ | ✓ | 0.27% | Supported in both |
| Post-processing (outline, film) | ✓ | ✓ | 1.21% | Supported in both. Film grain differs slightly |
| Bloom and glow | ✓ | ✓ | 0% | Supported in both |
| Camera effects (focus) | ✓ | ✓ | 0% | Supported in both |
| Cinematic look | ✓ | ✓ | 0.02% | Supported in both |
| Sky (`realSky`) | ✓ | ✓ | 0.19% | Supported in both |
| Water | ✓ | ✓ | 0% | Supported in both |
| Gizmos | ✓ | ✓ | 0.02% | Supported in both |
| Debug drawing (grid, axes) | ✓ | ✓ | 3.52% | Supported in both. The grid lines are drawn slightly differently |
| Morph targets | – | – | – | **Not supported.** A model's morph targets are ignored and the base shape is drawn |
| 2D scene (shapes, text, tile map) | ✓ | (2D renderer) | – | Reference picture kept |

The parity figures are **measured with software graphics**. Real graphics cards may show other differences, so Roar does not claim the renderers are identical.

Firefox and WebKit draw every feature too, and each feature's picture is identical between two runs. Reference pictures are compared only in Chromium. Its SwiftShader comes with Playwright and draws the same on every machine, while Firefox uses the system's Mesa, which changes between machines.

After a deliberate change to how something looks, run `UPDATE_REFS=1 WEBGPU=1 npm run renderers` and check the new pictures before committing them.

### Browser notes

WebKit lets a page keep only a limited number of WebGL contexts. It keeps counting a context Roar has already released until the page forgets the canvas.

The test pages make more than 40 games in one page. WebKit then drops its oldest context (one Roar had already released) and prints two messages to the console:
- "There are too many active WebGL contexts on this page";
- "loseContext: context already lost".

The test runners list these as **browser notes**, not Roar errors, and every check must still pass. If WebKit ever drops a context that is still in use, Roar's restore code rebuilds the graphics, as tested above.

## Not tested yet

- **Physical devices (ROAR-017):** phones, tablets, Macs, Windows PCs with real graphics cards, Safari on iOS, Chrome on Android. Use `demo/check.html` on each device and record the result in `docs/DEVICES.md`.
- **A real VR headset.** The switch to WebGL 2 that VR uses is tested; entering a headset session is not.
- **"Unsupported graphics capabilities"** beyond missing WebGPU, such as a WebGL 2 without float textures. These are handled in code (Roar checks `EXT_color_buffer_float`) but not forced in a test.
