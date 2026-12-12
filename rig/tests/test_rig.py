"""Roar Rig tests: rig the two test characters and check the joints land where the characters were built.
Run: python rig/tests/test_rig.py   (needs bpy; makes the characters first if they are missing)"""
import json, os, subprocess, sys, tempfile


def read_json(path):
    with open(path) as f:
        return json.load(f)

HERE = os.path.dirname(os.path.abspath(__file__))
RIG = os.path.join(HERE, '..', 'roar_rig.py')
MODELS = os.path.join(HERE, 'models')
# Where make_characters.py put the joints (Blender units, Z up, front at -Y), with how close Roar Rig must get.
EXPECT = {
    't-pose-hero': dict(pose='T-pose', left_wrist=(0.75, 0, 1.36), left_knee=(0.11, 0, 0.5), left_ankle=(0.11, 0, 0.09), neck=(0, 0, 1.54)),  # the chest's round top reaches 1.55
    'a-pose-hero': dict(pose='A-pose', left_wrist=(0.52, 0, 0.84), left_knee=(0.098, 0, 0.44), left_ankle=(0.098, 0, 0.08), neck=(0, 0, 1.40)),  # the chest's round top reaches 1.42
}
TOL = 0.08  # metres

def main():
    if not all(os.path.exists(os.path.join(MODELS, f'{n}.glb')) for n in EXPECT):
        subprocess.run([sys.executable, os.path.join(HERE, 'make_characters.py'), MODELS], check=True, capture_output=True)
    fails = 0
    with tempfile.TemporaryDirectory() as out:
        for name, exp in EXPECT.items():
            rep = os.path.join(out, name + '.json')
            subprocess.run([sys.executable, RIG, 'auto', os.path.join(MODELS, name + '.glb'), '-o', os.path.join(out, name + '.glb'), '--report', rep], check=True, capture_output=True)
            r = read_json(rep)
            checks = [('validation ok', r['ok']), ('pose found', r['pose'] == exp['pose']), ('three animations', r['animations'] == ['Idle', 'Walk', 'Wave']),
                      ('no stretch warnings', not r['warnings'])]
            for joint in ('left_wrist', 'left_knee', 'left_ankle', 'neck'):
                got, want = r['joints'][joint], exp[joint]
                d = sum((a - b) ** 2 for a, b in zip(got, want)) ** 0.5
                checks.append((f'{joint} within {TOL} m (off by {d:.3f})', d < TOL))
            for label, ok in checks:
                print(('ok   ' if ok else 'FAIL ') + f'{name}: {label}')
                fails += not ok
        # --height: an image-to-3D model is about 1 m tall; Roar Rig scales it to game size first.
        rep = os.path.join(out, 'tall.json')
        subprocess.run([sys.executable, RIG, 'auto', os.path.join(MODELS, 't-pose-hero.glb'), '-o', os.path.join(out, 'tall.glb'), '--report', rep, '--height', '2.4'], check=True, capture_output=True)
        r = read_json(rep)
        for label, ok in [('validation ok', r['ok']), (f"height 2.4 m (got {r['height']})", abs(r['height'] - 2.4) < 0.01)]:
            print(('ok   ' if ok else 'FAIL ') + f'--height: {label}')
            fails += not ok
        # Turned models (image-to-3D tools often hand them back sideways): Roar Rig turns them to face the front.
        for deg in (90, 180, 270):
            src = os.path.join(out, f'turned{deg}.glb')
            code = ('import bpy, math; bpy.ops.wm.read_factory_settings(use_empty=True); '
                    f'bpy.ops.import_scene.gltf(filepath={os.path.join(MODELS, "t-pose-hero.glb")!r}); '
                    f'[setattr(o, "rotation_euler", (0, 0, math.radians({deg}))) for o in bpy.context.scene.objects if o.parent is None]; '
                    f'bpy.ops.export_scene.gltf(filepath={src!r})')
            subprocess.run([sys.executable, '-c', code], check=True, capture_output=True)
            rep = os.path.join(out, f'turned{deg}.json')
            subprocess.run([sys.executable, RIG, 'auto', src, '-o', os.path.join(out, f'turned{deg}-rigged.glb'), '--report', rep], check=True, capture_output=True)
            r = read_json(rep)
            got, want = r['joints']['left_wrist'], EXPECT['t-pose-hero']['left_wrist']
            d = sum((a - b) ** 2 for a, b in zip(got, want)) ** 0.5
            for label, ok in [('validation ok', r['ok']), ('no warnings', not r['warnings']), (f'left wrist back in place (off by {d:.3f})', d < TOL)]:
                print(('ok   ' if ok else 'FAIL ') + f'turned {deg}: {label}')
                fails += not ok
    print('passed' if not fails else f'{fails} failed')
    sys.exit(1 if fails else 0)

if __name__ == '__main__':
    main()
