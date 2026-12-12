/**
 * Roar's own glTF 2.0 / GLB loader (downloaded only when a game loads a model).
 * Reads meshes, materials, pictures, vertex colours, node trees, skins and animations.
 * @internal
 */
import { mat4, Vec3, type Mat4 } from './math';
import { Geometry, Mesh, Node3D, Skeleton, SkinnedMesh, StandardMaterial, Texture } from './scene';
import { Clip, type Track } from './animation';

export interface LoadedModel {
  scene: Node3D;
  clips: Clip[];
}

const COMPONENT: Record<number, any> = {
  5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array,
};
const SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const SUPPORTED = new Set(['KHR_materials_emissive_strength', 'KHR_mesh_quantization', 'KHR_texture_transform', 'KHR_materials_unlit', 'EXT_meshopt_compression', 'KHR_meshopt_compression', 'KHR_draco_mesh_compression']);

export async function loadGLTF(url: string): Promise<LoadedModel> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`[Roar.js] Could not load model ${url} (${res.status})`);
  const data = await res.arrayBuffer();
  return parseGLTF(data, url);
}

export async function parseGLTF(data: ArrayBuffer, baseUrl = ''): Promise<LoadedModel> {
  let json: any;
  let bin: ArrayBuffer | undefined;
  const view = new DataView(data);
  if (data.byteLength >= 12 && view.getUint32(0, true) === 0x46546c67) {
    // GLB: header, then a JSON chunk and an optional BIN chunk.
    let off = 12;
    while (off < data.byteLength) {
      const len = view.getUint32(off, true);
      const type = view.getUint32(off + 4, true);
      const chunk = data.slice(off + 8, off + 8 + len);
      if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(chunk));
      else if (type === 0x004e4942) bin = chunk;
      off += 8 + len;
    }
  } else json = JSON.parse(new TextDecoder().decode(data));
  if (!json) throw new Error('[Roar.js] This file is not a glTF model.');

  const required: string[] = json.extensionsRequired ?? [];
  const missing = required.filter((e) => !SUPPORTED.has(e));
  if (missing.length) {
    throw new Error(`[Roar.js] This model uses ${missing.join(', ')}, which Roar's renderer cannot open yet. Try saving it without that option.`);
  }

  const base = baseUrl.includes('/') ? baseUrl.slice(0, baseUrl.lastIndexOf('/') + 1) : '';
  // ---------- Buffers ----------
  const buffers: ArrayBuffer[] = await Promise.all(
    (json.buffers ?? []).map(async (b: any, i: number) => {
      if (b.uri === undefined) {
        if (i === 0 && bin) return bin;
        // A stand-in for meshopt data that is only filled in after unpacking.
        if (b.extensions?.EXT_meshopt_compression?.fallback || b.extensions?.KHR_meshopt_compression?.fallback) return new ArrayBuffer(0);
        throw new Error('[Roar.js] Model buffer is missing.');
      }
      const r = await fetch(b.uri.startsWith('data:') ? b.uri : base + b.uri);
      return r.arrayBuffer();
    }),
  );

  // ---------- Compressed data (each decoder downloads only when a model needs it) ----------
  const usedExt: string[] = json.extensionsUsed ?? [];
  if (usedExt.includes('EXT_meshopt_compression') || usedExt.includes('KHR_meshopt_compression')) {
    const { unpackMeshopt } = await import('./meshopt');
    await unpackMeshopt(json, buffers);
  }
  // Draco parts are decoded up front; their accessors then read from here.
  const decoded = new Map<number, any>();
  if (usedExt.includes('KHR_draco_mesh_compression')) {
    const { decodeDraco } = await import('./draco');
    for (const mesh of json.meshes ?? []) for (const prim of mesh.primitives) {
      const ext = prim.extensions?.KHR_draco_mesh_compression;
      if (!ext) continue;
      const bv = json.bufferViews[ext.bufferView];
      const r = await decodeDraco(new Uint8Array(buffers[bv.buffer], bv.byteOffset ?? 0, bv.byteLength), ext.attributes);
      if (prim.indices !== undefined && r.indices) decoded.set(prim.indices, r.indices);
      for (const [name, data] of Object.entries(r.attributes)) if (prim.attributes[name] !== undefined) decoded.set(prim.attributes[name], data);
    }
  }

  // ---------- Accessors ----------
  const accessorCache = new Map<number, Float32Array | Uint16Array | Uint32Array | Uint8Array | Int16Array | Int8Array>();
  const readAccessor = (index: number, asFloat = true): any => {
    const key = index * 2 + (asFloat ? 1 : 0);
    if (accessorCache.has(key)) return accessorCache.get(key);
    if (decoded.has(index)) {
      const d = decoded.get(index);
      const out = asFloat && !(d instanceof Float32Array) ? Float32Array.from(d) : d;
      accessorCache.set(key, out);
      return out;
    }
    const acc = json.accessors[index];
    const size = SIZE[acc.type];
    const Type = COMPONENT[acc.componentType];
    const count = acc.count * size;
    let raw: any;
    if (acc.bufferView === undefined) raw = new Type(count);
    else {
      const bv = json.bufferViews[acc.bufferView];
      const buf = buffers[bv.buffer];
      const start = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
      const elemBytes = Type.BYTES_PER_ELEMENT * size;
      const stride = bv.byteStride && bv.byteStride !== elemBytes ? bv.byteStride : 0;
      if (!stride && start % Type.BYTES_PER_ELEMENT === 0) raw = new Type(buf, start, count);
      else {
        raw = new Type(count);
        const src = new Uint8Array(buf);
        const tmp = new Uint8Array(raw.buffer);
        const s = stride || elemBytes;
        for (let i = 0; i < acc.count; i++) tmp.set(src.subarray(start + i * s, start + i * s + elemBytes), i * elemBytes);
      }
    }
    if (acc.sparse) {
      raw = new Type(raw);
      const sp = acc.sparse;
      const idxView = json.bufferViews[sp.indices.bufferView];
      const valView = json.bufferViews[sp.values.bufferView];
      const IdxType = COMPONENT[sp.indices.componentType];
      const idx = new IdxType(buffers[idxView.buffer], (idxView.byteOffset ?? 0) + (sp.indices.byteOffset ?? 0), sp.count);
      const vals = new Type(buffers[valView.buffer], (valView.byteOffset ?? 0) + (sp.values.byteOffset ?? 0), sp.count * size);
      for (let i = 0; i < sp.count; i++) for (let k = 0; k < size; k++) raw[idx[i] * size + k] = vals[i * size + k];
    }
    let out = raw;
    if (asFloat && !(raw instanceof Float32Array)) {
      out = new Float32Array(count);
      const norm = acc.normalized;
      const max = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535, 5125: 4294967295 }[acc.componentType as 5120] ?? 1;
      for (let i = 0; i < count; i++) out[i] = norm ? Math.max(raw[i] / max, -1) : raw[i];
    }
    accessorCache.set(key, out);
    return out;
  };

  // ---------- Pictures ----------
  const images: Promise<Texture | null>[] = (json.images ?? []).map(async (img: any) => {
    try {
      let blob: Blob;
      if (img.bufferView !== undefined) {
        const bv = json.bufferViews[img.bufferView];
        blob = new Blob([new Uint8Array(buffers[bv.buffer], bv.byteOffset ?? 0, bv.byteLength)], { type: img.mimeType ?? 'image/png' });
      } else blob = await (await fetch(img.uri.startsWith('data:') ? img.uri : base + img.uri)).blob();
      const bmp = await createImageBitmap(blob, { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' } as any);
      const t = new Texture(bmp);
      t.flipY = false;
      return t;
    } catch (e) {
      console.warn('[Roar.js] A picture inside the model could not be opened:', e);
      return null;
    }
  });
  const textureFor = async (info: any, srgb: boolean): Promise<Texture | null> => {
    if (!info) return null;
    const tex = json.textures?.[info.index];
    if (tex?.source === undefined) return null;
    const base = await images[tex.source];
    if (!base) return null;
    const t = new Texture(base.source!);
    t.flipY = false;
    t.srgb = srgb;
    const sampler = tex.sampler !== undefined ? json.samplers?.[tex.sampler] : undefined;
    t.wrap = sampler && (sampler.wrapS === 33071 || sampler.wrapT === 33071) ? 'clamp' : 'repeat';
    return t;
  };

  // ---------- Materials ----------
  const materials: Promise<StandardMaterial>[] = (json.materials ?? []).map(async (m: any) => {
    const mat = new StandardMaterial();
    const pbr = m.pbrMetallicRoughness ?? {};
    const f = pbr.baseColorFactor ?? [1, 1, 1, 1];
    mat.color = [f[0], f[1], f[2]];
    mat.opacity = f[3];
    mat.metalness = pbr.metallicFactor ?? 1;
    mat.roughness = pbr.roughnessFactor ?? 1;
    mat.map = await textureFor(pbr.baseColorTexture, true);
    const e = m.emissiveFactor ?? [0, 0, 0];
    const strength = m.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1;
    mat.emissive = [e[0] * strength, e[1] * strength, e[2] * strength];
    mat.doubleSided = !!m.doubleSided;
    if (m.alphaMode === 'BLEND') mat.transparent = true;
    if (m.alphaMode === 'MASK') mat.alphaCutoff = m.alphaCutoff ?? 0.5;
    if (m.extensions?.KHR_materials_unlit) mat.unlit = true;
    return mat;
  });
  const defaultMaterial = () => {
    const m = new StandardMaterial();
    m.metalness = 1; m.roughness = 1;
    return m;
  };

  // ---------- Nodes ----------
  const nodes: Node3D[] = (json.nodes ?? []).map((n: any) => {
    const node = new Node3D();
    node.name = n.name ?? '';
    node.useQuaternion = true;
    if (n.matrix) {
      const m = new Float32Array(n.matrix) as Mat4;
      mat4.decompose(m, node.position, node.quaternion, node.scale);
    } else {
      if (n.translation) node.position.set(n.translation[0], n.translation[1], n.translation[2]);
      if (n.rotation) node.quaternion.set(n.rotation);
      if (n.scale) node.scale.set(n.scale[0], n.scale[1], n.scale[2]);
    }
    return node;
  });
  (json.nodes ?? []).forEach((n: any, i: number) => (n.children ?? []).forEach((c: number) => nodes[i].add(nodes[c])));

  // ---------- Meshes ----------
  const skinned: { mesh: SkinnedMesh; skin: number }[] = [];
  for (let i = 0; i < (json.nodes ?? []).length; i++) {
    const n = json.nodes[i];
    if (n.mesh === undefined) continue;
    const meshDef = json.meshes[n.mesh];
    for (const prim of meshDef.primitives) {
      const mode = prim.mode ?? 4;
      if (mode !== 4) { console.warn('[Roar.js] Only triangle meshes are supported in models for now.'); continue; }
      const a = prim.attributes;
      if (a.POSITION === undefined) continue;
      const position = new Float32Array(readAccessor(a.POSITION));
      let index: Uint16Array | Uint32Array | undefined;
      if (prim.indices !== undefined) {
        const raw = readAccessor(prim.indices, false);
        index = raw instanceof Uint32Array ? new Uint32Array(raw) : new Uint16Array(raw);
      }
      const geo = new Geometry(position, {
        normal: a.NORMAL !== undefined ? new Float32Array(readAccessor(a.NORMAL)) : undefined,
        uv: a.TEXCOORD_0 !== undefined ? new Float32Array(readAccessor(a.TEXCOORD_0)) : undefined,
        index,
      });
      if (!geo.normal) geo.computeNormals();
      let hasColors = false;
      if (a.COLOR_0 !== undefined) {
        geo.color = new Float32Array(readAccessor(a.COLOR_0));
        geo.colorSize = SIZE[json.accessors[a.COLOR_0].type] === 4 ? 4 : 3;
        hasColors = true;
      }
      const isSkinned = n.skin !== undefined && a.JOINTS_0 !== undefined && a.WEIGHTS_0 !== undefined;
      if (isSkinned) {
        geo.joints = new Uint16Array(readAccessor(a.JOINTS_0, false));
        geo.weights = new Float32Array(readAccessor(a.WEIGHTS_0));
      }
      const mat = prim.material !== undefined ? await materials[prim.material] : defaultMaterial();
      // Each mesh gets its own material copy so changing one actor's colour does not change others.
      const own = Object.assign(new StandardMaterial(), mat);
      own.color = [...mat.color] as [number, number, number];
      own.emissive = [...mat.emissive] as [number, number, number];
      own.vertexColors = hasColors;
      const mesh = isSkinned ? new SkinnedMesh(geo, own) : new Mesh(geo, own);
      mesh.name = meshDef.name ?? '';
      if (isSkinned) skinned.push({ mesh: mesh as SkinnedMesh, skin: n.skin });
      nodes[i].add(mesh);
    }
  }

  // ---------- Skins ----------
  for (const { mesh, skin } of skinned) {
    const s = json.skins[skin];
    const bones = s.joints.map((j: number) => nodes[j]);
    const ibm: Mat4[] = [];
    const data = s.inverseBindMatrices !== undefined ? readAccessor(s.inverseBindMatrices) : null;
    for (let k = 0; k < bones.length; k++) ibm.push(data ? new Float32Array(data.subarray(k * 16, k * 16 + 16)) : mat4.create());
    mesh.skeleton = new Skeleton(bones, ibm);
  }

  // ---------- Scene ----------
  const root = new Node3D();
  root.name = 'model';
  const sceneDef = json.scenes?.[json.scene ?? 0];
  const tops: number[] = sceneDef?.nodes ?? nodes.map((_, i) => i).filter((i) => !nodes[i].parent);
  for (const t of tops) root.add(nodes[t]);

  // ---------- Animations ----------
  const clips: Clip[] = (json.animations ?? []).map((an: any, ai: number) => {
    const tracks: Track[] = [];
    for (const ch of an.channels) {
      const path = ch.target.path;
      if (!['translation', 'rotation', 'scale'].includes(path) || ch.target.node === undefined) continue;
      const sm = an.samplers[ch.sampler];
      tracks.push({
        node: nodes[ch.target.node],
        path,
        times: new Float32Array(readAccessor(sm.input)),
        values: new Float32Array(readAccessor(sm.output)),
        interpolation: sm.interpolation ?? 'LINEAR',
      });
    }
    return new Clip(an.name ?? String(ai), tracks);
  });

  root.updateWorld();
  return { scene: root, clips };
}

/** Copy a node tree (with skins and animations pointing at the copy). */
export function cloneTree(root: Node3D, clips: Clip[]): LoadedModel {
  const map = new Map<Node3D, Node3D>();
  const copy = (n: Node3D): Node3D => {
    let c: Node3D;
    if (n instanceof SkinnedMesh) { c = new SkinnedMesh(n.geometry, n.material); }
    else if (n instanceof Mesh) c = new Mesh(n.geometry, n.material);
    else c = new Node3D();
    c.name = n.name;
    c.position.copy(n.position);
    c.rotation.set(n.rotation.x, n.rotation.y, n.rotation.z);
    c.quaternion.set(n.quaternion);
    c.useQuaternion = n.useQuaternion;
    c.scale.copy(n.scale);
    c.visible = n.visible;
    c.castShadow = n.castShadow;
    c.receiveShadow = n.receiveShadow;
    map.set(n, c);
    for (const ch of n.children) c.add(copy(ch));
    return c;
  };
  const out = copy(root);
  out.traverse((c) => {
    for (const [orig, cl] of map) {
      if (cl === c && orig instanceof SkinnedMesh && orig.skeleton) {
        (c as SkinnedMesh).skeleton = new Skeleton(orig.skeleton.bones.map((b) => map.get(b) ?? b), orig.skeleton.inverseBind);
      }
    }
  });
  const newClips = clips.map((cl) => new Clip(cl.name, cl.tracks.map((t) => ({ ...t, node: map.get(t.node) ?? t.node }))));
  return { scene: out, clips: newClips };
}

export { Vec3 };
