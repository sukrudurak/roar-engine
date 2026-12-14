import { type Track } from '../src/engine3d/animation';

const get = (id: string) => document.getElementById(id) as HTMLInputElement;
type Key = { time: number; value: number[]; incoming: number[]; outgoing: number[] };
type Mode = Track['interpolation'];
let clipboard: { keys: Key[]; path: Track['path'] } | undefined;
let selection = new Set<number>(),
  lastTrack: Track | undefined;
export function snap(time: number, duration: number) {
  const fps = Number(get('snap').value);
  return Math.fround(
    Math.min(duration, Math.max(0, fps && time < duration ? Math.round(time * fps) / fps : time)),
  );
}

export function curve(
  track: Track,
  duration: number,
  seek: (time: number) => void,
  commit: (times: number[], values: number[], mode: Mode, time: number) => void,
  report: (message: string) => void,
) {
  const canvas = document.getElementById('curve') as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;
  const size = track.path === 'rotation' ? 4 : 3;
  const cubic = track.interpolation === 'CUBICSPLINE';
  const axis = get('axis') as unknown as HTMLSelectElement;
  axis.options[3].disabled = size === 3;
  if (axis.selectedIndex >= size) axis.selectedIndex = 0;
  const component = () => axis.selectedIndex;
  const zeros = () => Array(size).fill(0);
  const rows: Key[] = Array.from(track.times, (time, i) => {
    const start = i * size * (cubic ? 3 : 1);
    const read = (offset: number) => Array.from(track.values.slice(start + offset, start + offset + size));
    return {
      time,
      value: read(cubic ? size : 0),
      incoming: cubic ? read(0) : zeros(),
      outgoing: cubic ? read(2 * size) : zeros(),
    };
  });
  if (lastTrack !== track) selection = new Set();
  lastTrack = track;
  let current = 0;
  const selected = () => rows.filter((k) => selection.has(k.time));
  const mode = get('interpolation');
  mode.value = track.interpolation;
  function save(keys: Key[], interpolation: Mode, time: number) {
    keys.sort((a, b) => a.time - b.time);
    if (
      !keys.length ||
      keys.some((k, i) => k.time < 0 || k.time > duration || (i && k.time <= keys[i - 1].time))
    ) {
      report('Keep at least one key and place keys at different times inside the clip.');
      return;
    }
    commit(
      keys.map((k) => k.time),
      keys.flatMap((k) =>
        interpolation === 'CUBICSPLINE' ? [...k.incoming, ...k.value, ...k.outgoing] : k.value,
      ),
      interpolation,
      time,
    );
  }
  function convert(ease?: 'in' | 'out' | 'both') {
    const keys = structuredClone(rows);
    const target = ease ? 'CUBICSPLINE' : (mode.value as Mode);
    if (target === 'CUBICSPLINE') {
      for (let i = 0; i < keys.length - 1; i++) {
        const a = keys[i],
          b = keys[i + 1];
        if (ease && selection.size && !selection.has(a.time) && !selection.has(b.time)) continue;
        const slope = a.value.map((v, j) => (b.value[j] - v) / (b.time - a.time));
        a.outgoing = ease === 'in' || ease === 'both' ? zeros() : slope;
        b.incoming = ease === 'out' || ease === 'both' ? zeros() : slope;
      }
    }
    save(keys, target, current);
  }
  mode.onchange = () => convert();
  get('easeIn').onclick = () => convert('in');
  get('easeOut').onclick = () => convert('out');
  get('smooth').onclick = () => convert('both');
  get('copyKeys').onclick = () => {
    const keys = selected();
    if (!keys.length) return report('Select keys on the curve first.');
    clipboard = { keys: structuredClone(keys), path: track.path };
    get('selection').textContent = keys.length + ' copied';
  };
  get('pasteKeys').onclick = () => {
    if (!clipboard || clipboard.path !== track.path)
      return report('Copy keys from a matching track type first.');
    const keys = structuredClone(clipboard.keys),
      base = keys[0].time;
    for (const k of keys) k.time = Math.fround(snap(current, duration) + (k.time - base));
    save([...rows, ...keys], track.interpolation, keys[0].time);
  };
  get('removeKeys').onclick = () => {
    if (selection.size)
      save(
        rows.filter((k) => !selection.has(k.time)),
        track.interpolation,
        current,
      );
  };
  const view = get('curveView');
  let width = 900;
  const height = 210;
  const x = (time: number) => 24 + (time / duration) * (width - 48);
  const timeAt = (px: number) => ((px - 24) / (width - 48)) * duration;
  let low = 0,
    high = 1;
  const y = (value: number) => height - 22 - ((value - low) / (high - low)) * (height - 44);
  const valueAt = (py: number) => low + ((height - 22 - py) * (high - low)) / (height - 44);
  type Point = { x: number; y: number; index: number; side?: 'incoming' | 'outgoing'; dt?: number };
  let hits: Point[] = [];
  const colour = '#74e6c2';
  function line(x1: number, y1: number, x2: number, y2: number, c: string) {
    ctx.strokeStyle = c;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  function paint(keys = rows) {
    const j = component();
    ctx.clearRect(0, 0, width, height);
    for (let n = 0; n <= 10; n++) {
      const t = (n * duration) / 10;
      line(x(t), 5, x(t), height - 20, '#28384f');
      ctx.fillStyle = '#aabbce';
      ctx.fillText(t.toFixed(2), x(t) - 12, height - 5);
    }
    for (let n = 0; n <= 4; n++) {
      const v = low + ((high - low) * n) / 4;
      line(0, y(v), width, y(v), '#28384f');
      ctx.fillStyle = '#aabbce';
      ctx.fillText(Number(v.toPrecision(4)).toString(), 3, y(v) - 3);
    }
    hits = [];
    const points = keys.map((k, index) => ({ x: x(k.time), y: y(k.value[j]), index }));
    ctx.strokeStyle = colour;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x(0), points[0].y);
    for (const p of points) {
      const i = p.index,
        a = keys[i - 1],
        b = keys[i];
      if (!a) {
        ctx.lineTo(p.x, p.y);
        continue;
      }
      const prev = points[i - 1];
      if (cubic) {
        const dt = (b.time - a.time) / 3;
        const start = {
          x: x(a.time + dt),
          y: y(a.value[j] + dt * a.outgoing[j]),
          index: i - 1,
          side: 'outgoing' as const,
          dt,
        };
        const end = {
          x: x(b.time - dt),
          y: y(b.value[j] - dt * b.incoming[j]),
          index: i,
          side: 'incoming' as const,
          dt: -dt,
        };
        ctx.bezierCurveTo(start.x, start.y, end.x, end.y, p.x, p.y);
        if (selection.has(rows[i - 1].time)) hits.push(start);
        if (selection.has(rows[i].time)) hits.push(end);
      } else {
        if (track.interpolation === 'STEP') ctx.lineTo(p.x, prev.y);
        ctx.lineTo(p.x, p.y);
      }
    }
    ctx.lineTo(x(duration), points[points.length - 1].y);
    ctx.stroke();
    ctx.lineWidth = 1;
    for (const h of hits) {
      const p = points[h.index];
      line(p.x, p.y, h.x, h.y, '#dcbdff');
      ctx.fillStyle = '#dcbdff';
      ctx.fillRect(h.x - 5, h.y - 5, 10, 10);
    }
    for (const p of points) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = selection.has(rows[p.index].time) ? '#ffca74' : colour;
      ctx.fill();
    }
    hits.push(...points);
    get('selection').textContent = selection.size + ' selected';
  }
  function plot() {
    width = Math.max(440,Math.min(view.clientWidth,1600)) * Number(get('zoom').value);
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = width + 'px';
    const j = component();
    low = Infinity;
    high = -Infinity;
    for (const [i, k] of rows.entries()) {
      const v = k.value[j],
        a = v - (k.incoming[j] * (k.time - (rows[i - 1]?.time ?? k.time))) / 3,
        b = v + (k.outgoing[j] * ((rows[i + 1]?.time ?? k.time) - k.time)) / 3;
      low = Math.min(low, v, a, b);
      high = Math.max(high, v, a, b);
    }
    if (low === high) {
      low -= 1;
      high += 1;
    }
    paint();
    playhead(current);
  }
  function playhead(time: number) {
    current = time;
    get('needle').style.left = x(time) + 'px';
  }
  get('zoom').onchange = () => {
    plot();
    view.scrollLeft = x(current) - view.clientWidth / 2;
  };
  axis.onchange = plot;
  canvas.onpointerdown = (e) => {
    if (e.button !== 0) return;
    const hit = hits
      .filter((h) => Math.hypot(h.x - e.offsetX, h.y - e.offsetY) < 10)
      .sort(
        (a, b) => Math.hypot(a.x - e.offsetX, a.y - e.offsetY) - Math.hypot(b.x - e.offsetX, b.y - e.offsetY),
      )[0];
    if (!hit) {
      if (!e.shiftKey) selection.clear();
      seek(snap(timeAt(e.offsetX), duration));
      paint();
      return;
    }
    const key = rows[hit.index];
    if (!hit.side) {
      if (e.shiftKey && selection.has(key.time)) {
        selection.delete(key.time);
        paint();
        return;
      }
      if (!e.shiftKey && !selection.has(key.time)) selection.clear();
      selection.add(key.time);
    }
    seek(key.time);
    paint();
    canvas.setPointerCapture(e.pointerId);
    let next: Key[] | undefined;
    canvas.onpointermove = (m) => {
      if (Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 3) return;
      next = structuredClone(rows);
      const j = component();
      if (hit.side) {
        next[hit.index][hit.side][j] = (valueAt(m.offsetY) - key.value[j]) / hit.dt!;
      } else {
        const dt = snap(timeAt(m.offsetX), duration) - key.time;
        const dv = valueAt(m.offsetY) - valueAt(e.offsetY);
        for (const k of next)
          if (selection.has(k.time)) {
            k.time = Math.fround(k.time + dt);
            k.value[j] += dv;
          }
      }
      paint(next);
    };
    canvas.onlostpointercapture = () => {
      canvas.onpointermove = null;
      if (next) save(next, track.interpolation, next[hit.index].time);
      paint();
    };
    canvas.onpointercancel = () => {
      next = undefined;
    };
  };
  plot();
  return playhead;
}
