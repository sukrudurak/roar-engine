"""Make simple test characters (one smooth closed mesh each) in T-pose and A-pose, for testing Roar Rig.
Run: python rig/tests/make_characters.py OUT_DIR   (needs bpy)"""
import sys, math, os
import bpy
from mathutils import Vector

def capsule(a, b, r):
    a, b = Vector(a), Vector(b)
    d = b - a
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=d.length, vertices=20, location=(a + b) / 2)
    c = bpy.context.object
    c.rotation_mode = 'QUATERNION'
    c.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    parts = [c]
    for p in (a, b):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=p, segments=20, ring_count=10)
        parts.append(bpy.context.object)
    return parts

def character(name, height=1.8, arm_down=0.0, stocky=1.0):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    H = height
    s = H / 1.8
    parts = []
    # Body: hips, chest, neck, head (facing -Y in Blender, which becomes +Z forward in glTF).
    parts += capsule((0, 0, 0.95 * s), (0, 0, 1.38 * s), 0.17 * s * stocky)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.11 * s, location=(0, 0, 1.62 * s)); parts.append(bpy.context.object)
    parts += capsule((0, 0, 1.4 * s), (0, 0, 1.52 * s), 0.055 * s)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.05 * s, location=(0, -0.1 * s, 1.62 * s)); parts.append(bpy.context.object)  # nose
    for side in (1, -1):
        # Legs
        hip = (side * 0.1 * s, 0, 0.92 * s); knee = (side * 0.11 * s, -0.01 * s, 0.5 * s); ankle = (side * 0.11 * s, 0, 0.09 * s)
        parts += capsule(hip, knee, 0.075 * s * stocky) + capsule(knee, ankle, 0.06 * s * stocky)
        parts += capsule(ankle, (side * 0.11 * s, -0.17 * s, 0.05 * s), 0.05 * s)
        # Arms: shoulder → elbow → wrist → hand; arm_down = degrees below horizontal (0 = T-pose, 45 = A-pose).
        a = math.radians(arm_down)
        sh = Vector((side * 0.2 * s, 0, 1.36 * s))
        dirv = Vector((side * math.cos(a), 0, -math.sin(a)))
        el = sh + dirv * 0.29 * s; wr = el + dirv * 0.26 * s; tip = wr + dirv * 0.17 * s
        parts += capsule((0, 0, 1.34 * s), sh, 0.06 * s)
        parts += capsule(sh, el, 0.05 * s * stocky) + capsule(el, wr, 0.042 * s)
        parts += capsule(wr, tip, 0.035 * s)
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    body = bpy.context.object
    body.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    mod = body.modifiers.new('remesh', 'REMESH'); mod.mode = 'VOXEL'; mod.voxel_size = 0.012 * s
    bpy.ops.object.modifier_apply(modifier='remesh')
    mod = body.modifiers.new('dec', 'DECIMATE'); mod.ratio = 0.25
    bpy.ops.object.modifier_apply(modifier='dec')
    bpy.ops.object.shade_smooth()
    mat = bpy.data.materials.new(name + '-skin'); mat.use_nodes = True
    mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.85, 0.55, 0.3, 1)
    body.data.materials.append(mat)
    return body

out = sys.argv[-1]
os.makedirs(out, exist_ok=True)
# T-pose and A-pose heroes, plus other proportions: a stocky one (thick limbs) and a short one (1.2 m).
for name, kw in [('t-pose-hero', dict(arm_down=0)), ('a-pose-hero', dict(arm_down=45, height=1.6, stocky=1.25)),
                 ('stocky-hero', dict(arm_down=0, stocky=1.6)), ('short-hero', dict(arm_down=0, height=1.2))]:
    b = character(name, **kw)
    print(name, len(b.data.vertices), 'vertices')
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, name + '.glb'), export_format='GLB')
