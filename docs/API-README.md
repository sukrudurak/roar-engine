# Roar.js API

Every class, method and option in Roar.js, generated from the engine's own code comments.

| Entry | Import | What it has |
|---|---|---|
| **roar-engine** | `import { Game, Scene } from 'roar-engine'` | 2D: game, scenes, actors, input, tweens, physics, tile maps, sound, project files (`playProject`) |
| **roar-engine/3d** | `import { Game3D, Scene3D } from 'roar-engine/3d'` | 3D: shapes, models, lights, sky, water, effects, physics, cameras, VR, 3D project files (`playProject3D`) |
| **roar-engine/geometry** | `import { extrude, sweep, bounds } from 'roar-engine/geometry'` | Profiles with holes, bevels, curves, weighted surfaces, point clouds and instance transforms |
| **roar-engine/studio** | `import { cameraTrack, shaderSource, computeKernel } from 'roar-engine/studio'` | Lighting, shader graphs, GPU processing and film tools |
| **roar-engine/landscape** | `import { createLandscape } from 'roar-engine/landscape'` | Terrain, vegetation, water height, weather transitions and adaptive rendering detail |
| **roar-engine/motion** | `import { motion } from 'roar-engine/motion'` | Roar Motion: timelines, staggers, keyframes and paths for any web page |

New to Roar? Start with the editor guides: [your first 2D game](https://github.com/sukrudurak/roar-engine/blob/main/docs/guides/FIRST-GAME-2D.md)
and [your first 3D game](https://github.com/sukrudurak/roar-engine/blob/main/docs/guides/FIRST-GAME-3D.md).

**Where to begin in 2D:** `Game` → `Scene` (`create()`, `update(dt)`) → `Actor`.
**Where to begin in 3D:** `Game3D` → `Scene3D` → `Actor3D`.
