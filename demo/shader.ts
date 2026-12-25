import {
  shaderCanvas,
  shaderSource,
  sockets,
  starterGraph,
  type ShaderGraph,
  type NodeKind,
} from '../src/engine3d/shaderGraph';
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const field = (id: string) => el<HTMLInputElement>(id);
const canvas = el<HTMLCanvasElement>('preview'),
  view = shaderCanvas(canvas),
  board = el('board');
const vertex = el<HTMLTextAreaElement>('vertex'),
  fragment = el<HTMLTextAreaElement>('fragment');
const kind = el<HTMLSelectElement>('kind'),
  output = el<HTMLSelectElement>('output');
for (const name of Object.keys(sockets)) kind.add(new Option(name, name));
let graph = starterGraph(),
  clock = 0,
  playing = true;
const locations = new Map<string, number[]>();
function status(msg: string, error = false) {
  el('status').textContent = msg;
  el('status').classList.toggle('error', error);
}
function compile(custom = false) {
  try {
    const source = custom ? { vertex: vertex.value, fragment: fragment.value } : shaderSource(graph);
    view.set(source);
    vertex.value = source.vertex;
    fragment.value = source.fragment;
    status(custom ? 'Custom shader compiled' : graph.nodes.length + ' nodes · WebGL 2');
  } catch (e) {
    status(String(e), true);
  }
}
const wires = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
wires.setAttribute('width', '100%');
wires.setAttribute('height', '100%');
function drawWires() {
  wires.replaceChildren();
  for (const n of graph.nodes)
    n.inputs.forEach((input, i) => {
      const source = locations.get(input);
      if (!source) return;
      const [x, y] = locations.get(n.id)!,
        sx = source[0] + 146,
        sy = source[1] + 18,
        ty = y + 60 + 32 * i;
      const line = document.createElementNS(wires.namespaceURI, 'path');
      line.setAttribute('d', `M${sx} ${sy} C${sx + 70} ${sy},${x - 70} ${ty},${x} ${ty}`);
      line.setAttribute('stroke', '#80cbb5');
      line.setAttribute('fill', 'none');
      line.setAttribute('stroke-width', '2');
      wires.append(line);
    });
}
function choices(select: HTMLSelectElement, id: string, exclude?: string) {
  select.replaceChildren();
  for (const node of graph.nodes) if (node.id !== exclude) select.add(new Option(node.id, node.id));
  select.value = id;
}
function render() {
  board.replaceChildren(wires);
  choices(output, graph.output);
  graph.nodes.forEach((node, i) => {
    const pos = locations.get(node.id) ?? [
      [20, 20, 20, 212, 404, 595, 404, 595][i] ?? 20 + (i % 6) * 185,
      [40, 180, 345, 226, 226, 80, 435, 335][i] ?? 580 + Math.floor((i - 8) / 6) * 150,
    ];
    locations.set(node.id, pos);
    const card = document.createElement('article'),
      title = document.createElement('strong'),
      body = document.createElement('div');
    card.classList.toggle('output', node.id === graph.output);
    title.textContent = node.id;
    title.title = node.kind;
    const remove = document.createElement('button');
    remove.textContent = '×';
    remove.setAttribute('aria-label', 'Remove ' + node.id);
    remove.onclick = () => {
      if (graph.nodes.some((n) => n.inputs.includes(node.id)) || node.id === graph.output)
        return status('Reconnect the output and inputs before removing this node.', true);
      graph.nodes.splice(i, 1);
      locations.delete(node.id);
      render();
    };
    body.append(remove, document.createTextNode(node.kind));
    function move() {
      card.style.left = pos[0] + 'px';
      card.style.top = pos[1] + 'px';
    }
    move();
    title.onpointerdown = (e) => {
      title.setPointerCapture(e.pointerId);
      const dx = e.clientX - pos[0],
        dy = e.clientY - pos[1];
      title.onpointermove = (p) => {
        pos[0] = Math.max(0, Math.min(1520, p.clientX - dx));
        pos[1] = Math.max(0, Math.min(board.clientHeight - 175, p.clientY - dy));
        move();
        drawWires();
      };
      title.onlostpointercapture = () => (title.onpointermove = null);
    };
    if (node.kind === 'colour') {
      const c = document.createElement('input');
      c.type = 'color';
      c.value =
        '#' +
        (node.value ?? [1, 1, 1])
          .map((v) =>
            Math.max(0, Math.min(255, Math.round(v * 255)))
              .toString(16)
              .padStart(2, '0'),
          )
          .join('');
      c.oninput = () => {
        node.value = [1, 3, 5].map((j) => parseInt(c.value.slice(j, j + 2), 16) / 255) as [number, number, number];
        compile();
      };
      body.append(c);
    }
    node.inputs.forEach((id, j) => {
      const s = document.createElement('select');
      choices(s, id, node.id);
      s.setAttribute('aria-label', node.id + ' input ' + (j + 1));
      s.onchange = () => {
        node.inputs[j] = s.value;
        drawWires();
        compile();
      };
      body.append(s);
    });
    card.append(title, body);
    board.append(card);
  });
  board.style.height = Math.max(1300, ...Array.from(locations.values(), (p) => p[1] + 220)) + 'px';
  drawWires();
  compile();
}
output.onchange = () => {
  graph.output = output.value;
  render();
};
el('add').onclick = () => {
  if (graph.nodes.length >= 128) return status('Graph limit reached', true);
  const type = kind.value as NodeKind;
  let number = 1;
  while (graph.nodes.some((n) => n.id === type + number)) number++;
  const id = type + number;
  graph.nodes.push({ id, kind: type, inputs: Array(sockets[type]).fill(graph.output) });
  render();
  board.lastElementChild?.scrollIntoView({ block: 'nearest' });
};
el('reset').onclick = () => {
  graph = starterGraph();
  locations.clear();
  render();
};
el('compile').onclick = () => compile(true);
function download(name: string, blob: Blob) {
  const a = document.createElement('a');
  a.download = name;
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
el('save').onclick = () =>
  download('roar-shader.json', new Blob([JSON.stringify({ graph, positions: [...locations] })]));
el('open').onclick = () => field('file').click();
field('file').onchange = async () => {
  try {
    const file = field('file').files?.[0];
    if (!file || file.size > 100000) throw Error('Select a graph under 100 KB');
    const saved = JSON.parse(await file.text());
    loadGraph(saved);
  } catch (e) {
    status(String(e), true);
  }
};
field('image').onchange = async () => {
  const file = field('image').files?.[0];
  if (!file) return;
  try {
    const image = new Image();
    image.src = URL.createObjectURL(file);
    try {
      await image.decode();
      view.upload(image);
    } finally {
      URL.revokeObjectURL(image.src);
    }
  } catch (e) {
    status(String(e), true);
  }
};
el('still').onclick = () =>
  canvas.toBlob((blob) => {
    if (blob) download('roar-frame.png', blob);
  });
el('pause').onclick = () => {
  playing = !playing;
  el('pause').textContent = playing ? 'Pause' : 'Play';
};
field('frame').oninput = () => {
  playing = false;
  el('pause').textContent = 'Play';
  clock = +field('frame').value / 30;
};
render();
let last = performance.now();
function loop(t: number) {
  if (playing) {
    clock = (clock + (t - last) / 1000) % 6;
    field('frame').value = String(Math.floor(clock * 30));
  }
  last = t;
  view.draw(clock, +field('amount').value);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

import { recordCanvas } from '../src/engine3d/cinema';
const resolution = el<HTMLSelectElement>('resolution');
resolution.onchange = () => {
  canvas.width = canvas.height = Number(resolution.value);
};
let session: ReturnType<typeof recordCanvas> | undefined;
el('record').onclick = () => {
  if (session) {
    session.stop();
    return;
  }
  try {
    session = recordCanvas(canvas);
    resolution.disabled = true;
    el('record').textContent = 'Stop recording';
    session.result
      .then((blob) => download('roar-preview.' + (blob.type.includes('mp4') ? 'mp4' : 'webm'), blob))
      .catch((e) => status(String(e), true))
      .finally(() => {
        session = undefined;
        resolution.disabled = false;
        el('record').textContent = 'Record video';
      });
  } catch (e) {
    status(String(e), true);
  }
};
const reference = el<HTMLImageElement>('reference');
el('capture').onclick = () => {
  reference.src = canvas.toDataURL();
  reference.hidden = false;
};
el('clear').onclick = () => {
  reference.hidden = true;
  reference.removeAttribute('src');
};

function loadGraph(saved:{graph:ShaderGraph;positions?:[string, number[]][]}){
    shaderSource(saved.graph);
    const positions = new Map<string, number[]>(saved.positions);
    if (positions.size > 128) throw Error('Invalid layout');
    for (const p of positions.values())
      if (!Array.isArray(p) || p.length !== 2 || !p.every((x) => Number.isFinite(x) && x >= 0 && x < 5000))
        throw Error('Invalid position');
    graph = saved.graph;
    locations.clear();
    positions.forEach((p, k) => locations.set(k, p));
    render();

}
export function editGraph(initial:ShaderGraph) {
 loadGraph({graph:initial,positions:initial.layout});
 return ()=>{
  shaderSource(graph);
  return {...graph,layout:[...locations]};
 };
}
