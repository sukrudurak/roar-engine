type AdapterProvider = { requestAdapter(): Promise<unknown> };
/** A kernel maps one float4 record to another. CPU implementation supports WebGL-only machines. */
export interface Kernel {
  wgsl: string;
  cpu: (v: Float32Array, dt: number, index: number) => void;
}
export function motionKernel(gravity = -9.81): Kernel {
  if (!Number.isFinite(gravity) || Math.abs(gravity) > 1e6) throw RangeError('Invalid acceleration');
  return {
    wgsl: `let vy=v.w+(${gravity.toFixed(8)})*dt;return vec4f(v.x+v.z*dt,v.y+vy*dt,v.z,vy);`,
    cpu(v, dt) {
      v[3] += gravity * dt;
      v[0] += v[2] * dt;
      v[1] += v[3] * dt;
    },
  };
}
export async function computeKernel(kernel: Kernel, gpu: AdapterProvider | undefined = globalThis.navigator?.gpu) {
  let device: GPUDevice | undefined,
    pipeline: GPUComputePipeline | undefined,
    disposed = false;
  try {
    const adapter = gpu && (await (gpu as GPU).requestAdapter());
    if (adapter) device = await adapter.requestDevice();
  } catch {
    /* adapter access denied */
  }
  if (device) {
    const active = device;
    void active.lost.then(() => {
      device = undefined;
      pipeline = undefined;
    });
    try {
      const module = active.createShaderModule({
        code: `
@group(0) @binding(0) var<storage,read> src:array<vec4f>;
@group(0) @binding(1) var<storage,read_write> dst:array<vec4f>;
@group(0) @binding(2) var<uniform> dt:f32;
fn run(v:vec4f,dt:f32,index:u32)->vec4f{${kernel.wgsl}}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) gid:vec3u){
 if(gid.x<arrayLength(&src)){dst[gid.x]=run(src[gid.x],dt,gid.x);}
}`,
      });
      const errors = (await module.getCompilationInfo()).messages.filter((m) => m.type === 'error');
      if (errors.length) throw Error(errors.map((m) => m.lineNum + ' ' + m.message).join('\n'));
      pipeline = await active.createComputePipelineAsync({
        layout: 'auto',
        compute: { module, entryPoint: 'main' },
      });
    } catch (e) {
      active.destroy();
      throw e;
    }
  }
  return {
    get backend() {
      return device ? 'webgpu' : 'cpu';
    },
    async step(input: Float32Array, dt: number) {
      if (disposed) throw Error('Kernel disposed');
      if (
        !input.length ||
        input.length % 4 ||
        input.length > 4194304 ||
        !input.every(Number.isFinite) ||
        !(dt >= 0 && Number.isFinite(dt))
      )
        throw RangeError('Expected finite float4 records and elapsed seconds');
      const data = new Float32Array(input);
      const d = device;
      if (!d || !pipeline) {
        for (let i = 0; i < data.length; i += 4) kernel.cpu(data.subarray(i, i + 4), dt, i / 4);
        return data;
      }
      const size = data.byteLength,
        owned: GPUBuffer[] = [];
      function buffer(usage: number, bytes = size) {
        const b = d!.createBuffer({ size: bytes, usage });
        owned.push(b);
        return b;
      }
      try {
        const src = buffer(GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const dst = buffer(GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
        const time = buffer(GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, 4);
        const read = buffer(GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
        d.queue.writeBuffer(src, 0, data);
        d.queue.writeBuffer(time, 0, new Float32Array([dt]));
        const bind = d.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [src, dst, time].map((buffer, binding) => ({ binding, resource: { buffer } })),
        });
        const encoder = d.createCommandEncoder(),
          pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bind);
        pass.dispatchWorkgroups(Math.ceil(data.length / 256));
        pass.end();
        encoder.copyBufferToBuffer(dst, 0, read, 0, size);
        d.queue.submit([encoder.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        const result = new Float32Array(read.getMappedRange().slice(0));
        read.unmap();
        return result;
      } finally {
        owned.forEach((b) => b.destroy());
      }
    },
    dispose() {
      disposed = true;
      device?.destroy();
      device = undefined;
      pipeline = undefined;
    },
  };
}

/** GPU bitonic sorting network for float keys. Pad to a power of two without losing duplicate keys. */
export async function sortKeys(keys: Float32Array, gpu: AdapterProvider | undefined = globalThis.navigator?.gpu) {
  if (keys.length > 1048576 || !keys.every(Number.isFinite)) throw RangeError('Invalid keys');
  if (keys.length < 2) return keys.slice();
  let device: GPUDevice | undefined;
  try {
    const adapter = gpu && (await (gpu as GPU).requestAdapter());
    if (adapter) device = await adapter.requestDevice();
  } catch {
    /* CPU fallback */
  }
  if (!device) return keys.slice().sort();
  const d = device;
  try {
    const n = 2 ** Math.ceil(Math.log2(keys.length)),
      data = new Float32Array(n).fill(Infinity);
    data.set(keys);
    const code = `
@group(0) @binding(0) var<storage,read_write> keys:array<f32>;
@group(0) @binding(1) var<uniform> stage:vec2u;
@compute @workgroup_size(64) fn sortPair(@builtin(global_invocation_id) gid:vec3u) {
 let a=gid.x;let b=a^stage.x;
 if(b>a && b<arrayLength(&keys)){
   let x=keys[a];let y=keys[b];
   let up=(a&stage.y)==0u;
   keys[a]=select(max(x,y),min(x,y),up);
   keys[b]=select(min(x,y),max(x,y),up);
 }
}`;
    const pipeline = await d.createComputePipelineAsync({
      layout: 'auto',
      compute: { module: d.createShaderModule({ code }), entryPoint: 'sortPair' },
    });
    const buffer = d.createBuffer({
      size: data.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    const output = d.createBuffer({
      size: data.byteLength,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    d.queue.writeBuffer(buffer, 0, data);
    const encoder = d.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    for (let width = 2; width <= n; width *= 2)
      for (let half = width / 2; half >= 1; half /= 2) {
        const settings = d.createBuffer({ size: 8, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        d.queue.writeBuffer(settings, 0, new Uint32Array([half, width]));
        pass.setBindGroup(
          0,
          d.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [
              { binding: 0, resource: { buffer } },
              { binding: 1, resource: { buffer: settings } },
            ],
          }),
        );
        pass.dispatchWorkgroups(Math.ceil(n / 64));
      }
    pass.end();
    encoder.copyBufferToBuffer(buffer, 0, output, 0, data.byteLength);
    d.queue.submit([encoder.finish()]);
    await output.mapAsync(GPUMapMode.READ);
    const sorted = new Float32Array(output.getMappedRange()).slice(0, keys.length);
    output.unmap();
    return sorted;
  } finally {
    d.destroy();
  }
}
import { deform } from '../geometry';
import type { Geometry } from './scene';
/** Evaluate a vertex animation against the original pose, avoiding cumulative drift. */
export async function waveDeformer(g: Geometry, amplitude = 0.1, frequency = 3, gpu?: AdapterProvider) {
  if (
    ![amplitude, frequency].every((x) => Number.isFinite(x) && Math.abs(x) < 1e4) ||
    g.joints ||
    g.weights ||
    g.vertexCount > 1048576
  )
    throw RangeError('Invalid wave mesh');
  const records = new Float32Array(g.vertexCount * 4);
  for (let i = 0; i < g.vertexCount; i++) records.set(g.position.subarray(i * 3, i * 3 + 3), i * 4);
  const kernel = await computeKernel(
    {
      wgsl: `return vec4f(v.x,v.y+(${amplitude.toFixed(8)})*sin(v.x*(${frequency.toFixed(8)})+dt),v.z,1.);`,
      cpu(v, t) {
        v[1] += amplitude * Math.sin(v[0] * frequency + t);
      },
    },
    gpu,
  );
  return {
    dispose: kernel.dispose,
    async sample(seconds: number) {
      const result = await kernel.step(records, seconds);
      return deform(g, (_, i) => ({ x: result[i * 4], y: result[i * 4 + 1], z: result[i * 4 + 2] }));
    },
  };
}
