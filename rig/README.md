# 🦴 Roar Rig — automatic rigging (stage 1: humanoids)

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
hero.play('Walk');            // Idle, Walk and Wave come with every rig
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
| Save | One self-contained animated `.glb` (passes the official glTF validator with 0 errors and 0 warnings) and a JSON report |

## Tests

```sh
python rig/tests/test_rig.py
```

Makes two test characters (a T-pose and a stocky A-pose) and checks that every joint lands within 8 cm of where the
character was built, that the weights pass and that all three animations are there.

## Next (stages 2 and 3)

Fingers and face bones, IK handles in the browser, retargeting Mixamo / BVH / .glb animations onto any rig, then
quadrupeds, serpents, dragons and custom creatures. Please try it on real T-pose characters (Tripo, Meshy, Mixamo):
the test characters are simple shapes.
