import { Geometry } from './scene';

interface Attribute {
  count: number;
  itemSize: number;
  getX(i: number): number;
  getY(i: number): number;
  getZ(i: number): number;
  getW(i: number): number;
}

/** Structural interface. Compatible with interleaved and normalised attributes. */
export interface TriangleBuffer {
  attributes: { position?: Attribute; normal?: Attribute; uv?: Attribute; color?: Attribute };
  index?: Pick<Attribute, 'count'|'getX'> | null;
  drawRange?: { start: number; count: number };
}

/** Copy a triangle buffer so the caller can release the original immediately. */
export function copyTriangles(input: TriangleBuffer): Geometry {
  const {position, normal, uv, color} = input.attributes;
  if (!position || !Number.isSafeInteger(position.count) || position.count < 3) throw Error('Missing triangle positions');
  const count = position.count;
  function read(a: Attribute, size: number) {
    if (a.count !== count || a.itemSize !== size) throw Error('Inconsistent vertex attributes');
    const out = new Float32Array(count * size);
    for (let i = 0; i < count; i++) {
      out[i*size] = a.getX(i);
      out[i*size+1] = a.getY(i);
      if (size >= 3) out[i*size+2] = a.getZ(i);
      if (size === 4) out[i*size+3] = a.getW(i);
    }
    if (!out.every(Number.isFinite)) throw Error('Invalid vertex value');
    return out;
  }
  const total = input.index?.count ?? count;
  const {start, count: length} = input.drawRange ?? {start: 0, count: total};
  const size = Math.min(total - start, length);
  if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(size) || size < 3 || size % 3) throw Error('Incomplete triangles');
  const index = count > 65535 ? new Uint32Array(size) : new Uint16Array(size);
  for (let i = 0; i < size; i++) {
    const j = input.index ? input.index.getX(start+i) : start+i;
    if (!Number.isSafeInteger(j) || j < 0 || j >= count) throw Error('Invalid triangle index');
    index[i] = j;
  }
  const geo = new Geometry(read(position, 3), { index, normal: normal && read(normal, 3), uv: uv && read(uv, 2) });
  if (color) {
    geo.colorSize = color.itemSize === 4 ? 4 : 3;
    geo.color = read(color, geo.colorSize);
  }
  return geo;
}
