# Roar Engine — Performance Report

Date: 12 December 2026. Measured in PR6 (`stab/pr6-performance`, 7b15cb7). PR7 to PR9 did not change any drawing or update code, so the figures still apply. The full method and figures are in [docs/PERFORMANCE.md](docs/PERFORMANCE.md); raw data is in `docs/evidence/pr6-bench-before-optimisation.json` and `docs/evidence/pr6-bench-final.json`.

## Methodology

- **Harness:** `demo/bench.html` + `demo/bench.ts`, run by `scripts/bench.mjs` (`npm run bench`).
- **Rule for "holds 60 fps":** average ≥ 59 fps **and** at most 1% of frames over 25 ms. The old rule (18.5 ms on average, about 54 fps) let stutter through, so the 0.3.2 figures were withdrawn (ROAR-030).
- **Ramp tests:** the object count is raised until the rule fails, then the gap is halved until it is small.
- **Measured per run:** frame time percentiles (p50, p95, p99), CPU time per frame, draw calls, triangles and textures. The counts come from wrapped WebGL draw functions.
- **Repeats:** each test is seeded and runs **3 times**; the median is reported, with every run listed.
- **Loading tests:** time from `go()` or the first call to the first picture.
- **Integrity:** no frame skipping and no lowered quality. Benchmarks use the same build as users.

## Hardware and settings

| | |
|---|---|
| Machine | Cloud Linux container, 2 CPU cores (Intel Xeon @ 2.10 GHz), no graphics card |
| Browser | Chromium 160 (Playwright 1.66) |
| Graphics | SwiftShader: software WebGL 2 and WebGPU |
| Canvas | 960 × 540, pixel ratio 1 |

**These are software-graphics numbers.** They show relative changes and limits on this machine only. They are not a promise for any real device, and no physical hardware was measured.

## Results (median of 3 runs)

| Test | Result |
|---|---|
| 2D moving sprites | 1,500 held 60 fps (runs: 1,500 / 1,500 / 1,500); 1,700 did not |
| 2D physics, falling boxes | 1,075 held (875 / 1,075 / 1,075): the overlap between runs shows the noise |
| 3D (any renderer) ramp tests | 0: this machine does not reach 60 fps in 3D even when the scene is empty (WebGL 2 about 47 fps, WebGPU about 17 fps) |
| 3D: 300 boxes, shadows off / on | 39.4 / 29.7 fps (301 / 601 draw calls) |
| 3D: 300 boxes and 8 coloured lights | 23.2 fps |
| 3D: 300 boxes with bloom, outline and film | 18.0 fps |
| 3D: 4 boxes with a 4096 × 4096 picture | 36.5 fps |
| 3D: 20 animated characters | 6.2 fps (about 395,000 triangles a frame) |
| 3D: 5,000 still objects | 4.6 fps (10,001 draw calls) |
| 3D WebGPU: 300 boxes, shadows on | 8.7 fps |
| Scene load, 2,000 objects | 87 ms (62 / 87 / 101) |
| Model loading: .glb 31 KB / Draco 9 KB / meshopt 21 KB / rigged 319 KB | 36 / 20 / 13 / 18 ms |
| First picture: 3D WebGL 2 / 3D WebGPU / 2D | 12 ms / 1,359 ms / 95 ms in the first run and about 3.3 s in the next two (2D asks for a WebGPU adapter first; this is slow with software WebGPU) |

## Optimisation in PR6 (CPU time per frame, p50 / p95)

A profile of the drawing code showed most time in uniform uploads:
- `uniformMatrix4fv`: 37%;
- `vertexAttrib4f`: 25%;
- `uniform3fv`: 7%;
- Roar's own scene logic: about 6%.

The changes:
- per-pass uniforms are sent once per program;
- the light arrays are cached;
- a scratch normal matrix is reused;
- default attributes are set once.

| Scene | Before | After |
|---|---|---|
| 300 boxes and 8 lights | 3.7 / 4.7 ms | **1.5 / 2.3 ms** |
| 5,000 still objects | 46.2 / 42.1 ms | **38.3 / 34.9 ms** |
| 1,000 objects | 7.2 / 5.4 ms | 7.4 / 8.3 ms (within noise: **no claimed gain**) |

Every renderer reference picture still matched (0% difference) after the change.

## Memory

- **Firefox, Play/Stop cycles:** memory grew by about 59 MB per cycle before the explicit destroy fix and about 16 MB after it. It returns to the starting level after the cycles end, so this is late garbage collection, not a leak (`docs/evidence/pr3-browser-memory.log`).
- **Chromium:** the stress tests show no growth across cycles (`docs/evidence/pr3-stress-report.json`, `pr4-stress-report.json`).

## Download size

| | Size |
|---|---|
| 2D game player (no physics) | about 200 KB |
| 3D game player (no physics) | about 240 KB |
| With 2D / 3D physics | about 1.45 / 1.85 MB (WebAssembly) |
| First file of `import { Game } from 'roar-engine'` | about 6 KB. Tree shaking is verified: the 3D renderer and the physics engine are not in the first load (`scripts/consumer.mjs`) |

## Regressions

- **None measured** by PR7–PR9. The PR9 changes are in the editor, Roar Create, one getter and module layout, with no change to frame code.
- A re-run of `npm run bench` on the final code was **not** done. Given the machine's noise, it would not separate small changes anyway.

## Limitations

- Software graphics only, on a noisy 2-core machine.
- No comparisons with other engines are made or claimed.
- Results on real devices are unknown. The device check page (`check.html`) lets owners of real devices measure their own.

## Phase 6B glass measurements · 15 December 2026

Run `npm run build` then `node scripts/test-browser.mjs glass` with Chromium installed in Playwright or set CHROME to its executable. This compares constant and textured thickness on a glass sphere in front of a striped wall. Each case warms up for five frames and measures 30 frames at 128 × 128. Timing includes pixel readback. The benchmark also checks the green channel against an equivalent scalar thickness and exports and reimports an embedded map.

| Chromium SwiftShader | Median ms | 95th percentile ms | JS heap before / after (MB) |
|---|---:|---:|---:|
| WebGL constant | 16.1 | 22.6 | 3.70 / 4.85 |
| WebGL mapped | 10.5 | 22.6 | 3.19 / 4.89 |
| WebGPU constant | 32.8 | 42.6 | 4.40 / 5.72 |
| WebGPU mapped | 38.4 | 95.5 | 4.02 / 5.80 |

These are single software-rendered runs in a fixed order. Warm caches and scheduling can affect comparisons. The WebGPU mapped run showed a longer tail. Repeat on physical devices before setting a frame budget. Heap readings include browser allocations and exclude GPU memory. The increases warrant a longer repeated-scene test before drawing conclusions about memory retention.
