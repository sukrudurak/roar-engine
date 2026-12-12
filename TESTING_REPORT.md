# Roar Engine — Testing Report

Date: 12 December 2026. Code: branch `stab/pr9-final-integration` (all of PR1–PR8 plus the audit fixes).

## Environment

| | |
|---|---|
| Machine | Cloud Linux container, 2 CPU cores (Intel Xeon @ 2.10 GHz), 8 GB memory, **no graphics card** |
| System | Ubuntu 24.04.5 LTS |
| Node / npm | 22.23.5 / 10.9.9 (CI pins npm 11.21.3 for publishing) |
| Browsers | Playwright 1.66: Chromium 160.0.8195.19, Firefox 162.0, WebKit 27.2 |
| Graphics | **Software only.** Chromium: SwiftShader (WebGL 2 and WebGPU). Firefox and WebKit: Mesa, under a virtual display (`xvfb-run`) |
| Blender | bpy 5.3.0 (for Roar Rig) |
| CI | GitHub Actions, ubuntu-latest (plus windows-latest and macos-latest for app builds on main) |

**Hardware versus emulation:**
- **Nothing in this report was run on physical phones, tablets, Macs, Windows PCs or graphics cards.**
- "iPhone 13" and "Pixel 7" mean Playwright's device profiles: screen size, touch and user agent on desktop browser engines.
- "WebKit" is Playwright's Linux WebKit, not Safari.

## Commands and results

| Suite | Command | Result |
|---|---|---|
| Type checks | `npm run check` | passed (engine and editor) |
| Unit tests | `npm test` | **147 passed, 0 failed, 0 skipped** (24 files) |
| Coverage | `npm run coverage` then `npm run coverage:check` | lines **45.47%**, branches **82.35%**, functions **78.06%**; 22 critical files at or above their floors; no floor lowered |
| Build | `npm run build`; public types checked for third-party names | passed; 0 names in `dist/index.d.ts` and `dist/3d.d.ts` |
| Demo and editor build | `npm run demo:build` | passed |
| End-to-end | `xvfb-run -a npm run e2e` | **139 checks passed, 0 failed** (Chromium, Firefox, WebKit, iPhone 13 profile) |
| Editor and real input | `xvfb-run -a node scripts/e2e-editor.mjs` | **57 passed, 0 failed** |
| Sandbox probes | `node scripts/probes.mjs` (also inside e2e) | 24 break-out attempts blocked in every browser setup |
| Lifecycle stress | `npm run stress` (PR3) | passed in 3 browsers; evidence `docs/evidence/pr3-*` |
| Renderer pictures | `npm run renderers` (PR4) | passed; Chromium references match within 2% |
| Exports | `RUN_DESKTOP=1 xvfb-run -a node scripts/exports.mjs` | **32 passed, 0 failed** |
| Clean consumer | `xvfb-run -a node scripts/consumer.mjs` | **passed**: install from the packed tarball; ESM and CJS; types; source maps; tree shaking; dynamic 3D import; `isDestroyed` on both games; Chromium, Firefox and WebKit |
| Release check | `node scripts/release-check.mjs` | "Ready to release" (independent review still required) |
| Roar Rig | `rig/tests/test_rig.py` (bpy 5.3) | 79 checks passed (PR7; CI "Roar Rig tests" passed) |
| Security audits | `npm audit --omit=dev`; `npm audit` | production **0**; full **2 moderate** (typedoc's minimatch, documented) |
| SBOM and licences | `npm run sbom` | 13 bundled components, all with allowed licences and credited |

### CI results on each PR head

| PR | Head | Tests | CodeQL | Other |
|---|---|---|---|---|
| #11 | fad30c9 | passed | passed | |
| #12 | a608597 | passed | passed | |
| #13 | 945d641 | passed | passed | |
| #14 | 9ff6670 | passed (after the 2D reference fix) | passed | |
| #15 | eb31d00 | passed | passed | |
| #16 | 7b15cb7 | passed | passed | |
| #17 | f919d67 | passed | passed | Roar Rig tests passed |
| #18 | 3fd0c39 | passed | passed | |

The phone app check (Android `.apk` with Gradle, iPhone simulator app with Xcode) and the desktop app check (electron-builder on Windows, macOS and Linux) passed on `main` at f11c7de. They run only on `main`, so they have **not** run on the stabilisation branches yet.

## Final runs on the PR9 code

All of these were run on the final PR9 code on 12 December 2026:

| Suite | Result |
|---|---|
| `xvfb-run -a node scripts/e2e-editor.mjs` (storage full, Chromium, Firefox, WebKit, iPhone 13 profile, Pixel 7 touch) | **57 checks passed, 0 failed**. This includes the new "Storage full" check (ROAR-039) |
| `RUN_DESKTOP=1 xvfb-run -a node scripts/exports.mjs` | **32 checks passed, 0 failed**, including the Electron app run on Linux (`export-results/2026-12-12T23-31-30-410Z/report.json`) |
| `xvfb-run -a npm run e2e` | 139 passed, 0 failed (the 24 sandbox probes run inside it) |
| `xvfb-run -a node scripts/consumer.mjs` | passed in Chromium, Firefox and WebKit |

A first e2e run **without** `xvfb-run` failed 3 Firefox 3D checks ("WebGL 2 is not available"). Firefox has no WebGL without a display. The rerun under `xvfb-run`, which is how CI runs, passed. This is documented in docs/TESTING.md.

## Export verification

| Export | Verified here |
|---|---|
| Web zip, one HTML file, itch.io/Poki/CrazyGames packs | Downloaded from the editor and played in Chromium |
| PWA | Offline worker installs; plays with the network cut (Chromium) |
| SCORM 1.2 | Talks to a stand-in SCORM API (init, get, set, commit); **not tested in a real Moodle** |
| Desktop (Electron) | App runs on Linux with Electron: window, keys, no `require` in the page. Windows and Mac installers are built in CI on `main` but **not installed or run** |
| Phone (Capacitor) | Project files checked and the game inside plays. The `.apk` and iPhone simulator app are built in CI on `main`; **not installed on any phone** |
| Unity starter | Files, C# braces and Build menu checked; **not opened in Unity** |
| Embed code | Format check only (needs the game online) |

## Not verified (stated, not claimed)

- Real phones, tablets, Chromebooks, Macs and Safari; real graphics cards and their drivers.
- Touch on the iPhone profile. Touch did not reach the WebKit canvas in Playwright; this is documented, and touch was tested on the Pixel 7 profile in Chromium.
- The memory watchdog in Firefox and WebKit, which do not report memory. It was verified only in Chromium with precise memory information.
- Roar Create against the live Hugging Face service (outside service; not part of the automated tests).
- Installing a staged npm version and checking its provenance: no release was made, as the programme asked.
- Real Moodle, real Unity, real app stores.

## Problems found by tests in this programme

- **Engine bugs fixed in PR3–PR7:**
  - a 2D memory leak;
  - NaN reaching positions;
  - destroy during a failed boot;
  - late loads after a scene ended;
  - the 3D camera shake drifting;
  - the view not refitting for a new game size;
  - public math types missing from the type files.
- **Editor bugs fixed in PR9:**
  - an autosave that hung when storage was full (ROAR-039);
  - ids that could repeat across sessions (ROAR-040).
- **Test-harness mistakes fixed in PR3–PR7:**
  - a font-dependent picture reference;
  - races in opening files;
  - fixed waits replaced by real conditions.
