import { finish } from './finish';
/**
 * Roar's own glTF 2.0 / GLB loader (downloaded only when a game loads a model).
 * Reads meshes, materials, pictures, vertex colours, node trees, skins and animations.
 * Used by the advanced 3D API.
 */
import { mat4, Vec3, type Mat4 } from './math';
import { Geometry, AmbientLight, HemisphereLight, PointLight, DirectionalLight, SpotLight, Light, InstancedMesh, Mesh, Node3D, Skeleton, SkinnedMesh, StandardMaterial, Texture } from './scene';
import { Clip, type Track } from './animation';
import { fetchBytes, resolveUrl, budgetFor, pictureSize, damaged, type FetchOptions } from './fetchfile';

export interface LoadedModel {
  scene: Node3D;
  clips: Clip[];
}

const COMPONENT: Record<number, any> = {
  5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array,
};
const SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const SUPPORTED = new Set(['KHR_materials_emissive_strength', 'KHR_mesh_quantization', 'KHR_texture_transform', 'KHR_materials_unlit', 'EXT_meshopt_compression', 'KHR_meshopt_compression', 'KHR_draco_mesh_compression']);

export async function loadGLTF(url: string, opts: FetchOptions = {}): Promise<LoadedModel> {
  return parseGLTF(await fetchBytes(url, opts), url, opts);
}

export async function parseGLTF(data: ArrayBuffer, baseUrl = '', opts: FetchOptions = {}): Promise<LoadedModel> {
  try {
    return await readGLTF(data, baseUrl, opts);
  } catch (e) {
    throw damaged(e, 'glTF');
  }
}

async function readGLTF(data: ArrayBuffer, baseUrl: string, opts: FetchOptions): Promise<LoadedModel> {
  const budget = budgetFor(opts.budget);
  /** A clear message about a broken part of the file. */
  const bad = (what: string) => new Error(`[Roar.js] This model is damaged: ${what}.`);
  let json: any;
  let bin: ArrayBuffer | undefined;
  const view = new DataView(data);
  if (data.byteLength >= 12 && view.getUint32(0, true) === 0x46546c67) {
    // GLB: header, then a JSON chunk and an optional BIN chunk.
    let off = 12;
    while (off < data.byteLength) {
      if (off + 8 > data.byteLength) throw bad('the file is cut short');
      const len = view.getUint32(off, true);
      const type = view.getUint32(off + 4, true);
      if (off + 8 + len > data.byteLength) throw bad('the file is cut short (a part is longer than what is left)');
      const chunk = data.slice(off + 8, off + 8 + len);
      if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(chunk));
      else if (type === 0x004e4942) bin = chunk;
      off += 8 + len;
    }
  } else json = JSON.parse(new TextDecoder().decode(data));
  if (!json || typeof json !== 'object') throw new Error('[Roar.js] This file is not a glTF model.');
  for (const k of ['buffers', 'bufferViews', 'accessors', 'meshes', 'nodes', 'materials', 'images', 'textures', 'animations', 'skins']) {
    if (json[k] !== undefined && !Array.isArray(json[k])) throw bad(`"${k}" is not a list`);
  }

  const required: string[] = json.extensionsRequired ?? [];
  // Accept required material extensions only when every use can be rendered.
  if (!Array.isArray(required)) throw bad('invalid extensionsRequired');
  const missing = required.filter(e => {
    if (SUPPORTED.has(e)) return false;
    if (!/^KHR_materials_(ior|volume|transmission|clearcoat|anisotropy)$/.test(e)) return true;
    for (const m of json.materials ?? []) {
      const values = m.extensions?.[e];
      if (!values) continue;
      for (const key of Object.keys(values)) {
        if (e === 'KHR_materials_volume' && key === 'thicknessTexture') continue;
        if (key.endsWith('Texture')) throw bad(e + ' requires unsupported ' + key);
      }
      if (values.ior > 10 || values.thicknessFactor > 10000) throw bad(e + ' exceeds renderer limits');
    }
    return false;
  });
  if (missing.length) {
    throw new Error(`[Roar.js] This model uses ${missing.join(', ')}, which Roar's renderer cannot open yet. Try saving it without that option.`);
  }

  // ---------- Buffers ----------
  const buffers: ArrayBuffer[] = await Promise.all(
    (json.buffers ?? []).map(async (b: any, i: number) => {
      if (b.uri === undefined) {
        if (i === 0 && bin) return bin;
        // A stand-in for meshopt data that is only filled in after unpacking.
        if (b.extensions?.EXT_meshopt_compression?.fallback || b.extensions?.KHR_meshopt_compression?.fallback) return new ArrayBuffer(0);
        throw new Error('[Roar.js] Model buffer is missing.');
      }
      return fetchBytes(resolveUrl(b.uri, baseUrl), opts);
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
    const acc = json.accessors?.[index];
    if (!acc || typeof acc !== 'object') throw bad(`data part ${index} is missing`);
    const size = SIZE[acc.type];
    const Type = COMPONENT[acc.componentType];
    if (!size || !Type) throw bad(`data part ${index} has an unknown type`);
    if (!Number.isInteger(acc.count) || acc.count < 0 || acc.count > 200_000_000) throw bad(`data part ${index} has a wrong count (${acc.count})`);
    const count = acc.count * size;
    let raw: any;
    if (acc.bufferView === undefined) raw = new Type(count);
    else {
      const bv = json.bufferViews?.[acc.bufferView];
      const buf = bv ? buffers[bv.buffer] : undefined;
      if (!bv || !buf) throw bad(`data part ${index} points to a missing buffer`);
      const start = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
      const elemBytes = Type.BYTES_PER_ELEMENT * size;
      const stride = bv.byteStride && bv.byteStride !== elemBytes ? bv.byteStride : 0;
      const end = acc.count === 0 ? start : start + (acc.count - 1) * (stride || elemBytes) + elemBytes;
      const viewEnd = (bv.byteOffset ?? 0) + (bv.byteLength ?? 0);
      if (!Number.isInteger(start) || start < 0 || end > viewEnd || viewEnd > buf.byteLength) throw bad(`data part ${index} reaches outside its buffer`);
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
      const IdxType = COMPONENT[sp.indices?.componentType];
      if (!idxView || !valView || !IdxType || !Number.isInteger(sp.count) || sp.count < 0 || sp.count > acc.count) throw bad(`the sparse data of part ${index} is broken`);
      const idx = new IdxType(buffers[idxView.buffer], (idxView.byteOffset ?? 0) + (sp.indices.byteOffset ?? 0), sp.count);
      const vals = new Type(buffers[valView.buffer], (valView.byteOffset ?? 0) + (sp.values.byteOffset ?? 0), sp.count * size);
      for (let i = 0; i < sp.count; i++) {
        if (idx[i] >= acc.count) throw bad(`the sparse data of part ${index} points past its end`);
        for (let k = 0; k < size; k++) raw[idx[i] * size + k] = vals[i * size + k];
      }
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
      } else blob = new Blob([await fetchBytes(resolveUrl(img.uri, baseUrl), opts)], { type: img.mimeType ?? '' });
      const head = new Uint8Array(await blob.slice(0, 64 * 1024).arrayBuffer());
      const dims = pictureSize(head);
      if (dims && dims.width * dims.height > budget.max.picturePixels) {
        console.warn(`[Roar.js] A picture inside the model is ${dims.width} × ${dims.height}, too big to open safely, so it was left out.`);
        return null;
      }
      const bmp = await createImageBitmap(blob, { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' } as any);
      if (bmp.width * bmp.height > budget.max.picturePixels) { bmp.close?.(); console.warn('[Roar.js] A picture inside the model is too big to open safely, so it was left out.'); return null; }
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

  images.forEach((p) => p.catch(() => undefined));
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
    if (m.normalTexture) mat.normalMap = await textureFor(m.normalTexture, false);
    const ext = m.extensions ?? {}, coat = ext.KHR_materials_clearcoat, film = ext.KHR_materials_iridescence;
    const volume = ext.KHR_materials_volume;
    if (volume) {
      const info = volume.thicknessTexture;
      if (info) {
        const set = info.texCoord ?? 0;
        if (pbr.baseColorTexture && set !== (pbr.baseColorTexture.texCoord ?? 0) || info.extensions?.KHR_texture_transform) {
          if (required.includes('KHR_materials_volume')) throw bad('unsupported thicknessTexture UV layout');
        } else mat.thicknessMap = await textureFor(info, false);
        if (!mat.thicknessMap && required.includes('KHR_materials_volume')) throw bad('missing thicknessTexture');
      }
      const c = volume.attenuationColor ?? [1,1,1];
      const d = volume.attenuationDistance ?? Infinity;
      if (!Array.isArray(c) || c.length !== 3 || c.some(x => !Number.isFinite(x) || x < 0 || x > 1) ||
          typeof d !== 'number' || !(d > 0)) throw bad('invalid volume attenuation');
      mat.attenuationColor = [c[0],c[1],c[2]];
      mat.attenuationDistance = d;
    }
    mat.finish = finish({
      // Keep imported models within the range supported by the shader.
      ior: Math.max(1, Math.min(10, ext.KHR_materials_ior?.ior ?? 1.5)),
      thickness: Math.min(10000, ext.KHR_materials_volume?.thicknessFactor ?? 0),
      transmission: ext.KHR_materials_transmission?.transmissionFactor,
      clearcoat: coat?.clearcoatFactor, coatRoughness: coat?.clearcoatRoughnessFactor,
      iridescence: film?.iridescenceFactor, filmThickness: Math.min(10000, film?.iridescenceThicknessMaximum ?? 400),
      anisotropy: ext.KHR_materials_anisotropy?.anisotropyStrength,
      anisotropyRotation: ext.KHR_materials_anisotropy?.anisotropyRotation,
      normalScale: Math.max(-16, Math.min(16, m.normalTexture?.scale ?? 1))
    });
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

  materials.forEach((p) => p.catch(() => undefined));   // a broken material is reported where it is used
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
      budget.spend('vertices', position.length / 3);
      let index: Uint16Array | Uint32Array | undefined;
      if (prim.indices !== undefined) {
        const raw = readAccessor(prim.indices, false);
        budget.spend('indices', raw.length);
        const corners = position.length / 3;
        for (let k = 0; k < raw.length; k++) if (raw[k] >= corners) throw bad(`a triangle points to corner ${raw[k]}, but the mesh has only ${corners}`);
        index = raw instanceof Uint32Array ? new Uint32Array(raw) : new Uint16Array(raw);
      }
      const definition = json.materials?.[prim.material];
      const base = definition?.pbrMetallicRoughness?.baseColorTexture;
      const baseSet = (base ?? definition?.extensions?.KHR_materials_volume?.thicknessTexture)?.texCoord ?? 0;
      const readUV = (set: number) => {
        if (!Number.isSafeInteger(set) || set < 0) throw bad('invalid texture coordinate set');
        const id = a['TEXCOORD_' + set];
        if (id === undefined) return;
        const acc = json.accessors?.[id];
        if (acc?.type !== 'VEC2' || acc.count !== position.length / 3) throw bad('invalid texture coordinates');
        return new Float32Array(readAccessor(id));
      };
      const geo = new Geometry(position, {
        normal: a.NORMAL !== undefined ? new Float32Array(readAccessor(a.NORMAL)) : undefined,
        uv: readUV(baseSet),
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
      own.attenuationColor = [...mat.attenuationColor];
      const normalSet = definition?.normalTexture?.texCoord ?? 0;
      if (own.thicknessMap && !geo.uv) {
        if (required.includes('KHR_materials_volume')) throw bad('missing thicknessTexture coordinates');
        own.thicknessMap = null;
      }
      if (own.map && !geo.uv) own.map = null;
      if (own.normalMap) {
        if (normalSet !== baseSet) geo.normalUv = readUV(normalSet);
        if (!(normalSet === baseSet ? geo.uv : geo.normalUv)) own.normalMap = null;
      }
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
      const sm = an.samplers?.[ch.sampler];
      if (!sm || !nodes[ch.target.node]) throw bad(`animation ${ai} points to a missing part`);
      const times = new Float32Array(readAccessor(sm.input)), values = new Float32Array(readAccessor(sm.output));
      budget.spend('animationValues', times.length + values.length);
      const mode = sm.interpolation ?? 'LINEAR';
      const width = (path === 'rotation' ? 4 : 3) * (mode === 'CUBICSPLINE' ? 3 : 1);
      if (!['STEP', 'LINEAR', 'CUBICSPLINE'].includes(mode) || !times.length || values.length !== width * times.length ||
          times.some((v, i) => !Number.isFinite(v) || v < 0 || (i > 0 && v <= times[i - 1])) || !values.every(Number.isFinite))
        throw bad(`animation ${ai} has invalid samples`);
      tracks.push({
        node: nodes[ch.target.node],
        path,
        times,
        values,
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
    else if (n instanceof InstancedMesh) {
      const batch = new InstancedMesh(n.geometry, n.material, n.count);
      batch.instanceMatrix.set(n.instanceMatrix);
      batch.instanceColor = n.instanceColor?.slice() ?? null;
      c = batch;
    } else if (n instanceof Mesh) c = new Mesh(n.geometry, n.material);
    else if (n instanceof Light) {
      const light = n instanceof DirectionalLight ? new DirectionalLight(0, n.intensity)
        : n instanceof SpotLight ? new SpotLight(0, n.intensity, n.range)
        : n instanceof PointLight ? new PointLight(0, n.intensity, n.range)
        : n instanceof HemisphereLight ? new HemisphereLight(0, 0, n.intensity) : new AmbientLight(0, n.intensity);
      light.color = [...n.color];
      if (light instanceof HemisphereLight && n instanceof HemisphereLight) light.groundColor = [...n.groundColor];
      if (light instanceof SpotLight && n instanceof SpotLight) { light.angle = n.angle; light.penumbra = n.penumbra; }
      if ('shadow' in n && 'shadow' in light) Object.assign(light.shadow as object, n.shadow);
      c = light;
    }
    else c = new Node3D();
    c.matrixAuto = n.matrixAuto;
    c.matrix.set(n.matrix);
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
  for (const [orig, c] of map) {
    if (c instanceof SkinnedMesh && orig instanceof SkinnedMesh && orig.skeleton)
      c.skeleton = new Skeleton(orig.skeleton.bones.map((b) => map.get(b) ?? b), orig.skeleton.inverseBind);
    if ((c instanceof DirectionalLight || c instanceof SpotLight) && (orig instanceof DirectionalLight || orig instanceof SpotLight))
      c.target = map.get(orig.target) ?? copy(orig.target);
  }
  const newClips = clips.map((cl) => new Clip(cl.name, cl.tracks.map((t) => ({ ...t, node: map.get(t.node) ?? t.node })), cl.duration));
  return { scene: out, clips: newClips };
}

export { Vec3 };
