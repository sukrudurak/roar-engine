# Roar Engine 0.4.0 — Native 3D and Shape Studio

13 December 2026

## What you can try

- Open Shape Studio from the 3D section of the home page. Choose a model, edit its surface and export a GLB. Try tinted glass in the reflection room to see how thickness changes the view through the sphere.
- Build shapes from Bézier, Catmull–Rom and NURBS curves, sweep profiles along paths and load or save VTK meshes.
- Use native WebGL 2 or WebGPU materials with normal maps, clearcoat, iridescence and anisotropy. Combine screen-space reflections and ambient occlusion with cinematic mode. Switching it off restores earlier settings.
- Import stepped and cubic animation tracks and use native live stages. Animation binding now handles long malformed bone selectors without repeated backtracking.
- Explore Featherfall and the updated home page. The editor includes keyboard, accessibility and phone layout improvements.

## Installation and compatibility

After npm approval, install with `npm install roar-engine@0.4.0`. The existing engine entry points remain available. See the [Shape Studio guide](../STUDIO.md) for examples and [changelog](../CHANGELOG.md) for the full list.

The native 3D engine runs without a Three.js installation. Optional compatibility modules and lesson assets require separate preparation from the source repository. They are excluded from the public demo and npm package. Screen-space effects use visible geometry and cannot reconstruct hidden objects or multiple layers of glass.
