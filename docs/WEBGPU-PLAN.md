# ⚡ WebGPU with automatic WebGL 2 fallback (plan)

**Status:** 2D and 3D done (12 December 2026). WebGPU is the default for both (`'auto'`), with WebGL 2 as the fallback.

Today every Roar game runs on **WebGL 2**: 2D through PixiJS v8 (WebGL mode) and 3D through Roar's own WebGL 2 renderer.

## Goal

Every Roar game, 2D and 3D, uses **WebGPU** when the browser has it, and falls back to **WebGL 2** automatically when it does not.
The same game code works on both. Game makers never need to know which one is running.

```js
new Game({ renderer: 'auto' });    // 'auto' (default) · 'webgpu' · 'webgl'
new Game3D({ renderer: 'auto' });
console.log(game.rendererName);    // 'webgpu' or 'webgl'
```

**Light by design:** `'auto'` checks first. The WebGPU renderer is downloaded **only** if the browser supports WebGPU.

## To do

### 1. 2D (small job — first)
- [x] `renderer` option on `Game`, passed to PixiJS as `preference: 'webgpu' | 'webgl'` (PixiJS falls back by itself)
- [x] `game.rendererName`
- [x] Test the 2D demos on both paths. Headless Chromium with SwiftShader WebGPU cannot show WebGPU pictures in screenshots
      (even a plain red clear stays white), so the check reads the picture back from the GPU with `renderer.extract` and
      compares it with the WebGL picture. The WebGPU drawing code is its own chunk, fetched only when WebGPU is used.

### 2. 3D core
- [x] `renderer` option on `Game3D` (`'auto'` default, `'webgpu'`, `'webgl'`); `game.rendererName`. With no WebGPU the
      same game quietly uses WebGL 2
- [x] `src/engine3d/gpu/` (lazy): WGSL ports of the standard shader (same lighting maths), shadow depth, lines and
      mipmaps; shapes, textures, vertex colours, many copies, skinned characters, sun / bulb / spot / sky / room light,
      sun shadows (3×3 PCF), fog, see-through, wireframe, swaying plants, wear and rust, `renderFrames()` through a
      GPU read-back
- [x] Checked against WebGL on one scene with all of those: average difference 0.5 of 255 per colour
- [x] Stage 2: the painted sky (baked 360° picture, live clouds, storms, lightning, stars), sky photos, sky
      reflections on shiny things, particles and sprites — checked against WebGL (about 2 of 255 apart; particles start
      in random places)
- [x] Stage 3: glow (bloom) — high-dynamic-range picture, bright pass, blur at five sizes, tone-mapped composite;
      matches WebGL within about 3 of 255
- [x] Stage 4: mirrors and water (the world drawn again from a mirrored camera with an oblique near plane, waves,
      fresnel, sun sparkle), fire, and bulb shadows (a six-sided depth picture) — within about 1.6–4.6 of 255 of WebGL
- [x] Stage 5: all 18 screen effects (`effect()` and `cinematic()`): ao, god rays, focus, motion blur, outline, trail,
      smooth, pixel, chromatic, rgbShift, glitch, dots, halftone, grade, sepia, film, vignette, letterbox — the same
      fixed order as WebGL, reading the scene's depth picture; each within 0.2–0.9 of 255 of WebGL (glitch and film
      only differ in their random noise)
- [x] Stage 6: 3D clouds (`volumeClouds`, a ray marched through 3D noise with light towards the sun) and cloud
      shadows (`cloudShadows`) — within 1.6–2.8 of 255 of WebGL. The cloud-shadow noise no longer uses `sin()`, so
      the shadow pattern is the same on every graphics card (before, each driver rounded it differently)
- [x] Stage 7: `'auto'` is the default for 3D. It takes WebGPU only on a real graphics card: a WebGPU drawn by the
      processor alone (a "fallback adapter") is slower than WebGL, so 'auto' uses WebGL there ('webgpu' still forces it)
- [x] VR stays on WebGL 2 (few headsets run WebXR with WebGPU yet): on a VR headset `scene.vr()` switches the game
      back to WebGL first, keeping glow and screen effects (checked: the switched game matches a WebGL game, 2.3 of 255)

### 3. 3D extras (rebuild in the new "node" style, one by one, still lazy)
- [x] Screen effects (`effect()`): bloom, outline, focus, ao, film, glitch, pixel, trail, smooth, halftone, dots, vignette, sepia, rgbShift and the rest
- [x] Real sky, water, mirror
- [ ] Until a feature is rebuilt, games that use it run on WebGL 2 automatically, with a clear console message

### Testing
- [ ] Real browser with WebGPU on, and with WebGPU off (to prove the fallback)
- [ ] Compare screenshots on both paths; zero console errors

## Note

WebGPU is faster mainly for big scenes with many objects. For most small games WebGL 2 is already enough,
so the 3D part is valuable but not urgent.
