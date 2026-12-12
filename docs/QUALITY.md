# Quality report

Evidence for each part of Roar's quality, with links so anyone can check it. Numbers here are measured, not estimated.
Last updated 12 December 2026, by the stabilisation programme (findings ROAR-001 to ROAR-034).
What is tested is in [TESTING.md](TESTING.md), and how ready each feature is in [FEATURES.md](FEATURES.md).

## Testing

| What | Evidence |
|---|---|
| Unit tests | **137 tests** (`npm test`): expressions (fuzz and property tests), event sheets, project validation (fuzz), model loading (about 2,300 damaged files), input, the 3D camera, the loop guard, physics, joints, animation, compressed models, FBX and more |
| Coverage | `npm run coverage`: **45% of lines, 82% of branches, 78% of functions** overall. The critical files are at 89–100% of lines, and a floor in `coverage-thresholds.json` stops any of it going down (CI). The drawing code runs only in browsers and is covered by the browser suites instead |
| Browser tests | The e2e suite (140 checks in four browser setups); editor and real input; lifecycle stress; renderer pictures; every export; a clean-consumer install. See [TESTING.md](TESTING.md) |
| Other checks | Type checks of engine and editor; no other companies' names in the public types; a **size budget**; `npm audit` of what users install and a full audit of the development tools; a software bill of materials with a licence check; Roar Rig's Python tests (rig, turned models, heights) |
| When they run | **Every push and pull request** (Tests workflow). The website deploys, and npm releases go ahead, only when the full Tests workflow and CodeQL have passed on that exact commit |

## Security

See [SECURITY.md](../SECURITY.md) for the threat model, [SANDBOX.md](SANDBOX.md) for the Play sandbox and [SUPPLY-CHAIN.md](SUPPLY-CHAIN.md) for dependencies.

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

- Tested on every change in **Chromium, Firefox and WebKit**, as built for Linux by Playwright, with software graphics. Phone **screen profiles** are used too, with real touch on the Pixel 7 profile. Touch on the iPhone profile could not be tested. **No real phones, Macs or graphics cards** are tested automatically.
- Real hardware: **Windows laptop with Intel UHD graphics, Chrome 158**: 2D, 3D WebGL 2 and 3D WebGPU all draw correctly ([DEVICES.md](DEVICES.md)).
- Automatic fallbacks: WebGPU only from a real graphics card, else WebGL 2; WebGPU errors and lost graphics cards switch to WebGL 2.
- Anyone can check a device at the [device check page](https://sukrudurak.github.io/roar-engine/check.html) and add it to the list.
- Exports: web, one HTML file, games websites, PWA, Android/iPhone (Capacitor, built by a GitHub workflow), Windows/Mac/Linux (built by a GitHub workflow), Moodle (SCORM), Unity 6. What each export is verified to do (packaged, built, runs) is in [FEATURES.md](FEATURES.md#exports). The Unity claims from before the programme (2D tried in real Unity; 3D compiled against Unity's reference libraries) were not re-checked.

## Production readiness

- [SUPPORT.md](SUPPORT.md): browsers, semantic versioning, how API changes are made kindly (old names warn for a version first), project files that never break.
- [CHANGELOG.md](../CHANGELOG.md), release notes per version, an [API reference](https://sukrudurak.github.io/roar-engine/api/) built from the code, source maps for Roar.js's own code.
- Scenes that fail to start are cleared away and the game says why on screen; scene changes cannot finish in the wrong order.
- Issue templates, a code of conduct, a contributing guide, private security reports and a [privacy page](PRIVACY.md).

## What is still open

Said honestly, so nobody has to find it:

- The Unity starter was not opened in Unity during the stabilisation programme.
- Nothing is tested automatically on real phones, Macs, Safari or graphics cards ([TESTING.md](TESTING.md#needs-physical-hardware-not-tested-here)).
- Only one real device is in the device list so far; more college computers, Macs, iPads and Android phones are welcome.
- The editor works on phones but is designed for a bigger screen.
- Roar is before 1.0: APIs marked experimental may still change, with a warning first.
