/**
 * Extra makers and readers for Roar's 3D engine, downloaded the first time a game uses one:
 * - textGeometry(): real 3D letters, traced from text the browser draws (any font the computer has);
 * - parseOBJ(), parseSTL(), parsePLY(): common 3D model files (3D printing, scanners, modelling tools).
 * @internal
 */
import { Geometry } from './scene';
import { damaged } from './fetchfile';

const idxArray = (idx: number[], vertexCount: number) => (vertexCount > 65535 ? new Uint32Array(idx) : new Uint16Array(idx));

// =====================================================================
// 3D letters
// =====================================================================

export interface TextOptions {
  /** Height of the capital letters in units. */
  size?: number;
  /** Thickness in units. */
  depth?: number;
  /** CSS font family. */
  font?: string;
  /** CSS font weight (400 normal, 700 bold, 900 black). */
  weight?: number;
}

/**
 * Draw the text on a hidden canvas, trace its outline (marching squares) and pull it out into 3D:
 * flat front and back, smooth sides. Solid inside parts are joined into big rectangles to stay light.
 */
export function textGeometry(text: string, opts: TextOptions = {}): Geometry {
  const px = 96;                                    // drawing size: enough detail, quick to trace
  const font = `${opts.weight ?? 800} ${px}px ${opts.font ?? '"Arial Black", "Helvetica Neue", Arial, sans-serif'}`;
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = font;
  const pad = 4;
  const W = Math.max(8, Math.ceil(probe.measureText(text).width) + pad * 2);
  const H = Math.ceil(px * 1.35) + pad * 2;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#fff'; g.font = font; g.textBaseline = 'alphabetic';
  g.fillText(text, pad, pad + px);
  const img = g.getImageData(0, 0, W, H).data;
  const val = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : img[(y * W + x) * 4] / 255);

  const s = (opts.size ?? 1) / (px * 0.72);          // capital letters are about 0.72 of the font size
  const half = (opts.depth ?? 0.3) / 2;
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const walls: number[] = [];                       // side vertices, smoothed at the end
  const P = (x: number, y: number): [number, number] => [x * s, -y * s];
  const vert = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
    pos.push(x, y, z); nor.push(nx, ny, nz); return pos.length / 3 - 1;
  };
  /** A flat polygon on the front (+z) and the back (−z). Points are counter-clockwise in world space. */
  const cap = (pts: [number, number][]) => {
    const f = pts.map(([x, y]) => vert(x, y, half, 0, 0, 1));
    const b = pts.map(([x, y]) => vert(x, y, -half, 0, 0, -1));
    for (let i = 1; i < pts.length - 1; i++) { idx.push(f[0], f[i], f[i + 1]); idx.push(b[0], b[i + 1], b[i]); }
  };
  const area = (pts: [number, number][]) => {
    let a = 0;
    for (let i = 0; i < pts.length; i++) { const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length]; a += x1 * y2 - x2 * y1; }
    return a / 2;
  };

  // Mark solid cells; edge cells are traced one by one.
  const cw = W - 1, ch = H - 1;
  const full = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const a = val(x, y), b = val(x + 1, y), cc = val(x + 1, y + 1), d = val(x, y + 1);
    const ins = [a, b, cc, d].map((v) => v >= 0.5);
    const n = ins.filter(Boolean).length;
    if (n === 4) { full[y * cw + x] = 1; continue; }
    if (n === 0) continue;
    // Corners in order and the crossing points between them.
    const corners: [number, number, number][] = [[x, y, a], [x + 1, y, b], [x + 1, y + 1, cc], [x, y + 1, d]];
    const poly: { p: [number, number]; cross: boolean }[] = [];
    for (let i = 0; i < 4; i++) {
      const [x1, y1, v1] = corners[i], [x2, y2, v2] = corners[(i + 1) % 4];
      if (v1 >= 0.5) poly.push({ p: [x1, y1], cross: false });
      if ((v1 >= 0.5) !== (v2 >= 0.5)) {
        const t = (0.5 - v1) / (v2 - v1);
        poly.push({ p: [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t], cross: true });
      }
    }
    let world = poly.map((q) => P(q.p[0], q.p[1]));
    let order = poly;
    if (area(world) < 0) { world = world.reverse(); order = [...poly].reverse(); }
    cap(world);
    // Sides: the edge between two crossing points is part of the outline.
    for (let i = 0; i < order.length; i++) {
      const j = (i + 1) % order.length;
      if (!order[i].cross || !order[j].cross) continue;
      const [x1, y1] = world[i], [x2, y2] = world[j];
      const dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy) || 1;
      const nx = dy / l, ny = -dx / l;              // outside of a counter-clockwise outline
      const a0 = vert(x1, y1, half, nx, ny, 0), a1 = vert(x2, y2, half, nx, ny, 0);
      const b1 = vert(x2, y2, -half, nx, ny, 0), b0 = vert(x1, y1, -half, nx, ny, 0);
      idx.push(a0, b0, b1, a0, b1, a1);
      walls.push(a0, a1, b1, b0);
    }
  }
  // Solid parts: join runs of full cells into rectangles (rows first, then stack equal rows).
  const used = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    if (!full[y * cw + x] || used[y * cw + x]) continue;
    let x2 = x;
    while (x2 + 1 < cw && full[y * cw + x2 + 1] && !used[y * cw + x2 + 1]) x2++;
    let y2 = y;
    grow: while (y2 + 1 < ch) {
      for (let k = x; k <= x2; k++) if (!full[(y2 + 1) * cw + k] || used[(y2 + 1) * cw + k]) break grow;
      y2++;
    }
    for (let yy = y; yy <= y2; yy++) for (let k = x; k <= x2; k++) used[yy * cw + k] = 1;
    cap([P(x, y2 + 1), P(x2 + 1, y2 + 1), P(x2 + 1, y), P(x, y)]);
  }

  // Smooth the sides where neighbouring panels meet at a gentle angle (curves look round, corners stay sharp).
  const groups = new Map<string, number[]>();
  for (const v of walls) {
    const key = `${Math.round(pos[v * 3] * 1e4)},${Math.round(pos[v * 3 + 1] * 1e4)},${pos[v * 3 + 2] > 0 ? 1 : 0}`;
    let g2 = groups.get(key);
    if (!g2) groups.set(key, (g2 = []));
    g2.push(v);
  }
  const smooth = new Float32Array(nor);
  for (const list of groups.values()) {
    for (const v of list) {
      let x = 0, y = 0;
      for (const u of list) {
        const d = nor[v * 3] * nor[u * 3] + nor[v * 3 + 1] * nor[u * 3 + 1];
        if (d > 0.6) { x += nor[u * 3]; y += nor[u * 3 + 1]; }
      }
      const l = Math.hypot(x, y) || 1;
      smooth[v * 3] = x / l; smooth[v * 3 + 1] = y / l;
    }
  }
  for (let i = 0; i < smooth.length; i++) nor[i] = smooth[i];

  // Centre it.
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    minX = Math.min(minX, pos[i]); maxX = Math.max(maxX, pos[i]);
    minY = Math.min(minY, pos[i + 1]); maxY = Math.max(maxY, pos[i + 1]);
  }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  for (let i = 0; i < pos.length; i += 3) { pos[i] -= cx; pos[i + 1] -= cy; }
  return new Geometry(new Float32Array(pos), { normal: new Float32Array(nor), index: idxArray(idx, pos.length / 3) });
}

// =====================================================================
// Model files
// =====================================================================

/** Wavefront .obj (text): positions, texture coordinates, normals and faces (made into triangles). */
export function parseOBJ(text: string): Geometry {
  try { return readOBJ(text); } catch (e) { throw damaged(e, 'OBJ'); }
}

function readOBJ(text: string): Geometry {
  const v: number[][] = [], vt: number[][] = [], vn: number[][] = [], vc: number[][] = [];
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [];
  const seen = new Map<string, number>();
  let hasUv = false, hasNormal = false, hasColor = false;
  const ref = (n: string, len: number) => { const i = parseInt(n, 10); return i < 0 ? len + i : i - 1; };
  const lines = text.split('\n');
  let lineNo = 0;
  const num = (t: string | undefined) => { const n = Number(t); if (t === undefined || !Number.isFinite(n)) throw new Error(`[Roar.js] This OBJ model is damaged: line ${lineNo} has "${String(t).slice(0, 20)}" where a number should be.`); return n; };
  for (const raw of lines) {
    lineNo++;
    const line = raw.trim();
    if (!line || line[0] === '#') continue;
    const parts = line.split(/\s+/);
    const k = parts[0];
    if (k === 'v') {
      v.push([num(parts[1]), num(parts[2]), num(parts[3])]);
      if (parts.length >= 7) { vc[v.length - 1] = [+parts[4], +parts[5], +parts[6]]; hasColor = true; }
    } else if (k === 'vt') vt.push([+parts[1], +(parts[2] ?? 0)]);
    else if (k === 'vn') vn.push([+parts[1], +parts[2], +parts[3]]);
    else if (k === 'f') {
      const corners = parts.slice(1).map((c) => {
        let id = seen.get(c);
        if (id === undefined) {
          const [a, b, n] = c.split('/');
          const p = v[ref(a, v.length)];
          if (!p) throw new Error(`[Roar.js] This OBJ model is damaged: line ${lineNo} uses corner ${a}, but the file has ${v.length} corners.`);
          pos.push(p[0], p[1], p[2]);
          const t = b ? vt[ref(b, vt.length)] : undefined;
          if (t) hasUv = true;
          uv.push(t?.[0] ?? 0, t?.[1] ?? 0);
          const nn = n ? vn[ref(n, vn.length)] : undefined;
          if (nn) hasNormal = true;
          nor.push(nn?.[0] ?? 0, nn?.[1] ?? 0, nn?.[2] ?? 0);
          const cc = vc[ref(a, v.length)];
          col.push(cc?.[0] ?? 1, cc?.[1] ?? 1, cc?.[2] ?? 1);
          id = pos.length / 3 - 1;
          seen.set(c, id);
        }
        return id;
      });
      for (let i = 1; i < corners.length - 1; i++) idx.push(corners[0], corners[i], corners[i + 1]);
    }
  }
  const geo = new Geometry(new Float32Array(pos), {
    normal: hasNormal ? new Float32Array(nor) : undefined,
    uv: hasUv ? new Float32Array(uv) : undefined,
    index: idxArray(idx, pos.length / 3),
  });
  if (hasColor) geo.color = new Float32Array(col);
  return geo;
}

/** .stl (3D printing): binary or text; flat triangles with their own normals. */
export function parseSTL(data: ArrayBuffer): Geometry {
  try { return readSTL(data); } catch (e) { throw damaged(e, 'STL'); }
}

function readSTL(data: ArrayBuffer): Geometry {
  const dv = new DataView(data);
  const pos: number[] = [], nor: number[] = [];
  const count = data.byteLength >= 84 ? dv.getUint32(80, true) : 0;
  if (data.byteLength === 84 + count * 50) {
    for (let i = 0; i < count; i++) {
      const o = 84 + i * 50;
      const n = [dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)];
      for (let k = 0; k < 3; k++) {
        const p = o + 12 + k * 12;
        pos.push(dv.getFloat32(p, true), dv.getFloat32(p + 4, true), dv.getFloat32(p + 8, true));
        nor.push(n[0], n[1], n[2]);
      }
    }
  } else {
    const text = new TextDecoder().decode(data);
    const re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) pos.push(+m[1], +m[2], +m[3]);
  }
  // Work out each triangle's normal (files often store zeros).
  const out = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 9) {
    const e1 = [pos[i + 3] - pos[i], pos[i + 4] - pos[i + 1], pos[i + 5] - pos[i + 2]];
    const e2 = [pos[i + 6] - pos[i], pos[i + 7] - pos[i + 1], pos[i + 8] - pos[i + 2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(n[0], n[1], n[2]);
    n = l > 0 ? n.map((x) => x / l) : [nor[i] ?? 0, nor[i + 1] ?? 1, nor[i + 2] ?? 0];
    for (let k = 0; k < 3; k++) out.set(n, i + k * 3);
  }
  const vc = pos.length / 3;
  return new Geometry(new Float32Array(pos), { normal: out, index: idxArray(Array.from({ length: vc }, (_, i) => i), vc) });
}

/** .ply (scanners, point clouds with faces): text or binary; positions, normals, colours, texture coordinates. */
export function parsePLY(data: ArrayBuffer): Geometry {
  try { return readPLY(data); } catch (e) { throw damaged(e, 'PLY'); }
}

function readPLY(data: ArrayBuffer): Geometry {
  const bytes = new Uint8Array(data);
  const head = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 8192)));
  const endAt = head.indexOf('end_header');
  if (endAt < 0) throw new Error('[Roar.js] This .ply file has no header.');
  const lines = head.slice(0, endAt).split(/\r?\n/);
  const bodyStart = new TextEncoder().encode(head.slice(0, endAt + 'end_header'.length)).length + (head[endAt + 10] === '\r' ? 2 : 1);
  const format = (lines.find((l) => l.startsWith('format')) ?? 'format ascii').split(/\s+/)[1];
  type Prop = { name: string; type: string; list?: { count: string; item: string } };
  const elements: { name: string; count: number; props: Prop[] }[] = [];
  for (const l of lines) {
    const p = l.trim().split(/\s+/);
    if (p[0] === 'element') elements.push({ name: p[1], count: +p[2], props: [] });
    else if (p[0] === 'property' && elements.length) {
      if (p[1] === 'list') elements[elements.length - 1].props.push({ name: p[4], type: 'list', list: { count: p[2], item: p[3] } });
      else elements[elements.length - 1].props.push({ name: p[2], type: p[1] });
    }
  }
  const sizes: Record<string, number> = { char: 1, uchar: 1, int8: 1, uint8: 1, short: 2, ushort: 2, int16: 2, uint16: 2, int: 4, uint: 4, int32: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };
  const little = format !== 'binary_big_endian';
  // The header says how many corners and faces follow: check that the file can really hold them before making room.
  const body = bytes.length - bodyStart;
  for (const el of elements) {
    if (!Number.isInteger(el.count) || el.count < 0) throw new Error(`[Roar.js] This .ply file is damaged: "${el.name}" has a wrong count.`);
    const least = format === 'ascii' ? 2 : el.props.reduce((n, p) => n + (p.list ? sizes[p.list.count] ?? 1 : sizes[p.type] ?? 1), 0);
    if (el.count * Math.max(1, least) > body) throw new Error(`[Roar.js] This .ply file is cut short: its header promises ${el.count.toLocaleString('en-GB')} ${el.name} items, more than the file holds.`);
  }
  const dv = new DataView(data);
  let off = bodyStart;
  const readBin = (t: string): number => {
    let v: number;
    switch (t) {
      case 'char': case 'int8': v = dv.getInt8(off); break;
      case 'uchar': case 'uint8': v = dv.getUint8(off); break;
      case 'short': case 'int16': v = dv.getInt16(off, little); break;
      case 'ushort': case 'uint16': v = dv.getUint16(off, little); break;
      case 'int': case 'int32': v = dv.getInt32(off, little); break;
      case 'uint': case 'uint32': v = dv.getUint32(off, little); break;
      case 'double': case 'float64': v = dv.getFloat64(off, little); break;
      default: v = dv.getFloat32(off, little);
    }
    off += sizes[t] ?? 4;
    return v;
  };
  const words = format === 'ascii' ? new TextDecoder().decode(bytes.subarray(bodyStart)).split(/\s+/).filter(Boolean) : [];
  let w = 0;
  const read = (t: string) => (format === 'ascii' ? +words[w++] : readBin(t));

  const pos: number[] = [], nor: number[] = [], col: number[] = [], uv: number[] = [], idx: number[] = [];
  let hasN = false, hasC = false, hasUv = false;
  for (const el of elements) {
    for (let i = 0; i < el.count; i++) {
      const rec: Record<string, number | number[]> = {};
      for (const p of el.props) {
        if (p.list) { const n = read(p.list.count); const items: number[] = []; for (let k = 0; k < n; k++) items.push(read(p.list.item)); rec[p.name] = items; }
        else rec[p.name] = read(p.type);
      }
      if (el.name === 'vertex') {
        pos.push(rec.x as number, rec.y as number, rec.z as number);
        if ('nx' in rec) { hasN = true; nor.push(rec.nx as number, rec.ny as number, rec.nz as number); }
        if ('red' in rec) {
          hasC = true;
          const t = el.props.find((p) => p.name === 'red')!.type;
          const k = t.includes('char') || t.includes('int8') ? 1 / 255 : 1;
          col.push((rec.red as number) * k, (rec.green as number) * k, (rec.blue as number) * k);
        }
        const u = (rec.s ?? rec.u ?? rec.texture_u) as number | undefined, vv = (rec.t ?? rec.v ?? rec.texture_v) as number | undefined;
        if (u !== undefined && vv !== undefined) { hasUv = true; uv.push(u, vv); }
      } else if (el.name === 'face') {
        const f = (rec.vertex_indices ?? rec.vertex_index) as number[] | undefined;
        if (f) for (let k = 1; k < f.length - 1; k++) idx.push(f[0], f[k], f[k + 1]);
      }
    }
  }
  const vc = pos.length / 3;
  const geo = new Geometry(new Float32Array(pos), {
    normal: hasN ? new Float32Array(nor) : undefined,
    uv: hasUv ? new Float32Array(uv) : undefined,
    index: idx.length ? idxArray(idx, vc) : undefined,
  });
  if (!hasN && !idx.length) geo.normal = new Float32Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0));
  if (hasC) geo.color = new Float32Array(col);
  return geo;
}
