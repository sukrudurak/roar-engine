import { rigStudio } from './pose';
import { curve, snap } from './curve';
import { sample } from '../src/engine3d/animation';
import {
  Game3D,
  Scene3D,
  type Actor3D,
  type AnimationController,
  type AnimationTransition,
} from 'roar-engine/3d';
import {
  prepareAnimationProject,
  readAnimationProject,
  saveAnimationProject,
  type AnimationProject,
  type AnimationTrackEdit,
} from '../src/animation';

const el = (id: string) => document.getElementById(id)!;
const field = (id: string) => el(id) as HTMLInputElement;
const main = document.querySelector('main')!;
const initial: AnimationProject = {
  version: 1,
  entry: 'Idle',
  states: { Idle: { clip: 'Idle' }, Walk: { clip: 'Walk' }, Wave: { clip: 'Wave', loop: false } },
  positions: { Idle: { x: 64, y: 56 }, Walk: { x: 445, y: 56 }, Wave: { x: 255, y: 252 } },
  machine: {
    parameters: { speed: 0 },
    transitions: [
      { from: ['Idle', 'Walk'], to: 'Wave', trigger: 'Greet' },
      { from: 'Idle', to: 'Walk', when: [{ parameter: 'speed', op: '>', value: 0 }] },
      { from: 'Walk', to: 'Idle', when: [{ parameter: 'speed', op: '<=', value: 0 }] },
      { from: 'Wave', to: 'Walk', finished: true, when: [{ parameter: 'speed', op: '>', value: 0 }] },
      { from: 'Wave', to: 'Idle', finished: true },
    ],
  },
};
let data = initial,
  actor: Actor3D,
  player: AnimationController,
  selected = 'Idle';
const past: AnimationProject[] = [],
  future: AnimationProject[] = [];
const nodes = new Map<string, HTMLButtonElement>();
const msg = (text: string, error = false) => {
  el('status').textContent = text;
  el('status').classList.toggle('error', error);
};
const problem = (e: unknown) => msg(e instanceof Error ? e.message : String(e), true);
const rules = (d: AnimationProject) => [...(d.machine?.transitions ?? [])];
const names = () => [...Object.keys(data.states), ...Object.keys(data.trees ?? {})];
function btn(text: string, fn: () => void) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.onclick = fn;
  return b;
}
function choices(s: HTMLSelectElement, values: string[], current?: string) {
  s.replaceChildren(...values.map((v) => new Option(v || 'None', v)));
  if (current !== undefined) s.value = current;
  return s;
}
const select = (id: string) => el(id) as HTMLSelectElement;
function label(text: string, control: HTMLElement) {
  const l = document.createElement('label');
  l.append(text, control);
  return l;
}
function value(s: string) {
  if (s === 'true' || s === 'false') return s === 'true';
  if (!s.trim() || !Number.isFinite(Number(s))) throw Error('Enter a number, true or false.');
  return Number(s);
}
let studio: ReturnType<typeof rigStudio> | undefined;
let previewScene: Scene3D;
let busy = false;
async function install(
  next: AnimationProject,
  mode: 'edit' | 'undo' | 'redo' | 'initial' | 'restart' = 'edit',
  focus = selected,
  seekTime?: number,
  replacement?: Actor3D,
) {
  if (busy || !actor) return;
  busy = true;
  try {
    const ready = await prepareAnimationProject(replacement ?? actor, next, {
      marker: (m) => {
        el('lastEvent').textContent = m.state + ' · ' + m.name + ' at ' + m.time.toFixed(3) + 's';
      },
    });
    const previous = data;
    if (replacement) {
      actor.destroy();
      actor = replacement;
      past.length = future.length = 0;
      previousState = '';
    }
    if (!studio || replacement) {
      studio?.dispose();
      studio = rigStudio(
        previewScene,
        actor,
        () => ({ id: selected, player, data, clip: () => clipFor(selected) }),
        edit,
      );
    }
    actor.moveTo(0, 0, 0);
    player = ready.start();
    clipFor = ready.clipFor;
    el('lastEvent').textContent = '';
    if (seekTime !== undefined) player.play(focus).pause().seek(Math.fround(seekTime));
    if (mode === 'edit') {
      past.push(previous);
      future.length = 0;
    }
    if (mode === 'undo') {
      past.pop();
      future.push(previous);
    }
    if (mode === 'redo') {
      future.pop();
      past.push(previous);
    }
    if (past.length > 60) past.shift();
    data = next;
    selected = names().includes(focus) ? focus : data.entry;
    render();
    studio.refresh();
    if (replacement) studio.toggle();
    main.inert = false;
    msg(
      mode === 'initial' && !replacement
        ? 'Try Greet or set speed to 1 to walk.'
        : 'Preview ready · ' + Object.keys(data.states).length + ' states',
    );
  } catch (e) {
    problem(e);
  } finally {
    busy = false;
  }
}
function edit(fn: (d: AnimationProject) => void, focus?: string, seekTime?: number) {
  try {
    const d = structuredClone(data);
    fn(d);
    void install(d, 'edit', focus, seekTime);
  } catch (e) {
    problem(e);
  }
}
function changeRules(fn: (r: AnimationTransition[]) => void) {
  edit((d) => {
    const r = rules(d);
    fn(r);
    d.machine = { ...d.machine, transitions: r };
  });
}
function edges() {
  const g = el('links');
  g.replaceChildren();
  const link = (from: string, to: string, dashed = false) => {
    const a = nodes.get(from),
      b = nodes.get(to);
    if (!a || !b) return;
    const x = a.offsetLeft + 74,
      y = a.offsetTop + 37,
      u = b.offsetLeft + 74,
      v = b.offsetTop + 37;
    const dx = u - x,
      dy = v - y,
      len = Math.hypot(dx, dy);
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const k = 1 / Math.max(Math.abs(dx) / 80, Math.abs(dy) / 43);
    path.setAttribute(
      'd',
      len > 0
        ? 'M' +
            x +
            ' ' +
            y +
            ' Q' +
            ((x + u) / 2 - (dy * 56) / len) +
            ' ' +
            ((v + y) / 2 + (dx * 56) / len) +
            ' ' +
            (u - dx * k) +
            ' ' +
            (v - dy * k)
        : 'M' + x + ' ' + y + ' c0 -110 115 -90 50 -42',
    );
    path.setAttribute('stroke', '#b6a8fa');
    path.setAttribute('stroke-width', '2');
    path.setAttribute('fill', 'none');
    if (dashed) path.setAttribute('stroke-dasharray', '6 5');
    path.setAttribute('marker-end', 'url(#arrow)');
    g.append(path);
  };
  for (const r of rules(data)) for (const id of [r.from].flat()) link(id, r.to);
  for (const [id, state] of Object.entries(data.states)) if (state.next) link(id, state.next, true);
}
let clipFor: Awaited<ReturnType<typeof prepareAnimationProject>>['clipFor'];
let updateTimeline = () => {};
const scrub = field('scrub');
const trackList = select('track');
let previousState = '';
function timeline(id: string) {
  updateTimeline = () => {};
  const clip = clipFor(id);
  el('timeline').hidden = !clip.tracks.length || !clip.duration;
  if (el('timeline').hidden) return;
  el('target').textContent = id;
  const index = previousState === id ? Math.max(0, trackList.selectedIndex) : 0;
  previousState = id;
  trackList.replaceChildren();
  clip.tracks.forEach((t, i) =>
    trackList.add(new Option((t.node.name || 'Node ' + i) + ' · ' + t.path, String(i))),
  );
  trackList.selectedIndex = Math.min(index, clip.tracks.length - 1);
  trackList.onchange = () => timeline(id);
  const i = trackList.selectedIndex,
    t = clip.tracks[i];
  const ticks = el('ticks'),
    keys = select('keys'),
    markers = select('markers');
  ticks.replaceChildren();
  function tick(phase: number, title: string, flag = false) {
    const mark = document.createElement('i');
    mark.style.left = phase * 100 + '%';
    mark.title = title;
    if (flag) mark.className = 'flag';
    ticks.append(mark);
  }
  keys.replaceChildren(new Option('Jump to key', ''));
  t.times.forEach((time, n) => {
    const caption = '#' + (n + 1) + ' · ' + time.toFixed(4) + 's';
    keys.add(new Option(caption, String(time)));
    tick(time / clip.duration, caption);
  });
  const markerName = field('eventName');
  markers.replaceChildren(new Option('New marker', ''));
  data.markers?.forEach((m, n) => {
    if (m.state !== id) return;
    const caption = m.name + ' · ' + (m.phase * clip.duration).toFixed(3) + 's';
    markers.add(new Option(caption, String(n)));
    tick(m.phase, caption, true);
  });
  const size = t.path === 'rotation' ? 4 : 3;
  const cubic = t.interpolation === 'CUBICSPLINE';
  el('components').replaceChildren();
  const inputs = Array.from('XYZW'.slice(0, size), (axis) => {
    const input = document.createElement('input');
    input.type = 'number';
    input.step = 'any';
    el('components').append(label(axis, input));
    return input;
  });
  el('mode').textContent = t.interpolation + (size === 4 ? ' · Quaternion' : '');
  field('duration').value = String(clip.duration / (data.states[id].speed ?? 1));
  el('retime').onclick = () =>
    modify((d) => {
      const seconds = field('duration').valueAsNumber;
      if (!Number.isFinite(seconds) || seconds <= 0) throw Error('Enter a positive duration.');
      d.states[id].speed = clip.duration / seconds;
    });
  scrub.max = String(clip.duration);
  let cursor = -1;
  const out = new Float32Array(size);
  function draw(time: number) {
    const paused = player.paused && player.state === id;
    scrub.value = String(time);
    cursor = t.times.indexOf(Math.fround(time));
    keys.value = cursor < 0 ? '' : String(t.times[cursor]);
    el('clock').textContent = time.toFixed(3) + ' / ' + clip.duration.toFixed(3) + ' s';
    sample(t, time, out);
    inputs.forEach((input, j) => {
      input.disabled = !paused;
      input.value = String(out[j]);
    });
    field('putKey').disabled = !paused;
    field('dropKey').disabled = !paused || cursor < 0 || t.times.length === 1;
    field('putMarker').disabled = !paused;
  }
  function seek(time: number) {
    player.play(id).pause().seek(Math.fround(time));
    studio?.sync();
    el('pause').textContent = 'Resume';
    updateTimeline();
  }
  scrub.oninput = () => seek(snap(scrub.valueAsNumber, clip.duration));
  keys.onchange = () => {
    if (keys.value) seek(Number(keys.value));
  };
  markers.onchange = () => {
    const marker = markers.value === '' ? undefined : data.markers?.[Number(markers.value)];
    markerName.value = marker?.name ?? '';
    field('dropMarker').disabled = !marker;
    el('putMarker').textContent = marker ? 'Update marker' : 'Add marker';
    if (marker) seek(marker.phase * clip.duration);
  };
  markers.onchange(new Event('change'));
  const matches = (edit: AnimationTrackEdit) => edit.state === id && edit.index === i;
  field('resetTrack').disabled = !data.tracks?.some(matches);
  function modify(fn: (d: AnimationProject) => void) {
    const time = player.state === id ? player.time : 0;
    edit(fn, id, time);
  }
  function storeTrack(
    times: number[],
    values: number[],
    interpolation: typeof t.interpolation,
    time: number,
  ) {
    edit(
      (d) => {
        const tracks = d.tracks?.filter((e) => !matches(e)) ?? [];
        const source = actor.clips.find((c) => c.name === clip.name)!.tracks[i];
        const explicit = interpolation === 'CUBICSPLINE' || interpolation !== source.interpolation;
        if (times.length)
          tracks.push({
            state: id,
            index: i,
            node: t.node.name,
            path: t.path,
            times,
            values,
            ...(explicit ? { interpolation } : {}),
          });
        d.version = tracks.some((e) => e.interpolation) ? 3 : tracks.length ? 2 : 1;
        d.tracks = tracks.length ? tracks : undefined;
      },
      id,
      time,
    );
  }
  const needle = curve(t, clip.duration, seek, storeTrack, (message) => msg(message, true));
  function changeKey(action: 'set' | 'delete' | 'reset') {
    const time = player.state === id ? Math.fround(player.time) : 0;
    if (action === 'reset') return storeTrack([], [], t.interpolation, time);
    const times = Array.from(t.times),
      values = Array.from(t.values);
    const next = times.findIndex((v) => v >= time);
    const at = next === -1 ? times.length : next;
    const stride = cubic ? size * 3 : size;
    const remove = cursor >= 0 ? 1 : 0;
    const key = remove ? values.slice(at * stride, (at + 1) * stride) : new Array(stride).fill(0);
    key.splice(cubic ? size : 0, size, ...inputs.map((input) => input.valueAsNumber));
    times.splice(at, remove, ...(action === 'set' ? [time] : []));
    values.splice(at * stride, remove * stride, ...(action === 'set' ? key : []));
    storeTrack(times, values, t.interpolation, time);
  }
  el('putKey').onclick = () => changeKey('set');
  el('dropKey').onclick = () => changeKey('delete');
  el('resetTrack').onclick = () => changeKey('reset');
  el('putMarker').onclick = () =>
    modify((d) => {
      const list = (d.markers ??= []);
      list[markers.value === '' ? list.length : Number(markers.value)] = {
        state: id,
        name: markerName.value.trim(),
        phase: player.time / clip.duration,
      };
    });
  el('dropMarker').onclick = () => modify((d) => d.markers!.splice(Number(markers.value), 1));
  let lastTime = -1,
    wasPaused = false;
  updateTimeline = () => {
    const time = player.state === id ? player.time : 0;
    const paused = player.paused && player.state === id;
    if (time !== lastTime || paused !== wasPaused) {
      needle(time);
      draw(time);
      lastTime = time;
      wasPaused = paused;
    }
  };
  updateTimeline();
}

function inspect() {
  const form = el('inspector');
  for (const [id, b] of nodes) b.classList.toggle('selected', id === selected);
  select('from').value = selected;
  form.replaceChildren();
  const id = selected;
  if (!Object.prototype.hasOwnProperty.call(data.states, id)) {
    el('timeline').hidden = true;
    updateTimeline = () => {};
    form.textContent = id + ' · Imported blend tree';
    return;
  }
  timeline(id);
  const state = data.states[id];
  const clip = choices(document.createElement('select'), actor.animations, state.clip);
  const loop = document.createElement('input');
  loop.type = 'checkbox';
  loop.checked = state.loop ?? !state.next;
  const speed = document.createElement('input');
  speed.type = 'number';
  speed.step = 'any';
  speed.value = String(state.speed ?? 1);
  const next = choices(document.createElement('select'), ['', ...Object.keys(data.states)], state.next ?? '');
  next.onchange = () => {
    if (next.value) loop.checked = false;
  };
  loop.onchange = () => {
    if (loop.checked) next.value = '';
  };
  const apply = document.createElement('button');
  apply.textContent = 'Apply';
  form.append(
    label('Clip', clip),
    label('Rate', speed),
    label('Loop', loop),
    label('Fallback', next),
    apply,
    btn('Set entry', () => edit((d) => (d.entry = id))),
    btn('Delete', () =>
      edit((d) => {
        if (id === d.entry) throw Error('Set a different entry first.');
        delete d.states[id];
        if (d.positions) delete d.positions[id];
      }),
    ),
  );
  form.onsubmit = (e) => {
    e.preventDefault();
    edit((d) => {
      if (clip.value !== state.clip && d.tracks?.some((e) => e.state === id))
        throw Error('Reset edited tracks before changing clip.');
      d.states[id] = {
        ...state,
        clip: clip.value,
        loop: loop.checked,
        speed: speed.valueAsNumber,
        next: next.value || undefined,
      };
    });
  };
}
function render() {
  field('undo').disabled = !past.length;
  field('redo').disabled = !future.length;
  el('pause').textContent = player.paused ? 'Resume' : 'Pause';
  const board = el('board');
  nodes.forEach((n) => n.remove());
  nodes.clear();
  names().forEach((id, i) => {
    const pos = data.positions?.[id] ?? { x: 35 + (i % 3) * 205, y: 35 + Math.floor(i / 3) * 110 };
    const node = btn('', () => {
      selected = id;
      inspect();
    });
    node.className = 'node';
    const title = document.createElement('strong'),
      detail = document.createElement('small');
    title.textContent = id;
    detail.textContent = (id === data.entry ? 'ENTRY · ' : '') + (data.states[id]?.clip ?? 'Blend');
    node.append(title, detail);
    nodes.set(id, node);
    board.append(node);
    const move = (x: number, y: number) => {
      node.style.left = Math.max(0, Math.min(4000, x)) + 'px';
      node.style.top = Math.max(0, Math.min(5000, y)) + 'px';
    };
    move(pos.x, pos.y);
    node.onpointerdown = (e) => {
      if (e.button !== 0) return;
      node.setPointerCapture(e.pointerId);
      const x = node.offsetLeft,
        y = node.offsetTop;
      node.onpointermove = (m) => {
        move(x + m.clientX - e.clientX, y + m.clientY - e.clientY);
        edges();
      };
      node.onlostpointercapture = () => {
        node.onpointermove = null;
        if (node.offsetLeft !== x || node.offsetTop !== y)
          edit((d) => {
            d.positions = { ...d.positions, [id]: { x: node.offsetLeft, y: node.offsetTop } };
          }, id);
      };
    };
  });
  board.style.width = Math.max(670, ...[...nodes.values()].map((n) => n.offsetLeft + 170)) + 'px';
  board.style.height = Math.max(375, ...[...nodes.values()].map((n) => n.offsetTop + 96)) + 'px';
  edges();
  choices(select('from'), names());
  choices(
    select('to'),
    names(),
    names().find((n) => n !== selected),
  );
  const parameters = data.machine?.parameters ?? {};
  choices(select('condition'), ['', ...Object.keys(parameters)]);
  inspect();
  const list = el('rules'),
    controls = el('controls');
  list.replaceChildren();
  controls.replaceChildren();
  const all = rules(data);
  all.forEach((r, i) => {
    const row = document.createElement('div');
    row.className = 'row';
    const text = document.createElement('div');
    text.className = 'summary';
    text.textContent = i + 1 + '. ' + [r.from].flat().join(' / ') + ' → ' + r.to;
    const desc = document.createElement('small');
    desc.textContent = [
      r.trigger,
      r.finished ? 'On finish' : '',
      ...(r.when ?? []).map((c) => c.parameter + ' ' + c.op + ' ' + c.value),
    ]
      .filter(Boolean)
      .join(' · ');
    text.append(desc);
    row.append(text);
    for (const offset of [-1, 1]) {
      const j = i + offset;
      const b = btn(offset < 0 ? '↑' : '↓', () =>
        changeRules((rs) => {
          [rs[i], rs[j]] = [rs[j], rs[i]];
        }),
      );
      b.disabled = j < 0 || j >= all.length;
      b.title = offset < 0 ? 'Move earlier' : 'Move later';
      row.append(b);
    }
    row.append(btn('Remove', () => changeRules((rs) => rs.splice(i, 1))));
    list.append(row);
  });
  for (const [name, v] of Object.entries(parameters)) {
    const input = document.createElement('input');
    if (typeof v === 'boolean') {
      input.type = 'checkbox';
      input.checked = v;
    } else {
      input.type = 'number';
      input.step = 'any';
      input.value = String(v);
    }
    input.oninput = () => {
      if (typeof v === 'boolean' || Number.isFinite(input.valueAsNumber))
        player.setParameter(name, typeof v === 'boolean' ? input.checked : input.valueAsNumber);
    };
    controls.append(label(name, input));
  }
  for (const signal of new Set(all.map((r) => r.trigger)))
    if (signal) controls.append(btn('Fire ' + signal, () => player.trigger(signal)));
}
el('new').onclick = () => {
  const id = prompt('State name')?.trim();
  if (!id) return;
  if (names().includes(id)) return msg('Choose a unique name.', true);
  edit((d) => {
    d.states = { ...d.states, [id]: { clip: actor.animations[0] } };
  }, id);
};
el('rule').onsubmit = (e) => {
  e.preventDefault();
  changeRules((rs) => {
    const param = field('condition').value;
    rs.push({
      from: field('from').value,
      to: field('to').value,
      finished: field('finished').checked,
      trigger: field('signal').value.trim() || undefined,
      when: param
        ? [{ parameter: param, op: field('op').value as '==', value: value(field('value').value) }]
        : [],
    });
  });
};
el('parameter').onsubmit = (e) => {
  e.preventDefault();
  edit((d) => {
    const key = field('key').value.trim();
    if (!key || Object.prototype.hasOwnProperty.call(d.machine?.parameters ?? {}, key))
      throw Error('Choose a unique parameter name.');
    d.machine = {
      ...d.machine,
      transitions: rules(d),
      parameters: { ...d.machine?.parameters, [key]: value(field('initial').value) },
    };
  });
};
el('pause').onclick = () => {
  if (player.paused) player.resume();
  else {
    player.pause();
    studio?.sync();
  }
  el('pause').textContent = player.paused ? 'Resume' : 'Pause';
};
el('restart').onclick = () => install(data, 'restart');
el('undo').onclick = () => install(past[past.length - 1], 'undo');
el('redo').onclick = () => install(future[future.length - 1], 'redo');
el('save').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([saveAnimationProject(data)], { type: 'application/json' }));
  a.download = 'roar-animation.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
el('open').onclick = () => field('file').click();
field('file').onchange = async () => {
  const f = field('file').files?.[0];
  field('file').value = '';
  if (!f) return;
  try {
    if (f.size > 4194304) throw Error('Project exceeds the file limit.');
    const project = readAnimationProject(await f.text());
    await install(project, 'edit', project.entry);
  } catch (e) {
    problem(e);
  }
};
class Preview extends Scene3D {
  async create() {
    previewScene = this;
    this.sky('#101725');
    this.ground(18, { color: '#26354a' });
    this.skyLight('#fffaff', '#839bb1', 0.9);
    this.sun(4, 7, 5, { strength: 2 });
    this.camera.moveTo(0, 1.3, 3.2).lookAt(0, 0.88, 0);
    actor = await this.model('./models/rig/t-pose-hero-rigged.glb');
    await install(initial, 'initial');
    field('loadModel').disabled = false;
    el('loadModel').onclick = () => field('modelFile').click();
    field('modelFile').onchange = async () => {
      const file = field('modelFile').files?.[0];
      field('modelFile').value = '';
      if (!file || busy) return;
      if (
        !confirm(
          'Switch models and clear the current graph and undo history? Save JSON first to keep your work.',
        )
      )
        return;
      const url = URL.createObjectURL(file);
      let candidate: Actor3D | undefined;
      document.body.inert = true;
      try {
        candidate = await this.model(url + '#.glb');
        const clips = candidate.animations;
        if (!clips.length || new Set(clips).size !== clips.length)
          throw Error('Choose an animated GLB with unique clip names.');
        const states = Object.fromEntries(clips.map((clip) => [clip, { clip }]));
        await install({ version: 1, entry: clips[0], states }, 'initial', clips[0], undefined, candidate);
        if (candidate === actor) el('modelName').textContent = file.name;
      } catch (e) {
        problem(e);
      } finally {
        if (candidate && candidate !== actor) candidate.destroy();
        URL.revokeObjectURL(url);
        document.body.inert = false;
      }
    };
  }
  update() {
    updateTimeline();
    const state = player?.state;
    if (!state || (el('active').textContent === state && nodes.get(state)?.classList.contains('live')))
      return;
    el('active').textContent = state;
    nodes.forEach((n, k) => n.classList.toggle('live', k === state));
  }
}
new Game3D({ parent: el('preview'), renderer: 'webgl' }).start(Preview);
