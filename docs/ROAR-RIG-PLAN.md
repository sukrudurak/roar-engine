# 🦴 Roar Rig — automatic rigging and animation (plan)

**Status:** stage 1 (humanoids) built 12 December 2026 — see [rig/README.md](../rig/README.md). Stages 2 and 3 planned.

## Goal

A professional automatic rigging system for Roar Engine. It must never add disconnected bones:
every deforming bone influences the right mesh vertices through correctly calculated skin weights.
Every asset is validated before export.

## Must support

- [ ] Import GLB, GLTF, FBX and OBJ
- [ ] Analyse mesh geometry and character anatomy
- [ ] Anatomically correct skeletons and bone hierarchies
- [ ] Humanoids, quadrupeds, dragons, serpents and custom fantasy creatures
- [ ] Mixamo-compatible humanoid skeletons
- [ ] Automatic, normalised skin weights (max 4 influences, sum = 1)
- [ ] Correct inverse bind matrices
- [ ] No mesh stretching or wrong joint deformation
- [ ] Skeleton transfer between compatible characters
- [ ] Retarget FBX and GLB animations
- [ ] Keep original textures, materials and geometry
- [ ] Face, finger, tail and wing bones
- [ ] IK and FK controls where useful
- [ ] Preview of skeletons and animations in Roar's own renderer
- [ ] Self-contained animated GLB export
- [ ] Optimisation with glTF Transform
- [ ] Validation: broken geometry, bone rotations, missing textures, invalid weights, animation deformation

## Two parts (light by design)

| Part | Runs where | Job |
|---|---|---|
| **Roar Rig** (Python CLI, `rig/`) | Computer or cloud | Analyse → skeleton → skin weights → IK/FK → retarget → validate → optimise → GLB + report |
| **Roar Rig Lite** (`roar-engine/3d`, loaded only when called) | Browser | `showSkeleton()`, IK controls, animation preview, runtime retargeting, simple rigs for code-made shapes |

## Tools

| Tool | Job |
|---|---|
| Blender `bpy` (+ Mathutils, BMesh inside it) | Armatures, automatic (bone heat) weights, IK/FK, retarget, export |
| PyGLTFLib | Check and patch the final GLB |
| Trimesh, NumPy, SciPy | Anatomy analysis, weight maths, stretch tests |
| Khronos glTF Validator | Official GLB check |
| glTF Transform (CLI) | Optimise: dedup, prune, weld, resample, textures |
| Roar's own renderer | Skinned meshes, bone preview, animation player with cross-fades, model copies (IK solver and GLB export to be built) |

## Pipeline

1. Import + **T-pose / A-pose check** (warn clearly if the pose is wrong)
2. Analyse anatomy (axes, symmetry, limbs, wings, tail, centreline)
3. Build the skeleton from a template (Mixamo humanoid, quadruped, dragon, serpent, custom JSON)
4. Skin weights (automatic, then normalise, limit to 4, smooth, check every bone)
5. IK/FK controls (IK rebuilt in the browser; GLB stores baked FK)
6. Retarget animations and transfer skeletons
7. **Validate** with a JSON report, including an extreme-pose deformation test
8. Export a self-contained GLB and optimise it
9. Preview in a Roar demo page

## Build order

1. **Humanoid** — import, pose check, analysis, Mixamo skeleton, skin weights, validation, optimised GLB, `showSkeleton()` + IK, preview page
2. **Animation** — retargeting, skeleton transfer, IK/FK
3. **Creatures** — quadruped, serpent, dragon, custom templates, face and finger bones

Before starting: collect 2–3 real test characters in T-pose (for example from Tripo, Meshy or Mixamo).
