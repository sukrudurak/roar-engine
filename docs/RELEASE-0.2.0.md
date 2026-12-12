# Roar Engine 0.2.0 — ready to publish

Everything since 0.1.0 (the only version on npm so far). The package is built and checked; only the owner's approval is
missing, because publishing needs Sukru's security key.

## Checks done (12 December 2026)

- `npm run check`, `npm test` (54 tests), `npm run build`, `npm run demo:build`: all pass
- No other companies' names in the public type files (`dist/index.d.ts`, `dist/3d.d.ts`)
- `npm publish --dry-run`: 140 files, 6.8 MB download (18.4 MB unpacked). Big parts such as physics (2D 1.3 MB, 3D
  1.65 MB compressed) and the model decoders are separate chunks that a game downloads only if it uses them
- GitHub workflows (Pages, Phone app check, Desktop app check) green

## To publish (owner)

```sh
git pull
npm ci && npm run build
npm login --auth-type=web                       # approve with the security key
script -qfc "npx -y npm@11 publish --access public --auth-type=web" publish.log   # open the printed link and approve
# if npm holds it as "staged": npmjs.com → Account settings → Staged Packages → approve
npm view roar-engine dist-tags
npm logout
```

Then make the GitHub release `v0.2.0` with the notes below.

## Release notes

**Roar Engine 0.2.0 — 2D, 3D, an editor and exports, in one package.** `npm install roar-engine`

- **2D:** sprite sheets, tile maps, cameras, sound, behaviours (platformer, 8-direction, bullet, wrap, fade), real
  physics, Roar Motion animations, WebGPU with automatic WebGL 2 fallback
- **3D (`roar-engine/3d`), on Roar's own renderer:** shapes, lights, shadows, terrain, models (.glb/.gltf with skins
  and animations — compressed too — .fbx, .obj, .stl, .ply), every screen effect, real sky with 3D clouds and cloud
  shadows, water, mirrors, 3D text, gizmo, VR, .glb export, real 3D physics with joints and cars; a WebGPU renderer to try
  (`renderer: 'webgpu'`: shapes, models, characters, lights, shadows, sky, particles and glow)
- **Roar Cinematic:** film look in one call, lenses, rack focus, shot lists, storms, fire, birds, grass, falling
  leaves, cloth, worn and rusty materials, frame-by-frame film rendering
- **Roar Engine editor:** scenes, objects, inspector, scripts, event sheets, templates, an AI helper that writes events
  from a sentence (your own key), and exports to web, PWA, itch.io/Poki/CrazyGames, phone and desktop apps, Moodle
  SCORM and a Unity 6 starter
- **Roar Rig (stage 1):** automatic humanoid rigging with Mixamo bone names (Python + Blender)

Full story with pictures: [docs/journey/JOURNEY.md](journey/JOURNEY.md).
