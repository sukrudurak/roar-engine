import { movementSettings, movementDefaults } from '../src/animation';
import { CharacterRig, type Actor3D, type Scene3D, type AnimationController } from 'roar-engine/3d';
import { Euler, DEG, Vec3, mat4, quat } from '../src/engine3d/math';
import type { Node3D } from '../src/engine3d/scene';
import type { Clip } from '../src/engine3d/animation';
import type { AnimationProject } from '../src/animation';

type Pose = Record<string, number[]>;
type Context = { player: AnimationController; data: AnimationProject; id: string; clip: () => Clip };
type Edit = (fn: (d: AnimationProject) => void, id?: string, time?: number) => void;
const field = (id: string) => document.getElementById(id) as HTMLInputElement;
const list = (id: string) => document.getElementById(id) as HTMLSelectElement;
const panel = document.getElementById('rigStudio') as HTMLDetailsElement;
const canvas = document.getElementById('joints') as HTMLCanvasElement;
const note = (message: string) => (field('rigNote').textContent = message);
const error = (e: unknown) => note(e instanceof Error ? e.message : String(e));
function triplet(id: string) {
  const box = field(id);
  box.replaceChildren();
  const inputs = [...'XYZ'].map((axis) => {
    const label = document.createElement('label'),
      input = document.createElement('input');
    input.type = 'number';
    input.step = id === 'angles' ? '1' : '0.01';
    label.append(axis, input);
    box.append(label);
    return input;
  });
  return {
    set(v: { x: number; y: number; z: number }) {
      [v.x, v.y, v.z].forEach((n, i) => (inputs[i].value = String(Number(n.toFixed(6)))));
    },
    read() {
      const values = inputs.map((i) => i.valueAsNumber);
      if (!values.every((n) => Number.isFinite(Math.fround(n)))) throw Error('Enter all three coordinates.');
      return new Vec3(...values);
    },
  };
}

function record(d: AnimationProject, id: string, clip: Clip, time: number, nodes: Set<Node3D>) {
  const tracks = (d.tracks ??= []);
  let count = 0;
  clip.tracks.forEach((t, index) => {
    if (!nodes.has(t.node) || t.path === 'scale') return;
    const p = t.node.position;
    const value = t.path === 'rotation' ? [...t.node.currentQuat()] : [p.x, p.y, p.z];
    const cubic = t.interpolation === 'CUBICSPLINE';
    const stride = value.length * (cubic ? 3 : 1);
    const times = Array.from(t.times),
      values = Array.from(t.values);
    const found = times.findIndex((v) => v >= time),
      at = found < 0 ? times.length : found;
    if (times[at] !== time) {
      times.splice(at, 0, time);
      values.splice(at * stride, 0, ...Array(stride).fill(0));
    }
    values.splice(at * stride + (cubic ? value.length : 0), value.length, ...value);
    const old = tracks.findIndex((t) => t.state === id && t.index === index);
    tracks[old < 0 ? tracks.length : old] = {
      state: id,
      index,
      node: t.node.name,
      path: t.path,
      interpolation: t.interpolation,
      times,
      values,
    };
    count++;
  });
  if (!count) throw Error('This clip has no matching rotation or translation tracks.');
  d.version = 3;
  return count;
}

export function rigStudio(scene: Scene3D, actor: Actor3D, context: () => Context, edit: Edit) {
  const rig = new CharacterRig(actor);
  const names = new Set(rig.bones);
  const nodes = new Map<string, Node3D>();
  actor.obj.traverse((n) => {
    if (names.has(n.name)) nodes.set(n.name, n);
  });
  const capture = (): Pose =>
    Object.fromEntries(
      [...nodes].map(([key, n]) => [key, [n.position.x, n.position.y, n.position.z, ...n.currentQuat()]]),
    );
  const rest = capture();
  const limits = new Map<string, number>();
  const angles = triplet('angles'),
    offsets = triplet('offsets'),
    goal = triplet('goal');
  const buttons = new Map<string, HTMLButtonElement>(),
    mask = new Map<string, HTMLInputElement>();
  const tree = field('boneTree');
  tree.replaceChildren();
  let name = rig.bones.find((n) => n.endsWith('LeftHand')) ?? rig.bones[0];
  let target = new Vec3();
  const current = () => nodes.get(name)!;
  const direct = () => {
    const mid = current().parent,
      root = mid?.parent;
    return mid && root && nodes.has(mid.name) && nodes.has(root.name) ? [root.name, mid.name, name] : [];
  };
  function pause() {
    const { player, id, data } = context();
    if (!Object.prototype.hasOwnProperty.call(data.states, id)) throw Error('Select a clip state first.');
    if (player.state !== id) player.play(id).pause().seek(0);
    else player.pause();
    field('pause').textContent = 'Resume';
  }
  function centre() {
    target.copy(rig.position(name));
    goal.set(target);
  }
  function select(key: string) {
    name = key;
    const node = current();
    for (const [n, b] of buttons) b.setAttribute('aria-pressed', String(n === name));
    field('jointName').textContent = name;
    const r = quat.toEuler(node.currentQuat(), new Euler());
    angles.set(new Vec3(r.x, r.y, r.z).scale(1 / DEG));
    offsets.set(node.position);
    field('limit').value = String(limits.get(name) ?? 180);
    field('chain').textContent = direct().join(' → ') || 'Select a joint with two parent bones.';
    field('reach').disabled = !direct().length;
    centre();
  }
  for (const [key, node] of nodes) {
    const line = document.createElement('div'),
      b = document.createElement('button'),
      tick = document.createElement('input');
    tick.type = 'checkbox';
    tick.setAttribute('aria-label', 'Mask ' + key);
    let depth = 0;
    for (let p = node.parent; p; p = p.parent) if (names.has(p.name)) depth++;
    line.style.paddingLeft = depth * 10 + 'px';
    b.textContent = key.split(':').pop()!;
    b.title = key;
    b.onclick = () => {
      try {
        pause();
        select(key);
      } catch (e) {
        error(e);
      }
    };
    line.append(tick, b);
    tree.append(line);
    mask.set(key, tick);
    buttons.set(key, b);
  }
  function apply(pose: Pose) {
    if (!pose || Object.keys(pose).length !== nodes.size) throw Error('Choose a pose for this skeleton.');
    for (const key of nodes.keys()) {
      const v = pose[key];
      if (
        !Array.isArray(v) ||
        v.length !== 7 ||
        !v.every((n) => typeof n === 'number' && Number.isFinite(Math.fround(n))) ||
        Math.abs(Math.hypot(...v.slice(3)) - 1) > 0.001
      )
        throw Error('Invalid pose for ' + key);
    }
    pause();
    for (const [key, n] of nodes) {
      const v = pose[key];
      n.position.set(v[0], v[1], v[2]);
      n.quaternion.set(v.slice(3));
      n.useQuaternion = true;
    }
    select(name);
  }
  function action(id: string, fn: () => void) {
    field(id).onclick = () => {
      try {
        fn();
      } catch (e) {
        error(e);
      }
    };
  }
  action('poseFrame', () => {
    pause();
    select(name);
    note('Editing the selected clip. Record changes before resuming.');
  });
  action('applyBone', () => {
    const r = angles.read(),
      p = offsets.read(),
      limit = field('limit').valueAsNumber;
    if (!(limit >= 0 && limit <= 180)) throw Error('Enter an angle limit from 0 to 180 degrees.');
    pause();
    limits.set(name, limit);
    const bound = (n: number) => Math.max(-limit, Math.min(n, limit));
    rig.setRotation(name, bound(r.x), bound(r.y), bound(r.z));
    current().position.copy(p);
    select(name);
    note('Applied local transform within the manual rotation limit.');
  });
  action('rest', () => {
    apply(rest);
    note('Rest pose restored.');
  });
  action('mirror', () => {
    const source = capture();
    const mirrored = Object.fromEntries(
      [...nodes.keys()].map((key) => {
        const peer = key.replace(/Left|Right/, (s) => (s === 'Left' ? 'Right' : 'Left'));
        const [x, y, z, qx, qy, qz, qw] = source[nodes.has(peer) ? peer : key];
        return [key, [-x, y, z, qx, -qy, -qz, qw]];
      }),
    );
    apply(mirrored);
    note('Mirrored local X and swapped Left and Right bone names.');
  });
  action('centreTarget', centre);
  field('goal').oninput = () => {
    try {
      target = goal.read();
    } catch {}
  };
  action('reach', () => {
    const [a, b, c] = direct();
    target = goal.read();
    pause();
    const reached = rig.reach(a, b, c, target);
    const point = target.clone();
    select(name);
    target = point;
    goal.set(point);
    note(reached ? 'Target reached.' : 'Target beyond reach. Showing the nearest pose.');
  });
  action('savePose', () => {
    const a = document.createElement('a');
    a.download = 'roar-pose.json';
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify({ format: 'roar-pose-1', bones: capture() })], { type: 'application/json' }),
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  action('loadPose', () => field('poseFile').click());
  field('poseFile').onchange = async () => {
    const file = field('poseFile').files?.[0];
    field('poseFile').value = '';
    if (!file) return;
    try {
      if (file.size > 4194304) throw Error('Pose file too large.');
      const pose = JSON.parse(await file.text());
      if (pose.format !== 'roar-pose-1' || !actor.alive) throw Error('Choose a Roar pose file.');
      apply(pose.bones);
      note('Pose loaded.');
    } catch (e) {
      error(e);
    }
  };
  action('recordPose', () => {
    const { id, player, clip, data } = context();
    if (player.state !== id || !player.paused) throw Error('Pause the selected clip before recording.');
    if (Object.keys(data.layers ?? {}).length)
      throw Error('Remove active layers before recording a base pose.');
    const time = Math.fround(player.time);
    edit(
      (d) => {
        const count = record(d, id, clip(), time, new Set(nodes.values()));
        note('Pose sampled on ' + count + ' channels at ' + time.toFixed(3) + ' s.');
      },
      id,
      time,
    );
  });
  action('applyMask', () => {
    const bones = [...mask].filter(([, v]) => v.checked).map(([n]) => n);
    const weight = field('weight').valueAsNumber;
    if (!bones.length || !(weight >= 0 && weight <= 1))
      throw Error('Tick bones and set a weight from 0 to 1.');
    edit((d) => {
      (d.layers ??= {}).Studio = {
        bones,
        clip: list('maskClip').value,
        weight,
        descendants: field('children').checked,
      };
    });
  });
  action('clearMask', () =>
    edit((d) => {
      if (d.layers) delete d.layers.Studio;
    }),
  );
  let donor: Actor3D | undefined;
  field('transfer').disabled = true;
  list('sourceClip').replaceChildren();
  action('source', () => field('donor').click());
  field('donor').onchange = async () => {
    const file = field('donor').files?.[0];
    field('donor').value = '';
    if (!file) return;
    const url = URL.createObjectURL(file);
    document.body.inert = true;
    try {
      const next = await scene.model(url + '#.glb');
      next.obj.visible = false;
      if (!next.animations.length || !new CharacterRig(next).bones.length) {
        next.destroy();
        throw Error('Choose an animated skinned GLB.');
      }
      donor?.destroy();
      donor = next;
      list('sourceClip').replaceChildren(...next.animations.map((n) => new Option(n, n)));
      field('transfer').disabled = false;
      note('Source loaded. Choose a clip and a unique name.');
    } catch (e) {
      error(e);
    } finally {
      URL.revokeObjectURL(url);
      document.body.inert = false;
    }
  };
  action('transfer', () => {
    const key = field('transferName').value.trim(),
      { data } = context();
    if (
      !donor ||
      !key ||
      key.length > 256 ||
      Object.prototype.hasOwnProperty.call(data.states, key) ||
      Object.prototype.hasOwnProperty.call(data.trees ?? {}, key)
    )
      throw Error('Enter a unique clip name.');
    rig.retargetFrom(new CharacterRig(donor), list('sourceClip').value, { name: key });
    edit(
      (d) => {
        d.states = { ...d.states, [key]: { clip: key } };
      },
      key,
      0,
    );
    note('Transferred ' + key + '. Keep the source GLB to recreate the clip.');
  });
  const vp = mat4.create(),
    inverse = mat4.create();
  const dots = new Map<string, Vec3>();
  const ctx = canvas.getContext('2d')!;
  function project(v: Vec3) {
    const p = v.applyMat4(vp);
    p.x = ((1 + p.x) * canvas.width) / 2;
    p.y = ((1 - p.y) * canvas.height) / 2;
    return p;
  }
  function paint() {
    if (canvas.hidden) return;
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.clearRect(0, 0, w, h);
    const cam = scene.camera.cam;
    mat4.multiply(vp, cam.projection, cam.view);
    dots.clear();
    for (const [key, n] of nodes) {
      const p = project(n.worldPosition());
      if (Math.abs(p.z) <= 1) dots.set(key, p);
    }
    ctx.strokeStyle = '#74e6c2';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const [key, p] of dots) {
      const parent = dots.get(nodes.get(key)!.parent?.name ?? '');
      if (parent) {
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(parent.x, parent.y);
      }
    }
    ctx.stroke();
    for (const [key, p] of dots) {
      ctx.fillStyle = key === name ? '#fff' : mask.get(key)?.checked ? '#c69aff' : '#74e6c2';
      ctx.beginPath();
      ctx.arc(p.x, p.y, key === name ? 5 : 3, 0, Math.PI * 2);
      ctx.fill();
    }
    if (direct().length) {
      const p = project(target.clone());
      ctx.strokeStyle = '#ffbf57';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  canvas.onpointerdown = (e) => {
    try {
      const distance = (p: Vec3) => Math.hypot(p.x - e.offsetX, p.y - e.offsetY);
      const point = project(target.clone());
      if (direct().length && distance(point) < 12 && mat4.invert(inverse, vp)) {
        pause();
        canvas.setPointerCapture(e.pointerId);
        canvas.onpointermove = (m) => {
          target
            .set((2 * m.offsetX) / canvas.width - 1, 1 - (2 * m.offsetY) / canvas.height, point.z)
            .applyMat4(inverse);
          goal.set(target);
        };
        canvas.onlostpointercapture = () => (canvas.onpointermove = null);
        return;
      }
      const hit = [...dots].sort((a, b) => distance(a[1]) - distance(b[1]))[0];
      if (hit && distance(hit[1]) < 14) {
        pause();
        select(hit[0]);
        buttons.get(name)?.scrollIntoView({ block: 'nearest' });
      }
    } catch (e) {
      error(e);
    }
  };
  field('viewControls').oninput = () => {
    const angle = field('orbit').valueAsNumber * DEG,
      d = field('distance').valueAsNumber,
      h = field('height').valueAsNumber;
    scene.camera.moveTo(d * Math.sin(angle), h + 0.42, d * Math.cos(angle)).lookAt(0, h, 0);
  };
  const movement = field('movementFields');
  movement.replaceChildren();
  const labels: Record<keyof typeof movementDefaults, string> = {
    acceleration: 'Acceleration',
    braking: 'Braking',
    turnRate: 'Turn °/s',
    stepHeight: 'Step m',
    slope: 'Slope °',
    jumpHeight: 'Jump m',
    strideScale: 'Stride scale',
    footLock: 'Lock feet',
    weight: 'Pose blend',
    breaths: 'Breaths/min',
  };
  const controls = Object.entries(labels).map(([key, label]) => {
    const wrap = document.createElement('label'),
      input = document.createElement('input');
    input.id = 'move-' + key;
    input.type = key === 'footLock' ? 'checkbox' : 'number';
    if (input.type === 'number') input.step = 'any';
    wrap.append(label, input);
    movement.append(wrap);
    return { key: key as keyof typeof movementDefaults, input };
  });
  action('applyMovement', () => {
    const settings = movementSettings(
      Object.fromEntries(
        controls.map(({ key, input }) => [
          key,
          input.type === 'checkbox' ? input.checked : input.valueAsNumber,
        ]),
      ),
    );
    edit((d) => {
      d.locomotion = settings;
    });
    note('Movement settings applied. Save JSON to test them in Roar Rig.');
  });
  action('defaultMovement', () =>
    edit((d) => {
      d.locomotion = movementSettings();
    }),
  );
  function refresh() {
    const settings = movementSettings(context().data.locomotion);
    for (const { key, input } of controls) {
      const value = settings[key];
      if (typeof value === 'boolean') input.checked = value;
      else input.valueAsNumber = value;
    }
    const { data } = context(),
      layer = data.layers?.Studio;
    list('maskClip').replaceChildren(...actor.animations.map((n) => new Option(n, n)));
    if (layer) list('maskClip').value = layer.clip;
    field('children').checked = layer?.descendants ?? true;
    field('weight').value = String(layer?.weight ?? 1);
    for (const [n, box] of mask) box.checked = layer?.bones.includes(n) ?? false;
    if (name) select(name);
  }
  function toggle() {
    canvas.hidden = !panel.open || !name;
    field('viewControls').hidden = canvas.hidden;
    if (!canvas.hidden) {
      try {
        pause();
        select(name);
        note('Select a bone or drag the gold target. Record before changing time or resuming.');
      } catch (e) {
        error(e);
      }
    }
  }
  panel.hidden = !name;
  panel.ontoggle = toggle;
  scene.game.afterRender.add(paint);
  return {
    refresh,
    toggle,
    sync() {
      if (panel.open && name) select(name);
    },
    dispose() {
      scene.game.afterRender.delete(paint);
      donor?.destroy();
    },
  };
}
