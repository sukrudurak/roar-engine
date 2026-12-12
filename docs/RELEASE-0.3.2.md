# Roar Engine 0.3.2 — 12 December 2026 · Safe, tested and measured

All 17 points of an outside code review fixed, and the proof that it works: tests in four browsers on every change,
measured speed on a real laptop and a content security policy on every page. Plus tile maps, 3D lights, text and
particles, a Unity starter for 3D games, an editor welcome card and an API reference. Full list: [CHANGELOG.md](../CHANGELOG.md).

## Stabilisation and production readiness

Before release, 0.3.2 went through a full stabilisation programme (nine reviewed pull requests, #11–#19).
- Every finding from three outside reviews (ROAR-001 to ROAR-034) and a new independent audit (ROAR-035 to ROAR-043) was investigated against the code, fixed with tests or recorded as a limitation.
- Full detail: [ROAR_STABILISATION_REPORT.md](../ROAR_STABILISATION_REPORT.md), [TESTING_REPORT.md](../TESTING_REPORT.md), [SECURITY_AUDIT_REPORT.md](../SECURITY_AUDIT_REPORT.md), [PERFORMANCE_REPORT.md](../PERFORMANCE_REPORT.md) and [RELEASE_READINESS.md](../RELEASE_READINESS.md).

**Most useful for users:**
- **Play is a safe box:** shared projects cannot reach the editor, saved work, the AI key or the internet.
- **Endless loops stop:** a script loop that never ends is stopped after 1.5 s.
- **Full project checks:** every part of a file is checked, with clear error, warning and note levels.
- **Safe model loading:** damaged or oversized models stop with a clear message (`LoadBudget`).
- **Graphics fallbacks:** 3D tries WebGPU first and falls back to WebGL 2; lost graphics are rebuilt.
- **Leak and save fixes:** a 2D memory leak is fixed; autosave says so when the browser's storage is full; new object ids never repeat.
- **Honest figures:** a true 60 fps rule, and the earlier figures withdrawn.
- **Supply chain:** a software bill of materials (`sbom.cdx.json`) ships in the package. Releases are published only from GitHub with signed provenance, after the full tests and CodeQL pass.

**Checks for this release** (12 December 2026, Linux, software graphics; see TESTING_REPORT.md):
- 147 unit tests;
- 139 end-to-end checks in Chromium, Firefox, WebKit and an iPhone 13 profile;
- 57 editor and input checks;
- 32 export checks, including the desktop app with Electron;
- a clean-consumer install in three browsers;
- coverage floors kept;
- production audit 0.

**Not tested on physical devices:** real phones, Macs, Safari and graphics cards (see [SUPPORT.md](SUPPORT.md) and [FEATURES.md](FEATURES.md)).

## For people who use `roar-engine` from npm

- **2D games now run on websites with a strict security policy** (no `eval`), such as school portals.
- `'auto'` graphics in 2D games choose WebGPU only from a real graphics card (WebGL otherwise), like 3D games.
- If a scene fails to start, it is cleared away and `game.go()` rejects with the reason; two quick `game.go()` calls
  can no longer finish in the wrong order.
- 3D: a WebGPU start-up error keeps WebGL 2, and a lost graphics card switches to WebGL 2.
- `scene.model(url, x, y, z, { maxMB })`: model downloads have a size limit (256 MB by default) and stop when the
  scene ends.
- `checkProject()` checks the whole file; new `projectNotes()` lists missing pictures and similar.
- Event-sheet values are worked out by a safe calculator: sums, comparisons, variables, `self.x` and maths functions
  work as before; anything else stays as text.
- Source maps for Roar.js's own code.
- New project-file fields: 3D `light`, `text3d` and `particles` objects and 2D `tiles` (see the project format).
  Older files open unchanged.

## Checks done

- `npm run check`, `npm test` (82 tests at the time; 147 after the stabilisation programme), `npm run build`, size budget, `npm audit --omit=dev` (0 vulnerabilities in what users install; the full audit of development tools then reported 6, see [SUPPLY-CHAIN.md](SUPPLY-CHAIN.md))
- End-to-end tests pass in Chromium, Firefox, WebKit and an iPhone 13 profile, on GitHub and locally
- Device check and performance page on a real Windows laptop with Intel UHD graphics: everything draws correctly;
  25,500 2D sprites and 775 3D boxes at 60 fps *(correction: measured with a lenient 18.5 ms rule, about 54 fps; withdrawn until measured again, see [PERFORMANCE.md](PERFORMANCE.md))*
- CodeQL: 20 findings, 16 fixed, 4 dismissed with reasons
