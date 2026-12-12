# Roar Engine 0.3.1 — 12 December 2026

The first release through the new GitHub workflow: publishing the GitHub release stages it on npm, and Sukru
approves it on npmjs.com (no npm sign-in).

## Checks done

- `npm run check`, `npm test` (61 tests), `npm run build`, `npm run demo:build`: all pass
- No other companies' names in the public type files; the 3D entry loads 120 KB up front and none of the 2D renderer
- Editor tested end to end in a browser: New → 3D: Coin Run, select by clicking, inspector changes, move and size
  handles, undo, Game camera, Play (walking with the arrow keys), Stop; 2D projects unchanged

## Release notes

**Roar Engine 0.3.1 — 3D games in the editor.** `npm install roar-engine`

### 🧊 Make 3D games in the editor

- **New → 3D: Empty world** or **3D: Coin Run** (walk round and collect six coins)
- A real 3D view: drag to look round, click to select, then **Move (W)**, **Turn (E)** or **Size (R)** with handles
- Add boxes, balls, cylinders, cones, capsules, ground and **.glb models** (for example characters from
  [Roar Create](https://sukrudurak.github.io/roar-engine/create.html)) with their animations
- The inspector shows x, y and z in metres, turning, sizes, colour, metal and rough, real 3D physics and scripts.
  The scene has a real sky (time of day, clouds) and a game camera (stays, follows an object, or the player turns it)
- **Game camera** saves the view you are looking at as where the game starts
- Play runs it with the real engine. 3D event sheets and 3D exports come next

### For coders

- `playProject3D(project, { parent })` from `roar-engine/3d` plays a 3D project file (version 2, `game.mode: '3d'`);
  2D files stay version 1 — see [the project format](PROJECT-FORMAT.md#3d-projects-version-2)
- `actor.body` in 3D: the physics body after `actor.physics()` (`self.body.push(0, 6, 0)` jumps)
- `game.destroy()` for 3D games
- `VERSION` from `roar-engine/3d` now matches the main entry (it said 0.2.0 in 0.3.0)
