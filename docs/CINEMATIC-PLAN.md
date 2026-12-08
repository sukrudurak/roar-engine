# Roar Cinematic — film-look 3D (planned, Phase 4b)

**Status (2026-12-08):** idea and to-do only. Not started.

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

## To do (Roar names are suggestions)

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
