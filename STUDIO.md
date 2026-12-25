# Roar Engine • Native 3D and Roar Lab

## Run the examples

From the repository root with Node 22 run `npm ci` then `npm run build`. Serve this folder using `py -m http.server 8080 --bind 127.0.0.1` on Windows or `python3 -m http.server 8080 --bind 127.0.0.1` on Linux or macOS.

- [Shape studio](http://127.0.0.1:8080/studio.html) runs without optional assets. Drag to orbit, pause motion or toggle wireframe. Use Export mesh to save a shape as GLB, OBJ, STL, VTK or PLY. The experiment and live stage are animated displays so their mesh export controls are disabled.
- After preparing the optional lessons, [enable the experiment](http://127.0.0.1:8080/studio.html?lab=1). [Kinetic Atlas](https://sukrudurak.github.io/roar-engine/atlas/) has all 50 studies, their controls, equations, downloads and guide. The lessons run locally. The original film and narration links require internet access.
- Preparing the optional graphics modules generates TOOLS.md with 506 registered modules. The catalogue identifies related Roar operations for 30 modules. These are partial mappings. The other 476 entries still need individual assessment.

Use a current WebGL 2 browser. Opening the HTML directly from a file manager can block module and shader loading. Stop the server with Ctrl+C.

## Edit a material

Open **Materials** in Shape Studio. Choose glazed ceramic, brushed copper, opal film, tinted glass or warm wax. Drag the sphere to inspect the highlights. Change a slider and use **Reset preset** to undo your edits. Choose **GLB** to export the sphere with supported material properties. Select **Materials** again to return to the previous model.

In a scene's async `create()` method you can apply the same settings to any lit standard mesh.

```js
this.sun(4, 6, 3, { softness: 1.5 });
await this.reflections(0.6);
const cup = this.sphere(0, 0, 0, 1, {
  color: '#2468a1', rough: 0.38, clearcoat: 1, coatRoughness: 0.17
});
cup.finish({ iridescence: 0.6, filmThickness: 330 });
```

The initial options also accept a tangent-space normal texture such as `normalMap: './clay.png'`. Roar reads it as linear data. Calling `actor.finish()` with a settings object updates only the supplied properties. Other actors sharing the original material keep their appearance.

| Control | Range and meaning |
| --- | --- |
| `clearcoat`, `coatRoughness` | 0 to 1 for the strength and roughness of the glossy top layer |
| `transmission`, `ior` | 0 to 1 for transparency and 1 to 10 for the refractive index |
| `iridescence`, `filmThickness` | 0 to 1 for the strength of the colour shift and 0 to 10,000 nanometres for thickness |
| `anisotropy`, `anisotropyRotation` | 0 to 1 for stretched highlights and an angle in radians |
| `scatter`, `reflection` | 0 to 1 for soft diffuse light and 0 to 16 for the environment reflection multiplier |
| `thickness` | 0 to 10,000 scene units for the optical path through glass, disabled at 0 |
| `normalScale` | −16 to 16 for normal detail, with 1 as the default |
| Sun `softness` | 0 to 4 for shadow filter spacing, with 1 as the default |

## Preview glass and reflections

Open **Materials** in Shape Studio. Select **Tinted glass** and **Reflection room**. Move **Glass thickness** to zero and then increase it to see the coloured panels bend. Choose **Cinematic room** to preview the same material with ambient occlusion, colour grading and camera effects. GLB export saves the selected sphere without the room or post-processing.

Try this inside an async scene creation method.

```js
this.camera.moveTo(0, 2, 5).lookAt(0, 1, 0);
this.sun(4, 6, 3);
this.ground(20, { color: '#41415a' });
this.box(0, 1, -3, 1.5, { color: '#ff8346' });
const glass = this.sphere(0, 1, 0, 1, {
  color: '#dcfff7', rough: 0.08, transmission: 0.92, ior: 1.52, thickness: 1.3
});
await this.effect('ssr', { strength: 0.4, radius: 10 });
```

- Set `glass.finish({ thickness: 0 })` to return to environment refraction and transparency. A positive thickness with transmission captures the opaque scene once per frame. The shader uses the normal, refractive index and thickness to look up the transmitted colour.
- Screen-space reflections (`ssr`) reconstruct surface directions from depth and trace up to 32 samples per pixel. Strength ranges from 0 to 1 and defaults to 0.35. Radius sets the maximum travel distance in scene units and defaults to 12. Call `this.effectOff('ssr')` to stop the pass entirely.
- Both effects depend on what the camera sees. Reflections fade at screen edges and apply across the depth image without a per-material mask. Hidden surfaces, off-screen geometry and multiple layers of transparent glass cannot be reconstructed. The film, scattering and glass effects are approximations. A headset's direct eye pass skips these screen effects.
- For the combined look use `await this.cinematic({ ssr: 0.4, ao: 0.6, focus: 5, grade: 'tealOrange' })`. The two optional strengths leave the existing cinematic defaults unchanged when omitted. Camera motion blur uses the previous frame. It does not track individual moving objects. Call `this.cinematicOff()` to restore the earlier settings.

The native GLB path reads and writes scalar clearcoat, transmission, refractive index, volume thickness, iridescence and anisotropy factors. It uses a single film thickness (the maximum on import) and supports independent normal coordinates, volume attenuation and green-channel thickness textures. Roar's scatter and reflection controls and preview lighting stay in the scene.

## Write your first scene

Put this in a new HTML file beside studio.html and open it through the same server. In an installed local build you can also import these names from `roar-engine/3d`.

```html
<!doctype html>
<style>body { margin:0 }</style>
<script type="module">
import { Game3D, Scene3D } from './dist/3d.js';

class Lesson extends Scene3D {
  async create() {
    this.sky('#152033');
    this.skyLight('#ffffff', '#98afe0', 1.5);
    this.sun(5, 8, 6, { strength: 2 });
    this.camera.moveTo(0, 1, 9).lookAt(0, 0, 0);
    const knot = this.knot(-2.5, 0, 0, 0.8, 0.2, { color: '#ff8046' });
    knot.spin.y = 35;
    const board = await this.experiment("projectile", 1.75, 0, 0, 4.8, 2.7);
    board.controls.speed = 0.5;
    board.controls.value = board.lesson.initial;
    this.orbit({ x: 0, y: 0, z: 0 });
  }
}
new Game3D().start(Lesson);
</script>
```

## Choose a feature

| Task | Roar.js call | Result |
| --- | --- | --- |
| Copy positions, normals, UVs and colours | `this.mesh(buffer, x, y, z, look)` | Native triangle actor with a single Roar material |
| Read an in-memory model | `await this.fromGLB(bytes)` | Native model and supported clips |
| Display a canvas | `this.screen(canvas, x, y, z, w, h, paint, dispose)` | Native actor with a live texture. Return false from paint(dt) to skip an upload |
| Draw an experiment | `await this.experiment("projectile", x, y, z)` | Native screen actor with controls for time, value, yaw in radians, playing and speed |
| Make geometry | `this.solid('icosahedron', 0, 1, 0, [1], look)` | Native mesh. Arguments in brackets follow the geometry constructor |
| Make a tube | `this.pipe([{x:0,y:0,z:0},{x:1,y:2,z:0}], .1, look)` | Native curved tube |
| Make a vase | `this.vase(0,0,0,[[0,0],[1,.4],[.5,2]],look)` | Revolved radius and height pairs |
| Extrude an outline | `this.extrude(0,0,0,[[0,0],[1,0],[0,1]],.2,look)` | Solid triangle prism |
| Shape helpers | `knot`, `roundedBox`, `hull`, `surface` | See dist/3d.d.ts for arguments |
| Convert an existing compatible object | `await this.adopt(object, clips)` | Native transform tree, vertex attributes, supported bones and animation tracks |
| Load trusted assets | `await this.artwork(url, x, y, z)` | Native model loaders and additional static triangle readers described below |
| Load an advanced module | `await this.tool('controls/OrbitControls')` | Optional original module exports. Use compatible cameras and objects |
| Access graphics namespaces | `await this.tool('graphics')`, `await this.tool('webgpu')`, `await this.tool('tsl')` | Optional low-level graphics, WebGPU and node shading APIs |
| Use an advanced renderer | `await this.stage(0,0,0)` | Native screen with a separate scene, renderer and camera |

## Native and optional features

All new methods are available on the standard Scene3D class. The native package contains no Three.js runtime or adapted graphics source. The main game renderer, geometry, cameras, actor lifecycle, animation, optional physics and all 50 separately prepared Lab experiments work without the graphics folder. Roar still uses its existing non-Three.js libraries including PixiJS and Rapier.

The native solid names are box, sphere, cylinder, cone, capsule, plane, circle, ring, torus, torusKnot, roundedBox, teapot, tetrahedron, octahedron, icosahedron and dodecahedron. These are independent implementations. The teapot has an original profile. Use the dedicated helpers for pipes, revolved profiles, extrusions, hulls and surfaces. These helpers do not implement every optional argument in the upstream geometry constructors. Extrusions accept simple polygons without holes. Hulls require at least four non-coplanar points.

Use a number from 1 to 50 or the shader filename without its numeric prefix or extension for experiment(). Additional names include projectile, gravity, pendulum and blackbody. The gravity shortcut opens free fall.

## Additional native methods

- `this.tube(t => ({x:t, y:t*t, z:0}), .1)` creates a tube around a parametric curve. Use `this.loft(sections)` to connect matching rings of 3D points.
- `await this.exportMesh('obj', actor)` returns a Blob. Leave out the actor to export the world. The static OBJ, PLY, VTK and STL writers include visible triangle positions, transforms and instances. They do not bake skeletal poses or retain materials, UVs or animation. The existing GLB exporter retains supported materials.
- `await this.adopt(tree, clips)` directly converts supported scene trees, interleaved buffers, normalised vertex colours, skin weights, inverse bind matrices and position, quaternion or scale tracks. Roar supports linear, stepped and glTF cubic spline interpolation. Mesh instances retain their transforms and RGB colours. Ambient, hemisphere, directional, spot and point lights are recognised. Light falloff, shadow settings and colours can differ between renderers. More complex inputs such as material arrays, texture maps and morph targets can require the optional exporter. No full material or morph fidelity is guaranteed.
- `await this.tool('roar')` opens Roar's own low-level scene, geometry, math, loader and control classes. The stage API accepts native nodes. Use `view.effects('sepia', {name:'vignette', strength:.3})` to select effects or `view.effects()` to clear them. Each call replaces the previous set. The renderer controls pass order.
- `this.advancedSolid()` uses native geometry for supported numeric arguments and for basic convex, lathe, parametric and tube inputs. Other constructors may require the optional pack.

### Paths, swept shapes and weighted surfaces

Choose **Bézier sweep**, **Spline loop** or **NURBS sail** in Shape Studio. Each example works with the native package alone. Try this inside an async scene to create a curved beam.

```js
const curves = await this.curves();
const rail = curves.bezier([
  { x: -2, y: 0 }, { x: -1, y: 2 },
  { x:  1, y: 2 }, { x:  2, y: 0 }
]);
const section = [[-.15, -.1], [.15, -.1], [.15, .1], [-.15, .1]];
await this.sweep(section, rail, { color: '#ff8046' }, 96);
```

- Use `bezier` with two to four points or `spline(points, true)` for a closed centripetal Catmull–Rom path. Omit the repeated final point on closed splines.
- `rail.getPoint(t)` uses the curve parameter. `rail.getPointAt(t)` follows approximate distance. Both take values from 0 to 1. `getTangentAt(t)` gives the direction of travel. Use `getSpacedPoints(32)` for 33 samples including both ends.
- `await this.polygon(x, y, z, section, look)` fills a simple outline. `await this.sweep(section, rail, look, segments, true)` closes a loop with matching ends. Open sweeps have caps. Avoid holes, reversing paths and sections large enough to intersect at bends.
- A NURBS axis has a degree and a non-decreasing knot list. Each axis needs one control point per knot minus the degree minus one. Weights default to 1 and must be positive. Use degrees 1–16. Native sampling uses the active knot interval. It does not implement all optional utilities, derivatives or trimmed surfaces.

```js
const axis = { degree: 2, knots: [0, 0, 0, 1, 1, 1] };
const arc = curves.nurbsCurve(axis, [
  { x: 1, y: 0 }, { x: 1, y: 1, w: Math.SQRT1_2 }, { x: 0, y: 1 }
]);
this.tube(t => arc.getPointAt(t), .08, { color: '#bfe3cf' });
```

| Optional module | Native operation | What was compared |
|---|---|---|
| curves/NURBSCurve | `curves.nurbsCurve(axis, points)` | Six weighted points including an internal knot |
| curves/NURBSSurface | `curves.nurbsSurface(u, v, grid)` | 24 weighted samples. Pass the returned function to `this.surface` |
| curves/NURBSVolume | `curves.nurbsVolume(u, v, w, grid)` | 72 weighted samples inside a three-dimensional control grid |
| curves/NURBSUtils | Internal basis evaluation | Public utility API remains optional |
| curves/CurveExtras | Custom paths with `new curves.Path3D(fn)` | Named presets remain optional |

### Native geometry, materials and effects

Use these methods in an async scene. Angles are in radians. This example creates a half cylinder with open ends, reduces the colour palette and exports its transformed mesh.

```js
const shell = await this.advancedSolid('cylinder', 0, 1, 0,
  [1, 1, 2, 48, 4, true, 0, Math.PI],
  { color: '#f37b42', doubleSided: true });
await this.effect('posterise', { size: 5 });
const file = await this.exportMesh('vtk', shell);
```

- Extended arguments on `advancedSolid` support segmented boxes, partial spheres, partial tori, partial lathes, segmented capsules and open or partial cylinders and cones. Custom polyhedra take a flat array of coordinates, triangle indices, radius and detail. Tetrahedra, octahedra, icosahedra and dodecahedra take radius and detail. Each triangle produces (detail + 1)² triangles. A single extended mesh is limited to one million vertices.
- The regular solids can differ in orientation, triangle order and UV layout from the optional implementation. Use the `compatibility/` prefix if an existing asset relies on that layout.
- Surface settings include `doubleSided`, `depthTest`, `depthWrite` and `alphaCutoff`. They also work with native live stages.
- `posterise` uses 2 to 256 levels per colour channel. `invert` reverses colours. Both support `strength` from 0 to 1 on WebGL and WebGPU. Call `this.effectOff('posterise')` to clear the effect.
- Use `this.model('mesh.vtk')` or `this.artwork('mesh.vtk')` to read static polygon meshes. VTK export writes ASCII POLYDATA.

### Static mesh import

For full materials and scene hierarchies use GLB when possible. Additional static readers provide a geometry preview in a single Roar material. The extra readers combine mesh sections in source coordinates. Scene transforms, assembly instances, material groups, textures, embedded cameras, animation and original units may be lost. Faces use fan triangulation so concave faces can render incorrectly.

| Input | Native reader scope |
| --- | --- |
| 3DS | Triangle chunks and matching UV lists |
| MD2 | First frame and UV coordinates |
| VTK | Legacy ASCII and big-endian binary POLYDATA with polygons. The binary reader expects float or double points followed by polygon cells |
| VRML or WRL | IndexedFaceSet with inline coordinates |
| 3MF and AMF | Triangle lists in plain or compressed XML |
| COLLADA and KMZ | Position arrays and polygons in DAE or a zipped DAE |
| USD, USDA and USDZ | Text USD mesh arrays, including USDA inside a ZIP. Binary USDC still needs compatibility code |

These readers accept files up to 64 MiB with a maximum of 32 MiB for the selected compressed member. XML readers need a browser DOM. The archive reader supports stored and deflated files through the browser decompression API. Use trusted files.

## Optional compatibility pack

The npm package contains the native engine. For additional features, download the [Roar extras ZIP](https://sukrudurak.github.io/roar-engine/roar-extras.zip) and [SHA-256 checksum](https://sukrudurak.github.io/roar-engine/roar-extras.zip.sha256). Use a pack matching your engine version. For a reproducible build, generate the pack from the same source revision as your engine using the steps below.

Extract the archive into your site's public `roar-extras/` directory. Keep the internal directory structure. In a bundled game, configure the trusted location once before using the optional methods.

```js
import { useRoarExtras } from 'roar-engine/3d';
useRoarExtras(new URL('./roar-extras/', document.baseURI));
```

The location supplies executable modules. Only configure a directory you trust. Calling `useRoarExtras(null)` restores the default sibling folders beside dist. No remote scripts are downloaded automatically.

 The optional pack contains adapted Three.js 0.187.0 source and supporting libraries. It remains necessary for the full original add-on collection, the low-level node shading API and some specialised materials, controls and import options.

To request the original implementation explicitly, use `await this.stage(0,0,0,{backend:'compatibility'})`, `await this.tool('compatibility/postprocessing/FilmPass')`, `await this.advancedSolid('compatibility/teapot',0,0,0,[1])` or `await this.artwork(url,0,0,0,{},'compatibility')`. Preserve both sides of a renderer-specific workflow together. The old Studio3D class in graphics/studio.js retains the compatibility renderer and original geometry constructors. For legacy browser imports, run `node graphics/enable.mjs ./roar-extras/graphics/` and place the printed JSON in an import map before your modules. This leaves the installed npm package untouched. Bundlers can use equivalent aliases.

For a local static site keep dist and atlas together if using lessons. Include graphics only if used. For bundled applications copy these optional assets so ../atlas/player.js and ../graphics/bridge.js resolve relative to the emitted 3D chunk. A simple way to preserve all paths is to serve the supplied folders directly. The editor's standalone exported player does not automatically include these folders.

### Advanced effects in a Roar scene

Use the following inside an async create method with the camera looking at the origin.

```js
const panel = await this.stage(0, 0, 0, { pixels: 640 });
const view = panel.stage;
view.light();
const cube = view.box(0, 0, 0, 2, { color: '#ff8046' });
view.everyFrame(dt => cube.rotation.y += dt);
const { FilmPass } = await this.tool('postprocessing/FilmPass');
await view.effects(new FilmPass(.15));
```

Use view.own(resource) for custom disposable resources. The screen is one Roar actor. Its internal objects use the separate renderer and do not have Roar collisions or picking. Use adopt for a transferable model. Keep screen counts low because each stage or experiment allocates a graphics context. Native GPU stages use Roar effects. Optional GPU stages use the original node pipeline.

### Scope and limits

- The optional pack contains the supplied runtime source and add-ons. Upstream editor, documentation site, example assets and development infrastructure are excluded. The Roar visual editor has no new authoring panels.
- Material groups, custom shaders, advanced material extensions and unsupported animation channels can be lost during conversion. Use a stage to retain specialised rendering. Lines and points need their own renderer or Roar line and point helpers. A mesh snapshot does not track later edits.
- The optional loaders can follow linked resources and do not all apply the native download limits. Only load trusted assets. Some optional decoders require configuration or companion files. Use the supplied directory layout for static hosting. Bundlers must serve the atlas/shaders directory relative to graphics/experiments.js or map its asset URL.
- Keep all original notices. The Atlas archive has third-party notices but no overall course licence. Check permission before distributing course content. The package SBOM excludes optional assets. No public release has been made.

## Optional setup from source

Use a fresh checkout. Run either group independently in the repository root. The first group prepares the lessons. The second prepares the compatibility modules and seven sample files. Both use pinned upstream revisions. The generated files are ignored by Git. Keep them out of published packages.

```sh
git clone https://github.com/gokayfem/kinetic-atlas.git .upstream/atlas
git -C .upstream/atlas checkout 19dc3916e71f0243de419728b0842aaaf1839829
node scripts/prepare-atlas.mjs
```

```sh
git clone --filter=blob:none --no-checkout https://github.com/mrdoob/three.js.git .upstream/graphics
git -C .upstream/graphics sparse-checkout set src examples/jsm examples/models
git -C .upstream/graphics checkout 6574ba78797f754e9527e05b3dbe8e20a6e63edd
npm ci --prefix scripts/optional --ignore-scripts --legacy-peer-deps
node scripts/optional/prepare.mjs
node scripts/optional/pack.mjs
node scripts/optional/verify-pack.mjs
```

## Verification

After building, run `npm run check`, `npm run coverage`, `npm run coverage:check` and `npm run check:native`. The last command inspects the npm payload and runs the engine with only dist available.

Install Chromium with `npx playwright install chromium`. Run `npm run test:native:browser` for the gallery. With both sets of optional files prepared, run `npm run test:studio` and `npm run test:studio:browser`. The browser scripts start and stop their own local server. A successful module import does not establish native feature parity.

## Character animation states

Import `AnimationController` from `roar-engine/3d`. Check `actor.animations` for the exact clip names in your model. This example assumes it has Idle, Run and Jump clips.

```js
const movement = new AnimationController(actor, {
  idle: { clip: 'Idle' },
  run: { clip: 'Run', fade: 0.15, speed: 1.2 },
  jump: { clip: 'Jump', next: 'idle' }
});
movement.play('idle');
```

Call `movement.play('run')` when movement begins. Repeating the same state keeps its current time. Use `movement.play('run', true)` for an explicit restart. A jump with a next state plays once and then returns to idle. Calling another state interrupts the jump. If you check movement on every frame, skip that check during a jump you want to finish.

The actor already advances playback. For a pose preview use `movement.pause().seek(0.4)` to show the pose at 0.4 seconds. Seeking ends any current crossfade and clamps the time to the clip length. Call `movement.resume()` to continue. A state with `loop: false` and no next state holds the final pose. Inspect `state`, `time`, `duration`, `paused` and `finished` to update your interface.

Calling `actor.play()` or `actor.stop()` directly releases the controller. A controller that has lost control cannot pause or stop another controller's playback.

### Bone controls and two-bone inverse kinematics

Open the Rig demo at `rig.html`. Choose **Walk** and **Reach**. Each character follows an orange ball with its left hand. Select **Pause** and drag the slider to inspect the elbow. **Show bones** makes the joint positions visible.

Import `CharacterRig` from `roar-engine/3d` and create it once after loading your model. Check `rig.bones` for unique names. Both demo characters use the following names.

```ts
const rig = new CharacterRig(actor);
actor.play('Walk');
actor.onUpdate = () => {
  const shoulder = rig.position('mixamorig:LeftArm');
  const target = { x: shoulder.x + 0.22, y: shoulder.y + 0.1, z: shoulder.z + 0.27 };
  const pole = { x: shoulder.x + 0.4, y: shoulder.y - 1, z: shoulder.z };
  rig.reach('mixamorig:LeftArm', 'mixamorig:LeftForeArm', 'mixamorig:LeftHand', target, { pole });
};
```

The target and optional pole are world positions. The pole guides the elbow or knee towards one side. The solver rotates the first two joints without stretching the limb. A target beyond either reach limit returns `false` and the limb moves as close as possible. The optional `weight` blends from the current pose at 0 to the full solution at 1. Apply it after the clip updates each frame. Repeated blends on a paused pose can accumulate.

Use a direct parent, child and grandchild chain with non-zero offsets. The two rotating joints need positive uniform scales. Missing or ambiguous names and invalid chains raise a `RangeError`.

For manual posing, `rig.setRotation(name, x, y, z)` sets local XYZ angles in degrees. Use `rig.reset(name)` to restore a single rotation or `rig.reset()` to restore all rotations captured at construction. A playing clip can overwrite those rotations on its next update.

### Transfer an animation between characters

In the Rig demo, select **Wave** to play each character's own clip. Choose **Transfer wave** to play the left character's wave on both models. Pause and drag the slider to compare their poses.

Create a `CharacterRig` for each actor before starting any animations. This captures each skeleton's rest pose. The receiving actor can start with no animations.

```ts
import { CharacterRig } from 'roar-engine/3d';

const source = new CharacterRig(firstActor);
const target = new CharacterRig(secondActor);
const wave = target.retargetFrom(source, 'Wave', { name: 'Transferred Wave' });
secondActor.play(wave);
```

Roar copies the change in each joint's local rotation from its rest pose. The receiving skeleton keeps its own limb lengths and scales. Key times, clip duration and stepped, linear or cubic interpolation carry over. You can use the returned name with `AnimationController` too.

By default, Roar matches unique bone names exactly and skips unmatched bones. For different names, map the source names to the receiving names. Set a mapping to `null` to leave a bone out. To copy hip movement, choose the source hip bone and scale its displacement from rest. For example, if the receiving character's legs are 80% as long in local units, try the following.

```ts
const walk = target.retargetFrom(source, 'Walk', {
  name: 'Shorter walk',
  bones: { 'mixamorig:Hips': 'Pelvis', 'mixamorig:LeftHand': null },
  translation: { bone: 'mixamorig:Hips', scale: 0.8 }
});
secondActor.play(walk);
```

The optional translation needs a matching position track. It moves the specified joint inside the model. It does not move the actor through the scene. Use rigs with compatible local axes and corresponding joint roles. Name mapping alone cannot correct reversed axes or guarantee foot contact. Missing clips, duplicate destination clip names, conflicting mappings and transfers with no usable tracks raise a `RangeError` before changing the receiving actor.

### Move a character with root motion

Select **Stride** in the Rig demo. The original Walk animation cycles in place. Stride is a separate copy with a hip track that travels 1.2 units forwards. Each character moves that distance once. Selecting another clip resets the demo positions.

To use motion already recorded in a model, pass a third argument to `AnimationController`. Create the controller in the rest pose after importing or transferring all clips. Choose a uniquely named descendant of the actor with a translation track.

```ts
import { AnimationController } from 'roar-engine/3d';

const movement = new AnimationController(actor, {
  idle: { clip: 'Idle' },
  run: { clip: 'Run' }
}, { bone: 'mixamorig:Hips', axes: 'xz' });

movement.play('run');
```

Roar measures the change in the selected local channels each frame and returns those channels to their rest values on the bone. The actor moves according to its orientation and scale. The default `xz` keeps vertical bobbing in the skeleton. Select `x`, `y`, `z` or `xyz` to choose other channels. Rotation remains in the pose. An in-place cycle produces no net travel.

Loop boundaries preserve the distance travelled. During crossfades Roar blends each clip's displacement by its current weight. A clip without the selected track contributes zero. Pausing and seeking change no actor coordinates. Direct calls to `actor.play()` or `actor.stop()` release the controller and its root motion.

For a physics-driven actor, supply an `apply(delta)` callback in the same options object. It receives a displacement in the actor parent's coordinates each playback step. Pass that displacement to your movement or collision system. The callback takes responsibility for movement. Avoid applying a second velocity or gravity along a channel already driven by the clip.

### Walk and wave with a bone mask

In the Rig demo, select **Walk** and turn on **Arm wave**. Pause and move **Wave strength** to compare the two poses. The right arm follows the wave while the legs keep walking. Turn on **Reach** to guide the left hand towards its target at the same time.

Start the base state before adding a layer. The layer name is yours to choose. The clip and joint names must match the model. Inspect `actor.animations` and `new CharacterRig(actor).bones` to find them.

```ts
const movement = new AnimationController(actor, { walk: { clip: 'Walk' } });
movement.play('walk');
movement.playLayer('greeting', {
  clip: 'Wave',
  bones: ['mixamorig:RightShoulder'],
  weight: 1,
  speed: 1,
  loop: true
});
```

The mask includes the shoulder and its descendants, so the elbow and hand follow it. Set `descendants: false` to select only the named joints. A mask can include several branches. The layer blends the clip's local rotations, translations and scales with the underlying pose. Root motion keeps control of its designated translation track.

- Call `movement.setLayerWeight('greeting', 0.5)` to blend halfway. A weight of zero reveals the underlying pose while the layer clock continues.
- Read `movement.layerTime('greeting')` for the elapsed seconds within the layer clip. An inactive layer returns `undefined`.
- Use `loop: false` to hold the final pose. Call `movement.stopLayer('greeting')` to remove it immediately.

Layers run in the order you add them. Later layers override earlier ones where their masks overlap. Reusing a layer name restarts that layer in its existing position. Changing the base state keeps the layers running. Pausing freezes all clocks. Seeking sets each layer to the base time multiplied by its own speed, wrapping or clamping to its clip duration. Stopping the controller or playing directly on the actor releases the layers.

### Blend movement by speed and direction

Open the Rig demo and drag **Speed** from 0 to 2. The first half blends Idle into Walk. The second half gradually speeds up Walk to 1.6 times its original rate. The demo models have no separate running clips. Pause and enable **Arm wave** to see how changing the blend preserves the stride and the masked arm pose.

Register each tree once. Use the names in `actor.animations`. This example assumes the model contains four looping clips.

```ts
import { AnimationController } from 'roar-engine/3d';

const movement = new AnimationController(actor, {});
movement.defineBlend('move', [
  { speed: 0, clip: 'Idle' },
  { speed: 1.5, clip: 'Walk' },
  { speed: 3, clip: 'Jog' },
  { speed: 6, clip: 'Run' }
]);
movement.blend('move', 2.25);
```

At 2.25 units per second, Walk and Jog each contribute 50%. Read `movement.blendWeights` to see the contributions by clip. In your update function, call `movement.blend('move', speed)` with the current speed. Values outside the thresholds use the nearest endpoint. Changing speed preserves the fraction of the current cycle. Use clips whose footfalls line up at the same fraction of each stride.

For directional movement, give each heading at the same speed a different angle in degrees. A speed with only one clip uses it for every heading.

```ts
movement.defineBlend('strafe', [
  { speed: 0, clip: 'Idle' },
  { speed: 2, direction: 0, clip: 'Forward' },
  { speed: 2, direction: 90, clip: 'Right' },
  { speed: 2, direction: 180, clip: 'Back' },
  { speed: 2, direction: 270, clip: 'Left' }
]);
movement.blend('strafe', 2, -45);
```

The last call blends Left and Forward equally. Headings wrap around 360 degrees. Roar blends neighbouring directions at each speed before mixing the two nearest speed thresholds. The optional `rate` changes a clip's playback rate. The blended cycle duration is the weighted average of the adjusted clip durations.

A blend tree needs at least two distinct speed and direction pairs. Each clip must have a positive duration. Register transferred clips before defining a tree. The speed and heading inputs choose poses. Move the actor through your game code or use root motion with clips that contain travel. Selecting a new tree starts its cycle at zero. Use `play()` to return to a named animation state.

### Trigger events during playback

In the Rig demo select **Stride**. Each foot produces a green pulse and the counter records two steps per stride for the first character. Pause and drag the timeline. Changing the preview pose leaves the count unchanged.

Register markers against a state name or a blend tree after defining it. The phase is a fraction of one cycle. In this example the left foot lands 10% of the way through Walk and the right foot lands at 60%. Choose phases that match the animation you use.

```ts
import { AnimationController, type AnimationMarker } from 'roar-engine/3d';

const movement = new AnimationController(actor, { walk: { clip: 'Walk' } });
function step(event: AnimationMarker) {
  console.log(event.name, event.state, event.time);
  // Play a sound or emit dust at the foot here.
}
const removeLeft = movement.onMarker('walk', 'left', 0.1, step);
const removeRight = movement.onMarker('walk', 'right', 0.6, step);
movement.play('walk');
```

Call `removeLeft()` and `removeRight()` to unsubscribe. Registrations survive stopping and replaying the controller. Only the active base state or tree generates markers. A tree uses one shared cycle regardless of how many clips contribute. Outgoing clips and masked layers do not add extra steps.

- Phase 0 fires on the first positive playback step and at the start of each loop. Phase 1 fires at the end, before the next phase 0. Register just one of those phases for a single event at each loop boundary.
- Pausing, seeking and adjusting blend weights emit no markers. Playback resumes from the new position.
- Callbacks run after root motion and masked layers update, before automatic state transitions. Starting a new state or seeking in a callback cancels remaining events from the old timeline.
- If a frame crosses several markers, callbacks run in order using the frame's final pose. The event's `time` is the marker position in seconds within the cycle. After an extreme time jump Roar processes at most the last 256 complete cycles and the current partial cycle.

### Choose animations with a state machine

In the Rig demo, select **Greet once**. Move **Speed** to zero during the wave and the characters will return to Idle. Leave Speed above zero and they will resume the movement blend. The active state is shown below the timeline.

Define your clips and blend trees first. In an async scene setup, await `configureMachine()` before starting playback. Roar loads the transition module on demand. This example uses the Idle, Walk and Wave clips from the demo.

```ts
import { AnimationController } from 'roar-engine/3d';

const movement = new AnimationController(actor, {
  idle: { clip: 'Idle' },
  greeting: { clip: 'Wave', loop: false }
});
movement.defineBlend('move', [
  { speed: 0, clip: 'Idle' },
  { speed: 1, clip: 'Walk' }
]);

await movement.configureMachine({
  parameters: { speed: 0, grounded: true },
  blends: { move: { speed: 'speed' } },
  transitions: [
    { from: ['idle', 'move'], to: 'greeting', trigger: 'greet',
      when: [{ parameter: 'grounded', op: '==', value: true }] },
    { from: 'idle', to: 'move', when: [{ parameter: 'speed', op: '>', value: 0.1 }] },
    { from: 'move', to: 'idle', when: [{ parameter: 'speed', op: '<=', value: 0.05 }] },
    { from: 'greeting', to: 'move', finished: true,
      when: [{ parameter: 'speed', op: '>', value: 0.1 }] },
    { from: 'greeting', to: 'idle', finished: true }
  ]
});
movement.play('idle');
```

Update the speed with `movement.setParameter('speed', 0.8)`. The separate start and stop thresholds prevent rapid switching near zero. Bind a second numeric parameter with `direction: 'heading'` for a directional tree. A binding controls the tree's inputs on each playback step.

Call `movement.trigger('greet')` once on a button press. While airborne, set `grounded` to false. The queued greeting waits until the condition passes. Calling `movement.trigger('greet', false)` cancels it. Repeating a pending trigger queues only one request.

- Before each positive playback step, the first eligible rule wins. Every condition in its `when` list must pass. Numbers support `==`, `!=`, `<`, `<=`, `>` and `>=`. Booleans support equality and inequality.
- A non-looping clip also checks its `finished` rules after the final markers. If none matches, its existing `next` setting applies. Without a next state, the clip holds its final pose.
- Pausing and seeking do not evaluate rules. Stopping clears pending triggers. Starting playback directly on the actor releases the controller.
- A successful reconfiguration replaces the previous rules, values and triggers. Invalid configurations reject the promise and leave the current configuration intact.

### Save and load an animation project

Import the optional project functions from `roar-engine/animation`. Keep the configuration as data alongside the model. Version 1 stores an entry clip state, states, blend trees, machine parameters and transitions, initial layers, marker definitions, root motion settings and optional graph positions.

```ts
import { saveAnimationProject, prepareAnimationProject } from 'roar-engine/animation';

const text = saveAnimationProject({
  version: 1,
  entry: 'idle',
  states: { idle: { clip: 'Idle' }, wave: { clip: 'Wave', next: 'idle' } },
  machine: { transitions: [{ from: 'idle', to: 'wave', trigger: 'hello' }] },
  markers: [{ state: 'wave', name: 'greeting', phase: 0.5 }]
});
const ready = await prepareAnimationProject(actor, text, { marker: e => console.log(e.name) });
const movement = ready.start();
movement.trigger('hello');
```

Save the returned text as UTF-8 JSON. Use `readAnimationProject(text)` for basic format checks before editing. Preparation validates against the actor and rejects broken references before switching playback. Load the model and any transferred clips first. Only call `start()` after preparation succeeds. The entry must be a clip state. Supply marker and physics handlers in game code. Files contain no executable callbacks, model bytes, live playback clocks or pending trigger requests. Unknown versions are rejected.

### Edit an animation graph

Run `npm run dev` and open `/animator.html` on the local demo server or choose **Animation graph** from the Rig demo. The WebGL preview starts with the bundled T-pose hero. The green state follows playback. Selecting another state shows its settings without changing playback.

1. Set **speed** to 1 and choose **Fire Greet**. The hero walks, waves once and returns to walking. Set speed to 0 to return to Idle.
2. Choose **+ State** and name it Rest. Choose a clip and rate then press **Apply**. Drag the state to arrange the graph.
3. Add a parameter called resting with a default of false. Add a transition from Idle to Rest with the condition `resting == true`. Add the reverse transition with `resting == false`. Tick and untick resting to test both directions.
4. Use the arrows to prioritise rules. The first matching rule wins. A dashed line shows a clip's fallback. Remove references before deleting a state. Choose a different entry first if needed.
5. Use **Undo** and **Redo** for up to 60 edits. Edits restart the preview with the authored defaults. Test input values do not change those defaults.
6. Choose **Save JSON** to download your work before leaving. **Open JSON** validates a project against the preview character. If the character lacks a referenced clip or bone, the current project stays open.

The editor preserves imported blend trees, masks, layers and root motion settings. Author these through the project API. Use the same JSON in a game with a compatible actor and supply gameplay callbacks separately.

### Edit keys and markers on the timeline

Select a clip state in **Animation graph**. The timeline below the inspector shows the selected state in seconds. Drag the slider to pause on a pose or choose **Jump to key** for an exact time. Scrubbing does not fire markers.

- Choose a node and track. Edit X, Y and Z for translation or scale. Rotation uses a four-component quaternion. Roar normalises rotations and rejects a zero quaternion.
- Choose **Set key** to insert or replace a key at the playhead. **Delete key** removes the selected key while keeping at least one. **Reset track** restores the model's original keys. Editing an existing cubic key preserves its tangents. A new cubic key starts with flat tangents.
- To mark a footstep, scrub to contact, enter a name and choose **Add marker**. Select a saved marker to jump to it. Scrub or rename it then choose **Update marker**. Choose **Resume** to test playback. The latest event appears below the controls.
- **Save JSON** uses version 3 for cubic keys or changes to interpolation. The runtime still reads version 1 projects and version 2 key edits. Use a matching model with the same clip names, track order, node names and paths.

Track edits belong to the selected state. Other states and blends keep their original clips. Change playback duration with **Set duration**. Roar adjusts the state rate and leaves source times unchanged. Reset edited tracks before switching the state's source clip. Remove associated markers and track edits before deleting a state.

### Shape a curve and preview a different model

1. Choose a track and an axis. The chart plots a single component against source seconds. Rotation curves show quaternion components before playback normalisation.
2. Choose **Step**, **Linear** or **Cubic**. Switching away from cubic discards tangent data on that track. Use **Undo** to recover it. Select a point on a cubic curve and drag a purple handle vertically. The handle times stay one third of the way into each segment to match the runtime's cubic Hermite interpolation.
3. **Ease in** starts slowly. **Ease out** finishes slowly. **Ease both** flattens both ends. These controls affect segments touching selected keys or all segments if the selection is empty.
4. Shift-click points to select several. Drag to change their time and current component together. Choose **Snap** to align the leading dragged key to a frame. Zoom up to 8× and scroll horizontally for finer changes.
5. **Copy** stores complete keys including every component. Move the playhead and choose **Paste** on a matching track type. The destination interpolation applies. Overlapping keys and times beyond the clip are rejected.
6. Save the current JSON before choosing **Open GLB**. Confirm to switch to a local animated GLB with unique clip names. A successful switch starts a new graph and clears undo history. Open the matching JSON afterwards to restore earlier edits. Model bytes stay separate from the project.

Version 3 tracks can set `interpolation` to `STEP`, `LINEAR` or `CUBICSPLINE`. Each cubic key stores an incoming tangent, the value and an outgoing tangent in that order. Tangents are rates per source second.

### Pose a character in Rig Studio

Open **Animation graph**, choose a clip state and expand **Rig Studio**. The panel pauses the selected clip and displays the bones of a skinned character. Use **Open GLB** for another animated model. Orbit, distance and height adjust the camera.

1. Select a joint in the tree or click a dot in the preview. Enter local XYZ angles in degrees and a local position then choose **Apply bone**. The symmetric angle limit applies to manual edits on that bone during this session. It does not constrain playback or IK.
2. To guide a hand or foot, select the end joint of a direct three-joint chain. Drag the gold ring in the camera plane or enter world coordinates. Choose **Reach target**. **Target at joint** moves the ring back to the current joint.
3. **Rest pose** restores the initial joint rotations and positions. **Mirror pose** reflects local X and exchanges names containing Left and Right. This assumes compatible local axes on both sides.
4. **Save pose** stores local positions and quaternions separately. **Open pose** requires the same named joints. Save or record before changing frames, resuming playback or editing the graph.
5. **Record pose** writes the current pose to the selected clip state's existing bone rotation and translation tracks at the playhead. It preserves existing cubic tangents and adds flat tangents for new keys. Remove active layers first. Use **Undo** for recorded edits and **Save JSON** for the animation project.
6. Tick bones in the tree, choose a clip and weight then press **Apply mask**. The layer named Studio can include descendants. **Remove mask** removes that layer only. The project saves this layer with the graph.
7. To transfer rotations, use **Source GLB**, choose a clip and enter a unique destination name. **Transfer clip** creates a state using matching bones on rigs with compatible local axes. Unmatched bones are skipped. Recreate the transfer with the same name before reopening the graph on a fresh model. The project references the transferred clip and does not embed either GLB.

### Layer procedural motion over a character

In the Rig demo enable **Procedural terrain walk**. Adjust **Pace** to move from standing to walking and running. Use **Pose blend** to mix the result with Idle. Choose **Reach** to move a hand towards the orange gaze target. The demo loops the characters back to the start of the terrain. Pause stops the clip and procedural clocks together.

For a game, import `ProceduralAnimator` from `roar-engine/animation`. Construct one per actor after loading its skinned model. In this example `hero` is a ground-level character facing positive Z. The actor moves in metres and the scene already has a floor or terrain.

```ts
const motion = new ProceduralAnimator(hero, {
  hips: 'mixamorig:Hips',
  spine: 'mixamorig:Spine',
  head: 'mixamorig:Head',
  ankle: 0.1,
  legs: [
    ['mixamorig:LeftUpLeg', 'mixamorig:LeftLeg', 'mixamorig:LeftFoot'],
    ['mixamorig:RightUpLeg', 'mixamorig:RightLeg', 'mixamorig:RightFoot']
  ],
  arms: [['mixamorig:LeftArm', 'mixamorig:LeftForeArm', 'mixamorig:LeftHand']]
});
const ground = (x: number, z: number) => this.groundAt(x, z);
this.motionPose = motion;
hero.onUpdate = dt => {
  const moved = motion.move(0, dt, ground);
  const target = { x: hero.x + 0.2, y: hero.y + 1.35, z: hero.z + 0.35 };
  motion.update(dt, { ground, speed: moved ? 1 : 0, lookAt: target, hands: [target] });
};
```

Declare `motionPose?: ProceduralAnimator` on the scene. Call `this.motionPose?.restore()` at the start of the scene's `update` before the clip player advances. The actor's `onUpdate` runs after clip playback. Include this work in any existing callback. Restore once when disabling the effect.

- **Ground** returns world height or null for a gap. The mover checks the destination height against the current actor Y and rejects a step over 0.3 units by default. It assumes an upright actor under an identity parent. Use your physics controller for collisions or gravity.
- **Placement** uses direct three-bone chains in order. Adjust ankle height for the model. The returned booleans indicate reachable stance targets before final blending and joint limits. The gait is tuned for human-sized characters. Use CharacterLocomotion below for foot locking and moving surfaces.
- **Tracking** assumes local positive Z faces forwards. Add an array of eye bone names to `eyes` when available. The bundled heroes have no eye joints. Hand targets are world positions in arm order. A null target allows arm swing.
- **Motion** uses a weight from zero to one and a breathing rate in cycles per minute. Add `springs: [{ bone: 'mixamorig:RightHand', frequency: 3, amplitude: 15 }]` for damped local X rotation in degrees. Use `limits` keyed by joint name with local XYZ `min` and `max` angles in degrees. These settings are supplied by game code.

### Control movement and save a preset

In **Animation graph → Rig Studio → Procedural movement**, set acceleration, braking, turn rate, maximum step height, slope limit, jump height, stride scale, foot locking, breathing and pose blend. Choose **Apply movement** then **Save JSON**. Open the Rig demo, enable **Procedural terrain walk** and choose the project under **Movement JSON**. This loads movement settings only. Try changing the direction at zero pace to pivot then increase pace and choose **Jump**.

For games, import `CharacterLocomotion` from `roar-engine/animation`. Use the validated settings from `prepareAnimationProject` or pass an options object. Replace the earlier `motion.move` call with this controller. Keep the same `motion.restore()` call in the scene update.

```ts
const mover = new CharacterLocomotion(hero, ready.locomotion);
hero.onUpdate = dt => {
  const frame = mover.advance(dt, {
    x: 0, z: 1.2, ground,
    jump: this.input.isDown('Space')
  });
  motion.update(dt, frame);
};
```

- X and Z are desired world velocities in metres per second. Optional `facing` sets yaw in degrees independently of travel. Pass elapsed seconds between 0 and 1. The returned state is idle, pivot, walk, run, jump, fall or land. Use it to drive clip transitions in your game.
- For a translating platform supply its world displacement since the previous frame as `platformDelta`. Return the updated surface height from `ground`. Planted feet stay anchored during stance within reach. Call `motion.releaseFeet()` and `mover.reset()` after a teleport. Rotating platforms need additional game logic.
- The controller samples a height field at intervals of up to 5 cm. It distinguishes isolated steps from sustained slopes. A gap or excessive rise blocks grounded travel. Use a physics controller for walls, ceilings or other collision geometry.
- Call `mover.warpTo(x, z, seconds)` for a straight approach. Pass a fourth argument such as `t => ({ x: 0.1 * Math.sin(Math.PI * t), z: t * t })` to rotate and scale a curved root path onto the destination. The callback samples cumulative horizontal displacement at a phase from 0 to 1. The path needs non-zero net travel. An obstruction cancels the warp. Avoid applying the original clip's root movement twice.
- The project stores settings only. Game code supplies the bone mapping, ground sampler, movement input and any warp path. Existing projects without settings use the defaults.

### Drive a character through a physics scene

Run `npm run dev` and open **Character course** from Roar Rig or 3D Physics. Use WASD or the arrow keys to move, Shift to sprint, C to crouch, Space to jump and Q or E to turn the camera. Try the steps, low beam and rotating platform. The view button switches between first and third person.

Use `world.character()` when you want an upright capsule that collides with the physics world. The actor's origin must be at its feet. Set up ground and obstacles first. The controller owns movement and gravity, so use an actor without a separate physics body, built-in gravity or another movement controller.

```ts
import { Scene3D, type PhysicsCharacter } from 'roar-engine/3d';

class WalkScene extends Scene3D {
  player?: PhysicsCharacter;
  async create() {
    this.ground(30);
    const world = await this.physics();
    const hero = await this.model('./models/rig/t-pose-hero-rigged.glb', 0, 0.02, 4);
    this.player = world.character(hero, {
      height: 1.72, radius: 0.3, crouchHeight: 1.17,
      stepHeight: 0.28, snap: 0.16, slope: 48,
      onLand: speed => console.log('Landing speed', speed)
    });
    hero.onUpdate = () => this.player?.view(this.camera, 'third', 180);
  }
  update() {
    this.player?.move({
      x: this.input.axisX(), z: this.input.axisY(),
      sprint: this.input.isDown('ShiftLeft'),
      crouch: this.input.isDown('KeyC'),
      jump: this.input.isDown('Space') || this.input.wasPressed('Space')
    });
  }
}
```

- The fixed physics step consumes the most recent input. Directions are world-space and diagonal travel is normalised. Movement slides along walls and ignores sensors. Crouching changes the collision height and standing waits for headroom. Adjust the visual pose separately as shown in the course.
- Dimensions use metres and the slope limit uses degrees. The default jump buffer remembers an early press for 0.12 seconds. Coyote time permits a jump within 0.1 seconds of leaving a ledge. Holding jump does not repeat it. Sprint stamina defaults to three seconds and recharges at half speed.
- Give lifts and turntables kinematic bodies. The controller tracks the supporting body's local contact position and carries that movement into take-off. The actor stays upright. Platform rotation moves its position without forcing a new facing.
- Read `grounded`, `wall`, `ceiling`, `crouched`, `stamina` and `state`. Use `onLand` to capture downward impact speed even when several physics steps run in one frame. Use `player.animate(controller, { idle: 'Idle', walk: 'Walk', sprint: 'Run' })` to map movement states to existing animation states.
- Call `view(camera, 'first', yaw)` for eye level or `view(camera, 'third', yaw, distance)` for a trailing camera. Hide the model yourself in first person if needed. The camera uses a fixed offset and does not avoid scenery. Call `remove()` to detach the controller.

### Follow a physics character with a camera

In **Character course**, press V to swap shoulders, Z to move closer or X to pull back. Press L to lock onto the blue platform. Sprinting widens the shot and a hard landing adds a short shake. Walk beside a wall and turn with Q or E to see the camera pull in. These controls apply to third person.

Create the camera once after creating the character. Replace the fixed third-person view call in the previous example with the following code. If an actor already has an update handler, add the update call inside it.

```ts
const chase = this.player.camera(this.camera, {
  distance: 4, lift: 1.4, shoulder: 0.48, radius: 0.16, response: 12
});
hero.onUpdate = dt => chase.update(dt, 180);
```

- The second update argument is the desired yaw in degrees. Use `chase.yaw` for camera-relative movement. Higher response values follow more quickly.
- `chase.transition({ shoulder: -0.48, distance: 3 }, 0.4)` blends to a new shot over 0.4 seconds. Positive shoulder offsets move right. Distances are in metres. Call `chase.cut()` after teleporting to clear lag and shake and finish the blend.
- `chase.lock(actor, 1.2)` tracks a point 1.2 metres above the actor. Use `chase.lock()` to release. The camera still retracts towards the player if obstructed. Locking does not guarantee a clear view of a distant target.
- `chase.shake(0.08, 0.22)` applies shake before checking for collisions. Use one camera driver at a time. Separate camera effects or orbit controls can move the camera after this check.
- The camera sweeps a sphere from eye level to the requested position. Only solid physics colliders participate. Add static bodies to scenery that should block the camera. Adjust the radius for wide lenses. Read `chase.blocked` for contact and `chase.distance` for actual eye-to-camera distance. Hide the model when the camera gets too close.
- Stop updating the camera when removing the character. There is no additional camera body to dispose of.

### Add character traversal

In **Character course**, select a station. At **Rail and ledge**, hold W and F to vault the rail and climb onto the ledge. At **Ladder**, approach the rungs and hold F to rise or G to descend. At **Pool**, walk into the water and hold G to dive. Release G to surface. Press B to slide or R to roll while moving on the ground.

Pass `traversal: {}` to enable ground actions and wall slides. Add world-space boxes to define water and ladders. Each box is centred at x and z with absolute bottom and top heights in metres. Draw the pool or ladder separately. The zones do not add solid geometry.

```ts
const motor = world.character(hero, {
  traversal: {
    maxClimb: 1.5,
    water: [{ x: 22, z: 0, width: 5, depth: 6, bottom: 0, top: 2.3 }],
    ladders: [{ x: 16, z: 0.25, width: 1.2, depth: 0.72, bottom: 0, top: 2.55 }]
  }
});
hero.onUpdate = () => motor.move({
  x: this.input.axisX(), z: this.input.axisY(),
  climb: this.input.isDown('KeyF'), descend: this.input.isDown('KeyG'),
  slide: this.input.isDown('KeyB'), roll: this.input.isDown('KeyR')
});
```

- Approach a fixed obstacle while grounded and hold climb. The controller checks height, slope, overhead clearance and landing space. It vaults low narrow obstacles up to 0.95 m high or climbs onto a walkable top. A moving platform cannot be a climb target. Hold climb while pushing into a wall during a fall to slow your descent.
- Ladder input overrides swimming where zones overlap. Release both controls to let go. Water raises the character towards the surface and diving moves towards the bottom. Place solid ground under the water and leave a walkable way out.
- Slides and rolls use the crouched capsule and start once per press. Slides travel further downhill. The controller waits for headroom before standing.
- Map `climb`, `vault`, `ladder`, `swim`, `dive`, `wallSlide`, `slide` and `roll` through `motor.animate()`. Supply in-place clips for your rig. The course layers procedural movement over the sample clips.

### Animate traversal on a humanoid

Open **Character course** and switch between the rail, ladder and pool stations. The controller moves the capsule. `TraversalAnimator` changes the skeleton after the base clip has been sampled. Use the following setup with the sample hero, an upright character facing local positive Z. The actor origin must be at its feet.

```ts
import { TraversalAnimator } from 'roar-engine/animation';

const poses = new TraversalAnimator(hero, {
  hips: 'mixamorig:Hips',
  spine: 'mixamorig:Spine',
  arms: [
    ['mixamorig:LeftArm', 'mixamorig:LeftForeArm', 'mixamorig:LeftHand'],
    ['mixamorig:RightArm', 'mixamorig:RightForeArm', 'mixamorig:RightHand']
  ],
  legs: [
    ['mixamorig:LeftUpLeg', 'mixamorig:LeftLeg', 'mixamorig:LeftFoot'],
    ['mixamorig:RightUpLeg', 'mixamorig:RightLeg', 'mixamorig:RightFoot']
  ],
  height: 1.72, blend: 0.14, strokeRate: 0.95, weight: 1
});
const motor = world.character(hero, {
  height: 1.72, traversal: { water: [pool], ladders: [ladder] },
  onLand: speed => poses.land(speed)
});
const rungs = { first: { x: 16, y: 0.2, z: 0.06 }, spacing: 0.3, count: 8 };
hero.onUpdate = dt => poses.update(dt, motor, rungs);
```

Call `poses.restore()` at the start of each scene update before Roar samples the next clip. Keep the existing movement and camera calls. Call `poses.reset()` on teleport or before detaching the layer.

- Map direct joint chains in left then right order. Match the model's standing height in metres. Set the transition time in seconds, swimming cycles per second and a layer weight between 0 and 1.
- The controller provides the world-space ledge contact through `motor.grip` and roll timing through `motor.rollPhase`. Hand targets beyond the arm's reach are limited by the skeleton.
- For a vertical ladder, face the character towards the rungs and supply the lowest rung centre, spacing in metres and rung count. Pass the current ladder's data when switching ladders. Omit the third argument if there is no ladder.
- The sample assumes Y is up and forward bending uses local X. Different joint axes may need rig adjustments. The layer does not change the collision shape or simulate water forces.

### Phase 3T — character interactions

Open [Character course](https://sukrudurak.github.io/roar-engine/character.html) and select **Carry a parcel**, **Push and pull**, **Sit and stand** or **Hinged door**. Face the prop and press **H** or select the action button. Press H again to put the parcel down, let go, stand up or close the door. Hold W or S to push or pull the crate.

Use the existing hero, traversal layer and physics controller from the previous example. Register each prop once. Use world coordinates in metres and yaw in degrees.

```ts
import { CharacterInteractions } from 'roar-engine/animation';

const actions = new CharacterInteractions(hero, [
  { kind: 'carry', object: parcel, width: 0.42, hands: 'both' },
  { kind: 'push', object: crate, width: 0.96, depth: 0.7 },
  { kind: 'seat', object: bench },
  { kind: 'door', object: panel, width: 1.1, angle: 90, radius: 1.4 },
]);

// In the scene update, before applying movement
poses.restore();
if (this.input.wasPressed('KeyH') && motor.grounded) actions.use();

// After the base clip and movement have been applied
hero.onUpdate = dt => poses.update(dt, motor, rungs, actions.update(dt));
```

- Display `actions.prompt` for the nearest target within a 120° forward cone. The default horizontal radius is 1.25 m. The vertical limit is 1.8 m. Detection does not test walls.
- Call `use()` once per press. While seated or operating a door, stop movement input. When pushing, keep the character facing the crate and limit input to forward and backward. The crate follows the character's actual displacement. See [the course code](demo/character.ts) for input handling.
- Carrying supports `left`, `right` or `both` hands. The hand layer blends over 0.24 seconds by default. Pass a different duration as the third constructor argument. The example uses a level floor and returns the parcel to its original height on release.
- A seat marks the seated character's X, Z and yaw. Standing restores the approach position. A door swings around the negative local X edge of its panel. The panel origin is its centre.
- These are scripted props. Supply top-level actors without dynamic rigid bodies. The host game handles obstacles, terrain height and collision checks. Call `actions.reset()` before teleporting to cancel an unfinished action. Completed door swings keep their state.

### Phase 3U — physical grips and balance

The parcel and crate stations now use dynamic bodies. The scripted behaviour above is still the default when a target has no `attach` callback. Use this setup after creating the physics character and before the first interaction.

```ts
await parcel.physics({ density: 80, fixedRotation: true, bounce: 0 });
await crate.physics({ density: 36, fixedRotation: true, damping: 2 });
const actions = new CharacterInteractions(hero, [
  { kind: 'carry', object: parcel, width: 0.42, attach: () => world.grab(hero, parcel) },
  { kind: 'push', object: crate, width: 0.96, depth: 0.7,
    attach: () => world.grab(hero, crate, { mode: 'drag' }) },
]);
```

A physical grip uses a spring and a force limit at the world's fixed timestep. The body's actual position drives the hands. A release keeps momentum and gravity. A drag applies horizontal force only. The prop can meet walls just like other dynamic objects. Keep a clear path to the prop and use a carrying distance larger than the combined character radius and half-depth of the object.

- `world.grab` returns a handle with `mass`, `speedScale`, `active` and `release()`. It returns undefined when out of range, obstructed, already held or over capacity. Supply a live character and a dynamic solid in the same world.
- Default capacity is 20 kg for carrying and 80 kg for dragging. Default force limits are 450 N and 650 N respectively. Adjust `height`, `distance`, `side` and `reach` in metres. Releasing, removing either actor or exceeding reach ends the hold. Use fixed rotation for parcels that must stay upright.
- Press **J** in the course to stumble. `motor.stagger(x, z)` takes a horizontal change of speed in m/s. The character controller resolves collisions and restores `motor.balance` on the ground. Passing the motor to TraversalAnimator also applies the recovery pose.

### Phase 3V — character falls and recovery

In Character course choose **Fall and recover**. Use K or the Fall button on clear ground.
After the character lands, press K again to stand. Reset returns to the selected station.

With a standing physics character and a TraversalAnimator, sample the visible pose before
restoring the animation for the next frame.

```ts
const fall = world.knockDown(hero, poses.snapshot(), { x: 0, y: 0.45, z: -2.5 });
// Later, when the player requests a return to standing
if (!fall.recover(0.65)) console.log('Wait for clear ground and headroom');
```

Continue calling `poses.update(dt, motor)` after sampling the animation. The motor releases
physical grips and pauses walking while `motor.ragdoll` is active. The physics world uses
a torso with a head collider and eight limb segments joined by ball joints. The joints
have no anatomical limits and ragdolls ignore one another. Recovery checks the surface
below the hips and space for the standing capsule before blending back to animation.
Use `fall.cancel()` before teleporting to a safe spawn point.

### Phase 3W — touch and gamepad controls

On a phone, drag the left stick to walk and hold a button with a second finger.
The action above the course changes when you approach a prop. Use Dive to descend a ladder.

With a standard browser gamepad, move with the left stick or directional pad and turn
with the right stick. The four face buttons use their physical positions.

| Control | Action |
| --- | --- |
| Bottom / right | Jump / roll |
| Left / top | Interact / fall or stand |
| Left / right shoulder | Descend / climb |
| Left / right trigger | Crouch / sprint |
| Left / right stick click | Slide / stumble |
| Back / Start | Switch shoulder / lock camera |

Import `CharacterControls` from `roar-engine/animation`. Create one instance per player.
Call `controls.sample(this.input)` once per frame to read x, y, turn, isDown and wasPressed.
Forward is negative y. Pass a specific gamepad as the second argument or null to disable
gamepad input. The default is the first connected controller with standard mapping.

For touch, call `controls.bind(container, stick)` with a stick element and a container of
buttons such as `<button data-key="Space">Jump</button>`. Set `touch-action: none` on the
stick and buttons. The stick exposes CSS offsets `--stick-x` and `--stick-y` for its thumb.
Call `controls.dispose()` when the scene closes.

### Phase 3X — solid doors

Use a kinematic panel for a door that follows its hinge and blocks the character.
The posts are separate static bodies. The panel origin must be its centre.

```ts
await door.physics({ type: 'kinematic' });
const actions = new CharacterInteractions(hero, [
  { kind: 'door', object: door, width: 1.1, radius: 1.4, clearance: 0.34 },
]);
```

For a 0.3 m character radius and a panel 0.08 m thick, allow 0.34 m of clearance.
The controller checks the entire horizontal swing before moving in either direction.
If the player is in the way, the prompt changes to **Step clear** and `use()` returns
false. Keep the player stationary during the swing. This check covers the interacting
character only. Leave clearance for other actors and surrounding walls when placing a door.
Omitting `clearance` keeps the original scripted behaviour.

### Phase 3Y — pressure plates and sliding gates

Select **Pressure gate** in Character course. Push the crate onto the orange plate.
When the plate turns mint, let go. Walk around the crate to pass through the gate.

```ts
const world = await this.physics();
const panel = this.box(0, 1.1, 0, { x: 3, y: 2.2, z: 0.2 });
await panel.physics({ type: 'kinematic' });
const gate = world.pressureGate(panel, {
  plate: { x: 0, y: 0, z: 3 }, width: 2, depth: 1.4,
  lift: 2.5, speed: 3, delay: 1.5,
});
```

Start with the upright box at its closed position. Leave room above for the full lift.
Draw the plate separately. Its detection area extends 9 cm above the supplied floor
position along the world X and Z axes. Moving solid bodies including characters and
crates activate it. Fixed scenery and sensors are ignored. This is an occupancy
switch with no minimum weight.

Read `gate.pressed`, `gate.progress` and `gate.blocked` for visual feedback. After
the delay in seconds, an occupied opening holds the gate up or reverses its descent.
Walking up to a closed panel alone cannot open it. The physics world updates the panel
at its fixed timestep. Call `gate.remove()` to stop movement at the current height.

### Phase 3Z — character integration

Call `controls.resetTouch()` when respawning a player or changing stations. This
releases the on-screen stick and buttons without disconnecting a gamepad. Cancel
an active ragdoll, clear movement with `motor.move({})` and reset interactions
and the pose layer before moving the character to its new spawn point.

The course updates its status text and meter only when the displayed values change.
The traversal layer skips foot position queries during ordinary standing, walking
and sprinting. Crouching and landing still sample the feet before lowering the hips.

### Phase 4 — Highland Lake

Open [Highland Lake](demo/landscape.html) in the demo build. Select Lake, Shore or
Above to change the view. Change the weather while watching the buoys. The depth
reading is taken at the closest buoy in Lake view. Use the detail menu to compare
the number of trees and grass blades submitted for drawing.

```ts
import { Game3D, Scene3D } from 'roar-engine/3d';
import { createLandscape, type Landscape } from 'roar-engine/landscape';

class Valley extends Scene3D {
  land?: Landscape;
  async create() {
    this.camera.moveTo(5, 5, 24).lookAt(0, 2, -10);
    this.land = await createLandscape(this, {
      seed: 41, size: 96, detail: 144, relief: 18,
      trees: 740, grass: 48000, quality: 'auto',
      where: (x, z) => Math.abs(x - 12) > 1,
    });
    this.land.climate.set('rain', 4);
  }
  update(dt: number) { this.land?.update(dt); }
}
new Game3D({ renderer: 'webgl' }).start(Valley);
```

- **4A · Terrain.** Install once in a fresh scene. The field provides the ground height for actors and physics. Use `field.heightAt(x, z)` in metres and `field.slopeAt(x, z)` in degrees. Supply a custom height function to replace the valley generator. Queries clamp at the edges of the square. The maximum grid resolution is 256 cells per side.
- **4B · Vegetation.** The seed controls tree positions, grass, scale and colour. The optional `where` filter reserves space for paths. Counts are upper limits. Placement skips unsuitable elevations and slopes. Vegetation is decorative and has no individual collision bodies.
- **4C · Water and weather.** Transition to clear, mist, rain or storm over a duration in seconds. Changing the target mid-transition starts from the current conditions. Sample `waterAt(x, z)` for surface height and `depthAt(x, z)` for non-negative water depth inside the field. The wave formula follows the WebGL shader before mesh interpolation. This is a visual surface model with no fluid forces.
- **4D · Rendering.** Call `quality.set('low')`, `'medium'`, `'high'` or `'auto'`. Automatic mode steps down after two consecutive slow windows below 38 frames per second and steps up after four above 54. It samples the supplied update interval. Distance reduces grass counts in 16 patches. Tree instances share three batches. No terrain or collision data changes when adjusting detail. Lower detail reduces drawing work while keeping the original buffers allocated.

### Phase 5 — geometry and scene objects

Open [Geometry Lab](demo/geometry.html) from the demo menu. Drag to orbit the camera. Switch on **Wireframe** to inspect triangles or **Bounds** to see the world box of the main mesh.

Import modelling tools when needed. This example builds a plate with a square opening and a small bevel around both edges.

```ts
import { Scene3D } from 'roar-engine/3d';
import { extrude, boundsHelper, type Profile } from 'roar-engine/geometry';

class Workshop extends Scene3D {
  create() {
    const profile: Profile = {
      outer: [[-2, -2], [2, -2], [2, 2], [-2, 2]],
      holes: [[[-1, -1], [1, -1], [1, 1], [-1, 1]]],
    };
    const plate = this.shape(extrude(profile, 0.4, 0.08), 0, 0, 0, { color: '#53d7ba' });
    boundsHelper(this, plate);
    this.sun(5, 6, 7);
    this.camera.moveTo(3, 2, 7).lookAt(0, 0, 0);
  }
}
```

- Use `polygon(profile)` for a flat face. Give each ring at least three distinct corners in either winding order. Holes must be inside the outer ring. Rings cannot touch, cross or nest inside other holes. The limits are 2,048 total points and 256 holes.
- Extrusion runs along positive Z. A straight bevel must be smaller than half the depth. Reduce its width if a corner collapses or two edges meet.
- Use `sweep(profile, path, segments, closed)` for a solid or hollow section along a curve. Keep bends wide enough to avoid overlapping the mesh. Roar does not resolve self-intersections along the path.
- Use `bezier`, `spline` or `nurbsCurve` for paths. Sample a weighted patch with `nurbsSurface` and pass the sampler to `this.surface`. Use `deform` to make a modified copy of a static triangle mesh.
- Give `this.shape` a fresh geometry. Destroying the actor releases its geometry. Use `pointCloud` for markers and `thickLine` for a round line with a width in world units.
- Use `setInstance` to replace a local transform in a batch made with `this.many`. Rotations use degrees. Call `bounds(actor)` for current world bounds. The helper draws a snapshot so destroy and recreate it after moving the actor.

### Geometry and maths verification

The optional `roar-engine/geometry` entry point works without a reference checkout. For example, build a closed part and query it in local coordinates.

```ts
import { loft, triangleOctree } from 'roar-engine/geometry';

const sections = [0, 1, 3].map(z =>
  [[0, 0], [2, 0], [2, 1], [0, 1]].map(([x, y]) => ({x, y, z}))
);
const part = loft(sections, {capStart: true, capEnd: true, distanceUV: true});
const tree = triangleOctree(part);
const hit = tree.ray({x: 1, y: 0.5, z: 5}, {x: 0, y: 0, z: -1});
// hit.distance is 2 when the front cap is hit.
```

- The scene method accepts the same options after the material settings. Existing boolean calls retain the original UV layout. Caps require closed planar sections with at most 1,024 points. Distance UVs follow the average distance between sections and the perimeter of each ring.
- Rebuild the triangle tree when vertices move. The default query ignores back faces. Pass true as the third argument to query both sides. The tree stores a snapshot and reports the original triangle number.
- Use `capsuleRegion(a, b, radius).intersects(min, max)` for exact box contact including tangency. The faster `mayOverlap` matches strict bounds overlap. It can miss tangency and report false positives near corners.
- Use `outlineText` with glyphs containing an advance and an array of profiles in em units. It accepts holes and optional bevels. This is a vector outline API. It does not parse fonts or perform script shaping. The browser font path remains available.
- Use `surface(patches.mobius, 24, 96)` for a strip. Other patches include plane, klein and mobiusTube. `boxGrid` returns pairs of line endpoints. `heartPath` and `helix` produce paths for sampling and sweeping.
- `gradientNoise(seed)` builds a deterministic lattice. For matching external data pass a 256-byte permutation instead. `simplexField(random)` takes a random function returning values in [0, 1) and supports two to four coordinates. `jitter(count)` returns Halton pairs starting at index one.
- `convertGamut` operates on linear RGB for sRGB, Display P3 and Rec. 2020 using D65. It preserves negative and above-white channels. Transfer functions are separate. `colourRamp` accepts ordered stops from zero to one with packed linear RGB bytes. HSV helpers use turns and normalised channels.

Run the external comparison described under Extended verification. The first three groups must retain a behaviour check for every listed module. These checks cover selected operations only. For example, CurveExtras currently samples two paths. The teapot comparison tests relative scaling and prints both envelopes. Roar's own pot has different proportions. Rounded box checks cover the envelope, triangle count and surface radius. Texture seams and rendered appearance still need visual checks.

| Phase 5 order | Modules | Next verification |
| --- | ---: | --- |
| Curves, geometries and mathematics | 25 | Expand curve families, glyphs, material seams and visual comparisons |
| Modifiers | 5 | Compare CPU curve deformation followed by GPU deformation and simplification. Extend existing edge and tessellation tests |
| Generators | 16 | Compare seeded outputs and instance transforms |
| Lines | 10 | Compare widths, joins and clipping on both backends |
| Scene objects | 16 | Compare geometry, reflections, sky and water across frames |

## Materials and lighting

Use `scene.sun(1, 2, 3, { shadowStrength: 0.45 })` to soften the darkness of a directional shadow. Zero removes the darkening and one keeps full contrast. The existing `softness` option controls the edge.

Use `await scene.reflections(0.6, Math.PI)` to rotate the environment lighting by half a turn. The second argument is in radians. The visible sky stays in place.

Imported glTF normal maps can use a separate texture coordinate set. GLB export writes this set as TEXCOORD_1. Glass uses the volume attenuation colour and distance. A linear thickness map multiplies thickness by the green channel, from zero to full thickness. This approximates the light path without tracing the back surface.

For a custom material, set `texture.srgb = false` before uploading and assign `material.thicknessMap = texture`. Enable transmission and positive thickness. The map shares the base colour UVs and repeat settings. When a required volume needs a separate UV layout or a texture transform, import reports the limitation. Optional volumes fall back to constant thickness.

The WebGPU renderer loads the screen effects module on the first effect request. Await `scene.effect(...)` or the stage effects call before capturing a frame. Standalone exported games keep these effects bundled for offline use.

The glTF loader accepts required scalar settings for volume, transmission, index of refraction, clearcoat and anisotropy within the renderer's limits. It reports unsupported required texture slots before loading buffers. Optional extensions still use their scalar fallback. Colour and normal maps can select independent UV sets in either order.

## Phase 8 physics in 3D scenes

These controls are available from code. Register the actors with the physics world before linking them.

| Step | How to use it |
| --- | --- |
| 8A | Use `world.sweep(from, to, radius, ignore)` to move a test sphere along a segment. It ignores sensors and returns the centre and distance at first contact or null. |
| 8B | Set character options `jumpRelease: 0.4` to keep 40% of upward speed on release and `maxFallSpeed: 25` to limit descent to 25 m/s. |
| 8C | Call `ragdoll.nudge(delta, limb)` while fallen. Omit the limb index for the torso. Use `ragdoll.autoRecover(1, 0.65)` to start standing after a quiet second when there is room. |
| 8D | Use `world.breakable(pieces, 500)` to release prepared pieces at 500 N of external contact force. This requires separate bodies for the fragments. |
| 8E | On a cloth actor use `flag.cloth.pin(0, 1, false)` to free a point and `flag.cloth.configure(6, 0.02)` to set solver passes and damping. |
| 8F | Use `const rope = world.chain(parts, 0.5)` for a half-metre limit per link. Call `rope.cut(0)` to release the first link. Only the first body may be fixed. Removing a member releases the group. |
| 8G | Set car options `maxSpeed: 90` and `steeringAtHalfLock: 60` to stop applying drive at 90 km/h and halve steering at 60 km/h. The car can still accelerate downhill. |
| 8H | Share a water zone between swimmers and floating bodies. Buoyancy uses the submerged fraction of a vertical span centred on the body. |
| 8I | Call `grip.toss({ x: 0, y: 2, z: 3 })` to release a held object with a world velocity in m/s. |
| 8J | Read `world.stats` for registered bodies, sleeping bodies, fixed steps and time discarded by the five-step cap. Run `node scripts/bench-physics.mjs` to measure resting bodies. |

```js
const pool = { x: 0, z: 0, width: 12, depth: 8, bottom: -3, top: 0,
  current: { x: 0.5, z: 0 } };
const stopFloating = world.float(crate, pool, { height: 1, draft: 0.5, drag: 4 });
// Call stopFloating() when the crate should no longer float.
```

## Native modelling, shaders and film tools

The two additional demo pages are **Shader Studio** at `shader.html` and **Shot editor** at `shots.html`. Run `npm run dev` from the project root. Both pages use Roar code. Their controls are separate from the main project editor.

### 5D–5F · Static mesh editing and maths

```ts
import { heightMesh, noise3, splitEdges, simplify, surfaceSampler } from 'roar-engine/geometry';

const ground = heightMesh(30, 96, (x,z) => 2 * noise3(x*.25, 0, z*.25, 42));
const coarse = simplify(ground, .8);
const mesh = splitEdges(coarse, 50);
const place = surfaceSampler(mesh);
const [x, y, z] = place();
```

- `mergeMeshes` requires equal attribute layouts. `splitMesh` groups triangles by the number returned from a callback. Both create independent data. Apply transforms before combining meshes from different local coordinate systems.
- `weld` uses spatial cells and matching attributes. `simplify` clusters vertices in cells and protects coincident vertices with different attributes. Inspect narrow features after reduction. The cell size is in model units.
- `subdivide` shares edge midpoints and accepts a projection callback. `tessellate` subdivides the whole mesh until the longest edge meets the limit. These operations rebuild normals. For a skinned mesh, edit the bind pose. Each vertex needs four joint IDs and four non-negative weights totalling one. New midpoints combine matching joints and normalise the strongest four. Merge only meshes sharing a skeleton and bind space. The caller retains the skeleton. Decal clipping requires unskinned geometry.
- Use `twist(mesh, radiansPerUnit, originY)` around Y or `bend(mesh, curvature, originY)` around Z. Both return a new geometry.
- `decal` clips faces into an oriented box. `overlaps` tests two such boxes. Supply orthonormal axes and half sizes. `pointOctree` builds a snapshot for spherical queries.
- `isoSurface` samples a field on the cube from −1 to 1 using six tetrahedra per cell. `cityBlocks` returns seeded building transforms for `setInstance`.

- `optimiseMesh(g, 16)` returns geometry and before/after simulated LRU vertex misses. Use opaque meshes because triangle order can change. A lower simulated count does not guarantee higher frame rates.
- `closestTriangle(p,a,b,c)` gives the closest position, barycentric weights and distance, including collapsed triangles.

### 6A–6F · Lighting and surface preparation

```ts
import { readHDR, environment, panelLight } from 'roar-engine/studio';

const image = readHDR(new Uint8Array(await file.arrayBuffer()));
await environment(scene, image, 1);
const panel = panelLight(scene, [0, 4, 1], 3, 2, 45);
// Call panel.dispose() when the lights are no longer needed.
```

- `readHDR` reads RGBE with −Y +X orientation. `readEXR` accepts uncompressed single-part RGB scanlines with half or full floats. For ZIP or ZIPS compression use `await readEXRAsync(bytes)` in a browser with DecompressionStream. Other compression modes remain unsupported. Negative channels are clamped to zero. The linear data stays available to `prefilter` and `reflectionProbe`. The displayed sky uses an exposure-mapped canvas. Filtering uses weighted mip levels.
- `surfaceMaterial` offers satin, velvet, wax and glass starting points for native materials. The panel approximates a horizontal rectangular source with four of the eight point-light slots.
- Use `lightGrid` for spatial queries. `probeGrid` interpolates supplied RGB samples. Rebuild both when the input lights move. They do not change the renderer's light limit.
- `areaSamples(centre, u, v, radiance, steps)` supplies a one-sided rectangular emitter to `bakeLighting`. The full edge vectors define its area and the cross product gives the emitting direction. The default grid uses 16 shadow rays per vertex.
- `bakeLighting` outputs linear vertex colours. Assign them to a mesh with vertex colours enabled. Supply `shadowVisibility(root)` for static triangle occlusion, using world coordinates for vertices and lights. Instanced meshes are excluded from ray picking.
- For small scenes enable diffuse bounce lighting with `const gi = dynamicLighting(scene.world, 2)` from `roar-engine/studio`. Both renderers refresh the solution after updating world transforms. Call `gi.update()` for a manual refresh and `gi.dispose()` to remove the contribution. One to eight bounces are supported. The CPU solver treats opaque triangles as diffuse patches, checks visibility and averages the result per mesh. It includes directional lights, point lights and emissive surfaces. It excludes instances, transparency, environment light, specular transport and GPU-only positions. Cost can grow cubically with triangle count. Use only on low-poly test scenes.
- `shadowCascades` rasterises static triangles into CPU depth maps around an anchor. Use the returned visibility sampler in a directional lighting bake. Rebuild it after moving the anchor or geometry. For real-time nested shadow maps on both GPU backends, pass `cascades: true` to `scene.sun`. Four orthographic regions share one atlas. On perspective cameras the area specifies the furthest shadow distance in metres. Each region follows a different depth interval with texel snapping. The intervals blend uniform and logarithmic distances equally. Manual XR matrices retain a light-centred projection. This costs four caster draws per mesh and reduces outer resolution. The default remains one map.

- `scene.areaLight(0,4,0,3,2,{strength:4})` creates a rectangular light facing down local Y. Rotate the actor to aim it. One point slot supplies sixteen per-pixel lighting samples. No individual panel shadow rays are traced.
- Set `ormMap` on a shape to a packed image URL. Linear R controls diffuse ambient occlusion, G scales roughness and B scales metalness on the base UVs. Set non-zero material multipliers. In the 3D inspector, select a project image under **ORM texture**.
- `captureProbe(scene.world, [0,2,0], [0.3,0.4,0.6], 16, owner.obj)` samples rigid base colour plus emission and excludes the owner. Recapture after movement. Use `diffuseProbe(map)(normal)` for hemispherical diffuse light or `await environment(scene, map)` for reflections. This low-resolution CPU approximation excludes texture detail, skinning, instances and recursive light bounces.

### 7A–7H · Shader Studio and compute

```ts
import { shaderCanvas, shaderSource, starterGraph } from 'roar-engine/studio';

const view = shaderCanvas(document.createElement('canvas'));
view.set(shaderSource(starterGraph()));
material.map = view.texture;
view.draw(0, 1);
// Draw again with elapsed seconds when animating. Release with view.dispose().
```

Drag node headers to arrange the graph. Change the input menus to connect nodes. Choose the final node in **Output**. Use sampleUV for transformed coordinates. Subtract, minimum, maximum, invert, saturate, absolute, fraction and luminance work on RGB vectors. Graph files store nodes and positions. Load the texture image separately. Custom GLSL edits affect the preview until the next graph edit. Only compile trusted shader code.

`shaderSource` produces a full-screen GLSL pair. `shaderWGSL` generates a WebGPU module with entry points `vs` and `fs`. Group zero contains time and amount in a two-float uniform. Graphs with an image also use texture and sampler bindings 1 and 2. The preview uses a WebGL 2 canvas as a texture source. To shade standard meshes directly, assign `mesh.material.meshShader = graphMaterial(graph)`. This multiplies the base colour by the compiled graph before lighting on both backends. Image nodes sample the base texture. In the 3D inspector choose **Shader graph**, import a saved graph or use the starter and choose the output. Choose **Edit nodes** to open Shader Studio inside the inspector. Wire inputs, edit colours, drag cards and select the output. **Apply graph** saves nodes and layout to the selected object. **Cancel** discards edits. The project stores graph data and the offline player compiles it. Raw shader snippets stay in developer code.

`meshShader(glsl, wgsl)` accepts matching trusted vertex and fragment snippets for each backend. Vertex snippets edit local pos and nor before skinning. Fragment snippets edit base before lighting. Custom displacement does not update picking, bounds or shadow silhouettes. Reuse a compiled hook across frames. Delete the material hook to restore default rendering.

`await animateMesh(game.renderer, mesh, kernel)` creates a float4 simulation using XYZ for local position and W for user state. Await advance(dt) and dispose after use. WebGPU binds the simulation buffer directly. The CPU fallback updates a dedicated geometry. Use rigid meshes with conservative bounds and fixed normals. Recreate after device loss.

```ts
import { computeKernel, motionKernel } from 'roar-engine/studio';

const particles = await computeKernel(motionKernel());
try {
  const next = await particles.step(new Float32Array([0, 1, 2, 3]), 1 / 60);
  console.log(particles.backend, next);
} finally {
  particles.dispose();
}
```

Each record holds X, Y and their two velocities. Custom kernels provide a WGSL function body and a CPU callback. The CPU path runs when the adapter is unavailable. Compilation errors are reported. The ordinary step method reads back the output. For repeated simulation create `const state = kernel.simulation(initial)` then call `state.advance(dt)` each frame. On WebGPU, bind the latest `state.current.buffer` for drawing on `state.current.device`. The buffer alternates each step. Use `await state.snapshot()` for an independent CPU copy and `state.dispose()` when done. On device loss restart from a saved snapshot. The CPU fallback has no current GPU buffer. `waveDeformer` samples a static mesh from its original pose. `sortKeys` sorts finite floats with a bitonic network on WebGPU or a local sort on the CPU.

### 8A–8C · Cinematic frames

The shot editor previews a sample stage at 1920 × 1080. Choose a frame, change position, target or lens and press **Set key**. Select **Cut** to hold the previous shot until that key. **Keep frame** stores a reference. **Save track** exports the key list for another scene.

```ts
import { cameraTrack } from 'roar-engine/studio';

const sample = cameraTrack(keys);
const pose = sample(30);
scene.camera.moveTo(...pose.eye).lookAt(...pose.target);
scene.camera.lens(pose.lens);
```

Use `recordCanvas` for real-time recording where supported. Actual frame delivery depends on the browser. Use `game.renderFrames` for deterministic game capture or `frames` for a custom canvas and asynchronous PNG writer.

`pipeline` composes CPU image passes. `colourLUT` expects a red-fastest RGB cube. `volumeFog` and `depthOcclusion` require a linear depth array. `velocityBlur` and `temporalResolve` accept application-supplied pixel motion. Reset temporal history after a cut. `supersample` requires a callback that renders independent projection offsets. To generate both fields automatically, create `const pass = motionPass(width, height)` once. Call `pass.capture(scene)` once per frame for depth and velocity or use `pass.process(scene, pixels)` to apply both occlusion and motion blur. Call `pass.reset()` on a cut. Both passes support perspective cameras, opaque meshes, four-weight skeletal animation and instances. To mirror custom vertex displacement provide `mesh.deformPose = xyz => { ... }` and edit the private XYZ array in place before skinning. Arbitrary GPU shader code cannot be inferred. Transparent geometry, cutout masks and winding are excluded. Use stable instance indices between frames.

Shot Studio applies these effects to Keep frame and Save PNG. Motion uses the preceding camera track frame. The six deterministic `particleLayer` overlays use seconds and screen coordinates. Real-time recordings use the original canvas without these offline effects. Use `lightning` with `thickLine` for a seeded bolt.

Use `await gpuMotionPass(game.renderer,width,height)` for hardware rasterisation on WebGPU or WebGL 2 with floating-point targets. Await capture(scene), reset on cuts and dispose after the last capture. Both return linear depth and pixel displacement. This independent pass reads pixels back for compositing. WebGL uses a separate context. The GPU motion pass also snapshots active animateMesh buffers on demand. The synchronous CPU pass cannot see GPU-only buffers.

**Export with effects** renders an inclusive range of camera frames at 30 fps. Choose 360p, 720p or 1080p. Use the same button to cancel. It includes the selected particle overlay, contact shadows, occlusion, motion blur and camera-space smoke, fire or cloud volume. The first frame starts with zero velocity. Screen-space contacts cannot see off-screen geometry. The volume is bounded in camera space. Export uses WebCodecs VP8 in a secure context and creates silent WebM files up to 512 MiB of encoded data. Rendering can be slower than playback. Use PNG frames where the required encoder is unavailable.

### Verification

Run `npm run build`, `npm run check:native`, `npm run demo:build` and `npm run test:shader`. The last command needs Playwright Chromium. With WebGPU available it compares the starter graph on both backends. It also checks shader error recovery, a camera edit, reference capture and a video download.

### Extended verification

After the package and demo builds run `node scripts/verify-graph.mjs` for desktop and emulated mobile editor checks. Run `node scripts/verify-hires.mjs` for synthetic 1080p and 4K WebM exports. These check frame submissions, duration, resolution and decoded opening and closing colours. They do not measure physical hardware throughput or verify every decoded frame.

Run `node scripts/verify-reference.mjs /path/to/three.js-dev` with a trusted external r187 checkout. The script parses 506 reference modules and lists the export statement count and number of behaviour assertions per module. Untested entries carry no parity claim. Sampled operations cover weighted curves, surfaces and volumes, oriented boxes, shadow split distances, mesh sampling, edge splitting, tessellation, welding and RGBE decoding. Sampling compares means and tessellation checks area and edge bounds. RGBE permits 0.4% relative error because Roar divides by 256 and the reference divides by 255. The reference checkout stays outside the player and package.

### Path deformation and mesh reduction

Import `curveModifier` and `reduceMesh` from `roar-engine/geometry`. Use `const path = curveModifier(spline(points), {origin: -1, span: 2})` to map local X from −1 to 1 onto the full path. The other two coordinates follow rotation-minimising frames. `path.apply(mesh, offset)` produces a new geometry. Supply the same original geometry on each frame. Open paths clamp and closed paths wrap. Offset is a fraction of a traversal.

For a WebGPU renderer, create `const worker = await path.compute(game.renderer)` once, call `await worker.apply(mesh, offset)` for each pose and call `worker.dispose()` afterwards. Check `worker.backend` for CPU fallback. Frame preparation and parameter mapping use the CPU. WebGPU interpolates and displaces vertices. Results are read back to rebuild normals and bounds. This workflow favours baking geometry over per-frame rendering of large crowds.

`reduceMesh(indexedGeometry, targetVertexCount)` collapses short edges with a penalty for deviation from neighbouring face planes. It retains endpoint attributes and rebuilds normals. It locks open boundaries by default. A third argument of false permits boundary simplification. Inspect the returned vertex count because protected edges and face orientation can prevent further reduction. The earlier cell-based `simplify` remains available.

The comparison checkout used for these additions is upstream r187 revision f5438f1ad4aa0ac8eb35f1358f0643dffa67faae. Curve tests compare arc length, offsets and sampled centreline positions against both reference textures. Reduction tests compare surface area, winding and attribute mapping. These do not guarantee identical triangulation or GPU shading.

### Procedural districts

Import `districtPlan`, `streetModel`, `streetBatch` and `createDistrict` from
`roar-engine/landscape`. In a running 3D scene use
`const town = createDistrict(this, { seed: 7, blocksX: 2, blocksZ: 3 })`.
Call `town.dispose()` to remove its actors and release their geometry.
The plan groups placements by model. Yaw is in degrees. Models use Roar's own
low-poly shapes and vertex colours. Reference checks sample layout dimensions,
placement transforms and selected bounds. They do not establish identical
silhouettes, animated crowds or matching terrain noise.

### World-space strokes

Use `strokeMesh(points, { width: 0.1, dash: 2, gap: 1 })` from
`roar-engine/geometry`. The result contains triangle geometry, the full path
length and cumulative start and end distances per segment. Use
`strokeMesh(wirePairs(mesh), { pairs: true })` for triangle edges.
Each segment is an uncapped tube. Width changes on screen with distance.
For a continuous solid tube with joined bends use `thickLine`.
