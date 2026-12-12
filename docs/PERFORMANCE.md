# Performance

Measured, not guessed. Anyone can measure their own device at **https://sukrudurak.github.io/roar-engine/bench.html**:
each test adds moving objects until frames slow down and reports the most that stayed at 60 frames a second. Press
**Copy results** and add them to an issue to grow this table.

## Results

| Test | Intel UHD laptop (Windows, Chrome 158) |
|---|---|
| 2D: time to first picture | 1,011 ms (WebGPU, includes starting the graphics card) |
| 2D: moving sprites | **25,500** at 60 fps |
| 2D physics: falling boxes | **2,375** at 60 fps |
| 3D WebGL 2: time to first picture | 122 ms |
| 3D WebGL 2: moving, turning boxes (each its own object) | **775** at 60 fps |
| 3D WebGPU: time to first picture | 372 ms |
| 3D WebGPU: moving, turning boxes | **775** at 60 fps (11.1 ms a frame, more room than WebGL 2's 13.4 ms) |
| 3D physics: falling boxes | **630** at 60 fps |

What this means for learners' games: a typical college project has tens to a few hundred objects, so there is plenty
of room on an ordinary college laptop with built-in graphics. For thousands of the same 3D object (grass, crowds,
stars), use `scene.many()`, `scene.flock()` or `scene.particles()`, which draw them all in one go.

## Download size

What a finished game downloads (gzip), from `npm run size`, which also fails the build if these grow past their limits:

| | Size |
|---|---|
| A 2D game (exported player, no physics) | about 200 KB |
| A 3D game (exported player, no physics) | about 240 KB |
| With 2D physics / 3D physics | about 1.45 MB / 1.85 MB (the physics engine is WebAssembly) |
| `import { Game } from 'roar-engine'` first file | about 6 KB; the rest loads only when a feature is used |

## Software graphics

On machines with no graphics card (test servers, some virtual desktops) browsers draw in software: 2D still handles
about 1,500 moving sprites, but 3D runs below 60 fps even when empty. The [device check](https://sukrudurak.github.io/roar-engine/check.html)
says when a device draws in software.
