/**
 * Save a 3D world as one .glb file (binary glTF 2.0), which Blender, Unity, Godot, three.js, Windows 3D Viewer
 * and most 3D tools open. Shapes, models, terrain and many-copies (each copy becomes its own node) are saved with
 * their colours, metal / rough settings, glow and pictures. Lights, particles, sprites and lines are left out.
 * Downloaded the first time a game calls exportModel().
 * @internal
 */
import { mat4, type Mat4 } from './math';
import { InstancedMesh, Mesh, type Node3D, type StandardMaterial, type Texture } from './scene';

interface Json { [k: string]: unknown }

export async function exportGLB(root: Node3D): Promise<Blob> {
  root.updateWorld?.();
  const json: Json & { nodes: Json[]; meshes: Json[]; materials: Json[]; accessors: Json[]; bufferViews: Json[] } = {
    asset: { version: '2.0', generator: 'Roar Engine' },
    scene: 0,
    scenes: [{ nodes: [] as number[] }],
    nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [],
  };
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  const extensionsUsed = new Set<string>();
  const images: Json[] = [], textures: Json[] = [], samplers: Json[] = [];

  /** Add raw bytes (4-byte aligned) and return the buffer view index. */
  const addView = (bytes: Uint8Array, target?: number): number => {
    const pad = (4 - (byteLength % 4)) % 4;
    if (pad) { chunks.push(new Uint8Array(pad)); byteLength += pad; }
    json.bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: bytes.byteLength, ...(target ? { target } : {}) });
    chunks.push(bytes);
    byteLength += bytes.byteLength;
    return json.bufferViews.length - 1;
  };
  const addAccessor = (arr: Float32Array | Uint16Array | Uint32Array, type: 'SCALAR' | 'VEC2' | 'VEC3', minMax = false, target = 34962): number => {
    const componentType = arr instanceof Float32Array ? 5126 : arr instanceof Uint16Array ? 5123 : 5125;
    const size = type === 'SCALAR' ? 1 : type === 'VEC2' ? 2 : 3;
    const acc: Json = { bufferView: addView(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength), target), componentType, count: arr.length / size, type };
    if (minMax) {
      const min = new Array(size).fill(Infinity), max = new Array(size).fill(-Infinity);
      for (let i = 0; i < arr.length; i++) { const k = i % size; min[k] = Math.min(min[k], arr[i]); max[k] = Math.max(max[k], arr[i]); }
      Object.assign(acc, { min, max });
    }
    json.accessors.push(acc);
    return json.accessors.length - 1;
  };

  const textureIndex = new Map<Texture, number>();
  const addTexture = async (t: Texture): Promise<number | undefined> => {
    if (textureIndex.has(t)) return textureIndex.get(t);
    const src = t.source as (CanvasImageSource & { width: number; height: number }) | null;
    if (!src || !src.width) return undefined;
    const c = document.createElement('canvas');
    c.width = src.width; c.height = src.height;
    c.getContext('2d')!.drawImage(src, 0, 0);
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/png'));
    const view = addView(new Uint8Array(await blob.arrayBuffer()));
    images.push({ bufferView: view, mimeType: 'image/png' });
    if (!samplers.length) samplers.push({ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 });
    textures.push({ sampler: 0, source: images.length - 1 });
    textureIndex.set(t, textures.length - 1);
    return textures.length - 1;
  };

  const indices = [new Map<StandardMaterial, number>(), new Map<StandardMaterial, number>()];
  const addMaterial = async (m: StandardMaterial, second: boolean): Promise<number> => {
    const materialIndex = indices[second ? 1 : 0];
    if (materialIndex.has(m)) return materialIndex.get(m)!;
    const pbr: Json = {
      baseColorFactor: [m.color[0], m.color[1], m.color[2], m.opacity],
      metallicFactor: m.kind === 'mirror' ? 1 : m.metalness,
      roughnessFactor: m.kind === 'standard' ? m.roughness : 0.05,
    };
    if (m.map) { const ti = await addTexture(m.map); if (ti !== undefined) pbr.baseColorTexture = { index: ti }; }
    const out: Json = { pbrMetallicRoughness: pbr };
    const e = m.emissive.map((v) => v * m.emissiveIntensity);
    if (e.some((v) => v > 0)) {
      const peak = Math.max(...e);
      out.emissiveFactor = peak > 1 ? e.map((v) => v / peak) : e;
      if (peak > 1) { out.extensions = { KHR_materials_emissive_strength: { emissiveStrength: peak } }; extensionsUsed.add('KHR_materials_emissive_strength'); }
    }
    const v = m.finish;
    if (m.normalMap) {
      const index = await addTexture(m.normalMap);
      if (index !== undefined) out.normalTexture = { index, texCoord: second ? 1 : 0, scale: v?.normalScale ?? 1 };
    }
    if (v && !m.unlit) {
      const put = (suffix: string, values: Json) => {
        const name = 'KHR_materials_' + suffix;
        extensionsUsed.add(name);
        out.extensions = { ...(out.extensions as Json), [name]: values };
      };
      if (v.ior !== 1.5) put('ior', { ior: v.ior });
      if (v.transmission) put('transmission', { transmissionFactor: v.transmission });
      if (v.transmission && v.thickness) {
        const index = m.thicknessMap && await addTexture(m.thicknessMap);
        put('volume', {
          thicknessFactor: v.thickness, attenuationColor: m.attenuationColor,
          attenuationDistance: Number.isFinite(m.attenuationDistance) ? m.attenuationDistance : undefined,
          thicknessTexture: index == null ? undefined : { index },
        });
      }
      if (v.clearcoat) put('clearcoat', { clearcoatFactor: v.clearcoat, clearcoatRoughnessFactor: v.coatRoughness });
      if (v.iridescence) put('iridescence', { iridescenceFactor: v.iridescence, iridescenceThicknessMinimum: v.filmThickness, iridescenceThicknessMaximum: v.filmThickness });
      if (v.anisotropy) put('anisotropy', { anisotropyStrength: v.anisotropy, anisotropyRotation: v.anisotropyRotation });
    }
    if (m.transparent || m.opacity < 1) out.alphaMode = 'BLEND';
    else if (m.alphaCutoff > 0) { out.alphaMode = 'MASK'; out.alphaCutoff = m.alphaCutoff; }
    if (m.doubleSided || m.kind !== 'standard') out.doubleSided = true;
    if (m.unlit) { out.extensions = { ...((out.extensions as Json) ?? {}), KHR_materials_unlit: {} }; extensionsUsed.add('KHR_materials_unlit'); }
    json.materials.push(out);
    materialIndex.set(m, json.materials.length - 1);
    return json.materials.length - 1;
  };

  const meshIndex = new Map<Mesh, number>();
  const addMesh = async (m: Mesh): Promise<number | undefined> => {
    if (meshIndex.has(m)) return meshIndex.get(m);
    const g = m.geometry;
    if (!g.position.length) return undefined;
    const attributes: Record<string, number> = { POSITION: addAccessor(g.position, 'VEC3', true) };
    if (g.normal) attributes.NORMAL = addAccessor(g.normal, 'VEC3');
    if (g.uv) {
      // Roar's pictures start at the bottom-left; glTF pictures start at the top-left.
      const flip = m.material.map?.flipY ?? m.material.thicknessMap?.flipY ?? m.material.normalMap?.flipY ?? true;
      const uv = flip ? g.uv.map((v, i) => (i % 2 ? 1 - v : v)) : g.uv;
      attributes.TEXCOORD_0 = addAccessor(uv, 'VEC2');
    }
    if (g.color && g.colorSize === 3) attributes.COLOR_0 = addAccessor(g.color, 'VEC3');
    if (g.normalUv) {
      const uv = m.material.normalMap?.flipY ? g.normalUv.map((v,i) => i%2 ? 1-v : v) : g.normalUv;
      attributes.TEXCOORD_1 = addAccessor(uv, 'VEC2');
    }
    const prim: Json = { attributes, material: await addMaterial(m.material, !!g.normalUv), mode: 4 };
    if (g.index) prim.indices = addAccessor(g.index, 'SCALAR', false, 34963);
    json.meshes.push({ primitives: [prim] });
    meshIndex.set(m, json.meshes.length - 1);
    return json.meshes.length - 1;
  };

  const sceneNodes = (json.scenes as { nodes: number[] }[])[0].nodes;
  const addNode = (mesh: number, matrix: Mat4, name?: string) => {
    const node: Json = { mesh, matrix: Array.from(matrix) };
    if (name) node.name = name;
    json.nodes.push(node);
    sceneNodes.push(json.nodes.length - 1);
  };

  const meshes: Mesh[] = [];
  const walk = (n: Node3D) => {
    if (!n.visible) return;
    if (n instanceof Mesh) meshes.push(n);
    for (const c of n.children) walk(c);
  };
  walk(root);
  for (const m of meshes) {
    const mi = await addMesh(m);
    if (mi === undefined) continue;
    if (m instanceof InstancedMesh) {
      const tmp = mat4.create();
      for (let i = 0; i < m.count; i++) {
        mat4.multiply(tmp, m.worldMatrix, m.instanceMatrix.subarray(i * 16, i * 16 + 16) as Mat4);
        addNode(mi, tmp);
      }
    } else addNode(mi, m.worldMatrix, (m as { name?: string }).name);
  }
  if (images.length) Object.assign(json, { images, textures, samplers });
  if (extensionsUsed.size) json.extensionsUsed = [...extensionsUsed];
  json.buffers = [{ byteLength }];

  // Pack: header, JSON chunk (padded with spaces), binary chunk (padded with zeros).
  const enc = new TextEncoder().encode(JSON.stringify(json));
  const jsonLen = Math.ceil(enc.length / 4) * 4;
  const binLen = Math.ceil(byteLength / 4) * 4;
  const out = new Uint8Array(12 + 8 + jsonLen + 8 + binLen);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true);               // "glTF"
  dv.setUint32(4, 2, true);
  dv.setUint32(8, out.length, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, 0x4e4f534a, true);              // "JSON"
  out.set(enc, 20);
  out.fill(0x20, 20 + enc.length, 20 + jsonLen);
  const b = 20 + jsonLen;
  dv.setUint32(b, binLen, true);
  dv.setUint32(b + 4, 0x004e4942, true);           // "BIN"
  let o = b + 8;
  for (const c of chunks) { out.set(c, o); o += c.byteLength; }
  return new Blob([out], { type: 'model/gltf-binary' });
}
