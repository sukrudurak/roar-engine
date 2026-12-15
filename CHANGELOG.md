# What's new

Every release of `roar-engine` on npm. Full notes: [docs/RELEASE-*.md](docs/). The story with pictures:
[docs/journey/JOURNEY.md](docs/journey/JOURNEY.md).

## Next

- Water gets fine ripples that bend its reflection, in both renderers. Give water(size, { depth }) a depth function for a shoreline: clear turquoise shallows, a foam line that laps at the edge and a soft fade onto land. Highland Lake uses it, with darker wet ground at the waterline.
- Add roar-engine/geometry and Geometry Lab for polygons with holes, bevelled extrusions, hollow sweeps, weighted surfaces and scene helpers. Fix instance bounds, closed tube frames and duplicate geometry disposal.
- Add roar-engine/landscape with seeded terrain, grass and forests, weather transitions, water sampling and adaptive vegetation detail. Try Highland Lake.
- Reduce redundant character pose calculations and interface updates. Reset touch movement when changing stations.
- Connect a pressure plate to a solid sliding gate with world.pressureGate. Try the crate puzzle in Character course.
- Give the course door a solid moving panel and check the path of the swing before opening or closing.
- Play the Character course with a touch stick, action buttons or a standard gamepad using CharacterControls.
- Add jointed character falls, headroom checks and a smooth return to walking. Try K in the Character course.
- Add dynamic carrying, gravity-driven drops, mass-sensitive movement, dragging and stumble recovery to the Character course.
- Add native character interactions for carrying, pushing, pulling, seating and hinged doors. Try the four new stations in Character course.
- Layer procedural strokes, rung and ledge contacts, rolls, turning lean and landing compression over character clips with TraversalAnimator in roar-engine/animation.
- Enable optional character traversal for vaulting, ledge climbing, ladders, swimming, diving, wall slides, rolls and slope-aware slides. Try the new stations in Character course.
- Add a collision-aware third-person camera with shoulder switching, target locking, zoom, shake and smooth shot transitions using `motor.camera()`. Try it in Character course.
- Use the optional 3D physics world to control a capsule character. Try the Character course for sliding, steps, moving platforms, crouching, sprinting and camera switching.
- Save movement settings in Rig Studio and load them in the terrain demo. The locomotion controller supports foot locking, moving surfaces, turns, jumps and path warping.
- Layer procedural walking, foot placement, breathing, gaze, hand targets, joint limits and damped motion over clips. Try Procedural terrain walk in the Rig demo.
- New editor IDs use 12 unbiased random base36 characters. Deterministic tests cover all 256 byte values, retries and 200,000 distinct inputs. Existing project IDs stay unchanged.
- Pose skinned characters in Rig Studio, record poses as keys, edit a bone mask and transfer clips between compatible animated GLB models.
- Shape animation curves, edit cubic tangents, snap and copy keys, adjust playback duration and preview local animated GLB files in the Rig editor.
- Scrub clip states, edit animation keys and place event markers on the Rig animation timeline. See [STUDIO.md](STUDIO.md).
- Edit animation graphs from the Rig demo. Drag states, set transition priorities and test inputs on a live character before saving JSON.
- Save and validate versioned animation project files with the optional roar-engine/animation entry point.
- Drive animation states and movement blends with parameters, one-shot triggers and completion rules. Try Greet once in the Rig demo.
- Trigger sounds, effects and gameplay callbacks at named animation markers. Try Stride in the Rig demo to see footstep events.
- Blend looping animations by speed and heading while preserving stride timing, root motion and masked layers. Try Speed in the Rig demo.
- Blend independent animation clips on selected bones. Try Walk with Arm wave in the Rig demo.
- Drive character movement from animation translation tracks with optional root motion. Try Stride in the Rig demo.
- Transfer animation clips between compatible skeletons with different proportions. Try Transfer wave in the Rig demo.
- Pose named bones and guide hands or feet towards world targets with native two-bone inverse kinematics. Try Reach in the Rig demo.
- Control imported animation clips with named states, automatic transitions, crossfades, pause, resume and immediate pose selection. See [STUDIO.md](STUDIO.md).

## 0.4.0 — 13 December 2026 · Native 3D and Shape Studio

- Preview screen-space reflections and refraction in two new Shape Studio rooms. Lit glass supports optical thickness in both renderers and GLB transfer. Cinematic mode can combine ambient occlusion and reflections and restore earlier settings on exit.
- Edit physical materials in Shape Studio and use them in native WebGL and WebGPU scenes. GLB files carry supported surface factors and normal maps. Sun shadows have adjustable softness and WebGPU respects the shadow receiver setting.
- Native Bézier, Catmull–Rom and weighted spline tools, polygon fills and profile sweeps. Three new Shape Studio examples support mesh export.
- Extended native solids, mesh instances, light conversion, cubic animation, VTK import and export, posterise and invert effects. Live stages now initialise WebGL post-processing. Ending a scene closes its VR session.
- Native 3D gallery, procedural shapes, live stages, mesh export and a kinetic player. See [STUDIO.md](STUDIO.md) for optional lessons and specialised graphics support.
- **New front page:** a live 3D scene drawn by Roar's own renderer (drag it, click the shapes, change the time of day), feature tabs, clearer words and one main button: Open the editor
- **Editor on phones:** the welcome card and every window now fit the screen and can be closed; the top bar scrolls sideways instead of hiding Export and Help
- **Editor for keyboards and screen readers:** Esc closes New, Export and Help; focus stays inside an open window and returns afterwards; a clear focus ring; named regions, headings and dropdowns
- **Easier to read:** dark text on the orange buttons (6.9:1 instead of 3.4:1), no text under 12 px in the editor, bigger small buttons, lighter secondary text
- **Featherfall**, a new flight game made with Roar.js: glide down Amber Vale, collect 24 feathers and reach the beacon. Mouse, keyboard, touch and controller, with invert settings that are remembered. Inspired by Aerie by gokayfem (a Three.js game); Featherfall's code, world and bird are new, written for Roar's own renderer
- New `npm run ui:audit`: pictures of the main screens on desktop and phone, with accessibility, target-size and focus checks

## 0.3.2 — 12 December 2026 · Safe, tested and measured

### Stabilisation and production readiness (findings ROAR-001 to ROAR-043)

- **Loop guard:** a loop in a script that never ends is stopped after 1.5 seconds with a clear message, instead of
  freezing the page (in the editor and in exported games; games with scripts download 35 KB more)
- The editor saves before Play, and if the page closed while a game was playing it says so and asks before playing again
- Event values: `===` and `!==` are strict, as in JavaScript
- Project files: every object needs `x` and `y`; numbers cannot be `null`
- **Play is a safe box:** strict content rules, no network, a limit on messages and memory, and a game that stops answering or leaves its page is stopped (see docs/SANDBOX.md)
- AI helper: the key is kept only for this visit unless you tick Remember, and is hidden in error messages
- **Project check:** one shared event schema for the engine, the event sheet and the AI helper; every part of a file is checked, with levels error, warning, missing and deprecated, and size limits (docs/PROJECT-FORMAT.md)
- **Event sums:** `explainExpr()` says why a sum cannot be worked out; division by zero and other non-numbers never reach positions, physics or variables (the event logs the reason once and changes nothing)
- **Scenes:** `scene.signal` and `scene.ended`; work that finishes after a scene ended is freed and stopped (pictures, sounds, tile maps, models, physics)
- **Fixed a 2D memory leak:** every shape and tile ever drawn kept its drawing data after its scene ended (about 0.6 MB a scene change in the stress test; now flat)
- Editor Stop asks the game to free its graphics before closing the frame (Firefox frees closed frames late)
- **Graphics:** 3D games try WebGPU first, without making a WebGL 2 context they throw away (a browser with WebGPU but no WebGL 2 can now play 3D); lost WebGL graphics come back with the same scene; one failing frame no longer stops the game (docs/RENDERERS.md)
- New `npm run renderers`: WebGPU failure modes, lost graphics, reference pictures for 17 features, WebGL 2 and WebGPU compared
- **Models:** damaged, cut-short and oversized files stop with a clear message; a load budget limits what a model unpacks into (corners, triangles, animation, picture size read before unpacking); OBJ faces and PLY counts are checked; about 2,300 damaged files are tested on every run (docs/ASSETS.md)
- **Supply chain:** full `npm audit` from 6 findings to 1 documented exception (typedoc's minimatch, docs tool only); a software bill of materials (`sbom.cdx.json`) ships in the package; seven libraries bundled through PixiJS are now credited; GitHub actions pinned to commits, narrower permissions (docs/SUPPLY-CHAIN.md)
- **Performance page:** a true 60 fps rule (average ≥ 59 fps and ≤ 1% of frames over 25 ms; the old page used 18.5 ms, about 54 fps), percentiles, 1% low, dropped frames, CPU time, draw calls, triangles, textures, memory, warm-up, repeats, seeded scenes and the device recorded; new fixed tests (shadows, lights, screen effects, a 4096 picture, animated characters, a large scene) and loading times; `npm run bench`. The 0.3.2 figures are withdrawn until measured again (docs/PERFORMANCE.md)
- **Faster 3D drawing:** camera, lights, fog and shadow settings are sent once per pass instead of once per object (300 boxes with 8 lights: about 2–2.5 times less processor time; 5,000 objects: about 17% less); pictures unchanged
- **Fixed broken published types:** `roar-engine/3d` used types it did not declare (14 errors with full type checking); CommonJS users now get CommonJS types; `roar-engine/package.json` can be read
- Fixed: the 3D camera came back to a different place after `shake()`; the editor now fits the view again when a project of another size is opened
- Roar Rig warns when it cannot tell the legs apart (it used to report success with misplaced joints) and explains missing or damaged files plainly
- **Tests:** coverage floor enforced in CI; real pointer, drag, undo/redo, autosave and reload, import, key and touch tests in the editor; a clean-consumer test (pack, install, import, strict types, Vite build, play); Roar Rig runs in its own CI workflow with new body shapes, weight, saved-file and bad-input checks; guessed waits replaced with page conditions (docs/TESTING.md)
- **Independent audit fixes (ROAR-035 to ROAR-041):**
  - Autosave failure: when storage is full, autosave now reports a failure instead of never finishing, and the editor shows "Not saved in this browser: press Save" instead of an old "Saved".
  - New object, scene and asset ids are random, so a reopened project can no longer get an id it already uses (that made the file impossible to reopen).
  - Roar Create sends a Hugging Face token only to Hugging Face's own addresses.
  - `Game3D.isDestroyed` matches the 2D `Game`.
  - Two runtime import cycles were removed.
- **Releases and the website:** both now go ahead only when the full Tests workflow and CodeQL have passed on that exact commit (`scripts/require-checks.mjs`); a release check covers version, changelog, metadata, licences, notices, document links, repository hygiene and provenance settings (docs/RELEASING.md)
- **Exports verified:** every export is downloaded from the editor and checked (web, PWA offline, one HTML file, game website packs, SCORM with a stand-in platform, phone and desktop projects, Unity starter); the desktop app is run with Electron on Linux
- **Honest documentation:** feature status labels (docs/FEATURES.md); browser support says which devices are really tested; export and security claims match what is verified
- New `npm run stress`: 100 scene changes in 2D and 3D, 100 Play and Stop cycles, counted WebGL objects and memory, in three browsers (docs/LIFECYCLE.md)

### Also in 0.3.2

- **2D games work on websites with a strict security policy** (no `eval` needed), such as school portals
- Every page of the site and editor has a content security policy; CodeQL scanning, Dependabot and a threat model
- Tests on every push: end-to-end in Chromium, Firefox, WebKit and an iPhone profile; coverage; size budget; audit
- [Performance page](https://sukrudurak.github.io/roar-engine/bench.html) and measured results in [PERFORMANCE.md](docs/PERFORMANCE.md)
- **Security review fixes** (all 17 points, see [SECURITY.md](SECURITY.md)): Play runs in a locked box, event values use a
  safe calculator, full project file checks, safe scene changes, WebGPU fallbacks, model size limits, deploy gates,
  source maps and a [device check page](https://sukrudurak.github.io/roar-engine/check.html)
- 2D games skip software-only WebGPU in `'auto'` (like 3D games)
- **API reference** for coders at [/api/](https://sukrudurak.github.io/roar-engine/api/): every class, method and option
- **Tile maps in the 2D editor**: press **Tiles** and paint a level (ground, brick, water, spikes or your own tile picture)
- **Unity starter for 3D games** (Unity 6, Universal 3D): shapes, models, lights, 3D text, particles, physics, sky and camera
- 3D editor: **lights** (bulb and spot), **3D text** and **particles** (snow, rain, sparks, dust, bubbles, fire)
- Editor **welcome card** the first time you open it, and a **Help** button (or press **?**) with the guides and keyboard shortcuts
- The AI helper forgets your key when you close the tab, unless you tick "Remember the key on this computer";
  new **Forget key** button
- [Privacy page](docs/PRIVACY.md), security policy, contributing guide and code of conduct
- **3D games export** as a web game (.zip, installable app), one HTML file, games websites, phone and desktop apps
  and Moodle (SCORM); `game.muted` for 3D games
- **Event sheets for 3D games**, with 3D properties (z, rx, ry, rz) and a new **Show text on the screen** action;
  new template **3D: Ball Catch** made only with events; the AI helper writes 3D events too

## 0.3.1 — 12 December 2026 · 3D games in the editor

- **New → 3D**: a real 3D view with move, turn and size handles; boxes, balls, cylinders, cones, capsules, ground and
  `.glb` models; sky, game camera, 3D physics and scripts; Play and Stop
- `playProject3D` in `roar-engine/3d` plays 3D project files (version 2); 2D files stay version 1
- `actor.body` in 3D, `game.destroy()` for 3D games; `VERSION` agrees in both entries
- First release staged by GitHub (trusted publishing with signed provenance)

## 0.3.0 — 12 December 2026 · WebGPU for 3D, by default

- 3D games draw with **WebGPU** wherever the browser runs it on a real graphics card, and WebGL 2 everywhere else
  (`renderer: 'webgl'` to keep the old way)
- On WebGPU too: water, mirrors, fire, bulb shadows, all 18 screen effects and `cinematic()`, 3D clouds, cloud shadows
- VR switches a WebGPU game to WebGL on headsets
- Cloud shadows now fall in the same places on every graphics card (this moves them on WebGL too)
- **Roar Create** page: a T-pose picture → a 3D character (free TRELLIS) → Roar Rig → Idle, Walk, Wave
- Roar Rig turns characters to face the front and has `--height`

## 0.2.0 — 12 December 2026 · 2D, 3D, an editor and exports

- **2D:** sprite sheets, tile maps, cameras, sound, behaviours, real physics, Roar Motion, WebGPU with WebGL 2 fallback
- **3D** on Roar's own renderer: shapes, lights, shadows, terrain, models (.glb, .gltf, compressed, .fbx, .obj,
  .stl, .ply), screen effects, real sky, water, mirrors, 3D text, gizmo, VR, .glb export, 3D physics with joints and cars
- **Roar Cinematic:** film look, lenses, rack focus, shot lists, storms, fire, birds, grass, leaves, cloth
- **Editor:** scenes, objects, inspector, scripts, event sheets, templates, AI helper and exports (web, PWA, games
  websites, phone and desktop apps, Moodle SCORM, Unity 6 starter)
- **Roar Rig** stage 1: automatic humanoid rigging

## 0.1.0 — 7 December 2026 · First steps

- Game loop, scenes, shapes, text, keys, mouse and touch, tweens, shake, particles and the Coin Catcher demo
