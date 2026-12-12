/**
 * Opens Draco-compressed models (KHR_draco_mesh_compression).
 * Uses Google's Draco decoder (Apache-2.0), built in and downloaded only when such a model loads (about 300 KB).
 * @internal
 */
// @ts-expect-error the decoder has no type file
import createDecoderModule from 'draco3d/draco_decoder_nodejs.js';
// @ts-expect-error the build turns .wasm files into bytes
import wasmBinary from 'draco3d/draco_decoder.wasm';

let mod: Promise<any> | undefined;
const load = () => (mod ??= new Promise((ok) => {
  createDecoderModule({ wasmBinary, onModuleLoaded: (m: any) => ok(m) });
}));

export interface DracoResult { indices: Uint32Array | null; attributes: Record<string, Float32Array | Uint16Array> }

/** Decode one compressed primitive. attributes maps glTF names (POSITION …) to Draco ids. */
export async function decodeDraco(data: Uint8Array, attributes: Record<string, number>): Promise<DracoResult> {
  const M = await load();
  const decoder = new M.Decoder();
  const buf = new M.DecoderBuffer();
  buf.Init(new Int8Array(data.buffer, data.byteOffset, data.byteLength), data.byteLength);
  const type = decoder.GetEncodedGeometryType(buf);
  const geo = type === M.TRIANGULAR_MESH ? new M.Mesh() : new M.PointCloud();
  const status = type === M.TRIANGULAR_MESH ? decoder.DecodeBufferToMesh(buf, geo) : decoder.DecodeBufferToPointCloud(buf, geo);
  try {
    if (!status.ok() || geo.ptr === 0) throw new Error('[Roar.js] Could not open a Draco-compressed part of this model: ' + status.error_msg());
    const out: DracoResult = { indices: null, attributes: {} };
    const points = geo.num_points();
    for (const [name, id] of Object.entries(attributes)) {
      const att = decoder.GetAttributeByUniqueId(geo, id);
      const n = points * att.num_components();
      if (name.startsWith('JOINTS')) {
        const bytes = n * 2, ptr = M._malloc(bytes);
        decoder.GetAttributeDataArrayForAllPoints(geo, att, M.DT_UINT16, bytes, ptr);
        out.attributes[name] = new Uint16Array(M.HEAPU16.buffer, ptr, n).slice();
        M._free(ptr);
      } else {
        const bytes = n * 4, ptr = M._malloc(bytes);
        decoder.GetAttributeDataArrayForAllPoints(geo, att, M.DT_FLOAT32, bytes, ptr);
        out.attributes[name] = new Float32Array(M.HEAPF32.buffer, ptr, n).slice();
        M._free(ptr);
      }
    }
    if (type === M.TRIANGULAR_MESH) {
      const n = geo.num_faces() * 3, bytes = n * 4, ptr = M._malloc(bytes);
      decoder.GetTrianglesUInt32Array(geo, bytes, ptr);
      out.indices = new Uint32Array(M.HEAPU32.buffer, ptr, n).slice();
      M._free(ptr);
    }
    return out;
  } finally {
    M.destroy(geo); M.destroy(buf); M.destroy(decoder);
  }
}
