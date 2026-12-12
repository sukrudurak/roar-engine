# Feature status

How ready each part of Roar is, and the evidence for it. Labels:

- **Stable:** tested automatically on every change, in more than one browser; behaviour will not change without notice.
- **Beta:** works and is tested, but may still change, or is tested in fewer places.
- **Experimental:** works in simple cases; expect rough edges.
- **Partially supported:** some parts work; the gaps are listed.
- **Unverified:** made by Roar, but the last step (building or running on real hardware or in outside software) has not been tested.
- **Planned:** not built yet.

Every test here ran on a test machine with **software graphics** in Chromium, Firefox and WebKit, as Playwright builds them on Linux. Real phones, tablets, Macs, Safari and graphics cards are listed under [TESTING.md](TESTING.md#needs-physical-hardware-not-tested-here).

## Engine

| Feature | Status | Evidence |
|---|---|---|
| 2D games: shapes, sprites, sprite sheets, text, tile maps, cameras, tweens, timers | Stable | Unit tests; e2e; stress (100 scene changes, memory flat) |
| 2D physics (Rapier) | Stable | e2e; stress (physics freed when a scene ends) |
| Keyboard, mouse and touch input | Stable | Unit tests (`input.test.ts`); real keys and clicks in three browsers; real touch on the Pixel 7 profile |
| Gamepads | Unverified | Needs a real controller |
| Event sheets and sums | Stable | About 100 unit tests, including fuzz and property tests; never runs code |
| Project files and validation | Stable | About 70 unit tests and a 3,000-file fuzz run ([PROJECT-FORMAT.md](PROJECT-FORMAT.md)) |
| Scene lifecycle (changes, abandoned loads, destroy) | Stable | [LIFECYCLE.md](LIFECYCLE.md) |
| 3D with WebGL 2: lights, shadows, materials, transparency, textures, instancing, particles, sky, water, screen effects | Stable | 17 reference pictures; reliability checks ([RENDERERS.md](RENDERERS.md)) |
| 3D with WebGPU | Beta | The same pictures with software WebGPU differ by 0–3.5% from WebGL 2; **not tested on real graphics cards** |
| Lost graphics recovery (WebGL context loss, WebGPU device loss) | Beta | Reliability checks in three browsers (simulated loss) |
| Models: glTF, GLB, Draco, meshopt, FBX, OBJ, STL, PLY | Stable | About 2,300 damaged files per test run; real fixtures ([ASSETS.md](ASSETS.md)) |
| Skeletal animation | Beta | Reference picture; rigged characters from Roar Rig |
| Morph targets | Partially supported | Ignored: the base shape is drawn |
| 3D physics, joints and cars (Rapier) | Beta | Unit tests; stress |
| VR | Experimental | The switch to WebGL 2 is tested; **not tested on a headset** |
| Roar Motion (timelines, staggers, paths) | Stable | Unit tests |
| Scripts (Roar.js code in the editor) | Beta | Loop guard and safe frame tested ([SANDBOX.md](SANDBOX.md)) |

## Editor

| Feature | Status | Evidence |
|---|---|---|
| Scene view, selection, dragging, inspector, undo/redo | Stable | Real input checks in three browsers (`e2e-editor.mjs`) |
| Autosave and recovery after reload | Stable | Read back from the browser's storage, then reloaded |
| Play in a safe frame | Stable | 24 break-out attempts blocked in four browser engines; limits and watchdogs ([SANDBOX.md](SANDBOX.md)) |
| Editor on phones and tablets | Beta | Opens and plays on the iPhone 13 profile; built for bigger screens |
| AI helper | Beta | The key is never stored unasked or exported (tests); no real API call is made in tests |
| Roar Create (picture to 3D model) | Experimental | Uses an outside service; not part of the automated tests |

## Exports

Each export is checked at three levels:

- **Packaged:** the download has the right files and the game inside plays in a browser (`scripts/exports.mjs`, every change).
- **Built:** the app was built from the exported project by GitHub's runners (`mobile-app-check.yml` and `desktop-app-check.yml`, on changes to `main`; last run passed on commit f11c7de).
- **Runs:** the final app was run.

| Export | Packaged | Built | Runs | Status |
|---|---|---|---|---|
| Web game (.zip) | ✓ | – | ✓ plays in a browser | Stable |
| Installable app (PWA) | ✓ | – | ✓ installs its offline worker and opens with the network cut (Chromium) | Beta: "Add to Home Screen" on a real phone not tested |
| One HTML file | ✓ | – | ✓ | Stable |
| itch.io, Poki, CrazyGames packs | ✓ | – | ✓ plays in a browser | Beta: uploading and the websites' own checks are manual |
| Moodle (SCORM 1.2) | ✓ | – | ✓ talks to a stand-in SCORM platform | Beta: not tested in a real Moodle |
| Desktop app (Electron) | ✓ | ✓ installers built on Windows, macOS and Linux runners | ✓ the app runs on Linux with Electron (keys work, secure settings) | Beta: the Windows and Mac installers were built but **not installed or run** |
| Phone app (Capacitor: Android, iPhone) | ✓ | ✓ an Android `.apk` (Gradle) and an iPhone simulator app (Xcode) | – | **Unverified on devices:** built, but not installed or run on a phone or simulator |
| Unity starter | ✓ (files, C# brace check, Build menu) | – | – | **Unverified here:** not opened or compiled in Unity in this programme (earlier notes say the 2D starter was tried in Unity and the 3D one compiled against Unity's reference libraries; not re-checked) |
| Embed code | ✓ | – | needs the game online | Stable |

## Tools

| Tool | Status | Evidence |
|---|---|---|
| Roar Rig (auto-rigging humanoids in Blender) | Beta | 79 checks in CI. It warns when the legs cannot be told apart, and refuses bad input |
| Benchmark page | Stable (method) | [PERFORMANCE.md](PERFORMANCE.md). Figures for real computers must be measured on them |
| Device check page | Stable | Opens in e2e in four browsers |
