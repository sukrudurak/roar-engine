"""
Roar Rig — automatic rigging for humanoids and standing quadrupeds.

    python rig/roar_rig.py auto hero.glb -o hero-rigged.glb [--report hero.json] [--no-animations]

Reads .glb, .gltf, .fbx or .obj; finds the body (head, neck, shoulders, elbows, wrists, hips, knees, ankles, toes) from
the shape alone; builds a skeleton with Mixamo bone names, so Mixamo animations fit it; skins the mesh with Blender's
automatic (bone heat) weights; normalises the weights (at most 4 per vertex, adding up to 1); bends every joint to test
for stretching; adds Idle, Walk and Wave animations; and saves one self-contained animated .glb with a JSON report.
It refuses to make a broken rig quietly: a character that is not in a T-pose or A-pose gets a clear warning.

Needs Blender's Python module (pip install bpy==5.3.0, Python 3.13). Roar Rig is part of Roar Engine (MIT).
"""
import argparse, json, math, os, sys, time

import bpy
import bmesh
import numpy as np
from mathutils import Quaternion, Vector

P = 'mixamorig:'


# ---------------------------------------------------------------- import

def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ext = os.path.splitext(path)[1].lower()
    if ext not in ('.glb', '.gltf', '.fbx', '.obj'):
        raise SystemExit(f'Roar Rig cannot open {ext} files (use .glb, .gltf, .fbx or .obj).')
    if not os.path.isfile(path):
        raise SystemExit(f'Roar Rig cannot find the file "{path}".')
    try:
        if ext in ('.glb', '.gltf'):
            bpy.ops.import_scene.gltf(filepath=path)
        elif ext == '.fbx':
            bpy.ops.import_scene.fbx(filepath=path)
        else:
            bpy.ops.wm.obj_import(filepath=path)
    except RuntimeError as e:
        raise SystemExit(f'Roar Rig could not open "{os.path.basename(path)}": it is damaged or not really a {ext} model ({str(e).splitlines()[0][:80]}).')
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    if not meshes:
        raise SystemExit('No mesh found in the file.')
    notes = []
    old = [o for o in bpy.context.scene.objects if o.type == 'ARMATURE']
    for m in meshes:
        # Keep the shape in its current place, drop any old skeleton.
        mw = m.matrix_world.copy()
        m.parent = None
        m.matrix_world = mw
        for mod in list(m.modifiers):
            if mod.type == 'ARMATURE':
                m.modifiers.remove(mod)
        m.vertex_groups.clear()
    for a in old:
        bpy.data.objects.remove(a, do_unlink=True)
    if old:
        notes.append('The file already had a skeleton; it was replaced.')
    bpy.ops.object.select_all(action='DESELECT')
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # Join split vertices (UV seams in some files cut the mesh into islands, which breaks bone heat).
    for m in meshes:
        bm = bmesh.new()
        bm.from_mesh(m.data)
        size = max(m.dimensions) or 1
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=size * 1e-5)
        bm.to_mesh(m.data)
        bm.free()
    return meshes, notes


def face_front(meshes, notes):
    """Turn the character so its arms point along X and it faces the front (-Y in Blender, +Z in glTF).
    Image-to-3D tools often hand back characters turned sideways or backwards."""
    from mathutils import Matrix
    import numpy as np
    def verts():
        return np.concatenate([np.array([v.co[:] for v in m.data.vertices]) for m in meshes])
    def turn(deg):
        R = Matrix.Rotation(math.radians(deg), 4, 'Z')
        for m in meshes:
            m.data.transform(R)
            m.data.update()
    p = verts()
    span = p.max(0) - p.min(0)
    if span[1] > span[0] * 1.15:          # arms out to the sides make the widest direction
        turn(90)
        notes.append('Turned 90 degrees: the arms were pointing front to back.')
        p = verts()
    lo, hi = p.min(0), p.max(0)
    H = hi[2] - lo[2]
    if H <= 0:
        return
    band = max(0.02 * H, 1e-6)
    shin = p[np.abs(p[:, 2] - (lo[2] + 0.15 * H)) < band]
    feet = p[p[:, 2] < lo[2] + 0.05 * H]
    if len(shin) and len(feet):
        ay = np.median(shin[:, 1])
        if feet[:, 1].max() - ay > (ay - feet[:, 1].min()) * 1.3:   # toes point to +Y: facing backwards
            turn(180)
            notes.append('Turned round to face the front.')


def fit_height(meshes, height):
    """Scale the character to `height` metres, feet on the floor and centred (image-to-3D models come out about 1 m)."""
    from mathutils import Matrix, Vector
    lo, hi = Vector((1e9, 1e9, 1e9)), Vector((-1e9, -1e9, -1e9))
    for m in meshes:
        for v in m.data.vertices:
            for k in range(3):
                lo[k] = min(lo[k], v.co[k]); hi[k] = max(hi[k], v.co[k])
    h = hi.z - lo.z
    if h <= 0:
        return
    k = height / h
    move = Matrix.Translation((-(lo.x + hi.x) / 2 * k, -(lo.y + hi.y) / 2 * k, -lo.z * k))
    for m in meshes:
        m.data.transform(move @ Matrix.Scale(k, 4))
        m.data.update()


def all_points(meshes, n=80000):
    """Points spread evenly over the surface (slicing only the mesh corners misses long, thin triangles)."""
    tris, verts = [], []
    for m in meshes:
        m.data.calc_loop_triangles()
        co = np.array([v.co[:] for v in m.data.vertices])
        t = np.array([lt.vertices[:] for lt in m.data.loop_triangles])
        if len(t):
            tris.append(co[t])
        verts.append(co)
    allv = np.concatenate(verts)
    if not tris:
        return allv
    T = np.concatenate(tris)
    area = 0.5 * np.linalg.norm(np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]), axis=1)
    rng = np.random.default_rng(7)
    pick = rng.choice(len(T), size=n, p=area / area.sum())
    u, v = rng.random(n), rng.random(n)
    flip = u + v > 1
    u[flip], v[flip] = 1 - u[flip], 1 - v[flip]
    a, b, c = T[pick, 0], T[pick, 1], T[pick, 2]
    return np.concatenate([allv, a + (b - a) * u[:, None] + (c - a) * v[:, None]])


# ---------------------------------------------------------------- finding the body

def clusters(values, gap):
    """Split sorted values into groups wherever two neighbours are further apart than gap."""
    v = np.sort(values)
    if len(v) == 0:
        return []
    cut = np.where(np.diff(v) > gap)[0]
    starts = np.concatenate([[0], cut + 1])
    ends = np.concatenate([cut, [len(v) - 1]])
    return [(v[a], v[b]) for a, b in zip(starts, ends)]


def analyse(pts, warnings):
    lo, hi = pts.min(0), pts.max(0)
    H = hi[2] - lo[2]
    z0 = lo[2]
    if H <= 0:
        raise SystemExit('The model is flat.')
    zr = lambda f: z0 + f * H
    band = 0.012 * H

    # Facing: toes reach much further forward than heels. Roar Rig expects the front at -Y (glTF +Z).
    shin = pts[np.abs(pts[:, 2] - zr(0.15)) < band]
    foot_pts = pts[pts[:, 2] < zr(0.05)]
    if len(shin) and len(foot_pts):
        ay = np.median(shin[:, 1])
        if foot_pts[:, 1].max() - ay > ay - foot_pts[:, 1].min():
            warnings.append('The character seems to face backwards (+Y in Blender, -Z in glTF). Turn it to face the front for best results.')

    # Crotch: the lowest height where there is no gap down the middle (the legs have joined).
    mx = float(np.median(pts[:, 0]))
    crotch = None
    for f in np.arange(0.30, 0.70, 0.004):
        s = pts[np.abs(pts[:, 2] - zr(f)) < band]
        if len(s) < 4:
            continue
        xs = np.sort(s[:, 0])
        i = np.searchsorted(xs, mx)
        gap = (xs[i] - xs[i - 1]) if 0 < i < len(xs) else 1e9
        if gap < 0.012 * H:
            crotch = zr(f)
            break
    if crotch is None:
        raise SystemExit('Could not find where the legs meet. Is this a standing humanoid?')
    cx = float(np.median(pts[(pts[:, 2] > crotch) & (pts[:, 2] < zr(0.75)), 0]))

    def ring(z, side=0, xmin=None, xmax=None):
        s = pts[np.abs(pts[:, 2] - z) < band]
        if side:
            s = s[(s[:, 0] - cx) * side > 0.01 * H]
        if xmin is not None:
            s = s[np.abs(s[:, 0] - cx) >= xmin]
        if xmax is not None:
            s = s[np.abs(s[:, 0] - cx) <= xmax]
        return s

    # Torso edge: going out from the middle, the first gap at chest height.
    chest = pts[(pts[:, 2] > zr(0.60)) & (pts[:, 2] < zr(0.70))]
    torso_half = {}
    for side in (1, -1):
        xs = np.sort((chest[:, 0] - cx) * side)
        xs = xs[xs > 0]
        groups = clusters(xs, 0.015 * H)
        torso_half[side] = groups[0][1] if groups else 0.12 * H

    # Arms: start at the fingertip (the point furthest out) and walk inwards, following the arm, until it joins the body.
    arms = {}
    for side in (1, -1):
        rel = (pts[:, 0] - cx) * side
        far = rel.max()
        tip_pt = pts[np.argmax(rel)]
        path = []
        prev = tip_pt[2]
        x = far - 0.005 * H
        while x > 0.04 * H:
            s = pts[np.abs(rel - x) < band]
            s = s[s[:, 2] > crotch - 0.05 * H]
            if not len(s):
                break
            groups = clusters(s[:, 2], 0.02 * H)
            g = min(groups, key=lambda g: abs((g[0] + g[1]) / 2 - prev))
            if g[1] - g[0] > 0.14 * H:  # this slice cuts through the body: the arm has joined it
                break
            sel = s[(s[:, 2] >= g[0]) & (s[:, 2] <= g[1])]
            c = sel.mean(0)
            if abs(c[2] - prev) > 0.06 * H:
                break
            path.append(c)
            prev = c[2]
            x -= 0.01 * H
        torso_half[side] = x
        if len(path) < 5:
            raise SystemExit('Could not follow the arms. Roar Rig needs arms held away from the body (T-pose or A-pose).')
        path = path[::-1]
        path = np.array(path)
        tip = np.array([tip_pt[0], path[-1][1], path[-1][2]])
        # Joint lengths along the path.
        seg = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
        total = seg[-1]
        at = lambda d: path[np.searchsorted(seg, np.clip(d, 0, total), side='left').clip(0, len(path) - 1)]
        shoulder_off = 0.035 * H  # the arm bone starts a little inside the torso edge
        shoulder = path[0].copy()
        shoulder[0] -= side * shoulder_off
        hand_len = 0.105 * H
        wrist = at(total - hand_len)
        elbow = (shoulder + wrist) / 2
        elbow = at(np.linalg.norm(elbow - path[0]))
        # How far below horizontal the arm points (0 = T-pose, 45 = A-pose).
        v = wrist - shoulder
        droop = math.degrees(math.atan2(-v[2], abs(v[0])))
        arms[side] = dict(shoulder=shoulder, elbow=elbow, wrist=wrist, tip=tip, droop=droop)
    pose = 'T-pose' if max(a['droop'] for a in arms.values()) < 25 else 'A-pose'
    for side, a in arms.items():
        if a['droop'] > 60 or a['droop'] < -20:
            warnings.append(f"The {'left' if side == 1 else 'right'} arm points {a['droop']:.0f}° below the shoulder: Roar Rig works best with a T-pose or an A-pose.")

    # Legs.
    legs = {}
    for side in (1, -1):
        def centre(z):
            s = ring(z, side)
            s = s[(s[:, 0] - cx) * side < torso_half[side] + 0.05 * H]
            return s.mean(0) if len(s) else None
        hip_z = crotch + 0.035 * H
        hip = centre(crotch - 0.02 * H)
        hip[2] = hip_z
        ankle = centre(zr(0.055))
        foot = pts[(pts[:, 2] < zr(0.06)) & ((pts[:, 0] - cx) * side > 0)]
        toe_y = foot[:, 1].min()  # the front of the foot
        ankle_lo = centre(zr(0.045)) if centre(zr(0.045)) is not None else ankle
        ankle = np.array([ankle_lo[0], ankle_lo[1] * 0.5 + foot[:, 1].mean() * 0.5 + 0.03 * H, zr(0.05)])
        knee = centre((hip_z + ankle[2]) / 2)
        knee[1] -= 0.005 * H  # a tiny bend forward helps knees fold the right way
        ball = np.array([ankle[0], ankle[1] + (toe_y - ankle[1]) * 0.7, zr(0.015)])
        toe = np.array([ankle[0], toe_y, zr(0.015)])
        legs[side] = dict(hip=hip, knee=knee, ankle=ankle, ball=ball, toe=toe)

    # Neck and head: the narrowest part between the shoulders and the top.
    top = hi[2]
    shoulder_z = max(a['shoulder'][2] for a in arms.values())
    best, neck_z = 1e9, zr(0.86)
    for z in np.arange(shoulder_z + 0.02 * H, zr(0.95), 0.005 * H):
        s = ring(z)
        s = s[np.abs(s[:, 0] - cx) < 0.15 * H]
        if len(s) > 3:
            w = s[:, 0].max() - s[:, 0].min()
            if w < best:
                best, neck_z = w, z
    mid = lambda z: (lambda s: s.mean(0) if len(s) else np.array([cx, 0, z]))(ring(z)[np.abs(ring(z)[:, 0] - cx) < 0.1 * H])
    hips = np.array([cx, mid(crotch + 0.04 * H)[1], crotch + 0.04 * H])
    # People's legs meet at about half their height. Far lower or higher means the legs could not be told apart
    # (for example very thick legs that touch, or a long coat): the joints below would be in the wrong places.
    crotch_share = (crotch - zr(0)) / H
    if not 0.38 <= crotch_share <= 0.60:
        warnings.append(f'The legs seem to meet at {crotch_share:.0%} of the height (people: about 50%). If the legs touch each other '
                        '(thick legs, a long coat or skirt), knees and hips will be in the wrong place: model a small gap between the legs.')
    neck = mid(neck_z); neck[0] = cx
    neck_base = mid(shoulder_z - 0.02 * H); neck_base[0] = cx; neck_base[2] = min(shoulder_z, neck_z - 0.03 * H)
    head = mid(neck_z + 0.03 * H); head[0] = cx
    head_top = np.array([cx, head[1], top])
    return dict(height=float(H), pose=pose, crotch=float(crotch), centre_x=cx, arms=arms, legs=legs,
                hips=hips, neck_base=neck_base, neck=neck, head=head, head_top=head_top)


# ---------------------------------------------------------------- skeleton

def refine_limbs(body, path):
    """Use corrected landmarks in the same Blender coordinates as the report."""
    with open(path, encoding='utf-8') as stream:
        edits = json.load(stream)
    if not isinstance(edits, dict):
        raise SystemExit('Expected a JSON object of limb landmarks.')
    for label, xyz in edits.items():
        side, _, joint = label.partition('_')
        if side not in ('left','right') or joint not in ('shoulder','elbow','wrist','tip','hip','knee','ankle','ball','toe'):
            raise SystemExit('Unknown limb landmark: '+label)
        if not isinstance(xyz, list) or len(xyz) != 3 or not all(type(v) in (int,float) and math.isfinite(v) for v in xyz):
            raise SystemExit('Expected three finite coordinates for '+label)
        sign = 1 if side == 'left' else -1
        limb = body['arms'][sign] if joint in body['arms'][sign] else body['legs'][sign]
        point = np.array(xyz, dtype=float)
        if np.linalg.norm(point-limb[joint]) > .25*body['height']:
            raise SystemExit('Landmark is too far from the automatic fit: '+label)
        limb[joint] = point
    for sign in (1,-1):
        arm = body['arms'][sign]
        for limb, names in [(arm, ('shoulder','elbow','wrist','tip')),
                            (body['legs'][sign], ('hip','knee','ankle','ball','toe'))]:
            for a,b in zip(names,names[1:]):
                if np.linalg.norm(limb[a]-limb[b]) < body['height']*1e-4:
                    raise SystemExit('Coincident landmarks: '+a+' and '+b)
        v = arm['wrist'] - arm['shoulder']
        arm['droop'] = math.degrees(math.atan2(-v[2], abs(v[0])))


def quadruped(points):
    """Standing animal in Blender space, front at -Y. Locate the four paws independently."""
    lo, hi = points.min(axis=0), points.max(axis=0)
    height = hi[2] - lo[2]
    if height <= 0:
        raise SystemExit('Expected a standing quadruped.')
    feet = points[points[:, 2] < lo[2] + height * .18]
    if len(feet) < 16:
        raise SystemExit('Cannot locate four paws.')
    centre = (feet.min(axis=0) + feet.max(axis=0)) / 2
    legs = {}
    for side, sx in [('Left', 1), ('Right', -1)]:
        for end, sy in [('Front', -1), ('Hind', 1)]:
            region = feet[((feet[:, 0]-centre[0])*sx > 0) & ((feet[:, 1]-centre[1])*sy > 0)]
            if len(region) < 4:
                raise SystemExit('Cannot locate the ' + side + end + ' paw.')
            x, y, _ = np.median(region, axis=0)
            ankle = np.array([x, y, lo[2]+height*.09])
            root = np.array([x, y, lo[2]+height*.62])
            knee = (root+ankle)/2 + np.array([0, -sy*.07*height, 0])
            legs[side+end] = [root, knee, ankle, ankle+[0, -.09*height, -.06*height]]
    hips, chest = [np.mean([legs[s+k][0] for s in ('Left','Right')], axis=0) for k in ('Hind','Front')]
    if hips[1]-chest[1] < height*.2:
        raise SystemExit('Front and hind paws are too close.')
    head = chest + [0, -.16*height, .18*height]
    return dict(height=height, pose='Quadruped', hips=hips, chest=chest, head=head, paws=legs)


def build_animal(b, bone):
    hips, chest, head = b['hips'], b['chest'], b['head']
    middle = (hips+chest)/2
    bone('Hips', hips, middle, roll_up=(0,0,1))
    bone('Spine', middle, chest, 'Hips', True, roll_up=(0,0,1))
    bone('Neck', chest, head, 'Spine', True)
    bone('Head', head, head+[0,-.22*b['height'],0], 'Neck', True, roll_up=(0,0,1))
    for name, (root, knee, ankle, toe) in b['paws'].items():
        bone(name+'Upper', root, knee, 'Spine' if 'Front' in name else 'Hips')
        bone(name+'Lower', knee, ankle, name+'Upper', True)
        bone(name+'Paw', ankle, toe, name+'Lower', True, roll_up=(0,0,1))


def build_digits(bone, name, wrist, tip):
    # Fit a five-ray template to the detected wrist and hand direction.
    d = tip-wrist
    spread = np.array([0, np.linalg.norm(d), 0])
    for i, (finger, length) in enumerate(zip(('Thumb','Index','Middle','Ring','Pinky'), (.67,.96,1,.93,.79))):
        base = wrist + d*(.24 if not i else .47) + spread*(i-2)*.095
        end = wrist + d*length + spread*(i-2)*(.17 if not i else .115)
        parent = name+'Hand'
        start = base
        for k, t in enumerate((.44,.76,1), 1):
            joint = name+'Hand'+finger+str(k)
            stop = base + (end-base)*t
            bone(joint, start, stop, parent, k>1, roll_up=(0,0,1))
            parent, start = joint, stop


def build_skeleton(b, fingers=False):
    arm_data = bpy.data.armatures.new('Armature')
    rig = bpy.data.objects.new('Armature', arm_data)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm_data.edit_bones
    V = lambda a: Vector(tuple(float(x) for x in a))

    def bone(name, head, tail, parent=None, connect=False, deform=True, roll_up=None):
        e = eb.new(P + name)
        e.head, e.tail = V(head), V(tail)
        if parent:
            e.parent = eb[P + parent]
            e.use_connect = connect
        e.use_deform = deform
        # Point every bone's "up" (Z) the same way so rotations are tidy: forward (-Y) for limbs, back for the spine.
        e.align_roll(Vector(roll_up) if roll_up else Vector((0, -1, 0)))
        return e

    if 'paws' in b:
        build_animal(b, bone)
        bpy.ops.object.mode_set(mode='OBJECT')
        return rig
    H = b['height']
    hips, nb, neck, head, top = b['hips'], b['neck_base'], b['neck'], b['head'], b['head_top']
    sp = [hips + (nb - hips) * f for f in (0.0, 0.3, 0.6, 0.85)]
    bone('Hips', sp[0], sp[1])
    bone('Spine', sp[1], sp[2], 'Hips', True)
    bone('Spine1', sp[2], sp[3], 'Spine', True)
    bone('Spine2', sp[3], nb, 'Spine1', True)
    bone('Neck', nb, neck + (head - neck) * 0.4, 'Spine2', True)
    bone('Head', neck + (head - neck) * 0.4, top - np.array([0, 0, 0.0001]), 'Neck', True)
    bone('HeadTop_End', top - np.array([0, 0, 0.0001]), top + np.array([0, 0, 0.05 * H]), 'Head', True, deform=False)
    for side, nm in ((1, 'Left'), (-1, 'Right')):
        a = b['arms'][side]
        clav_start = nb + np.array([side * 0.02 * H, 0, -0.01 * H])
        bone(nm + 'Shoulder', clav_start, a['shoulder'], 'Spine2', roll_up=(0, 0, 1))
        bone(nm + 'Arm', a['shoulder'], a['elbow'], nm + 'Shoulder', True, roll_up=(0, 0, 1))
        bone(nm + 'ForeArm', a['elbow'], a['wrist'], nm + 'Arm', True, roll_up=(0, 0, 1))
        palm = a['wrist'] + .47*(a['tip']-a['wrist']) if fingers else a['tip']
        bone(nm + 'Hand', a['wrist'], palm, nm + 'ForeArm', True, roll_up=(0, 0, 1))
        if fingers:
            build_digits(bone, nm, a['wrist'], a['tip'])
        l = b['legs'][side]
        bone(nm + 'UpLeg', l['hip'], l['knee'], 'Hips')
        bone(nm + 'Leg', l['knee'], l['ankle'], nm + 'UpLeg', True)
        bone(nm + 'Foot', l['ankle'], l['ball'], nm + 'Leg', True, roll_up=(0, 0, 1))
        bone(nm + 'ToeBase', l['ball'], l['toe'], nm + 'Foot', True, roll_up=(0, 0, 1))
        bone(nm + 'Toe_End', l['toe'], l['toe'] + np.array([0, -0.03 * H, 0]), nm + 'ToeBase', True, deform=False, roll_up=(0, 0, 1))
    bpy.ops.object.mode_set(mode='OBJECT')
    return rig


# ---------------------------------------------------------------- skin

def weight_digits(mesh, rig):
    """Redistribute only existing hand weights around the phalanges on small meshes."""
    for side in ('Left', 'Right'):
        prefix = P + side + 'Hand'
        parts = [b for b in rig.data.bones if b.name.startswith(prefix)]
        if len(parts) == 1:
            continue
        indices = {mesh.vertex_groups[b.name].index for b in parts}
        palm = rig.data.bones[prefix]
        radius = palm.length * .25
        mids = [(mesh.vertex_groups[b.name], (b.head_local+b.tail_local)*.5) for b in parts]
        for v in mesh.data.vertices:
            total = sum(g.weight for g in v.groups if g.group in indices)
            if total < .01:
                continue
            nearest = sorted(((g, (v.co-mid).length_squared) for g,mid in mids), key=lambda pair:pair[1])[:4]
            weights = [(g, 1/(d+radius**2)**2) for g,d in nearest]
            scale = total/sum(w for _,w in weights)
            for i in indices:
                mesh.vertex_groups[i].remove([v.index])
            for g,w in weights:
                g.add([v.index], w*scale, 'REPLACE')


def skin(meshes, rig, notes):
    bpy.ops.object.select_all(action='DESELECT')
    for m in meshes:
        m.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    deform = [b for b in rig.data.bones if b.use_deform]
    fixed = 0
    for m in meshes:
        bpy.ops.object.select_all(action='DESELECT')
        m.select_set(True)
        bpy.context.view_layer.objects.active = m
        groups = {g.index: g.name for g in m.vertex_groups}
        # Points with no weight at all (bone heat can miss some): give them to the nearest bone.
        idx_of = {g.name: g.index for g in m.vertex_groups}
        for name in (b.name for b in deform):
            if name not in idx_of:
                idx_of[name] = m.vertex_groups.new(name=name).index
        segs = [(b.name, Vector(b.head_local), Vector(b.tail_local)) for b in deform]
        for v in m.data.vertices:
            if sum(g.weight for g in v.groups if g.group in groups and groups[g.group].startswith(P)) > 1e-4:
                continue
            best, bname = 1e9, None
            for name, h, t in segs:
                d = t - h
                k = max(0.0, min(1.0, (v.co - h).dot(d) / max(d.length_squared, 1e-12)))
                dist = (v.co - (h + d * k)).length
                if dist < best:
                    best, bname = dist, name
            m.vertex_groups[bname].add([v.index], 1.0, 'REPLACE')
            fixed += 1
        if rig.data.bones.get(P+'Spine2'):
            spine_share(m, rig)
            weight_digits(m, rig)
        else:
            # Soften abrupt shoulder and hip joins before limiting the influences.
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="SELECT")
            bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=.65, repeat=4)
            bpy.ops.object.mode_set(mode="OBJECT")
        bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
        bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
    if fixed:
        notes.append(f'{fixed} points had no weight from bone heat and were given to the nearest bone.')
    return fixed


SPINE = ['Hips', 'Spine', 'Spine1', 'Spine2']


def spine_share(m, rig):
    """Bone heat often gives the middle of a straight spine to just one or two bones. Share each point's spine weight
    smoothly between Hips, Spine, Spine1 and Spine2 by its height, so the back bends evenly."""
    bones = [rig.data.bones[P + n] for n in SPINE]
    mids = [(b.head_local.z + b.tail_local.z) / 2 for b in bones]
    groups = [m.vertex_groups.get(P + n) or m.vertex_groups.new(name=P + n) for n in SPINE]
    gi = {g.index: k for k, g in enumerate(groups)}
    for v in m.data.vertices:
        total = sum(g.weight for g in v.groups if g.group in gi)
        if total <= 1e-5:
            continue
        z = v.co.z
        w = [0.0] * 4
        if z <= mids[0]:
            w[0] = 1
        elif z >= mids[-1]:
            w[-1] = 1
        else:
            for k in range(3):
                if mids[k] <= z <= mids[k + 1]:
                    f = (z - mids[k]) / max(mids[k + 1] - mids[k], 1e-9)
                    f = f * f * (3 - 2 * f)
                    w[k], w[k + 1] = 1 - f, f
        for k, g in enumerate(groups):
            if w[k] * total > 1e-5:
                g.add([v.index], w[k] * total, 'REPLACE')
            else:
                g.remove([v.index])


# ---------------------------------------------------------------- animation and tests

def turn(pb, axis_world, degrees):
    """Rotate a pose bone by an angle about an axis given in armature space."""
    rest = pb.bone.matrix_local.to_3x3()
    local = (rest.inverted() @ Vector(axis_world)).normalized()
    pb.rotation_mode = 'QUATERNION'
    pb.rotation_quaternion = Quaternion(local, math.radians(degrees)) @ pb.rotation_quaternion


def reset(rig):
    for pb in rig.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = Quaternion()
        pb.location = (0, 0, 0)


def pose_bone(rig, name):
    return rig.pose.bones[P + name]


ARM_DOWN = {1: (0, 1, 0), -1: (0, -1, 0)}  # rotating about these lowers the left / right arm


def set_pose(rig, b, spec):
    reset(rig)
    for name, axis, deg in spec:
        turn(pose_bone(rig, name), axis, deg)
    bpy.context.view_layer.update()


def bend_poses(b):
    if 'paws' in b:
        return {name: [(name+'Upper', (1,0,0), 22), (name+'Lower', (1,0,0), -35)] for name in b['paws']}
    droop = {s: b['arms'][s]['droop'] for s in (1, -1)}
    down = lambda s: 70 - droop[s]  # arms down to the sides
    return {
        'arms down': [('LeftArm', ARM_DOWN[1], down(1)), ('RightArm', ARM_DOWN[-1], down(-1))],
        'elbows bent': [('LeftForeArm', (0, 0, 1), 100), ('RightForeArm', (0, 0, -1), 100)],
        'leg forward, knee bent': [('LeftUpLeg', (1, 0, 0), 70), ('LeftLeg', (1, 0, 0), -90)],
        'twist and nod': [('Spine1', (0, 0, 1), 30), ('Neck', (1, 0, 0), 25), ('Head', (0, 0, 1), 30)],
        'reach up': [('LeftArm', ARM_DOWN[1], -70 - droop[1]), ('LeftShoulder', ARM_DOWN[1], -15)],
    }


def deformation_test(meshes, rig, b):
    """Bend joints hard and measure how much the surface stretches (edge length after / before)."""
    deps = bpy.context.evaluated_depsgraph_get()
    rest_len = {}
    reset(rig); bpy.context.view_layer.update()
    for m in meshes:
        e = np.array([[ed.vertices[0], ed.vertices[1]] for ed in m.data.edges])
        ev = m.evaluated_get(deps).to_mesh()
        co = np.array([v.co[:] for v in ev.vertices])
        m.evaluated_get(deps).to_mesh_clear()
        rest_len[m.name] = (e, np.linalg.norm(co[e[:, 0]] - co[e[:, 1]], axis=1) + 1e-9)
    out = {}
    poses = bend_poses(b)
    if rig.data.bones.get(P+'LeftHandIndex1'):
        poses['grip'] = [(bone.name[len(P):], (0,1,0), 20 if 'Left' in bone.name else -20)
                         for bone in rig.data.bones if 'Hand' in bone.name and bone.name[-1].isdigit()]
    for label, spec in poses.items():
        set_pose(rig, b, spec)
        deps = bpy.context.evaluated_depsgraph_get()
        worst, p99, bad = 0.0, 0.0, 0.0
        finite = True
        for m in meshes:
            ev = m.evaluated_get(deps).to_mesh()
            co = np.array([v.co[:] for v in ev.vertices])
            m.evaluated_get(deps).to_mesh_clear()
            finite &= bool(np.isfinite(co).all())
            e, l0 = rest_len[m.name]
            r = np.linalg.norm(co[e[:, 0]] - co[e[:, 1]], axis=1) / l0
            stretch = np.maximum(r, 1 / np.maximum(r, 1e-9))
            worst = max(worst, float(stretch.max()))
            p99 = max(p99, float(np.percentile(stretch, 99)))
            bad = max(bad, float((stretch > 2.0).mean() * 100))
        out[label] = dict(worst=round(worst, 2), p99=round(p99, 2), over_2x_percent=round(bad, 3), finite=finite)
    reset(rig); bpy.context.view_layer.update()
    return out


def check_weights(meshes, rig):
    deform = {b.name for b in rig.data.bones if b.use_deform}
    used = set()
    over4 = badsum = 0
    for m in meshes:
        names = {g.index: g.name for g in m.vertex_groups}
        for v in m.data.vertices:
            ws = [(names[g.group], g.weight) for g in v.groups if names.get(g.group) in deform and g.weight > 1e-6]
            over4 += len(ws) > 4
            badsum += abs(sum(w for _, w in ws) - 1) > 1e-3
            for n, w in ws:
                if w > 0.01:
                    used.add(n)
    return dict(vertices_over_4=over4, sums_not_1=badsum, bones_without_weights=sorted(deform - used))


def add_animations(rig, b):
    """Idle, Walk and Wave, made by keyframing the bones (so every rig can be tried at once)."""
    fps = 30
    bpy.context.scene.render.fps = fps
    rig.animation_data_create()

    def make(name, frames, fn):
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        rig.animation_data.action = act
        for f in range(frames + 1):
            t = f / frames
            reset(rig)
            for bn, axis, deg in fn(t):
                turn(pose_bone(rig, bn), axis, deg)
            for pb in rig.pose.bones:
                pb.keyframe_insert('rotation_quaternion', frame=f + 1)
        return act

    w = lambda t, ph=0: math.sin((t + ph) * 2 * math.pi)
    if 'paws' in b:
        def trot(t):
            for name in b['paws']:
                phase = 0 if name in ('LeftFront', 'RightHind') else .5
                yield name+'Upper', (1,0,0), 22*w(t, phase)
                yield name+'Lower', (1,0,0), (28 if 'Front' in name else -28)*max(0,w(t, phase+.25))
        actions = [make('Idle', 60, lambda t: [('Spine',(1,0,0),1.5*w(t))]), make('Trot', 24, trot)]
    else:
        down = lambda s: 72 - b['arms'][s]['droop']
        idle = make('Idle', 60, lambda t: [
            ('LeftArm', ARM_DOWN[1], down(1)), ('RightArm', ARM_DOWN[-1], down(-1)),
            ('Spine1', (1, 0, 0), 2 * w(t)), ('Head', (0, 0, 1), 4 * w(t, 0.25)), ('Spine', (1, 0, 0), -1.5 * w(t))])
        walk = make('Walk', 30, lambda t: [
            ('LeftArm', ARM_DOWN[1], down(1)), ('RightArm', ARM_DOWN[-1], down(-1)),
            ('LeftArm', (1, 0, 0), -25 * w(t)), ('RightArm', (1, 0, 0), 25 * w(t)),
            ('LeftForeArm', (0, 0, 1), 20), ('RightForeArm', (0, 0, -1), 20),
            ('LeftUpLeg', (1, 0, 0), 30 * w(t)), ('RightUpLeg', (1, 0, 0), -30 * w(t)),
            ('LeftLeg', (1, 0, 0), -35 * max(0, w(t, 0.3))), ('RightLeg', (1, 0, 0), -35 * max(0, w(t, 0.8))),
            ('Spine1', (0, 0, 1), 6 * w(t)), ('Hips', (0, 0, 1), -4 * w(t))])
        wave = make('Wave', 40, lambda t: [
            ('LeftArm', ARM_DOWN[1], down(1)),
            ('RightArm', ARM_DOWN[-1], -60 - b['arms'][-1]['droop']), ('RightForeArm', (0, -1, 0), 50 + 25 * w(t * 2)),
            ('Head', (0, 0, 1), 8 * w(t))])
        actions = [idle, walk, wave]
    for act in actions:
        tr = rig.animation_data.nla_tracks.new()
        tr.name = act.name
        tr.strips.new(act.name, 1, act)
    rig.animation_data.action = None
    reset(rig)
    return [act.name for act in actions]


# ---------------------------------------------------------------- main

def auto(args):
    t0 = time.time()
    warnings, notes = [], []
    meshes, n = load(args.input)
    notes += n
    animal = args.type == 'quadruped'
    if animal and args.landmarks:
        raise SystemExit('--landmarks requires a humanoid')
    if animal and args.fingers:
        raise SystemExit('--fingers requires a humanoid')
    if not animal and not args.keep_facing:
        face_front(meshes, notes)
    if args.height:
        fit_height(meshes, args.height)
        notes.append(f'Scaled to {args.height} m tall, feet on the floor.')
    pts = all_points(meshes)
    b = quadruped(pts) if animal else analyse(pts, warnings)
    if args.landmarks:
        refine_limbs(b, args.landmarks)
        notes.append('Applied manual landmark corrections before skinning.')
    if args.fingers:
        notes.append('Estimated finger positions from wrist and hand length. Inspect individual knuckles.')
    rig = build_skeleton(b, args.fingers)
    skin(meshes, rig, notes)
    weights = check_weights(meshes, rig)
    bends = deformation_test(meshes, rig, b)
    anims = [] if args.no_animations else add_animations(rig, b)
    for label, r in bends.items():
        if not r['finite']:
            warnings.append(f'Bending "{label}" broke the mesh (not-a-number points).')
        elif r['over_2x_percent'] > 1.0:
            warnings.append(f'Bending "{label}" stretches {r["over_2x_percent"]}% of edges to more than twice their length: check the weights there.')
    ok = not weights['vertices_over_4'] and not weights['sums_not_1'] and not weights['bones_without_weights'] and all(r['finite'] for r in bends.values())
    if not ok and not args.force:
        raise SystemExit('Validation failed, nothing saved: ' + json.dumps(weights))
    # glTF prefers the skinned mesh at the top of the tree (the skeleton still moves it).
    for m in meshes:
        mw = m.matrix_world.copy()
        m.parent = None
        m.matrix_world = mw
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=args.output, export_format='GLB', export_skins=True, export_animations=True,
                              export_animation_mode='NLA_TRACKS', export_def_bones=True, use_selection=True)
    j = lambda a: [round(float(x), 4) for x in a]
    report = dict(
        tool='Roar Rig 0.2', rig_type=args.type, fingers=args.fingers, input=os.path.basename(args.input), output=os.path.basename(args.output),
        ok=ok, seconds=round(time.time() - t0, 1), pose=b['pose'], height=round(b['height'], 3),
        vertices=int(sum(len(m.data.vertices) for m in meshes)), bones=len(rig.data.bones), deform_bones=sum(1 for x in rig.data.bones if x.use_deform),
        bone_names='Mixamo (mixamorig:)', animations=anims, weights=weights, bend_test=bends,
        joints={k: j(v[2]) for k,v in b['paws'].items()} if animal else {'hips': j(b['hips']), 'neck': j(b['neck']), 'head_top': j(b['head_top']),
                **{f"{'left' if s == 1 else 'right'}_{k}": j(v) for s in (1, -1) for k, v in b['arms'][s].items() if k != 'droop'},
                **{f"{'left' if s == 1 else 'right'}_{k}": j(v) for s in (1, -1) for k, v in b['legs'][s].items()}},
        warnings=warnings, notes=notes)
    if args.report:
        with open(args.report, 'w') as f:
            json.dump(report, f, indent=2)
    print(json.dumps({k: report[k] for k in ('ok', 'pose', 'bones', 'animations', 'weights', 'warnings', 'seconds')}, indent=2))
    return report


def main():
    argv = sys.argv[1:]
    ap = argparse.ArgumentParser(prog='roar_rig', description='Roar Rig: automatic rigging for humanoids and standing quadrupeds.')
    sub = ap.add_subparsers(dest='cmd', required=True)
    a = sub.add_parser('auto', help='rig a character')
    a.add_argument('input')
    a.add_argument('-o', '--output', required=True)
    a.add_argument('--type', default='humanoid', choices=['humanoid','quadruped'])
    a.add_argument('--landmarks', help='JSON file of corrected humanoid limb coordinates')
    a.add_argument('--fingers', action='store_true', help='estimate 30 finger joints for open hands')
    a.add_argument('--report')
    a.add_argument('--keep-facing', action='store_true', help='do not turn the character to face the front')
    a.add_argument('--height', type=float, help='scale the character to this many metres tall first (for example 1.8)')
    a.add_argument('--no-animations', action='store_true')
    a.add_argument('--force', action='store_true', help='save even if validation fails')
    args = ap.parse_args(argv)
    if args.cmd == 'auto':
        auto(args)


if __name__ == '__main__':
    main()
