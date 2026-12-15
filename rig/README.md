# 🦴 Roar Rig — automatic rigging

Give it a character with no bones; get back an animated `.glb` with a skeleton, skin weights and a report.

```sh
pip install bpy==5.3.0          # Blender as a Python module (Python 3.13)
python rig/roar_rig.py auto hero.glb -o hero-rigged.glb --report hero.json
# a model from an image-to-3D tool (about 1 m tall, often turned sideways)? Roar Rig turns it to face the
# front by itself (--keep-facing to stop that); --height makes it game size:
python rig/roar_rig.py auto hero.glb -o hero-rigged.glb --height 1.8
```

Then in a game:

```js
const hero = await this.model('hero-rigged.glb', 0, 0, 0);
hero.play('Walk');            // Humanoid clips include Idle, Walk and Wave
await hero.showSkeleton();    // see the bones (Roar Rig Lite)
```

## What it does

| Step | How |
|---|---|
| Open | `.glb`, `.gltf`, `.fbx`, `.obj`; joins split points; replaces any old skeleton |
| Find the body | Points spread over the surface, then slices: where the legs meet, the arms from fingertip to body, knees, ankles, toes, neck, head. Works for **T-pose and A-pose**; warns for other poses and for characters facing backwards |
| Skeleton | 25 bones with **Mixamo names** (`mixamorig:Hips` … `mixamorig:RightToe_End`), so Mixamo animations fit |
| Skin | Blender's automatic (bone heat) weights; spine weights shared smoothly by height; any missed points go to the nearest bone; at most **4 weights per point, adding up to 1** |
| Test | Bends arms, elbows, legs, spine and neck hard and measures how much the surface stretches. Refuses to save a rig that fails the weight checks |
| Animate | Idle, Walk and Wave made by keyframing the bones |
| Save | One self-contained animated `.glb` and a JSON report |

## Tests

```sh
python rig/tests/test_rig.py
```

Makes two test characters (a T-pose and a stocky A-pose) and checks that every joint lands within 8 cm of where the
character was built, that the weights pass and that all three animations are there.

## Fitting a humanoid

The default humanoid skeleton is unchanged. Run the default fit first and inspect the report. For an open hand, add three joints per finger with the following command.

```sh
python rig/roar_rig.py auto hero.glb -o hands.glb --fingers --report hands.json
```

The five finger chains per hand follow a template fitted to the detected wrist and tip. The grip bend test checks deformation. Inspect the result on actual finger geometry, especially thumbs, mittens and closed fists. A successful export checks weights and finite positions only. It cannot certify anatomical accuracy.

For manual adjustments, copy just the limb coordinates you need from the report into a JSON object such as `{"left_elbow":[0.49,0,1.36]}`. Pass the file with `--landmarks edits.json`. Use Blender XYZ coordinates after orientation and scaling. Left and right shoulder, elbow, wrist, tip, hip, knee, ankle, ball and toe are adjustable. Corrections exceeding one quarter of the model height are rejected.

## Standing quadrupeds

```sh
python rig/roar_rig.py auto animal.glb --type quadruped -o animal-rigged.glb --report animal.json
```

Use a standing model with four distinct paws on level ground, facing Blender negative Y with Z up. The fitter estimates four leg chains, a spine, neck and head. It exports Idle and Trot clips. It does not infer tails, wings or extra limbs. Remove floor meshes and props first. Check the paw positions in the report before using the character in a game.

## Browser motion

Import the optional module after loading a skinned character. Create the profile in the rest pose. This example uses a manually stepped actor. For an actor managed by a scene, restore before the scene advances the clip and apply the overlay afterwards. Never advance an actor twice.

```js
import { CharacterMotion, rigProfile } from 'roar-engine/animation';

const profile = rigProfile(hero);
const motion = new CharacterMotion(hero, profile);
hero.play('Idle');

function tick(dt, speed, terrainHeight) {
  motion.restore();
  hero.step(dt, 0, null);
  return motion.update(dt, {
    speed, ground: terrainHeight, footLock: true,
    breaths: 14, blinkInterval: 4, grip: 0.35,
    jawOpen: 0.1, halfLife: 0.08
  });
}
```

- Supply a terrain function returning world Y at (x, z) or null over a gap. The default ankle height assumes a floor-level actor origin. Set `profile.ankle` before construction to override it. Use `hands: [leftTarget, rightTarget]` for two-bone IK in world coordinates.
- Foot chains must be direct parent-child chains. Front legs bend backwards and diagonal legs share a gait phase. Existing tail or tail1 bones receive secondary spring motion.
- Face controls require matching bones. The profile recognises LeftUpperLid, RightUpperLid, LeftEyelid, RightEyelid and Jaw. Supply `lids` and `jaw` manually for custom names. These controls rotate local X. They do not create facial geometry or morph targets. Use `blink`, `jawOpen` and `grip` from 0 to 1. Set `blinkInterval: 0` to disable automatic blinking.
- Use `hero.play('Walk', {fade: 0.25})` once when entering a clip. The half-life smooths speed, grip, jaw and procedural weight independently. Use zero for an instant transition. Call `motion.reset()` after teleporting.
- For distant characters driven only by procedural animation, call `motion.update(dt, input, 15)` without restoring between calls. It returns null on skipped ticks. The previous pose stays visible until the next update. Leave the cap off when another system writes the pose every frame.

## Retargeting

```js
import { CharacterRig } from 'roar-engine/3d';
import { transferMotion } from 'roar-engine/animation';

transferMotion(new CharacterRig(source), new CharacterRig(target), 'Walk', 'BorrowedWalk');
target.play('BorrowedWalk', { fade: 0.2 });
```

Construct both rigs in their rest poses. Local rotation axes must be compatible. Prefixes such as mixamorig and naming separators are normalised. Ambiguous roles are rejected. Pass true as the fifth argument to scale hip translation by reference leg length when the source has a hip translation track. Use CharacterRig.retargetFrom for explicit mappings.

The Blender tests cover the existing humanoid fixtures, a manual elbow correction, 30 finger joints and a synthetic four-legged model. The runtime tests include slope contacts, timed blinks, hand targets, hip scaling and reduced update rates.
