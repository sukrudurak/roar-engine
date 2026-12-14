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
let busy = false;
async function install(
  next: AnimationProject,
  mode: 'edit' | 'undo' | 'redo' | 'initial' | 'restart' = 'edit',
  focus = selected,
) {
  if (busy || !actor) return;
  busy = true;
  try {
    const ready = await prepareAnimationProject(actor, next);
    const previous = data;
    actor.moveTo(0, 0, 0);
    player = ready.start();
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
    main.inert = false;
    msg(
      mode === 'initial'
        ? 'Try Greet or set speed to 1 to walk.'
        : 'Preview ready · ' + Object.keys(data.states).length + ' states',
    );
  } catch (e) {
    problem(e);
  } finally {
    busy = false;
  }
}
function edit(fn: (d: AnimationProject) => void, focus?: string) {
  try {
    const d = structuredClone(data);
    fn(d);
    void install(d, 'edit', focus);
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
function inspect() {
  const form = el('inspector');
  for (const [id, b] of nodes) b.classList.toggle('selected', id === selected);
  select('from').value = selected;
  form.replaceChildren();
  const id = selected;
  if (!Object.prototype.hasOwnProperty.call(data.states, id)) {
    form.textContent = id + ' · Imported blend tree';
    return;
  }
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
  el('pause').textContent = 'Pause';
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
  else player.pause();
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
    this.sky('#101725');
    this.ground(18, { color: '#26354a' });
    this.skyLight('#fffaff', '#839bb1', 0.9);
    this.sun(4, 7, 5, { strength: 2 });
    this.camera.moveTo(0, 1.3, 3.2).lookAt(0, 0.88, 0);
    actor = await this.model('./models/rig/t-pose-hero-rigged.glb');
    await install(initial, 'initial');
  }
  update() {
    const state = player?.state;
    if (!state || (el('active').textContent === state && nodes.get(state)?.classList.contains('live')))
      return;
    el('active').textContent = state;
    nodes.forEach((n, k) => n.classList.toggle('live', k === state));
  }
}
new Game3D({ parent: el('preview'), renderer: 'webgl' }).start(Preview);
