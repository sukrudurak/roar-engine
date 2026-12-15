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
    # Other proportions. Joints follow from make_characters.py: thicker limbs do not move them; a shorter body scales them.
    # Legs so thick that they touch: Roar Rig cannot find where they meet, so it must say so (the joints are not checked).
    'stocky-hero': dict(pose='T-pose', warn='legs seem to meet'),
    'short-hero': dict(pose='T-pose', left_wrist=(0.5, 0, 0.907), left_knee=(0.073, 0, 0.333), left_ankle=(0.073, 0, 0.06), neck=(0, 0, 1.027)),
}
TOL = 0.08  # metres

def glb_json(path):
    """The JSON part of a .glb file."""
    import struct
    with open(path, 'rb') as f:
        data = f.read()
    assert data[:4] == b'glTF', 'not a glb'
    n = struct.unpack('<I', data[12:16])[0]
    return json.loads(data[20:20 + n])


def exported_checks(path, report):
    """The saved model is a valid glTF: one skin with all the bones, the mesh uses it, three animations that move
    only those bones, joints and weights on every corner, and Blender can open it again."""
    g = glb_json(path)
    skins, anims = g.get('skins', []), g.get('animations', [])
    joints = set(skins[0]['joints']) if skins else set()
    skinned = [n for n in g.get('nodes', []) if 'mesh' in n and 'skin' in n]
    prims = [p for m in g.get('meshes', []) for p in m['primitives']]
    targets = {c['target']['node'] for a in anims for c in a['channels']}
    reopened = subprocess.run([sys.executable, '-c',
        'import bpy, sys; bpy.ops.wm.read_factory_settings(use_empty=True); '
        f'bpy.ops.import_scene.gltf(filepath={path!r}); '
        'arm = [o for o in bpy.data.objects if o.type == "ARMATURE"]; '
        'mesh = [o for o in bpy.data.objects if o.type == "MESH" and any(md.type == "ARMATURE" for md in o.modifiers)]; '
        'sys.exit(0 if arm and mesh else 3)'], capture_output=True)
    return [
        ('saved file has one skin', len(skins) == 1),
        (f"skin has every bone ({len(joints)} of {report['deform_bones']})", len(joints) >= report['deform_bones']),
        ('the mesh uses the skin', len(skinned) >= 1),
        ('every part has joints and weights', all('JOINTS_0' in p['attributes'] and 'WEIGHTS_0' in p['attributes'] for p in prims)),
        ('three animations saved', sorted(a.get('name', '') for a in anims) == ['Idle', 'Walk', 'Wave']),
        ('animations move only skeleton bones', targets <= joints | {skins[0].get('skeleton')} if skins else False),
        ('Blender opens the saved file with its skeleton', reopened.returncode == 0),
    ]


def invalid_input_checks(out):
    """Roar Rig must refuse bad input with a clear message and save nothing."""
    results = []
    empty = os.path.join(out, 'empty.glb')
    subprocess.run([sys.executable, '-c', 'import bpy; bpy.ops.wm.read_factory_settings(use_empty=True); '
                    f'bpy.ops.object.empty_add(); bpy.ops.export_scene.gltf(filepath={empty!r})'], check=True, capture_output=True)
    text = os.path.join(out, 'not-a-model.glb')
    with open(text, 'w') as f:
        f.write('this is not a model')
    flat = os.path.join(out, 'flat.glb')
    subprocess.run([sys.executable, '-c', 'import bpy; bpy.ops.wm.read_factory_settings(use_empty=True); '
                    f'bpy.ops.mesh.primitive_plane_add(size=1); bpy.ops.export_scene.gltf(filepath={flat!r})'], check=True, capture_output=True)
    ball = os.path.join(out, 'ball.glb')
    subprocess.run([sys.executable, '-c', 'import bpy; bpy.ops.wm.read_factory_settings(use_empty=True); '
                    f'bpy.ops.mesh.primitive_uv_sphere_add(radius=0.5); bpy.ops.export_scene.gltf(filepath={ball!r})'], check=True, capture_output=True)
    for label, src, want in [('missing file', os.path.join(out, 'nothing-here.glb'), 'cannot find the file'), ('a model with no mesh', empty, 'No mesh found'),
                             ('a text file named .glb', text, 'damaged or not really a .glb model'), ('a flat model', flat, 'The model is flat'),
                             ('a ball (not a humanoid)', ball, 'Could not follow the arms'), ('a picture file', os.path.join(out, 'pic.png'), 'cannot open .png')]:
        dst = os.path.join(out, 'bad-' + os.path.basename(src))
        r = subprocess.run([sys.executable, RIG, 'auto', src, '-o', dst], capture_output=True, text=True)
        text_out = r.stderr + r.stdout
        reason = next((l for l in text_out.splitlines() if want and want in l), text_out.strip().splitlines()[-1:] or [''])
        reason = reason if isinstance(reason, str) else reason[0]
        ok = r.returncode != 0 and not os.path.exists(dst) and (want is None or want in text_out)
        results.append((f'refuses {label} ({reason.strip()[:70]})', ok))
    return results


def main():
    if not all(os.path.exists(os.path.join(MODELS, f'{n}.glb')) for n in EXPECT):
        subprocess.run([sys.executable, os.path.join(HERE, 'make_characters.py'), MODELS], check=True, capture_output=True)
    fails = 0
    with tempfile.TemporaryDirectory() as out:
        pet = os.path.join(out, 'pet.glb')
        subprocess.run([sys.executable, os.path.join(HERE, 'make_pet.py'), pet], check=True, capture_output=True)
        edits = os.path.join(out, 'edits.json')
        with open(edits, 'w') as stream:
            json.dump({'left_elbow':[.49,0,1.36]}, stream)
        for label, src, flags in [('open hands', os.path.join(MODELS, 't-pose-hero.glb'), ['--fingers','--landmarks',edits]),
                                  ('animal', pet, ['--type', 'quadruped'])]:
            dst = os.path.join(out, label+'.glb')
            subprocess.run([sys.executable, RIG, 'auto', src, '-o', dst, '--report', dst+'.json', *flags],
                           check=True, capture_output=True)
            doc, report = glb_json(dst), read_json(dst+'.json')
            assert report['ok'] and all(v['finite'] for v in report['bend_test'].values())
            names = {doc['nodes'][j]['name'].split(':')[-1] for skin in doc['skins'] for j in skin['joints']}
            if label == 'animal':
                assert {'LeftFrontPaw','RightFrontPaw','LeftHindPaw','RightHindPaw'} <= names
                assert {'Idle','Trot'} == {a['name'] for a in doc['animations']}
            else:
                assert report['joints']['left_elbow'] == [.49,0,1.36]
                assert 'grip' in report['bend_test']
                assert all(side+'Hand'+digit+str(i) in names for side in ('Left','Right')
                           for digit in ('Thumb','Index','Middle','Ring','Pinky') for i in (1,2,3))
            print('ok   ', label, 'exported joints and weights')
        for name, exp in EXPECT.items():
            rep = os.path.join(out, name + '.json')
            subprocess.run([sys.executable, RIG, 'auto', os.path.join(MODELS, name + '.glb'), '-o', os.path.join(out, name + '.glb'), '--report', rep], check=True, capture_output=True)
            r = read_json(rep)
            w = r['weights']
            if 'warn' in exp:
                said = ' '.join(r['warnings'])
                checks = [(f"warns: {exp['warn']} ({said[:60]})", exp['warn'] in said), ('pose found', r['pose'] == exp['pose'])]
                for label, ok in checks:
                    print(('ok   ' if ok else 'FAIL ') + f'{name}: {label}')
                    fails += not ok
                continue
            checks = [('validation ok', r['ok']), ('pose found', r['pose'] == exp['pose']), ('three animations', r['animations'] == ['Idle', 'Walk', 'Wave']),
                      ('no stretch warnings', not r['warnings']),
                      ('every vertex has weights adding up to 1', w['sums_not_1'] == 0), ('no vertex has more than 4 bones', w['vertices_over_4'] == 0),
                      ('every bone moves some of the mesh', not w['bones_without_weights']),
                      ('bend test gives real numbers', all(b['finite'] for b in r['bend_test'].values())),
                      ('a full skeleton', r['bones'] >= 20 and r['deform_bones'] >= 20)]
            checks += exported_checks(os.path.join(out, name + '.glb'), r)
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
        for label, ok in invalid_input_checks(out):
            print(('ok   ' if ok else 'FAIL ') + f'bad input: {label}')
            fails += not ok
    print('passed' if not fails else f'{fails} failed')
    sys.exit(1 if fails else 0)

if __name__ == '__main__':
    main()
