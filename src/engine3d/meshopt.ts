/**
 * Opens meshopt-compressed models (EXT_meshopt_compression / KHR_meshopt_compression).
 * Uses meshoptimizer's decoder (MIT), built in and downloaded only when such a model loads.
 * @internal
 */
import { MeshoptDecoder } from 'meshoptimizer/decoder';

export async function unpackMeshopt(json: any, buffers: ArrayBuffer[]): Promise<void> {
  await MeshoptDecoder.ready;
  for (const bv of json.bufferViews ?? []) {
    const ext = bv.extensions?.EXT_meshopt_compression ?? bv.extensions?.KHR_meshopt_compression;
    if (!ext) continue;
    const source = new Uint8Array(buffers[ext.buffer], ext.byteOffset ?? 0, ext.byteLength);
    const target = new Uint8Array(ext.count * ext.byteStride);
    MeshoptDecoder.decodeGltfBuffer(target, ext.count, ext.byteStride, source, ext.mode, ext.filter ?? 'NONE');
    buffers.push(target.buffer);
    bv.buffer = buffers.length - 1;
    bv.byteOffset = 0;
    bv.byteLength = target.byteLength;
  }
}
