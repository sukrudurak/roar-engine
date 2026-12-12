# Testing

What is tested, how to run it, and what can only be tested on real hardware.
Every suite runs in GitHub Actions on each change (`.github/workflows/ci.yml`, plus `rig.yml` for Roar Rig).
Browser suites save each run in its own folder.

## Suites

| Suite | Command | What it covers |
|---|---|---|
| Unit tests | `npm test` (137 tests) | See the list below |
| Coverage gate | `npm run coverage` then `npm run coverage:check` | Coverage may rise, never fall. The floor in `coverage-thresholds.json` is today's coverage, overall and for 22 critical files |
| End-to-end | `npm run e2e:ci` (140 checks; Chromium, Firefox, WebKit and an iPhone 13 profile) | See the list below |
| Editor and real input | `node scripts/e2e-editor.mjs` (Chromium, Firefox, WebKit, iPhone profile, Android profile) | See the list below |
| Lifecycle stress | `npm run stress` (three browsers) | 100 scene changes in 2D and in 3D, quick and abandoned changes, 50 games made and destroyed, destroy during WebGPU start-up, 100 Play and Stop cycles; WebGL objects and contexts counted, memory measured after forced garbage collection ([LIFECYCLE.md](LIFECYCLE.md)) |
| Renderers | `npm run renderers` (three browsers) | Five WebGPU failures fall back to WebGL 2, lost graphics come back, 17 feature pictures compared with references, WebGL 2 and WebGPU compared ([RENDERERS.md](RENDERERS.md)) |
| Clean consumer | `npm run consumer` | See the list below |
| Performance | `npm run bench` | Measures, does not pass or fail ([PERFORMANCE.md](PERFORMANCE.md)) |
| Roar Rig (Python) | `python rig/tests/test_rig.py` (79 checks; needs `bpy` 5.3) | See the list below |

**Unit tests cover:**
- expressions (every case on the programme's list, a 20,000-sum fuzz run, 3,000 property checks);
- event sheets, project validation (about 70 cases and a 3,000-file fuzz run) and the shared event schema;
- model loading (about 2,300 damaged files and targeted cases) and download limits;
- the loop guard and scripting;
- keyboard, mouse and touch input;
- the 3D camera (placing, aiming, following, shake, lenses, focus);
- maths, animation, physics, joints, nature, compressed models, FBX, portals, WGSL and the AI helper.

**End-to-end checks cover:**
- every page opens, and the device check draws;
- 2D and 3D games play in the safe frame, and the arrow keys move the player;
- 24 security probes are blocked;
- floods of messages, recursion, endless object creation and memory leaks are stopped;
- a loop that never ends is stopped, and Stop still works;
- exported games play on their own;
- AI keys are never stored or exported;
- the Unity export.

**The editor and real-input checks cover:**
- selecting an object with a pointer click in the scene, and dragging it;
- undo and redo (Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z);
- typing in the inspector;
- autosave to the browser, then a page reload that brings the work back;
- importing a picture;
- in the game: a real mouse click, real key presses, and a scene change by key;
- a real touch tap.

**The clean-consumer test** packs the package as npm would and installs it into a new project. It then checks:
- the files inside, and that there are no dependencies of its own;
- ES-module and CommonJS imports of all three entry points;
- strict TypeScript checks with the bundler, node16 ES-module and node16 CommonJS settings;
- a Vite build of a 2D and 3D game, which must then run in a browser.

**Roar Rig checks cover:**
- T-pose, A-pose, stocky and short characters;
- joint positions, weights (every vertex sums to 1, at most 4 bones, every bone used) and the bend test;
- the saved file: skin, joints, weights and three animations, and Blender can open it again;
- turned models and height scaling;
- six kinds of bad input, refused with a clear message.

## Running the browser suites on Linux

Firefox (and sometimes WebKit) needs a display to use WebGL. Without one, the 3D checks fail with "WebGL 2 is not available". Run the browser suites inside a virtual display, as CI does:

```sh
xvfb-run -a npm run e2e
xvfb-run -a node scripts/e2e-editor.mjs
xvfb-run -a npm run consumer
```

## Test quality (stabilisation programme, phase 9)

- **Fixed waits replaced with conditions the page shows.** Opening a file now waits until the editor shows *that* project's name. Before, a fixed 500 ms wait could open the next probe before the last game had closed. Other examples: the export download is ready; the stored key has changed; the player has moved.
- **Fixed waits that remain are deliberate:**
  - holding an arrow key, because holding is the input being tested;
  - a 1-second watch window after the security probes, because it checks that nothing *else* happens.
- **Assertions now check the stored result, not only the screen.**
  - The inspector test reads the project back by selecting another object and returning.
  - The autosave test reads the browser's database.
- **New negative and boundary tests:** bad model files, bad rig input, PLY counts, OBJ corners, budgets, invalid expressions, unknown names and unauthorised properties.

## Problems these tests found and fixed

Found in this phase:
- **`Camera3D.shake()` never removed its offset.** After a shake, the camera was left up to a unit or more away.
- **The editor kept the zoom of the first project** when a project with another game size was opened, so the new game appeared off-centre.
- **The published 3D types used undeclared types** (`Vec3`, `Euler`, `Quat`, `Mat4`, `Mesh`). That made 14 errors for anyone with full type checking (`skipLibCheck: false`).
- **CommonJS users got the ES-module types** (TS1479), and `roar-engine/package.json` could not be read.
- **Roar Rig misplaced the knees and neck** on a character whose legs touch, and reported success. It now warns.
- **Roar Rig showed Blender's raw error** for a missing file or a file that is not a model.

Earlier phases found the 2D memory leak, late scene loads, physics that was never freed, the audio rejections, the 3D loop freezing after one bad frame, lost WebGL graphics, and damaged-model crashes. See LIFECYCLE.md, RENDERERS.md and ASSETS.md.

## Needs physical hardware (not tested here)

| What | Why it cannot be simulated | How to test |
|---|---|---|
| Gamepads | Playwright cannot simulate a controller | Plug in a controller, open a game with gamepad controls |
| Touch on an iPhone (Safari) | Playwright's WebKit touch simulation did not reach the game's canvas. Android touch is tested with real touch events (Chromium, Pixel 7 profile) | Open a game on an iPhone and tap |
| Touch inside the editor's Play frame | Playwright's simulated taps never reach a sandboxed frame in any browser (checked with a bare test frame). The same game is touch-tested on its own page | Play a game in the editor on a phone or tablet |
| Real graphics cards, WebGPU on hardware | Every graphics test here uses software graphics (SwiftShader, Mesa) | `check.html` and `bench.html` on each device, results in [DEVICES.md](DEVICES.md) |
| VR headsets | No headset here. The switch to WebGL 2 that VR uses is tested | Enter VR on a headset |
| Performance figures for real computers | This machine is a slow, shared software-graphics machine | `bench.html#run&repeats=3` on the device |
