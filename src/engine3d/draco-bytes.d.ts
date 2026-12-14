/** The Vite and esbuild plugins in scripts/wasm-bytes.mjs both return raw bytes. */
declare module 'draco3d/draco_decoder.wasm' {
  const bytes: Uint8Array;
  export default bytes;
}
