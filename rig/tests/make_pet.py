"""Small four-legged fixture in Blender coordinates. The nose points towards -Y."""
import sys
import bpy

bpy.ops.wm.read_factory_settings(use_empty=True)


def part(at, size):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=14, location=at)
    bpy.context.object.scale = size


part((0, 0, .73), (.27, .78, .27))
part((0, -.76, .93), (.24, .29, .24))
for x in (-.17, .17):
    for y in (-.52, .52):
        part((x, y, .39), (.09, .1, .38))
        part((x, y-.035, .065), (.095, .15, .065))
bpy.ops.export_scene.gltf(filepath=sys.argv[1])
