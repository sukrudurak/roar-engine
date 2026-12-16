import { localPose, computedPoses } from './pose';
import { mat4, type Mat4 } from './math';
import type { Geometry, InstancedMesh, Node3D } from './scene';
import type { Scene3D } from '../world3d/Scene3D';

interface Draw {
  geometry: Geometry;
  pos: Float32Array;
  prior: Float32Array;
  now: Mat4;
  old: Mat4;
}
interface Driver {
  draw(list: Draw[], far: number): Promise<Float32Array>;
  dispose(): void;
}
const mul = (a: Mat4, b: Mat4) => mat4.multiply(mat4.create(), a, b);

/** Perspective motion vectors and linear depth. WebGL uses an isolated context to leave the renderer state intact. */
export async function gpuMotionPass(renderer: object, width: number, height: number) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height > 8388608
  )
    throw RangeError('Invalid resolution');
  const device = (renderer as { computeDevice?: GPUDevice }).computeDevice;
  const driver = device ? await webgpu(device, width, height) : webgl(width, height);
  let poses = new WeakMap<Node3D, Float32Array>();
  let history = new WeakMap<Node3D, Mat4[]>(),
    busy = false,
    disposed = false;
  return {
    backend: device ? 'webgpu' : 'webgl',
    reset() {
      if (busy) throw Error('Capture in progress');
      poses = new WeakMap();
      history = new WeakMap();
    },
    async capture(scene: Scene3D) {
      if (busy || disposed) throw Error('Motion pass busy or disposed');
      const camera = scene.camera.cam;
      if (camera.manual) throw Error('Expected perspective camera');
      scene.world.updateWorld();
      if (!camera.parent) camera.updateWorld();
      camera.updateView();
      camera.updateProjection();
      const fresh = new WeakMap<Node3D, Float32Array>();
      const next = new WeakMap<Node3D, Mat4[]>(),
        list: Draw[] = [];
      const vp = mul(camera.projection, camera.view);
      const snapshots: Array<() => Promise<void>> = [];
      function visit(node: Node3D) {
        if (!node.visible) return;
        const mesh = node as InstancedMesh,
          geometry = mesh.geometry;
        if (geometry && mesh.material?.depthWrite && !mesh.material.transparent) {
          const snapshot = computedPoses.get(mesh);
          const pos = snapshot ? new Float32Array(geometry.position.length) : localPose(mesh),
            last = poses.get(mesh);
          if (snapshot)
            snapshots.push(async () => {
              const state = await snapshot();
              for (let i = 0, j = 0; i < pos.length; i += 3, j += 4) pos.set(state.subarray(j, j + 3), i);
              mesh.deformPose?.(pos);
            });
          const prior = last?.length === pos.length ? last : pos;
          fresh.set(mesh, pos);
          const matrices: Mat4[] = [];
          next.set(node, matrices);
          for (let i = 0; i < (mesh.instanceMatrix ? mesh.count : 1); i++) {
            const model = mesh.instanceMatrix
              ? mul(mesh.worldMatrix, mesh.instanceMatrix.subarray(i * 16, i * 16 + 16))
              : mesh.worldMatrix;
            const now = mul(vp, model);
            matrices.push(now);
            list.push({ geometry, pos, prior, now, old: history.get(node)?.[i] ?? now });
          }
        }
        for (const child of node.children) visit(child);
      }
      visit(scene.world);
      busy = true;
      try {
        await Promise.all(snapshots.map((read) => read()));
        const data = await driver.draw(list, camera.far);
        const depth = new Float32Array(width * height),
          velocity = new Float32Array(width * height * 2);
        for (let i = 0; i < depth.length; i++) {
          const j = 4 * (device ? i : (height - 1 - Math.floor(i / width)) * width + (i % width));
          depth[i] = data[j + 2];
          velocity[2 * i] = data[j];
          velocity[2 * i + 1] = data[j + 1];
        }
        history = next;
        poses = fresh;
        return { depth, velocity };
      } finally {
        busy = false;
      }
    },
    dispose() {
      if (busy) throw Error('Capture in progress');
      if (!disposed) driver.dispose();
      disposed = true;
    },
  };
}

function webgl(width: number, height: number): Driver {
  const gl = document.createElement('canvas').getContext('webgl2', { antialias: false });
  if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw Error('Float WebGL targets unavailable');
  const program = gl.createProgram()!;
  for (const [type, code] of [
    [
      gl.VERTEX_SHADER,
      `layout(location=0) in vec3 p;layout(location=1) in vec3 beforePose;
uniform mat4 currentPose,previousPose;
out vec4 old,now;
void main(){gl_Position=currentPose*vec4(p,1.);now=gl_Position;old=previousPose*vec4(beforePose,1.);}`,
    ],
    [
      gl.FRAGMENT_SHADER,
      `in vec4 old,now;out vec4 outputPixel;
void main(){
 vec2 screen=vec2(${width}.,${height}.);
 vec2 v=old.w>0.?(now.xy/now.w-old.xy/old.w)*screen*.5*vec2(1.,-1.):vec2(0.);
 outputPixel=vec4(v,1./gl_FragCoord.w,1.);
}`,
    ],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, '#version 300 es\nprecision highp float;\n' + code);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(String(gl.getShaderInfoLog(shader)));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(String(gl.getProgramInfoLog(program)));
  gl.useProgram(program);
  const current = gl.getUniformLocation(program, 'currentPose'),
    previous = gl.getUniformLocation(program, 'previousPose');
  const target = gl.createFramebuffer(),
    colour = gl.createRenderbuffer(),
    depth = gl.createRenderbuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  for (const [buffer, format, slot] of [
    [colour, gl.RGBA32F, gl.COLOR_ATTACHMENT0],
    [depth, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT],
  ] as const) {
    gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
    gl.renderbufferStorage(gl.RENDERBUFFER, format, width, height);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, slot, gl.RENDERBUFFER, buffer);
  }
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
    throw Error('Motion target unavailable');
  gl.viewport(0, 0, width, height);
  gl.enable(gl.DEPTH_TEST);
  gl.enableVertexAttribArray(0);
  const vertex = gl.createBuffer(),
    index = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vertex);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  const previousVertex = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, previousVertex);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
  return {
    async draw(list, far) {
      if (gl.isContextLost()) throw Error('Motion context lost');
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, far, 0]);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      let last: Geometry | undefined;
      for (const { geometry: g, now, old, pos, prior } of list) {
        gl.uniformMatrix4fv(current, false, now);
        gl.uniformMatrix4fv(previous, false, old);
        gl.bindBuffer(gl.ARRAY_BUFFER, vertex);
        gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STREAM_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, previousVertex);
        gl.bufferData(gl.ARRAY_BUFFER, prior, gl.STREAM_DRAW);
        if (last !== g) {
          if (g.index) gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, g.index, gl.STREAM_DRAW);
          last = g;
        }
        if (g.index)
          gl.drawElements(
            gl.TRIANGLES,
            g.index.length,
            g.index instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
            0,
          );
        else gl.drawArrays(gl.TRIANGLES, 0, g.vertexCount);
      }
      const data = new Float32Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, data);
      if (gl.getError()) throw Error('Motion readback failed');
      return data;
    },
    dispose() {
      gl.deleteBuffer(vertex);
      gl.deleteBuffer(previousVertex);
      gl.deleteBuffer(index);
      gl.deleteProgram(program);
      gl.deleteFramebuffer(target);
      gl.deleteRenderbuffer(colour);
      gl.deleteRenderbuffer(depth);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

async function webgpu(d: GPUDevice, width: number, height: number): Promise<Driver> {
  const module = d.createShaderModule({
    code: `
struct Pose { now: mat4x4f, old: mat4x4f }
@group(0) @binding(0) var<storage,read> poses:array<Pose>;
struct Out { @builtin(position) p:vec4f,@location(0) prev:vec4f,@location(1) now:vec4f }
@vertex fn vs(@location(0) p:vec3f,@location(1) beforePose:vec3f,@builtin(instance_index) i:u32)->Out{
 let v=vec4f(p,1.);let q=poses[i].now*v;
 return Out(vec4f(q.xy,(q.z+q.w)*.5,q.w),poses[i].old*vec4f(beforePose,1.),q);
}
@fragment fn fs(o:Out)->@location(0) vec4f{
 var v=vec2f(0.);
 if(o.prev.w>0.){v=(o.now.xy/o.now.w-o.prev.xy/o.prev.w)*vec2f(.5,-.5)*vec2f(${width}.,${height}.);}
 return vec4f(v,1./o.p.w,1.);
}`,
  });
  const pipeline = await d.createRenderPipelineAsync({
    layout: 'auto',
    vertex: {
      module,
      entryPoint: 'vs',
      buffers: [0, 1].map((shaderLocation) => ({
        arrayStride: 12,
        attributes: [{ shaderLocation, offset: 0, format: 'float32x3' as const }],
      })),
    },
    fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba32float' }] },
    depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
  });
  const pitch = Math.ceil(width / 16) * 256,
    size = pitch * height;
  if (size > d.limits.maxBufferSize || Math.max(width, height) > d.limits.maxTextureDimension2D)
    throw RangeError('Motion target too large');
  const colour = d.createTexture({
    size: [width, height],
    format: 'rgba32float',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  });
  const depth = d.createTexture({
    size: [width, height],
    format: 'depth32float',
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
  });
  const read = d.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const cache = new Map<Geometry, { index?: GPUBuffer; version: number }>();
  function remove(g: Geometry) {
    const item = cache.get(g);

    item?.index?.destroy();
    cache.delete(g);
  }
  function upload(data: Float32Array | Uint32Array, usage: number) {
    const buffer = d.createBuffer({
      size: Math.max(4, data.byteLength),
      usage: usage | GPUBufferUsage.COPY_DST,
    });
    d.queue.writeBuffer(buffer, 0, data as Float32Array<ArrayBuffer>);
    return buffer;
  }
  return {
    async draw(list, far) {
      if (list.length * 128 > d.limits.maxStorageBufferBindingSize) throw RangeError('Too many transforms');
      const active = new Set(list.map((x) => x.geometry));
      for (const g of cache.keys()) if (!active.has(g)) remove(g);
      const matrices = new Float32Array(32 * Math.max(1, list.length));
      list.forEach(({ now, old }, i) => {
        matrices.set(now, 32 * i);
        matrices.set(old, 32 * i + 16);
      });
      const dynamic = new Map<Float32Array, GPUBuffer>();
      const poses = upload(matrices, GPUBufferUsage.STORAGE);
      try {
        const enc = d.createCommandEncoder();
        const pass = enc.beginRenderPass({
          colorAttachments: [
            { view: colour.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, far, 0] },
          ],
          depthStencilAttachment: {
            view: depth.createView(),
            depthClearValue: 1,
            depthLoadOp: 'clear',
            depthStoreOp: 'discard',
          },
        });
        pass.setPipeline(pipeline);
        pass.setBindGroup(
          0,
          d.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [{ binding: 0, resource: { buffer: poses } }],
          }),
        );
        list.forEach(({ geometry: g, pos, prior }, i) => {
          if (cache.get(g)?.version !== g.version) {
            remove(g);
            cache.set(g, {
              version: g.version,

              index: g.index ? upload(new Uint32Array(g.index), GPUBufferUsage.INDEX) : undefined,
            });
          }
          const buffers = cache.get(g)!;
          [pos, prior].forEach((data, slot) => {
            if (!dynamic.has(data)) dynamic.set(data, upload(data, GPUBufferUsage.VERTEX));
            pass.setVertexBuffer(slot, dynamic.get(data)!);
          });
          if (buffers.index) {
            pass.setIndexBuffer(buffers.index, 'uint32');
            pass.drawIndexed(g.index!.length, 1, 0, 0, i);
          } else pass.draw(g.vertexCount, 1, 0, i);
        });
        pass.end();
        enc.copyTextureToBuffer({ texture: colour }, { buffer: read, bytesPerRow: pitch }, [width, height]);
        d.queue.submit([enc.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        const padded = new Float32Array(read.getMappedRange()),
          data = new Float32Array(width * height * 4);
        for (let y = 0; y < height; y++)
          data.set(padded.subarray((y * pitch) / 4, (y * pitch) / 4 + width * 4), y * width * 4);
        return data;
      } finally {
        read.unmap();
        poses.destroy();
        for (const buffer of dynamic.values()) buffer.destroy();
      }
    },
    dispose() {
      for (const g of cache.keys()) remove(g);
      colour.destroy();
      depth.destroy();
      read.destroy();
    },
  };
}
