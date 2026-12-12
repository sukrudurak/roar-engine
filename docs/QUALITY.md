# Quality report

Evidence for each part of Roar's quality, with links so anyone can check it. Numbers here are measured, not estimated.
Last updated 12 December 2026 (after the outside review of commit `955ad98`; 22 commits of fixes since).

## Testing

| What | Evidence |
|---|---|
| Unit tests | **82 tests** (`npm test`): event sheets, the safe calculator (including about 20 break-out attempts), project files (every template, old files, broken and huge files), 3D physics and joints, model loading (glTF, Draco, meshopt, FBX), WGSL shaders, the AI helper's checks, maths, tweens, model animation, picking, scripting helpers, downloads |
| Coverage | `npm run coverage`: about **41% of all engine lines**, about **72% of functions and branches** reached by unit tests. The large drawing files only run in a browser; the end-to-end tests below cover them |
| End-to-end tests | `npm run e2e` in **Chromium, Firefox, WebKit (Safari's engine) and an iPhone 13 profile**: every page opens; the device check draws 2D and 3D correctly; the editor opens; a 2D game plays and the player moves with the keys; a 3D event-sheet game scores; a hostile project is asked about and locked in (no storage, no editor, no network); a web game is exported, unzipped, served and plays on its own; the Unity 3D starter is complete; no page errors and nothing blocked by the pages' security policies |
| Other checks | Type checks of engine and editor; no other companies' names in the public types; a **size budget**; `npm audit` of what users install and a full audit of the development tools; a software bill of materials with a licence check; Roar Rig's Python tests (rig, turned models, heights) |
| When they run | **Every push and pull request** (Tests workflow). The website deploys only after type checks, unit tests and a browser smoke test pass |

## Security

See [SECURITY.md](../SECURITY.md) for the threat model and the table of all 17 review points and their fixes.

- Game code in the editor runs in a **sandboxed frame** with its own origin and **no network** (checked by the end-to-end probe in four browsers).
- Event sheets use a **calculator, not code** (`src/expr.ts`).
- **Every page has a content security policy**; 2D games no longer need `eval`, so they run on strict sites.
- Project files get a **full check** before opening or playing; model downloads have a **size limit**.
- **CodeQL** scanning (JavaScript/TypeScript, Python, workflows) on every change and weekly: 20 findings so far, 16 fixed in code, 4 reviewed and dismissed with written reasons (two by design, two false positives). **Dependabot** proposes updates. **npm audit**: 0 known vulnerabilities in what users install (production audit). The full audit, development tools included, is explained in [SUPPLY-CHAIN.md](SUPPLY-CHAIN.md).
- npm releases only from this repository's workflow, with signed provenance, approved by the owner.

## Performance

Measured on an ordinary Intel UHD laptop ([PERFORMANCE.md](PERFORMANCE.md); measure any device at the [performance page](https://sukrudurak.github.io/roar-engine/bench.html)):
the figures published for 0.3.2 (25,500 sprites, 775 3D boxes and others) used a lenient rule (frames under 18.5 ms on
average, about 54 fps) and are **withdrawn until measured again** with the corrected benchmark (true 60 fps, percentiles,
repeated runs; see PERFORMANCE.md). A whole 2D game downloads about **200 KB** (gzip), a 3D game about **240 KB**; CI fails
if these grow past their budget.

## Cross-platform

- Tested on every change in **Chromium, Firefox, WebKit and an iPhone profile** (touch, small screen).
- Real hardware: **Windows laptop with Intel UHD graphics, Chrome 158**: 2D, 3D WebGL 2 and 3D WebGPU all draw correctly ([DEVICES.md](DEVICES.md)).
- Automatic fallbacks: WebGPU only from a real graphics card, else WebGL 2; WebGPU errors and lost graphics cards switch to WebGL 2.
- Anyone can check a device at the [device check page](https://sukrudurak.github.io/roar-engine/check.html) and add it to the list.
- Exports: web, one HTML file, games websites, PWA, Android/iPhone (Capacitor, built by a GitHub workflow), Windows/Mac/Linux (built by a GitHub workflow), Moodle (SCORM), Unity 6 (2D tested in real Unity; 3D compiled against Unity's reference libraries).

## Production readiness

- [SUPPORT.md](SUPPORT.md): browsers, semantic versioning, how API changes are made kindly (old names warn for a version first), project files that never break.
- [CHANGELOG.md](../CHANGELOG.md), release notes per version, an [API reference](https://sukrudurak.github.io/roar-engine/api/) built from the code, source maps for Roar.js's own code.
- Scenes that fail to start are cleared away and the game says why on screen; scene changes cannot finish in the wrong order.
- Issue templates, a code of conduct, a contributing guide, private security reports and a [privacy page](PRIVACY.md).

## What is still open

Said honestly, so nobody has to find it:

- The 3D Unity starter has been compiled against Unity's reference libraries but not yet run inside Unity 6 itself.
- Only one real device is in the device list so far; more college computers, Macs, iPads and Android phones are welcome.
- The editor works on phones but is designed for a bigger screen.
- Roar is before 1.0: APIs marked experimental may still change, with a warning first.
