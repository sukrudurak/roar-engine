# The Roar Engine journey — evidence for the release clip

This page collects proof of what was built and when, so the release clip can tell the story
from the first coin to the finished engine. **Add a line and a picture after every milestone.**

Pictures live in [`img/`](img/) and are named `date-phase-what.jpg`. Commit IDs link each step to the code.

## Timeline

| Date | Milestone | Commit | Evidence |
|---|---|---|---|
| 2026-12-07 | **Phase 0** — game loop, scenes, input, tweens; first demo *Coin Catcher*; first npm release `roar-engine` 0.1.0 | f479ff5, 2bd3a9e | ![](img/2026-12-07-phase0-coin-catcher.jpg) |
| 2026-12-07 | Home moves to github.com/sukrudurak/roar-engine; one package, nothing else to install | 92dc411, 1f9e3de | — |
| 2026-12-07 | **3D mode** (first version, built on Three.js) — *Gem Garden* | de4888e | ![](img/2026-12-07-phase4-gem-garden-threejs.jpg) |
| 2026-12-07 | 3D Toolbox: 14 effects, controls, models, sky, water — each downloaded only when used ("light by design") | e02064a | ![](img/2026-12-07-phase4-toolbox-effects-threejs.jpg) |
| 2026-12-07 | **Roar Motion** — our own animation system (timelines, stagger, paths) | 6d08880 | ![](img/2026-12-07-motion-stagger-grid.jpg) ![](img/2026-12-07-motion-dance-timeline.jpg) |
| 2026-12-07 | Plans: Roar Rig (Phase 7), WebGPU (Phase 8), Roar Create (Phase 9) | 488346e, aaa3bfa, 3512e6c | docs/ROAR-RIG-PLAN.md, WEBGPU-PLAN.md, ROAR-CREATE-PLAN.md |
| 2026-12-08 | **Roar's own 3D renderer** — zero Three.js code; Gem Garden matched against the old screenshots; 3D core ~60 KB | e633cdb | ![](img/2026-12-08-own-renderer-gem-garden.jpg) ![](img/2026-12-08-own-renderer-vs-threejs.jpg) |
| 2026-12-08 | Own renderer: toolbox, glow, labels, debug grid; skinned animated model test | e633cdb | ![](img/2026-12-08-own-renderer-toolbox.jpg) ![](img/2026-12-08-own-renderer-skinned-model-test.jpg) |
| 2026-12-08 | Roar Engine is for everyone: developers, vibe coders, AI agents, learners | 79ffef7 | — |
| 2026-12-08 | Plan: Roar Cinematic, film-look 3D (Phase 4b) | 940dd17 | docs/CINEMATIC-PLAN.md |
| 2026-12-12 | firstPerson(), fly() and drag() on our own renderer | f3e946f | ![](img/2026-12-12-first-person-controls.jpg) ![](img/2026-12-12-drag-controls.jpg) |
| 2026-12-12 | Brand: Roar.js and Roar Engine logos, lion icon | fff4ee7 | [brand/](../../brand/) |
| 2026-12-12 | **Phase 1** — 2D camera, sprite sheets, tile maps, sound, behaviours; *Lion Leap* platformer with our own pixel art and sounds | 172b043 | ![](img/2026-12-12-platformer-own-pixel-art.jpg) ![](img/2026-12-12-phase1-platformer-jump.jpg) ![](img/2026-12-12-phase1-platformer-win.jpg) |
| 2026-12-12 | **Phase 1 complete** — real 2D physics (Rapier built in, downloaded only when used): falling, bouncing, stacking, see-saw, moving lift, solid tiles become walls; *Physics Playground* demo | 16814cf | ![](img/2026-12-12-phase1-physics-playground.jpg) ![](img/2026-12-12-phase1-physics-outlines.jpg) |
| 2026-12-12 | **Phase 2** — the **Roar Engine editor** in the browser: scene view, objects, inspector, assets, behaviours, physics, Roar.js scripts per object (like C# on Unity), Play/Stop with a script console, undo/redo, autosave, `.roar.json` project format + `playProject()` | 51018e2 | ![](img/2026-12-12-phase2-editor-inspector.jpg) ![](img/2026-12-12-phase2-editor-play.jpg) ![](img/2026-12-12-phase2-editor-script-console.jpg) |
| 2026-12-12 | **Phase 3** — **event sheets** (no code): *When … → Do …* rows with Construct-style picking, game-wide variables, 14 conditions and 16 actions; the starter collects coins with events and pulses them with a Roar.js script; 30 automatic tests | c2d06b5 | ![](img/2026-12-12-phase3-event-sheet.jpg) ![](img/2026-12-12-phase3-events-playing.jpg) |
| 2026-12-12 | **Phase 6 starts** — **Export** from the editor: web game `.zip` (about 500 KB, plays from disk, itch.io ready), installable phone app (PWA, offline), one HTML file, embed code; small player without physics, full player when needed; licences included | 142d876 | ![](img/2026-12-12-phase6-export-dialog.jpg) ![](img/2026-12-12-phase6-exported-game-from-disk.jpg) |
| 2026-12-12 | **Phone apps** — Export → Phone app makes a Capacitor 8 project with a free GitHub cloud build and `codemagic.yaml`; the **Export Guide** shows one path per computer and phone, step by step. Proof: the *Phone app check* workflow built a real 4.7 MB Android `.apk` and an iPhone simulator app from the starter game | ad0c2a1 | ![](img/2026-12-12-phase6-phone-app-guide.jpg) ![](img/2026-12-12-phase6-phone-app-guide-iphone.jpg) |
| 2026-12-12 | **Moodle (SCORM)** export: score from a variable, completion rules, pass mark; tested against pretend SCORM 1.2 and 2004 platforms (5 of 5 coins → 100 %, completed). README gains the Roar family table and messages | 9964303 | ![](img/2026-12-12-phase6-scorm-moodle.jpg) |
| 2026-12-12 | **Desktop apps** — Export → Desktop app (Electron); GitHub builds a Windows .exe, a Mac .dmg and a Linux AppImage. The *Desktop app check* built all three from the starter game and the real Linux app was started and played | 1a7cd6c | ![](img/2026-12-12-phase6-desktop-export.jpg) ![](img/2026-12-12-phase6-desktop-app-running-linux.jpg) |
| 2026-12-12 | **Unity starter** — Export → Unity starter gives a Unity 6 project kit: **Roar → Build scenes** makes the scenes, event sheets become readable C#, Roar.js scripts come as comments to rewrite. Tested in real Unity 6 on a Windows laptop: no compile errors, the player runs and jumps, a coin is collected (*Coins: 1 / 5*) and R restarts. The test found two fixes: one file per component (Unity links scripts by file name) and support for the new Input System | ee15602 | ![](img/2026-12-12-phase6-unity-export-tab.jpg) ![](img/2026-12-12-phase6-unity-built.jpg) ![](img/2026-12-12-phase6-unity-coin-editor.jpg) ![](img/2026-12-12-phase6-unity-coin-game.jpg) |
| 2026-12-12 | **Games websites** — Export → Games websites: ready packs for **itch.io**, **Poki** and **CrazyGames**, checked against each site's limits. Poki and CrazyGames get their SDK and `portal.js`: loading, play start/stop and an advert break whenever the scene changes, with the game paused and muted; scripts get `portal.adBreak()`, `portal.rewarded()`, `portal.happy()`. Tested with pretend SDKs in a real browser and in 4 new tests (34 in total); with the SDK blocked the game still plays. **Phase 6 complete** | a81fdcc | ![](img/2026-12-12-phase6-games-websites.jpg) |
| 2026-12-12 | **3D screen effects** (Phase 4 extras, batch A) — all 13 coming-soon effects now run in Roar's own renderer: `outline`, `focus` (depth of field), `ao`, `film`, `glitch`, `pixel`, `trail`, `smooth` (FXAA), `halftone`, `dots`, `vignette`, `sepia`, `rgbShift`. One chain of small shaders in a fixed order, with a depth texture for focus and ao; downloaded only when first used (9 KB, 3 KB gzip). Also fixed: the sky no longer looks washed out when glow or effects are on | 152e1e1 | ![](img/2026-12-12-phase4-screen-effects.jpg) |
| 2026-12-12 | **Sky, water, mirrors, bulb shadows** (Phase 4 extras, batch B) — `realSky()` paints a 360° sky (sun, haze, clouds, sunset, night with stars) and moves a matching sun; `skybox(url)` uses a 360° photo; shiny things reflect either. `water()` has rolling waves, real reflections, see-through depth and a sun sparkle; `mirror()` is a real mirror (the world drawn again from a mirrored camera with an oblique near plane). `bulb({ shadows: true })` casts shadows in every direction (cube shadow map). New shaders download only when used (8 KB, 3 KB gzip). Also: Android build check now caches Gradle downloads and waits longer between retries after Maven Central's "429 Too Many Requests" | 3027d76 | ![](img/2026-12-12-phase4-sky-water-mirror.jpg) |
| 2026-12-12 | **3D letters, model files, gizmo, VR, .glb export** (Phase 4 extras, batch C) — `text3d()` traces any font into real 3D letters (marching squares, solid parts merged); `model()` now opens `.obj`, `.stl` and `.ply` too; `gizmo()` moves, turns and stretches actors with arrows, rings and cubes; `exportModel()` saves the world as a `.glb` that passes the official Khronos glTF validator with 0 errors and 0 warnings; `vr()` adds an Enter VR button (WebXR) — tested with a pretend headset (two eye views), not yet on a real one. Each part downloads only when used (2–7 KB). 37 tests | 1b1aaeb | ![](img/2026-12-12-phase4-text-models-gizmo-vr.jpg) |
| 2026-12-12 | **Roar Cinematic, part 1** (Phase 4b) — `cinematic()` gives a film look in one call: colour grading (7 looks), sun rays, motion blur, lens fringes, grain, vignette, cinema bars and anamorphic focus. Camera `lens(mm)`, rack focus `focusOn()`, `handheld()`; `realSky({ time: 'golden' })`; `game.renderFrames()` steps the game at an exact rate for films. New demo `cinematic.html` with four shots; the clip below was rendered frame by frame on a computer without a GPU | 6c87e81 | ![](img/2026-12-12-phase4b-cinematic-before-after.jpg) ![](img/2026-12-12-phase4b-cinematic-shots.jpg) [clip](clips/2026-12-12-phase4b-cinematic-shots.mp4) |
| 2026-12-12 | **Roar Cinematic, part 2** — `shots([...])` camera shot lists with captions; live drifting clouds lit by the sun; `realSky({ storm: true })` with grey sky, lightning (double flashes), rain and slate mist; `flame()` fire that glows and lights its surroundings; `flock()` birds (boids) that flap; `dust()`; Look `{ wear, rust }`; `terrain(..., { snow, rock })`. Found and fixed: a bird squashed to zero height broke the lighting maths and the glow spread it into black squares — now the glow ignores broken pixels | 631f68f | ![](img/2026-12-12-phase4b-cinematic-part2.jpg) |

## Numbers worth showing in the clip

- 3D core of Roar's own renderer: about 60 KB (minified) — the first version that used Three.js needed several hundred KB.
- Gem Garden colours match the Three.js version within a few values (checked by script).
- Automatic tests: 18 (Motion) → 26 (2D behaviours, collisions, camera) → 30 (event sheets).
- Every extra downloads only when a game first uses it (checked by watching network requests).
- The starter game became a 4.7 MB Android app, built for free in the cloud.
- An exported game is about 500 KB zipped (no physics) and plays straight from a computer's disk.
- 2D core stays small; physics (about 1.3 MB compressed) downloads only for games that call `physics()`.

## For the clip (to do at release)

- Record each demo on a real computer with a GPU (smooth 60 fps): Coin Catcher, Lion Leap, Gem Garden, 3D Toolbox, Motion.
- Show the Three.js → Roar renderer side-by-side (`img/2026-12-08-own-renderer-vs-threejs.jpg`).
- Use `game.renderFrames()` for smooth trailer footage (exact frame steps), then join the pictures with ffmpeg.
- Show "light by design": the network panel when a feature is first used.
- Show the logos and the slogans: Roar.js *Build lighter. Create smarter. Interact naturally. Small code, big roar.* · Roar Engine *Build once. Roar everywhere.* · family *Four products. Four different purposes. One shared identity.*
- Personal details (account names, file paths, desktop, taskbar) are blurred in every screenshot taken on a real computer.
- Story line: idea → first coin → 3D → own renderer → 2D engine → editor → export → release.
