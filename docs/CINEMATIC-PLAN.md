# Roar Cinematic — film-look 3D (planned, Phase 4b)

**Status (2026-12-12):** part 1 done — the lens and film chain, camera tools, time-of-day skies and frame rendering.
Demo: [cinematic.html](https://sukrudurak.github.io/roar-engine/cinematic.html).

## Done in part 1

| Feature | Roar API |
|---|---|
| A film look in one call | `await this.cinematic({ grade: 'tealOrange', bars: true, focus: hero, anamorphic: true })`, `cinematicOff()` |
| Colour grading | `effect('grade', { preset })` — film, tealOrange, warm, cool, bleach, noir, dream |
| Sun rays | `effect('godRays')` (from the sky around the first sunlight) |
| Motion blur | `effect('motionBlur')` (from depth and last frame's camera) |
| Lens colour fringes | `effect('chromatic')` |
| Cinema bars | `effect('letterbox', { size: 2.39 })` |
| Anamorphic focus | `effect('focus', { anamorphic: true })` (oval blur) |
| Lenses | `camera.lens(24 / 35 / 50 / 85 / 200)` |
| Rack focus | `camera.focusOn(actor or distance, seconds)` |
| Hand-held camera | `camera.handheld(power)` |
| Time of day | `realSky({ time: 'dawn' / 'morning' / 'midday' / 'golden' / 'sunset' / 'blue' / 'night' })` |
| Film rendering | `game.renderFrames({ fps, seconds, type, onFrame })` — exact steps, any computer speed |

## Done in part 2

| Feature | Roar API |
|---|---|
| Shot lists with captions | `await this.shots([{ seconds, lens, from, to, look, lookTo, focus, handheld, caption, start }])` |
| Live drifting clouds (lit from the sun, darker underneath) | every `realSky()`, `wind` = drift speed |
| Storms | `realSky({ storm: true })` — grey sky, dark clouds, lightning (often a double flash), rain, slate mist |
| Fire | `await this.flame(x, y, z, { size, color })` — flame card facing the camera, glows, flickering light |
| Birds | `this.flock({ count, centre, area, speed })` — boids that flap their wings |
| Dust in the light | `this.dust()` |
| Old materials | Look `{ wear: 0–1, rust: 0–1 }` — grime, scuffs, calmer shine; rust patches |
| Snow and rock | `terrain(size, height, { snow: 9, rock: true })` |

Part 3 ✅ (2026-12-12): `realSky({ volumeClouds })` ray-marches 3D clouds 1.5–3.5 km up (28 steps, 3 light steps towards the sun, forward glow, powder edges); `realSky({ cloudShadows })` darkens sunlight under drifting cloud shapes (CLOUD_SHADOW in the standard shader); material `sway` bends plants in the wind in the vertex shader; `grass()`, `leaves()` and `cloth()` live in the lazy `src/world3d/nature.ts`. Still to do: the AI key-frame loop (an agent workflow: compare a reference picture with renders and adjust).

Already there from Phase 4: bloom, smooth edges (FXAA), focus, film grain, vignette, real sky, water, mirrors.

**Source of ideas:** [threejs-cinematic-skill-for-agents](https://github.com/michaelheina/threejs-cinematic-skill-for-agents)
by Michael Heina (MIT licence). It is an agent skill that turns a reference picture into a real-time 3D scene
that looks filmed through a real camera lens.

## How it fits Roar

- That project is written for Three.js. **Roar has its own 3D renderer and no Three.js code**,
  so we do NOT copy its code in. We learn its methods and rebuild them in Roar's renderer.
- If any shader or code is ever adapted from it, keep its MIT copyright notice in `THIRD_PARTY_NOTICES.md`
  and credit it in the README. Its trailer music and sound effects are not ours to use.
- **Light by design:** every cinematic feature lives in its own lazy file and downloads only when a game calls it.
- Many items overlap with the "coming soon" 3D extras (glow, sky, focus blur, film grain), so build them once, well.

## Still to do (Roar names are suggestions)

| Group | Feature | Possible Roar API |
|---|---|---|
| Lens and film | Anti-aliasing, motion blur, anamorphic bokeh / focus, bloom, god rays, chromatic aberration, film grain, colour grading | `this.cinematic({ grain, grade, focus })`, `effect('godRays')` |
| Sky | Volumetric clouds, cirrus, storms with lightning, matching cloud shadows | `realSky({ clouds, storm })` |
| Light | Sun colour from the atmosphere (golden hour) | `sun({ time: 'golden' })` |
| Land | Terrain with baked shadows, snow line, foliage, falling leaves | `terrain(..., { snow, foliage })` |
| Materials | Weathering, rust, calm metal (no harsh glare) | Look `{ wear, rust }` |
| Life | Flocking birds (boids), flames, dust, cloth | `flock()`, `flame()`, `dust()`, `cloth()` |
| Camera | Lens per shot, rack focus, handheld shake | `camera.lens(mm)`, `camera.focusOn(actor)`, `camera.handheld()` |
| Trailer | Shots cut to music, end card | `this.shots([...])` with Roar Motion timelines |
| Testing and export | Headless checks, frame-by-frame 4K render to video | `game.renderFrames({ fps, size })` |
| AI loop | An image model repaints key frames; the agent fixes the differences | Agent workflow (skill), not engine code |

## Order

1. After the coming-soon 3D extras (they share glow, sky, focus and grain).
2. Lens and film chain first, then sky and light, then the rest.
3. A demo page `cinematic.html`, checked in a headless browser with screenshots.
