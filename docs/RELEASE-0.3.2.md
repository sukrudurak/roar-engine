# Roar Engine 0.3.2 — 12 December 2026 · Safe, tested and measured

All 17 points of an outside code review fixed, and the proof that it works: tests in four browsers on every change,
measured speed on a real laptop and a content security policy on every page. Plus tile maps, 3D lights, text and
particles, a Unity starter for 3D games, an editor welcome card and an API reference. Full list: [CHANGELOG.md](../CHANGELOG.md).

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

- `npm run check`, `npm test` (82 tests), `npm run build`, size budget, `npm audit --omit=dev` (0 vulnerabilities in what users install; the full audit of development tools then reported 6, see [SUPPLY-CHAIN.md](SUPPLY-CHAIN.md))
- End-to-end tests pass in Chromium, Firefox, WebKit and an iPhone 13 profile, on GitHub and locally
- Device check and performance page on a real Windows laptop with Intel UHD graphics: everything draws correctly;
  25,500 2D sprites and 775 3D boxes at 60 fps *(correction: measured with a lenient 18.5 ms rule, about 54 fps; withdrawn until measured again, see [PERFORMANCE.md](PERFORMANCE.md))*
- CodeQL: 20 findings, 16 fixed, 4 dismissed with reasons
