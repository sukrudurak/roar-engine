/**
 * Roar's own .fbx reader (binary FBX 7.x, the kind Blender, Maya, 3ds Max and Mixamo save).
 * Reads the object tree, meshes (any polygon size), normals, UVs, vertex colours, materials with colours,
 * pictures (packed inside the file or next to it) and units (centimetre files become metres).
 * Skins and animations are not read yet: for animated characters use .glb.
 * Downloaded only when a game loads an .fbx file. No outside code.
 * @internal
 */
import { Geometry, Mesh, Node3D, StandardMaterial, Texture } from './scene';
import { fetchBytes, resolveUrl, damaged, type FetchOptions } from './fetchfile';

interface FbxNode { name: string; props: any[]; children: FbxNode[] }

const child = (n: FbxNode | undefined, name: string) => n?.children.find((c) => c.name === name);
const kids = (n: FbxNode | undefined, name: string) => n?.children.filter((c) => c.name === name) ?? [];

/** Read the binary file into a tree. Packed number arrays are unpacked with the browser's own zlib reader. */
async function readTree(data: ArrayBuffer): Promise<FbxNode> {
  const u8 = new Uint8Array(data);
  const head = new TextDecoder().decode(u8.subarray(0, 18));
  if (head !== 'Kaydara FBX Binary') {
    if (new TextDecoder().decode(u8.subarray(0, 200)).includes('FBXHeaderExtension')) {
      throw new Error('[Roar.js] This .fbx file is saved as text. Save it as binary FBX (the usual choice) or as .glb.');
    }
    throw new Error('[Roar.js] This file is not an FBX model.');
  }
  const dv = new DataView(data);
  const version = dv.getUint32(23, true);
  const wide = version >= 7500;
  const pending: Promise<void>[] = [];
  const td = new TextDecoder();

  const readArray = (off: number, type: string): [any, number] => {
    const len = dv.getUint32(off, true), enc = dv.getUint32(off + 4, true), clen = dv.getUint32(off + 8, true);
    const Ctor: any = { f: Float32Array, d: Float64Array, l: BigInt64Array, i: Int32Array, b: Uint8Array }[type];
    if (off + 12 + clen > u8.length) throw new Error('[Roar.js] This FBX model is cut short.');
    if (len * Ctor.BYTES_PER_ELEMENT > 512 * 1024 * 1024) throw new Error('[Roar.js] This FBX model has a list too big to open safely.');
    const raw = u8.slice(off + 12, off + 12 + clen);
    const holder: { value: any } = { value: null };
    const make = (bytes: Uint8Array) => {
      const copy = new Uint8Array(len * Ctor.BYTES_PER_ELEMENT);
      copy.set(bytes.subarray(0, copy.length));
      const arr = new Ctor(copy.buffer);
      return type === 'l' ? Array.from(arr as BigInt64Array, Number) : arr;
    };
    if (enc === 0) holder.value = make(raw);
    else {
      const p = inflate(raw, len * Ctor.BYTES_PER_ELEMENT).then((b) => { holder.value = make(b); });
      p.catch(() => undefined);   // reported by Promise.all below; never left unhandled if reading stops early
      pending.push(p);
    }
    return [holder, off + 12 + clen];
  };

  const readNode = (off: number): [FbxNode | null, number] => {
    const end = wide ? Number(dv.getBigUint64(off, true)) : dv.getUint32(off, true);
    const numProps = wide ? Number(dv.getBigUint64(off + 8, true)) : dv.getUint32(off + 4, true);
    const nameLen = dv.getUint8(off + (wide ? 24 : 12));
    let p = off + (wide ? 25 : 13);
    if (end === 0) return [null, off + (wide ? 25 : 13)];
    const name = td.decode(u8.subarray(p, p + nameLen));
    p += nameLen;
    const props: any[] = [];
    for (let i = 0; i < numProps; i++) {
      const t = String.fromCharCode(u8[p]);
      p++;
      switch (t) {
        case 'Y': props.push(dv.getInt16(p, true)); p += 2; break;
        case 'C': props.push(!!u8[p]); p += 1; break;
        case 'I': props.push(dv.getInt32(p, true)); p += 4; break;
        case 'F': props.push(dv.getFloat32(p, true)); p += 4; break;
        case 'D': props.push(dv.getFloat64(p, true)); p += 8; break;
        case 'L': props.push(Number(dv.getBigInt64(p, true))); p += 8; break;
        case 'S': case 'R': {
          const len = dv.getUint32(p, true);
          const bytes = u8.subarray(p + 4, p + 4 + len);
          props.push(t === 'S' ? td.decode(bytes) : bytes.slice());
          p += 4 + len;
          break;
        }
        case 'f': case 'd': case 'l': case 'i': case 'b': {
          const [holder, next] = readArray(p, t);
          props.push(holder);
          p = next;
          break;
        }
        default: throw new Error(`[Roar.js] This .fbx file has data Roar cannot read (type ${t}).`);
      }
    }
    const node: FbxNode = { name, props, children: [] };
    while (p < end) {
      const [c, next] = readNode(p);
      if (!c) break;
      node.children.push(c);
      p = next;
    }
    return [node, end];
  };

  const root: FbxNode = { name: '', props: [], children: [] };
  let off = 27;
  while (off < data.byteLength - 13) {
    const [n, next] = readNode(off);
    if (!n) break;
    root.children.push(n);
    off = next;
  }
  await Promise.all(pending);
  // Swap array holders for the arrays.
  const fix = (n: FbxNode) => { n.props = n.props.map((v) => (v && typeof v === 'object' && 'value' in v ? v.value : v)); n.children.forEach(fix); };
  fix(root);
  return root;
}

/**
 * Unpack a deflated list, stopping at the size the file says it has (so a tiny packed list cannot unpack into
 * gigabytes). Errors come back through the returned promise, never as a stray rejection.
 */
async function inflate(bytes: Uint8Array, expected: number): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  writer.write(bytes as BufferSource).catch(() => undefined);
  writer.close().catch(() => undefined);
  const reader = ds.readable.getReader();
  const out = new Uint8Array(expected);
  let at = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const room = expected - at;
      out.set(value.subarray(0, room), at);
      at += Math.min(room, value.length);
      if (at >= expected) { await reader.cancel().catch(() => undefined); break; }
    }
  } catch {
    throw new Error('[Roar.js] This FBX model has a packed list that is damaged.');
  }
  return out;
}

/** Properties70 → name → values. */
function props70(n: FbxNode | undefined): Map<string, any[]> {
  const m = new Map<string, any[]>();
  for (const p of kids(child(n, 'Properties70'), 'P')) m.set(p.props[0], p.props.slice(4));
  return m;
}

type Q = [number, number, number, number];
const qmul = (a: Q, b: Q): Q => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
/** FBX Euler angles (degrees) in the file's order; order 0 = XYZ means X is applied first. */
function euler(deg: number[] | undefined, order = 0): Q {
  if (!deg) return [0, 0, 0, 1];
  const r = deg.map((d) => (d * Math.PI) / 360);
  const qx: Q = [Math.sin(r[0]), 0, 0, Math.cos(r[0])], qy: Q = [0, Math.sin(r[1]), 0, Math.cos(r[1])], qz: Q = [0, 0, Math.sin(r[2]), Math.cos(r[2])];
  const seq: Q[][] = [[qz, qy, qx], [qy, qz, qx], [qz, qx, qy], [qx, qz, qy], [qy, qx, qz], [qx, qy, qz]];
  const [a, b, c] = seq[order] ?? seq[0];
  return qmul(qmul(a, b), c);
}

export interface FbxResult { scene: Node3D; unit: number }

export async function parseFBX(data: ArrayBuffer, baseUrl = '', opts: FetchOptions = {}): Promise<FbxResult> {
  try {
    return await readFBX(data, baseUrl, opts);
  } catch (e) {
    throw damaged(e, 'FBX');
  }
}

async function readFBX(data: ArrayBuffer, baseUrl: string, opts: FetchOptions): Promise<FbxResult> {
  const tree = await readTree(data);
  const objects = child(tree, 'Objects');
  if (!objects) throw new Error('[Roar.js] This .fbx file has no objects in it.');
  const settings = props70(child(tree, 'GlobalSettings'));
  const unit = (settings.get('UnitScaleFactor')?.[0] ?? 1) / 100; // FBX counts in centimetres: 1 = 1 cm.
  const upAxis = settings.get('UpAxis')?.[0] ?? 1;
  const upSign = settings.get('UpAxisSign')?.[0] ?? 1;

  const byId = new Map<number, FbxNode>();
  for (const o of objects.children) byId.set(o.props[0], o);
  // Connections: child → parents (and the property they plug into).
  const parents = new Map<number, { id: number; prop?: string }[]>();
  const childrenOf = new Map<number, { id: number; prop?: string }[]>();
  for (const c of kids(child(tree, 'Connections'), 'C')) {
    const [, from, to, prop] = c.props;
    (parents.get(from) ?? parents.set(from, []).get(from)!).push({ id: to, prop });
    (childrenOf.get(to) ?? childrenOf.set(to, []).get(to)!).push({ id: from, prop });
  }
  const linked = (id: number, type: string) => (childrenOf.get(id) ?? []).map((c) => byId.get(c.id)).filter((n): n is FbxNode => !!n && n.name === type);

  const textureCache = new Map<number, Promise<Texture | null>>();
  const loadTexture = (tex: FbxNode): Promise<Texture | null> => {
    const id = tex.props[0];
    if (!textureCache.has(id)) textureCache.set(id, (async () => {
      try {
        const video = linked(id, 'Video')[0];
        const packed = child(video, 'Content')?.props[0];
        const file: string = child(tex, 'RelativeFilename')?.props[0] || child(tex, 'FileName')?.props[0] || '';
        let blob: Blob;
        if (packed instanceof Uint8Array && packed.length) blob = new Blob([packed as BlobPart]);
        else if (file) {
          const name = file.replace(/\\/g, '/');
          // The path saved in the file, or just the file name next to the model.
          const bytes = await fetchBytes(resolveUrl(name, baseUrl), opts).catch(() => fetchBytes(resolveUrl(name.split('/').pop()!, baseUrl), opts));
          blob = new Blob([bytes]);
        } else return null;
        const bmp = await createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' } as any);
        const t = new Texture(bmp);
        t.flipY = false;
        return t;
      } catch (e) {
        console.warn('[Roar.js] A picture for this .fbx model could not be opened:', e);
        return null;
      }
    })());
    return textureCache.get(id)!;
  };

  const materialCache = new Map<number, StandardMaterial>();
  const makeMaterial = (m: FbxNode | undefined): StandardMaterial => {
    if (!m) return new StandardMaterial();
    const id = m.props[0];
    if (materialCache.has(id)) return materialCache.get(id)!;
    const p = props70(m);
    const mat = new StandardMaterial();
    const col = p.get('DiffuseColor') ?? p.get('Diffuse');
    const factor = p.get('DiffuseFactor')?.[0] ?? 1;
    if (col) mat.color = [col[0] * factor, col[1] * factor, col[2] * factor];
    const em = p.get('EmissiveColor'), ef = p.get('EmissiveFactor')?.[0] ?? 1;
    if (em && (em[0] + em[1] + em[2]) * ef > 0.01) mat.emissive = [em[0] * ef, em[1] * ef, em[2] * ef];
    const opacity = p.get('Opacity')?.[0] ?? (p.get('TransparencyFactor') ? 1 - p.get('TransparencyFactor')![0] : 1);
    if (opacity < 0.999) { mat.opacity = Math.max(0, opacity); mat.transparent = true; }
    const shine = p.get('ShininessExponent')?.[0] ?? p.get('Shininess')?.[0];
    if (shine !== undefined) mat.roughness = Math.min(1, Math.max(0.05, Math.sqrt(2 / (shine + 2))));
    for (const c of childrenOf.get(id) ?? []) {
      const tex = byId.get(c.id);
      if (tex?.name === 'Texture' && (c.prop === 'DiffuseColor' || c.prop === 'Maya|baseColor' || c.prop === 'Diffuse')) {
        void loadTexture(tex).then((t) => { if (t) { mat.map = t; if (!col) mat.color = [1, 1, 1]; } });
      }
    }
    materialCache.set(id, mat);
    return mat;
  };

  /** One FBX layer element (normals, UVs, colours) as a value per polygon corner. */
  const layer = (el: FbxNode | undefined, dataName: string, indexName: string, size: number, polyIndex: Int32Array, cornerToPoly: Int32Array) => {
    if (!el) return null;
    const values = child(el, dataName)?.props[0];
    if (!values) return null;
    const idx = child(el, indexName)?.props[0] as Int32Array | undefined;
    const mapping: string = child(el, 'MappingInformationType')?.props[0] ?? 'ByPolygonVertex';
    const ref: string = child(el, 'ReferenceInformationType')?.props[0] ?? 'Direct';
    const out = new Float32Array(polyIndex.length * size);
    for (let c = 0; c < polyIndex.length; c++) {
      let k: number;
      if (mapping === 'ByPolygonVertex') k = c;
      else if (mapping === 'ByPolygon') k = cornerToPoly[c];
      else if (mapping === 'AllSame') k = 0;
      else k = polyIndex[c] < 0 ? ~polyIndex[c] : polyIndex[c]; // ByVertice / ByControlPoint
      if (ref !== 'Direct' && idx) k = idx[k];
      for (let s = 0; s < size; s++) out[c * size + s] = values[k * size + s];
    }
    return out;
  };

  const makeMeshes = (g: FbxNode, materials: StandardMaterial[]): Mesh[] => {
    const verts = child(g, 'Vertices')?.props[0] as Float64Array | undefined;
    const pvi = child(g, 'PolygonVertexIndex')?.props[0] as Int32Array | undefined;
    if (!verts || !pvi) return [];
    const cornerToPoly = new Int32Array(pvi.length);
    let poly = 0;
    for (let c = 0; c < pvi.length; c++) { cornerToPoly[c] = poly; if (pvi[c] < 0) poly++; }
    const normals = layer(child(g, 'LayerElementNormal'), 'Normals', 'NormalsIndex', 3, pvi, cornerToPoly);
    const uvs = layer(child(g, 'LayerElementUV'), 'UV', 'UVIndex', 2, pvi, cornerToPoly);
    const colours = layer(child(g, 'LayerElementColor'), 'Colors', 'ColorIndex', 4, pvi, cornerToPoly);
    const matEl = child(g, 'LayerElementMaterial');
    const matIdx = child(matEl, 'Materials')?.props[0] as Int32Array | undefined;
    const matMapping: string = child(matEl, 'MappingInformationType')?.props[0] ?? 'AllSame';
    // Triangles (fans) per material.
    const groups = new Map<number, number[]>();
    let start = 0;
    poly = 0;
    for (let c = 0; c < pvi.length; c++) {
      if (pvi[c] >= 0) continue;
      const m = matIdx ? (matMapping === 'AllSame' ? matIdx[0] : matIdx[poly] ?? 0) : 0;
      const list = groups.get(m) ?? groups.set(m, []).get(m)!;
      for (let k = start + 1; k < c; k++) list.push(start, k, k + 1);
      start = c + 1;
      poly++;
    }
    const meshes: Mesh[] = [];
    for (const [m, corners] of groups) {
      const n = corners.length;
      const pos = new Float32Array(n * 3);
      const nor = normals ? new Float32Array(n * 3) : undefined;
      const uv = uvs ? new Float32Array(n * 2) : undefined;
      const col = colours ? new Float32Array(n * 4) : undefined;
      corners.forEach((c, i) => {
        const v = pvi[c] < 0 ? ~pvi[c] : pvi[c];
        pos[i * 3] = verts[v * 3]; pos[i * 3 + 1] = verts[v * 3 + 1]; pos[i * 3 + 2] = verts[v * 3 + 2];
        if (nor) nor.set(normals!.subarray(c * 3, c * 3 + 3), i * 3);
        if (uv) uv.set(uvs!.subarray(c * 2, c * 2 + 2), i * 2);
        if (col) col.set(colours!.subarray(c * 4, c * 4 + 4), i * 4);
      });
      const geo = new Geometry(pos, { normal: nor, uv });
      if (!nor) geo.computeNormals();
      if (col) { geo.color = col; geo.colorSize = 4; }
      const mat = materials[m] ?? materials[0] ?? new StandardMaterial();
      if (col && !materials.length) mat.vertexColors = true;
      meshes.push(new Mesh(geo, mat));
    }
    return meshes;
  };

  // Build every model node, then hang them on their parents.
  const nodes = new Map<number, Node3D>();
  const root = new Node3D();
  for (const o of objects.children) {
    if (o.name !== 'Model') continue;
    const id = o.props[0];
    const p = props70(o);
    const node = new Node3D();
    node.name = String(o.props[1] ?? '').split('\u0000')[0];
    const t = p.get('Lcl Translation'), s = p.get('Lcl Scaling');
    if (t) node.position.set(t[0], t[1], t[2]);
    if (s) node.scale.set(s[0], s[1], s[2]);
    const order = p.get('RotationOrder')?.[0] ?? 0;
    let q = euler(p.get('Lcl Rotation'), order);
    const pre = p.get('PreRotation'), post = p.get('PostRotation');
    if (pre) q = qmul(euler(pre), q);
    if (post) { const pq = euler(post); q = qmul(q, [-pq[0], -pq[1], -pq[2], pq[3]]); }
    node.quaternion.set(q);
    node.useQuaternion = true;
    if (o.props[2] === 'Mesh') {
      const materials = linked(id, 'Material').map(makeMaterial);
      // Materials are listed in connection order, which is the order the mesh numbers them.
      const holder = new Node3D();
      const gt = p.get('GeometricTranslation'), gr = p.get('GeometricRotation'), gs = p.get('GeometricScaling');
      if (gt) holder.position.set(gt[0], gt[1], gt[2]);
      if (gs) holder.scale.set(gs[0], gs[1], gs[2]);
      if (gr) { holder.quaternion.set(euler(gr)); holder.useQuaternion = true; }
      for (const g of linked(id, 'Geometry')) holder.add(...makeMeshes(g, materials));
      node.add(holder);
    }
    nodes.set(id, node);
  }
  for (const [id, node] of nodes) {
    const parent = (parents.get(id) ?? []).map((x) => nodes.get(x.id)).find(Boolean);
    (parent ?? root).add(node);
  }
  // Metres, and Y up.
  const top = new Node3D();
  top.add(root);
  root.scale.setScalar(unit);
  if (upAxis === 2) { const a = (-upSign * Math.PI) / 4; root.quaternion.set([Math.sin(a), 0, 0, Math.cos(a)]); root.useQuaternion = true; }
  return { scene: top, unit };
}

export async function loadFBX(url: string, opts: FetchOptions = {}): Promise<FbxResult> {
  return parseFBX(await fetchBytes(url, opts), url, opts);
}
