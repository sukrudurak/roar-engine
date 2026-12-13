/** Static triangle import. External references and scripts in model files are never followed. */
import { Geometry } from './scene';
import { budgetFor, type LoadBudget } from './fetchfile';

const decoder = new TextDecoder();
function requireValid(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid or unsupported mesh data');
}
function numbers(s: string) {
  const values = s.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? [];
  requireValid(values.length <= 6_000_000);
  return values.map(Number);
}
class Triangles {
  constructor(private budget = budgetFor()) {}
  private points: number[] = [];
  private indices: number[] = [];
  private uv: number[] = [];
  private base = 0;
  private count = 0;
  start(p: number[], uv?: number[]) {
    requireValid(p.length >= 9 && p.length % 3 === 0 && p.every(Number.isFinite));
    this.base = this.points.length / 3;
    this.count = p.length / 3;
    this.budget.spend('vertices', this.count);
    for (const v of p) this.points.push(v);
    if (uv) requireValid(uv.length === this.count * 2 && uv.every(Number.isFinite));
    if (uv || this.uv.length) {
      while (this.uv.length < this.base * 2) this.uv.push(0);
      for (let i = 0; i < this.count * 2; i++) this.uv.push(uv?.[i] ?? 0);
    }
  }
  face(ids: number[]) {
    requireValid(ids.length >= 3 && ids.every((i) => Number.isInteger(i) && i >= 0 && i < this.count));
    this.budget.spend('indices', (ids.length - 2) * 3);
    for (let i = 1; i < ids.length - 1; i++)
      this.indices.push(this.base + ids[0], this.base + ids[i], this.base + ids[i + 1]);
  }
  finish() {
    requireValid(this.indices.length > 0);
    const p = new Float32Array(this.points);
    requireValid(p.every(Number.isFinite));
    return new Geometry(p, {
      index: this.points.length / 3 > 65535 ? Uint32Array.from(this.indices) : Uint16Array.from(this.indices),
      uv: this.uv.length ? new Float32Array(this.uv) : undefined,
    });
  }
}

async function member(data: ArrayBuffer, pattern: RegExp) {
  const d = new DataView(data);
  const u16 = (i: number) => d.getUint16(i, true),
    u32 = (i: number) => d.getUint32(i, true);
  let e = data.byteLength - 22;
  const floor = Math.max(0, e - 65535);
  while (e >= floor && u32(e) !== 0x06054b50) e--;
  requireValid(e >= floor);
  let p = u32(e + 16);
  for (let i = 0; i < u16(e + 10); i++) {
    requireValid(u32(p) === 0x02014b50);
    const n = u16(p + 28),
      name = decoder.decode(new Uint8Array(data, p + 46, n));
    if (pattern.test(name)) {
      const method = u16(p + 10),
        size = u32(p + 24),
        len = u32(p + 20),
        local = u32(p + 42);
      requireValid(size <= 32 * 1024 * 1024 && u32(local) === 0x04034b50 && !(u16(p + 8) & 1));
      const start = local + 30 + u16(local + 26) + u16(local + 28);
      requireValid(start + len <= data.byteLength);
      const bytes = data.slice(start, start + len);
      if (method === 0) {
        requireValid(len === size);
        return bytes;
      }
      requireValid(method === 8);
      const reader = new Blob([bytes])
        .stream()
        .pipeThrough(new DecompressionStream('deflate-raw'))
        .getReader();
      const output = new Uint8Array(size);
      let used = 0;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          requireValid(used + value.length <= size);
          output.set(value, used);
          used += value.length;
        }
        requireValid(used === size);
        return output.buffer;
      } finally {
        await reader.cancel();
      }
    }
    p += 46 + n + u16(p + 30) + u16(p + 32);
  }
  throw Error('No supported mesh inside the model archive');
}

function md2(d: DataView, t: Triangles) {
  const h = (i: number) => d.getInt32(i * 4, true);
  requireValid(
    h(0) === 0x32504449 && h(1) === 8 && h(2) > 0 && h(3) > 0 && h(10) > 0 && h(16) <= d.byteLength,
  );
  const frame = h(14),
    corners = h(8) * 3;
  requireValid(
    corners > 0 &&
      corners <= 5_000_000 &&
      h(13) + h(8) * 12 <= d.byteLength &&
      frame + 40 + 4 * h(6) <= d.byteLength,
  );
  const f = (i: number) => d.getFloat32(frame + 4 * i, true);
  const p: number[] = [],
    uv: number[] = [];
  for (let i = 0; i < corners; i++) {
    const a = h(13) + 12 * Math.floor(i / 3) + 2 * (i % 3),
      v = d.getUint16(a, true),
      u = d.getUint16(a + 6, true);
    requireValid(v < h(6) && u < h(7));
    const coord = (j: number) => d.getUint8(frame + 40 + v * 4 + j) * f(j) + f(j + 3);
    p.push(coord(0), coord(2), coord(1));
    uv.push(d.getInt16(h(12) + 4 * u, true) / h(2), 1 - d.getInt16(h(12) + 4 * u + 2, true) / h(3));
  }
  t.start(p, uv);
  for (let i = 0; i < corners; i += 3) t.face([i, i + 1, i + 2]);
}

function threeDS(d: DataView, t: Triangles) {
  const word = (p: number) => d.getUint16(p, true);
  requireValid(word(0) === 0x4d4d);
  function read(p: number, end: number, depth: number) {
    requireValid(depth < 16);
    let positions: number[] | undefined,
      uv: number[] | undefined,
      faces: number[] = [];
    while (p < end) {
      const id = word(p),
        next = p + d.getUint32(p + 2, true);
      requireValid(next >= p + 6 && next <= end);
      let a = p + 6;
      if (id === 0x4000) {
        while (a < next && d.getUint8(a) !== 0) a++;
        requireValid(a < next);
        read(a + 1, next, depth + 1);
      } else if ([0x4d4d, 0x3d3d, 0x4100].includes(id)) read(a, next, depth + 1);
      else if (id === 0x4110 || id === 0x4140) {
        const count = word(a) * (id === 0x4110 ? 3 : 2);
        requireValid(a + 2 + count * 4 <= next);
        const values = Array.from({ length: count }, (_, i) => d.getFloat32(a + 2 + 4 * i, true));
        if (id === 0x4110) positions = values;
        else uv = values;
      } else if (id === 0x4120) {
        const count = word(a);
        requireValid(a + 2 + 8 * count <= next);
        for (let j = 0; j < count; j++)
          faces.push(word(a + 2 + j * 8), word(a + 4 + j * 8), word(a + 6 + j * 8));
      }
      p = next;
    }
    if (positions && faces.length) {
      t.start(positions, uv);
      for (let j = 0; j < faces.length; j += 3) t.face(faces.slice(j, j + 3));
    }
  }
  read(0, d.byteLength, 0);
}

function polygons(t: Triangles, ids: number[], counts: number[]) {
  let offset = 0;
  for (const n of counts) {
    requireValid(Number.isInteger(n) && n >= 3 && offset + n <= ids.length);
    t.face(ids.slice(offset, offset + n));
    offset += n;
  }
  requireValid(offset === ids.length);
}
// Legacy VTK POLYDATA stores numbers in big-endian order, with ASCII section headers.
function binaryVTK(data: ArrayBuffer, t: Triangles) {
  const view = new DataView(data);
  let pos = 0;
  function line() {
    const start = pos;
    while (pos < data.byteLength && view.getUint8(pos) !== 10) pos++;
    requireValid(pos < data.byteLength && pos - start <= 4096);
    return decoder.decode(data.slice(start, pos++)).trim();
  }
  requireValid(/^# vtk DataFile/i.test(line()));
  line();
  requireValid(line().toUpperCase() === 'BINARY' && /^DATASET\s+POLYDATA$/i.test(line()));
  const points = /^POINTS\s+(\d+)\s+(float|double)$/i.exec(line());
  requireValid(points);
  const width = points[2].toLowerCase() === 'float' ? 4 : 8,
    count = Number(points[1]);
  requireValid(count <= 5_000_000 && pos + count * 3 * width <= data.byteLength);
  const coords: number[] = [];
  for (let i = 0; i < count * 3; i++, pos += width)
    coords.push(width === 4 ? view.getFloat32(pos) : view.getFloat64(pos));
  t.start(coords);
  requireValid(line() === '');
  const header = /^POLYGONS\s+(\d+)\s+(\d+)$/i.exec(line());
  requireValid(header);
  const end = pos + Number(header[2]) * 4;
  requireValid(end <= data.byteLength);
  for (let i = 0; i < Number(header[1]); i++) {
    requireValid(pos + 4 <= end);
    const n = view.getUint32(pos);
    pos += 4;
    requireValid(n >= 3 && n <= count && pos + n * 4 <= end);
    const ids: number[] = [];
    for (let j = 0; j < n; j++, pos += 4) ids.push(view.getUint32(pos));
    t.face(ids);
  }
  requireValid(pos === end);
}

function textMesh(s: string, ext: string, t: Triangles) {
  if (ext === 'vtk') {
    requireValid(/\bASCII\b/i.test(s) && /DATASET\s+POLYDATA/i.test(s));
    const m = /\bPOINTS\s+(\d+)\s+\w+([\s\S]*?)\bPOLYGONS\s+(\d+)\s+(\d+)\s+([\d\s+-]+)/i.exec(s);
    requireValid(m);
    const p = numbers(m[2]),
      cells = numbers(m[5]);
    requireValid(p.length === Number(m[1]) * 3 && cells.length === Number(m[4]));
    t.start(p);
    let j = 0;
    for (let i = 0; i < Number(m[3]); i++) {
      const n = cells[j++];
      requireValid(n >= 3 && j + n <= cells.length);
      t.face(cells.slice(j, j + n));
      j += n;
    }
    requireValid(j === cells.length);
  } else if (ext === 'wrl' || ext === 'vrml') {
    for (const part of s
      .replace(/#[^\n]*/g, '')
      .split(/\bIndexedFaceSet\s*\{/)
      .slice(1)) {
      const points = /\bCoordinate\s*\{\s*point\s*\[([^\]]*)\]/.exec(part),
        faces = /coordIndex\s*\[([^\]]*)\]/.exec(part);
      if (!points || !faces) continue;
      t.start(numbers(points[1]));
      const reverse = /ccw\s+FALSE/i.test(part);
      let face: number[] = [];
      for (const i of [...numbers(faces[1]), -1]) {
        if (i === -1) {
          if (face.length) t.face(reverse ? face.reverse() : face);
          face = [];
        } else face.push(i);
      }
    }
  } else {
    requireValid(s.trimStart().startsWith('#usda'));
    for (const mesh of s.split(/\bdef\s+Mesh\s+/).slice(1)) {
      const field = (name: string) =>
        numbers(new RegExp('\\b' + name + '\\s*=\\s*\\[([^\\]]*)\\]').exec(mesh)?.[1] ?? '');
      t.start(field('points'));
      polygons(t, field('faceVertexIndices'), field('faceVertexCounts'));
    }
  }
}

function xmlMesh(s: string, ext: string, t: Triangles) {
  requireValid(!/<!DOCTYPE|<!ENTITY/i.test(s));
  const doc = new DOMParser().parseFromString(s, 'application/xml');
  requireValid(!doc.querySelector('parsererror'));
  const all = (el: Element | Document, name: string) => Array.from(el.getElementsByTagNameNS('*', name));
  for (const mesh of all(doc, 'mesh')) {
    if (ext === 'dae' || ext === 'kmz') {
      const ref = (el: Element) => doc.getElementById((el.getAttribute('source') ?? '').slice(1));
      for (const type of ['triangles', 'polylist', 'polygons'])
        for (const part of all(mesh, type)) {
          const inputs = all(part, 'input'),
            v = inputs.find((i) => i.getAttribute('semantic') === 'VERTEX');
          requireValid(v && inputs.length < 64);
          const vertices = ref(v);
          requireValid(vertices);
          const pos = all(vertices, 'input').find((i) => i.getAttribute('semantic') === 'POSITION');
          requireValid(pos);
          const source = ref(pos);
          requireValid(source);
          t.start(numbers(all(source, 'float_array')[0].textContent ?? ''));
          const off = (i: Element) => Number(i.getAttribute('offset') ?? 0);
          const stride = 1 + Math.max(...inputs.map(off));
          requireValid(stride > 0 && stride <= 64);
          for (const polygon of all(part, 'p')) {
            const ids = numbers(polygon.textContent ?? '').filter((_, i) => i % stride === off(v));
            if (type === 'polygons') t.face(ids);
            else if (type === 'polylist') polygons(t, ids, numbers(all(part, 'vcount')[0].textContent ?? ''));
            else for (let i = 0; i < ids.length; i += 3) t.face(ids.slice(i, i + 3));
          }
        }
    } else {
      const value = (el: Element, k: string) => {
        const text = el.getAttribute(k) ?? all(el, k)[0]?.textContent;
        requireValid(text?.trim());
        return Number(text);
      };
      t.start(all(mesh, 'vertex').flatMap((v) => ['x', 'y', 'z'].map((key) => value(v, key))));
      for (const f of all(mesh, 'triangle')) t.face(['v1', 'v2', 'v3'].map((key) => value(f, key)));
    }
  }
}

export async function parseArtwork(
  ext: string,
  data: ArrayBuffer,
  limits?: Partial<LoadBudget>,
): Promise<Geometry> {
  const t = new Triangles(budgetFor(limits));
  requireValid(data.byteLength > 0 && data.byteLength <= 64 * 1024 * 1024);
  if (
    ext === 'vtk' &&
    decoder.decode(data.slice(0, 12288)).split('\n', 3)[2]?.trim().toUpperCase() === 'BINARY'
  ) {
    binaryVTK(data, t);
  } else if (ext === 'md2') md2(new DataView(data), t);
  else if (ext === '3ds') threeDS(new DataView(data), t);
  else {
    if (new Uint8Array(data)[0] === 80 && new Uint8Array(data)[1] === 75) {
      const pattern =
        ext === '3mf' ? /\.model$/i : ext === 'amf' ? /\.amf$/i : ext === 'kmz' ? /\.dae$/i : /\.usd[a]?$/i;
      data = await member(data, pattern);
    }
    const text = decoder.decode(data);
    if (['dae', 'kmz', '3mf', 'amf'].includes(ext)) xmlMesh(text, ext, t);
    else textMesh(text, ext, t);
  }
  return t.finish();
}
