/**
 * Roar's WebGPU renderer (stage 1): draws shapes, models, skinned characters, many copies, lights, sun shadows, fog,
 * see-through things, wireframes, lines and swaying plants — with the same look as the WebGL 2 renderer.
 * Features it cannot draw yet (screen effects, the painted sky, mirrors, water, particles, sprites, fire, bulb
 * shadows) are skipped with one console note each; choose renderer: 'webgl' for those.
 * Downloaded only when a game asks for WebGPU and the browser has it.
 * @internal
 */
import { mat4, type Mat4 } from '../math';
import {
  AmbientLight, Camera, DirectionalLight, Geometry, HemisphereLight, InstancedMesh, Line, Mesh, Node3D,
  PointLight, Points, Scene, SkinnedMesh, SpotLight, Sprite, Texture,
} from '../scene';
import { BLUR, BRIGHT, COMPOSITE, DEPTH, LINE, MAX_DIR, MAX_POINT, MAX_SPOT, MIP, POINTS, SKY_BAKE, SKY_BG, SPRITE, STANDARD, variant } from './wgsl';

const FRAME_SIZE = 864;
const DRAW_STRIDE = 256;
const DRAW_SIZE = 192;
const SAMPLES = 4;

/** WebGL clip space is -1..1 in depth; WebGPU uses 0..1. */
const CLIP_FIX = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0.5, 0, 0, 0, 0.5, 1]);

interface GpuGeo { buffers: (GPUBuffer | null)[]; index: GPUBuffer | null; indexFormat: GPUIndexFormat; count: number; version: number; colorSize: number; edges?: { buf: GPUBuffer; count: number } }
interface GpuTex { tex: GPUTexture; view: GPUTextureView; version: number }

const said = new Set<string>();
function note(what: string): void {
  if (said.has(what)) return;
  said.add(what);
  console.info(`[Roar.js] ${what} is drawn only with WebGL for now. Use new Game3D({ renderer: 'webgl' }) if your game needs it.`);
}

/** Is WebGPU really usable here? (Some browsers have navigator.gpu but no adapter.) */
export async function webgpuAdapter(): Promise<GPUAdapter | null> {
  const gpu = (navigator as Navigator & { gpu?: GPU }).gpu;
  if (!gpu) return null;
  try { return await gpu.requestAdapter({ powerPreference: 'high-performance' }); } catch { return null; }
}

export class GpuRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly name = 'webgpu';
  exposure = 1;
  shadows = true;
  /** Glow (bloom); null = off. */
  glow: { strength: number; radius: number; threshold: number } | null = null;
  post = new Map<string, unknown>();
  postChain?: unknown;
  target: unknown = null;
  time = 0;
  fx?: unknown;
  clearColor: [number, number, number] = [0.08, 0.08, 0.12];
  info = { drawCalls: 0 };

  private ctx: GPUCanvasContext;
  private format: GPUTextureFormat;
  private pixelRatio = 1;
  private width = 1;
  private height = 1;
  private msaa?: GPUTexture;
  private depth?: GPUTexture;
  private frameBuf: GPUBuffer;
  private drawBuf: GPUBuffer;
  private drawCap = 0;
  private drawData = new Float32Array(0);
  private layouts: { frame: GPUBindGroupLayout; draw: GPUBindGroupLayout; mip: GPUBindGroupLayout; sky: GPUBindGroupLayout; bake: GPUBindGroupLayout };
  private pipeLayout: GPUPipelineLayout;
  private pipelines = new Map<string, GPURenderPipeline>();
  private modules = new Map<string, GPUShaderModule>();
  private geos = new WeakMap<object, GpuGeo>();
  private texs = new WeakMap<Texture, GpuTex>();
  private bones = new WeakMap<SkinnedMesh, GPUBuffer>();
  private defaults: { normal: GPUBuffer; uv: GPUBuffer; color: GPUBuffer; icolor: GPUBuffer; bones: GPUBuffer };
  private white: GpuTex;
  private samplers = new Map<string, GPUSampler>();
  private shadowTex?: GPUTexture;
  private shadowSize = 0;
  private dummyShadow: GPUTexture;
  private compareSampler: GPUSampler;
  private frameGroup?: GPUBindGroup;
  private frameGroupKey = '';
  private skyEnv?: { tex: GPUTexture; version: number };
  private skyBuf: GPUBuffer;
  private bgBuf: GPUBuffer;
  private envSampler: GPUSampler;
  private drawGroups = new Map<string, GPUBindGroup>();
  private mipPipelines = new Map<string, GPURenderPipeline>();

  constructor(private device: GPUDevice, canvas?: HTMLCanvasElement) {
    this.canvas = canvas ?? document.createElement('canvas');
    this.ctx = this.canvas.getContext('webgpu') as GPUCanvasContext;
    if (!this.ctx) throw new Error('[Roar.js] WebGPU canvas is not available.');
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.ctx.configure({ device, format: this.format, alphaMode: 'opaque', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    const d = device;
    const vis = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
    this.layouts = {
      frame: d.createBindGroupLayout({ entries: [
        { binding: 0, visibility: vis, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ] }),
      sky: d.createBindGroupLayout({ entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ] }),
      bake: d.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }] }),
      draw: d.createBindGroupLayout({ entries: [
        { binding: 0, visibility: vis, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: DRAW_SIZE } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 3, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      ] }),
      mip: d.createBindGroupLayout({ entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ] }),
    };
    this.pipeLayout = d.createPipelineLayout({ bindGroupLayouts: [this.layouts.frame, this.layouts.draw] });
    this.frameBuf = d.createBuffer({ size: FRAME_SIZE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.drawBuf = this.growDraw(64);
    const filled = (data: number[], usage = GPUBufferUsage.VERTEX) => {
      const b = d.createBuffer({ size: Math.max(16, data.length * 4), usage: usage | GPUBufferUsage.COPY_DST });
      d.queue.writeBuffer(b, 0, new Float32Array(data));
      return b;
    };
    this.defaults = {
      normal: filled([0, 1, 0]), uv: filled([0, 0]), color: filled([1, 1, 1, 1]), icolor: filled([1, 1, 1]),
      bones: filled(Array.from(mat4.create()), GPUBufferUsage.STORAGE),
    };
    this.white = this.makeTexture(1, 1, new Uint8Array([255, 255, 255, 255]));
    this.dummyShadow = d.createTexture({ size: [1, 1], format: 'depth32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT });
    this.compareSampler = d.createSampler({ compare: 'less-equal', magFilter: 'linear', minFilter: 'linear' });
    this.skyBuf = d.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.bgBuf = d.createBuffer({ size: 112, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.envSampler = d.createSampler({ addressModeU: 'repeat', addressModeV: 'clamp-to-edge', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
  }

  get domElement(): HTMLCanvasElement { return this.canvas; }
  setPixelRatio(r: number): void { this.pixelRatio = r; this.setSize(this.width, this.height, false); }
  getPixelRatio(): number { return this.pixelRatio; }
  setSize(w: number, h: number, updateStyle = true): void {
    this.width = Math.max(1, w); this.height = Math.max(1, h);
    this.canvas.width = Math.floor(this.width * this.pixelRatio);
    this.canvas.height = Math.floor(this.height * this.pixelRatio);
    if (updateStyle) { this.canvas.style.width = `${w}px`; this.canvas.style.height = `${h}px`; }
  }
  disposeTexture(t: Texture): void { const g = this.texs.get(t); if (g) { g.tex.destroy(); this.texs.delete(t); } }
  disposeGeometry(geo: Geometry): void {
    const g = this.geos.get(geo);
    if (!g) return;
    g.buffers.forEach((b) => b?.destroy()); g.index?.destroy(); g.edges?.buf.destroy();
    this.geos.delete(geo);
  }

  // =====================================================================
  // Drawing
  // =====================================================================

  render(scene: Scene, camera: Camera): void {
    const d = this.device;
    this.info.drawCalls = 0;
    if (this.post.size) note('Screen effects (glow works)');
    this.hdr = !!this.glow;
    this.out = this.hdr ? 'rgba16float' : this.format;
    scene.updateWorld();
    if (!camera.manual) {
      if (!camera.parent) camera.updateWorld();
      camera.updateView();
      camera.updateProjection();
    }
    const meshes: Mesh[] = [], lines: Line[] = [], points: Points[] = [], sprites: Sprite[] = [];
    const dirs: DirectionalLight[] = [], pts: PointLight[] = [], spots: SpotLight[] = [];
    const hemi = { sky: [0, 0, 0], ground: [0, 0, 0] };
    const ambient = [0, 0, 0];
    const visit = (n: Node3D) => {
      if (!n.visible) return;
      if (n instanceof Mesh) {
        if (n.material.kind === 'standard') meshes.push(n);
        else note(n.material.kind === 'flame' ? 'Fire' : 'Mirrors and water');
      } else if (n instanceof Line) lines.push(n);
      else if (n instanceof Points) points.push(n);
      else if (n instanceof Sprite) sprites.push(n);
      else if (n instanceof DirectionalLight) dirs.push(n);
      else if (n instanceof SpotLight) spots.push(n);
      else if (n instanceof PointLight) { pts.push(n); if (n.castShadow) note('Bulb shadows'); }
      else if (n instanceof HemisphereLight) {
        for (let i = 0; i < 3; i++) { hemi.sky[i] += n.color[i] * n.intensity; hemi.ground[i] += n.groundColor[i] * n.intensity; }
      } else if (n instanceof AmbientLight) for (let i = 0; i < 3; i++) ambient[i] += n.color[i] * n.intensity;
      for (const c of n.children) visit(c);
    };
    visit(scene);
    if (scene.sky?.volume) note('3D clouds (flat clouds are drawn instead)');
    if (scene.sky?.shadows) note('Cloud shadows');
    const env = this.prepareSky(scene);
    for (const m of meshes) if (m instanceof SkinnedMesh && m.skeleton) m.skeleton.update(m.worldMatrix);

    // ---- Frame values ----
    const shadowLight = this.shadows ? dirs.find((l) => l.castShadow) : undefined;
    const fd = new Float32Array(FRAME_SIZE / 4);
    fd.set(camera.view, 0);
    fd.set(mat4.multiply(mat4.create(), CLIP_FIX, camera.projection), 16);
    let lightVP: Mat4 = mat4.create();
    if (shadowLight) {
      const from = shadowLight.worldPosition(), to = shadowLight.target.worldPosition();
      const view = mat4.lookAt(mat4.create(), from, to);
      const a = shadowLight.shadow.area;
      const proj = mat4.ortho(mat4.create(), -a, a, -a, a, shadowLight.shadow.near, shadowLight.shadow.far);
      lightVP = mat4.multiply(mat4.create(), mat4.multiply(mat4.create(), CLIP_FIX, proj), view);
    }
    fd.set(lightVP, 32);
    const cam = camera.worldPosition();
    fd.set([cam.x, cam.y, cam.z, this.exposure], 48);
    fd.set([...hemi.sky, scene.envStrength], 52);
    fd.set([...hemi.ground, this.time], 56);
    const lit = dirs.slice(0, MAX_DIR);
    fd.set([...ambient, shadowLight ? lit.indexOf(shadowLight) : -1], 60);
    fd.set([...(scene.fog?.color ?? [0, 0, 0]), scene.fog ? 1 : 0], 64);
    const size = shadowLight?.shadow.mapSize ?? 1;
    fd.set([scene.fog?.near ?? 0, scene.fog?.far ?? 1, shadowLight?.shadow.bias ?? 0, shadowLight?.shadow.normalBias ?? 0], 68);
    fd.set([1 / size, 1 / size, lit.length, Math.min(pts.length, MAX_POINT)], 72);
    fd.set([Math.min(spots.length, MAX_SPOT), env?.maxLod ?? 0, 0, 0], 76);
    let o = 80;
    lit.forEach((l, i) => {
      const v = l.worldPosition().sub(l.target.worldPosition()).normalize();
      fd.set([v.x, v.y, v.z, 0], o + i * 4);
      fd.set([l.color[0] * l.intensity, l.color[1] * l.intensity, l.color[2] * l.intensity, 0], o + (MAX_DIR + i) * 4);
    });
    o += MAX_DIR * 8;
    pts.slice(0, MAX_POINT).forEach((l, i) => {
      const v = l.worldPosition();
      fd.set([v.x, v.y, v.z, l.range], o + i * 4);
      fd.set([l.color[0] * l.intensity, l.color[1] * l.intensity, l.color[2] * l.intensity, 0], o + (MAX_POINT + i) * 4);
    });
    o += MAX_POINT * 8;
    spots.slice(0, MAX_SPOT).forEach((l, i) => {
      const v = l.worldPosition();
      const dir = l.target.worldPosition().sub(v).normalize();
      fd.set([v.x, v.y, v.z, l.range], o + i * 4);
      fd.set([dir.x, dir.y, dir.z, Math.cos(l.angle)], o + (MAX_SPOT + i) * 4);
      fd.set([l.color[0] * l.intensity, l.color[1] * l.intensity, l.color[2] * l.intensity, Math.cos(l.angle * (1 - l.penumbra))], o + (MAX_SPOT * 2 + i) * 4);
    });
    d.queue.writeBuffer(this.frameBuf, 0, fd);

    // Points keep their size on screen like WebGL's point sprites.
    this.pointScale = (this.canvas.height / 2) / Math.tan((camera.fov * Math.PI) / 360);
    // ---- Per-draw values (one slot per drawn thing) ----
    const drawn: Node3D[] = [...meshes, ...lines, ...points, ...sprites];
    if (drawn.length > this.drawCap) this.drawBuf = this.growDraw(drawn.length * 2);
    const slot = new Map<Node3D, number>();
    drawn.forEach((n, i) => { slot.set(n, i); this.writeDraw(i, n); });
    d.queue.writeBuffer(this.drawBuf, 0, this.drawData, 0, (drawn.length * DRAW_STRIDE) / 4);

    const enc = d.createCommandEncoder();

    // ---- Sun shadow ----
    let shadowTex = this.dummyShadow;
    if (shadowLight) {
      if (!this.shadowTex || this.shadowSize !== shadowLight.shadow.mapSize) {
        this.shadowTex?.destroy();
        this.shadowSize = shadowLight.shadow.mapSize;
        this.shadowTex = d.createTexture({ size: [this.shadowSize, this.shadowSize], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
      }
      shadowTex = this.shadowTex;
      // The frame group samples the shadow picture, so the shadow pass uses its own group with the dummy.
      const pass = enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: shadowTex.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } });
      pass.setBindGroup(0, this.frameGroupFor(this.dummyShadow, env?.tex ?? this.white.tex));
      for (const m of meshes) {
        if (!m.castShadow) continue;
        const geo = this.gpuGeo(m.geometry, m instanceof InstancedMesh ? m : undefined);
        pass.setPipeline(this.pipeline('depth', m, geo, true));
        this.bindDraw(pass, m, slot.get(m)!);
        this.drawGeo(pass, m, geo, false);
      }
      pass.end();
    }

    // ---- Main pass (into a bright-colour picture first when glow is on) ----
    const W = this.canvas.width, H = this.canvas.height;
    if (!this.msaa || this.msaa.width !== W || this.msaa.height !== H) {
      this.msaa?.destroy(); this.depth?.destroy();
      this.msaa = d.createTexture({ size: [W, H], format: this.format, sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT });
      this.depth = d.createTexture({ size: [W, H], format: 'depth24plus', sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    }
    const bg = scene.background ?? this.clearColor;
    const encS = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
    const out = this.ctx.getCurrentTexture();
    const hdrT = this.hdr ? this.ensureHdr(W, H) : undefined;
    const pass = enc.beginRenderPass({
      colorAttachments: [hdrT
        ? { view: hdrT.ms.createView(), resolveTarget: hdrT.scene.createView(), clearValue: { r: bg[0], g: bg[1], b: bg[2], a: 0 }, loadOp: 'clear', storeOp: 'discard' }
        : { view: this.msaa.createView(), resolveTarget: out.createView(), clearValue: { r: encS(bg[0]), g: encS(bg[1]), b: encS(bg[2]), a: 1 }, loadOp: 'clear', storeOp: 'discard' }],
      depthStencilAttachment: { view: this.depth!.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    if (env && scene.skyBackground) this.drawSky(pass, scene, camera, env);
    pass.setBindGroup(0, this.frameGroupFor(shadowTex, env?.tex ?? this.white.tex));
    const useEnv = !!env && scene.envStrength > 0;
    const viewZ = (n: Node3D) => { const m = n.worldMatrix, v = camera.view; return v[2] * m[12] + v[6] * m[13] + v[10] * m[14] + v[14]; };
    const opaque = meshes.filter((m) => !m.material.transparent);
    const later: Node3D[] = [...meshes.filter((m) => m.material.transparent), ...lines.filter((l) => l.material.transparent), ...points, ...sprites].sort((a, b) => viewZ(a) - viewZ(b));
    for (const m of opaque) this.drawMesh(pass, m, slot.get(m)!, useEnv);
    for (const l of lines) if (!l.material.transparent) this.drawLine(pass, l, slot.get(l)!);
    for (const n of later) {
      if (n instanceof Mesh) this.drawMesh(pass, n, slot.get(n)!, useEnv);
      else if (n instanceof Line) this.drawLine(pass, n, slot.get(n)!);
      else if (n instanceof Points) this.drawPoints(pass, n, slot.get(n)!);
      else this.drawSprite(pass, n as Sprite, slot.get(n)!);
    }
    pass.end();
    if (hdrT) this.glowPasses(enc, hdrT, out);
    const want = this.wanted.splice(0);
    let read: GPUBuffer | undefined, row = 0;
    if (want.length) {
      row = Math.ceil((W * 4) / 256) * 256;
      read = d.createBuffer({ size: row * H, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      enc.copyTextureToBuffer({ texture: out }, { buffer: read, bytesPerRow: row }, [W, H]);
    }
    d.queue.submit([enc.finish()]);
    if (read) void this.readBack(read, row, W, H).then((img) => want.forEach((f) => f(img)));
  }

  private pointScale = 1;
  private hdr = false;
  private out: GPUTextureFormat = 'bgra8unorm';
  private hdrTargets?: { w: number; h: number; ms: GPUTexture; scene: GPUTexture; bright: GPUTexture; levels: { a: GPUTexture; b: GPUTexture }[] };
  private postBufs: GPUBuffer[] = [];
  private useEnv = false;
  private wanted: ((img: ImageData) => void)[] = [];
  /** @internal The next picture drawn, read back from the GPU (for tests and film frames). */
  capture(): Promise<ImageData> {
    return new Promise((ok) => this.wanted.push(ok));
  }

  private async readBack(buf: GPUBuffer, row: number, W: number, H: number): Promise<ImageData> {
    await buf.mapAsync(GPUMapMode.READ);
    const src = new Uint8Array(buf.getMappedRange());
    const px = new Uint8ClampedArray(W * H * 4);
    const bgra = this.format === 'bgra8unorm';
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const s = y * row + x * 4, t = (y * W + x) * 4;
      px[t] = src[s + (bgra ? 2 : 0)]; px[t + 1] = src[s + 1]; px[t + 2] = src[s + (bgra ? 0 : 2)]; px[t + 3] = 255;
    }
    buf.unmap(); buf.destroy();
    return new ImageData(px, W, H);
  }

  // =====================================================================
  // Pieces
  // =====================================================================

  private growDraw(n: number): GPUBuffer {
    this.drawBuf?.destroy();
    this.drawCap = n;
    this.drawData = new Float32Array((n * DRAW_STRIDE) / 4);
    this.drawGroups.clear();
    return this.device.createBuffer({ size: n * DRAW_STRIDE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }

  private writeDraw(i: number, n: Node3D): void {
    const f = this.drawData, o = (i * DRAW_STRIDE) / 4;
    f.set(n.worldMatrix, o);
    if (n instanceof Mesh) {
      const nm = mat4.normalMatrix(new Float32Array(9), n.worldMatrix);
      f.set([nm[0], nm[1], nm[2], 0, nm[3], nm[4], nm[5], 0, nm[6], nm[7], nm[8], 0, 0, 0, 0, 1], o + 16);
      const m = n.material;
      f.set([m.color[0], m.color[1], m.color[2], m.opacity], o + 32);
      f.set([m.metalness, m.roughness, m.alphaCutoff, 0], o + 36);
      f.set([m.emissive[0] * m.emissiveIntensity, m.emissive[1] * m.emissiveIntensity, m.emissive[2] * m.emissiveIntensity, m.sway], o + 40);
      const rep = m.map?.repeat ?? [1, 1];
      f.set([rep[0], rep[1], m.wear, m.rust], o + 44);
    } else if (n instanceof Line) {
      f.set([n.material.color[0], n.material.color[1], n.material.color[2], n.material.opacity], o + 32);
    } else if (n instanceof Points) {
      const m = n.material;
      f.set([m.color[0], m.color[1], m.color[2], m.opacity], o + 32);
      f.set([m.size, this.pointScale, this.canvas.width, this.canvas.height], o + 36);
    } else if (n instanceof Sprite) {
      const m = n.material, w = n.worldMatrix;
      f.set([m.color[0], m.color[1], m.color[2], m.opacity], o + 32);
      f.set([Math.hypot(w[0], w[1], w[2]), Math.hypot(w[4], w[5], w[6]), 0, 0], o + 36);
    }
  }

  private frameGroupFor(shadow: GPUTexture, env: GPUTexture): GPUBindGroup {
    const key = `${((shadow as any).__id ??= Math.random())}|${((env as any).__id ??= Math.random())}`;
    if (this.frameGroup && this.frameGroupKey === key) return this.frameGroup;
    this.frameGroupKey = key;
    this.frameGroup = this.device.createBindGroup({ layout: this.layouts.frame, entries: [
      { binding: 0, resource: { buffer: this.frameBuf } },
      { binding: 1, resource: shadow.createView() },
      { binding: 2, resource: this.compareSampler },
      { binding: 3, resource: env.createView() },
      { binding: 4, resource: this.envSampler },
    ] });
    return this.frameGroup;
  }

  /** The 360° sky picture: a photo, or the painted sky baked again when it changes. */
  private prepareSky(scene: Scene): { tex: GPUTexture; maxLod: number; plain: boolean } | null {
    const pic = scene.skyPicture;
    if (pic?.source) {
      const t = this.texture(pic);
      return { tex: t.tex, maxLod: t.tex.mipLevelCount - 1, plain: true };
    }
    const sky = scene.sky;
    if (!sky) return null;
    const W = 1024, H = 512, levels = 11, d = this.device;
    if (!this.skyEnv) {
      const tex = d.createTexture({ size: [W, H], format: 'rgba16float', mipLevelCount: levels, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT });
      this.skyEnv = { tex, version: -1 };
    }
    if (this.skyEnv.version !== sky.version) {
      d.queue.writeBuffer(this.skyBuf, 0, new Float32Array([...sky.sun, 0, sky.haze, sky.brightness * (1 - 0.6 * sky.storm), 0, 0]));
      const pipe = this.simplePipeline('bake', SKY_BAKE, this.layouts.bake, 'rgba16float', false);
      const enc = d.createCommandEncoder();
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: this.skyEnv.tex.createView({ baseMipLevel: 0, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store' }] });
      pass.setPipeline(pipe);
      pass.setBindGroup(0, d.createBindGroup({ layout: this.layouts.bake, entries: [{ binding: 0, resource: { buffer: this.skyBuf } }] }));
      pass.draw(3);
      pass.end();
      d.queue.submit([enc.finish()]);
      this.mipmaps(this.skyEnv.tex, 'rgba16float', levels);
      this.skyEnv.version = sky.version;
    }
    return { tex: this.skyEnv.tex, maxLod: levels - 1, plain: false };
  }

  private drawSky(pass: GPURenderPassEncoder, scene: Scene, camera: Camera, env: { tex: GPUTexture; plain: boolean }): void {
    const sky = scene.sky;
    const vp = mat4.multiply(mat4.create(), mat4.multiply(mat4.create(), CLIP_FIX, camera.projection), camera.view);
    const inv = mat4.invert(mat4.create(), vp) ?? mat4.create();
    const u = new Float32Array(28);
    u.set(inv, 0);
    u.set([...(sky?.sun ?? [0, 1, 0]), 0], 16);
    u.set([sky?.clouds ?? 0, sky?.storm ?? 0, sky?.flash ?? 0, this.time], 20);
    u.set([sky?.wind ?? 1, sky?.brightness ?? 1, env.plain ? 1 : 0, this.exposure], 24);
    this.device.queue.writeBuffer(this.bgBuf, 0, u);
    pass.setPipeline(this.simplePipeline('skybg', SKY_BG, this.layouts.sky, this.out, true));
    pass.setBindGroup(0, this.device.createBindGroup({ layout: this.layouts.sky, entries: [
      { binding: 0, resource: { buffer: this.bgBuf } },
      { binding: 1, resource: env.tex.createView() },
      { binding: 2, resource: this.envSampler },
    ] }));
    pass.draw(3);
    this.info.drawCalls++;
  }

  /** A full-screen pipeline with one bind group (sky bake and sky background). */
  private simplePipeline(name: string, code: string, layout: GPUBindGroupLayout, format: GPUTextureFormat, main: boolean): GPURenderPipeline {
    const key = `simple|${name}|${format}|${main && this.hdr}`;
    let p = this.pipelines.get(key);
    if (p) return p;
    const mod = this.module(name, code, main ? this.hdrSet() : new Set());
    p = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      vertex: { module: mod, entryPoint: 'vs' },
      fragment: { module: mod, entryPoint: 'fs', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
      ...(main ? { depthStencil: { format: 'depth24plus' as GPUTextureFormat, depthWriteEnabled: false, depthCompare: 'always' as GPUCompareFunction }, multisample: { count: SAMPLES } } : {}),
    });
    this.pipelines.set(key, p);
    return p;
  }

  private hdrSet(): Set<string> { return new Set(this.hdr ? ['HDR'] : []); }

  private ensureHdr(W: number, H: number) {
    const t = this.hdrTargets;
    if (t && t.w === W && t.h === H) return t;
    if (t) { t.ms.destroy(); t.scene.destroy(); t.bright.destroy(); t.levels.forEach((l) => { l.a.destroy(); l.b.destroy(); }); }
    const d = this.device, F: GPUTextureFormat = 'rgba16float';
    const tex = (w: number, h: number) => d.createTexture({ size: [Math.max(1, w), Math.max(1, h)], format: F, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    this.hdrTargets = {
      w: W, h: H,
      ms: d.createTexture({ size: [W, H], format: F, sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT }),
      scene: tex(W, H), bright: tex(W >> 1, H >> 1),
      levels: [1, 2, 3, 4, 5].map((i) => ({ a: tex(W >> i, H >> i), b: tex(W >> i, H >> i) })),
    };
    return this.hdrTargets;
  }

  /** Bright parts → blur at five sizes → added back and tone mapped onto the screen (like the WebGL glow). */
  private glowPasses(enc: GPUCommandEncoder, t: NonNullable<GpuRenderer['hdrTargets']>, out: GPUTexture): void {
    const d = this.device, g = this.glow!;
    const smp = this.samplers.get('glow') ?? (() => { const x = d.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' }); this.samplers.set('glow', x); return x; })();
    let n = 0;
    const uni = (v: number[]) => {
      let b = this.postBufs[n];
      if (!b) { b = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); this.postBufs[n] = b; }
      n++;
      d.queue.writeBuffer(b, 0, new Float32Array([...v, 0, 0, 0, 0].slice(0, 4)));
      return b;
    };
    const run = (name: string, code: string, target: GPUTexture, format: GPUTextureFormat, entries: GPUBindGroupEntry[], extra = 0) => {
      const key = `post|${name}|${format}`;
      let p = this.pipelines.get(key);
      const mod = this.module(name, code, new Set());
      if (!p) {
        p = d.createRenderPipeline({ layout: 'auto', vertex: { module: mod, entryPoint: 'vs' }, fragment: { module: mod, entryPoint: 'fs', targets: [{ format }] }, primitive: { topology: 'triangle-list' } });
        this.pipelines.set(key, p);
      }
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: target.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
      pass.setPipeline(p);
      pass.setBindGroup(0, d.createBindGroup({ layout: p.getBindGroupLayout(0), entries }));
      pass.draw(3);
      pass.end();
      this.info.drawCalls += 1 + extra;
    };
    run('bright', BRIGHT, t.bright, 'rgba16float', [{ binding: 0, resource: { buffer: uni([g.threshold]) } }, { binding: 1, resource: t.scene.createView() }, { binding: 2, resource: smp }]);
    let src = t.bright;
    for (const l of t.levels) {
      run('blur', BLUR, l.a, 'rgba16float', [{ binding: 0, resource: { buffer: uni([1 / src.width, 0]) } }, { binding: 1, resource: src.createView() }, { binding: 2, resource: smp }]);
      run('blur', BLUR, l.b, 'rgba16float', [{ binding: 0, resource: { buffer: uni([0, 1 / l.a.height]) } }, { binding: 1, resource: l.a.createView() }, { binding: 2, resource: smp }]);
      src = l.b;
    }
    run('composite', COMPOSITE, out, this.format, [
      { binding: 0, resource: { buffer: uni([g.strength, g.radius, this.exposure]) } },
      { binding: 1, resource: t.scene.createView() },
      { binding: 2, resource: smp },
      ...t.levels.map((l, i) => ({ binding: 3 + i, resource: l.b.createView() })),
    ]);
  }

  private drawPoints(pass: GPURenderPassEncoder, n: Points, index: number): void {
    const geo = this.gpuGeo(n.geometry);
    const add = n.material.additive;
    const key = `points|${add}|${this.out}`;
    let p = this.pipelines.get(key);
    if (!p) {
      const mod = this.module('points', POINTS, this.hdrSet());
      p = this.device.createRenderPipeline({
        layout: this.pipeLayout,
        vertex: { module: mod, entryPoint: 'vs', buffers: [{ arrayStride: 12, stepMode: 'instance', attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] },
        fragment: { module: mod, entryPoint: 'fs', targets: [{ format: this.out, blend: add
          ? { color: { srcFactor: 'src-alpha', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } }
          : { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal' },
        multisample: { count: SAMPLES },
      });
      this.pipelines.set(key, p);
    }
    pass.setPipeline(p);
    this.bindDraw(pass, n, index);
    pass.setVertexBuffer(0, geo.buffers[0]!);
    pass.draw(6, n.geometry.vertexCount);
    this.info.drawCalls++;
  }

  private drawSprite(pass: GPURenderPassEncoder, n: Sprite, index: number): void {
    const key = `sprite|${this.out}`;
    let p = this.pipelines.get(key);
    if (!p) {
      const mod = this.module('sprite', SPRITE, this.hdrSet());
      p = this.device.createRenderPipeline({
        layout: this.pipeLayout,
        vertex: { module: mod, entryPoint: 'vs' },
        fragment: { module: mod, entryPoint: 'fs', targets: [{ format: this.out, blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal' },
        multisample: { count: SAMPLES },
      });
      this.pipelines.set(key, p);
    }
    pass.setPipeline(p);
    this.bindDraw(pass, n, index);
    pass.draw(6);
    this.info.drawCalls++;
  }

  private bindDraw(pass: GPURenderPassEncoder, n: Node3D, index: number): void {
    const m = n instanceof Mesh ? n : null;
    const smap = n instanceof Sprite ? n.material.map : null;
    const tex = m?.material.map ? this.texture(m.material.map) : smap ? this.texture(smap) : this.white;
    const bonesBuf = m instanceof SkinnedMesh && m.skeleton && m.geometry.joints ? this.boneBuffer(m) : this.defaults.bones;
    const wrap = m?.material.map?.wrap === 'clamp' ? 'clamp-to-edge' : 'repeat';
    const key = `${(tex as any).__id ??= Math.random()}|${(bonesBuf as any).__id ??= Math.random()}|${wrap}`;
    let g = this.drawGroups.get(key);
    if (!g) {
      g = this.device.createBindGroup({ layout: this.layouts.draw, entries: [
        { binding: 0, resource: { buffer: this.drawBuf, size: DRAW_SIZE } },
        { binding: 1, resource: tex.view },
        { binding: 2, resource: this.sampler(wrap) },
        { binding: 3, resource: { buffer: bonesBuf } },
      ] });
      this.drawGroups.set(key, g);
    }
    pass.setBindGroup(1, g, [index * DRAW_STRIDE]);
  }

  private sampler(wrap: GPUAddressMode): GPUSampler {
    let s = this.samplers.get(wrap);
    if (!s) {
      s = this.device.createSampler({ addressModeU: wrap, addressModeV: wrap, magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 8 });
      this.samplers.set(wrap, s);
    }
    return s;
  }

  private boneBuffer(m: SkinnedMesh): GPUBuffer {
    const data = m.skeleton.boneMatrices;
    let b = this.bones.get(m);
    if (!b || b.size !== Math.max(64, data.byteLength)) {
      b?.destroy();
      b = this.device.createBuffer({ size: Math.max(64, data.byteLength), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      this.bones.set(m, b);
      this.drawGroups.clear();
    }
    this.device.queue.writeBuffer(b, 0, data as Float32Array<ArrayBuffer>);
    return b;
  }

  private defines(m: Mesh, geo: GpuGeo): Set<string> {
    const s = new Set<string>();
    const mat = m.material;
    if (m instanceof SkinnedMesh && m.skeleton && m.geometry.joints) s.add('SKINNED');
    if (m instanceof InstancedMesh) s.add('INSTANCED');
    if (mat.map) s.add('USE_MAP');
    if (mat.vertexColors && m.geometry.color) s.add('VERTEX_COLORS');
    if (mat.unlit) s.add('UNLIT');
    if (mat.sway > 0) s.add('SWAY');
    if (mat.wear > 0 || mat.rust > 0) s.add('WEATHER');
    if (this.useEnv) s.add('ENV_MAP');
    if (this.hdr) s.add('HDR');
    void geo;
    return s;
  }

  private module(name: string, src: string, defs: Set<string>): GPUShaderModule {
    const key = `${name}|${[...defs].sort().join(',')}`;
    let m = this.modules.get(key);
    if (!m) {
      m = this.device.createShaderModule({ code: variant(src, defs) });
      this.modules.set(key, m);
    }
    return m;
  }

  /** The vertex buffers a mesh uses, in slot order, with their layouts. Missing ones read one shared value (step 0). */
  private slots(defs: Set<string>, geo: GpuGeo): { layout: GPUVertexBufferLayout; buffer: GPUBuffer }[] {
    const D = this.defaults;
    const one = (buf: GPUBuffer | null, fallback: GPUBuffer, layout: GPUVertexBufferLayout) => ({ buffer: buf ?? fallback, layout: buf ? layout : { ...layout, arrayStride: 0 } });
    const out = [
      { buffer: geo.buffers[0]!, layout: { arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] } as GPUVertexBufferLayout },
      one(geo.buffers[1], D.normal, { arrayStride: 12, attributes: [{ shaderLocation: 1, offset: 0, format: 'float32x3' }] }),
      one(geo.buffers[2], D.uv, { arrayStride: 8, attributes: [{ shaderLocation: 2, offset: 0, format: 'float32x2' }] }),
      one(geo.buffers[3], D.color, { arrayStride: geo.colorSize * 4, attributes: [{ shaderLocation: 3, offset: 0, format: geo.colorSize === 3 ? 'float32x3' : 'float32x4' }] }),
    ];
    if (defs.has('SKINNED')) {
      out.push({ buffer: geo.buffers[4]!, layout: { arrayStride: 8, attributes: [{ shaderLocation: 4, offset: 0, format: 'uint16x4' }] } });
      out.push({ buffer: geo.buffers[5]!, layout: { arrayStride: 16, attributes: [{ shaderLocation: 5, offset: 0, format: 'float32x4' }] } });
    }
    if (defs.has('INSTANCED')) {
      out.push({ buffer: geo.buffers[6]!, layout: { arrayStride: 64, stepMode: 'instance', attributes: [0, 1, 2, 3].map((i) => ({ shaderLocation: 6 + i, offset: i * 16, format: 'float32x4' as GPUVertexFormat })) } });
      out.push(one(geo.buffers[7], D.icolor, { arrayStride: 12, stepMode: 'instance', attributes: [{ shaderLocation: 10, offset: 0, format: 'float32x3' }] }));
    }
    return out;
  }

  private pipeline(kind: 'standard' | 'depth', m: Mesh, geo: GpuGeo, depthOnly: boolean): GPURenderPipeline {
    const defs = this.defines(m, geo);
    const mat = m.material;
    const wire = !depthOnly && mat.wireframe;
    const layout = this.slots(defs, geo).map((x) => x.layout);
    const missing = layout.map((b) => (b.arrayStride === 0 ? 0 : 1)).join('');
    const key = depthOnly
      ? `depth|${[...defs].filter((d) => d === 'SKINNED' || d === 'INSTANCED' || d === 'SWAY').sort()}|${missing}|${geo.colorSize}`
      : `std|${[...defs].sort()}|${missing}|${geo.colorSize}|${mat.transparent}|${mat.depthWrite}|${mat.depthTest}|${mat.doubleSided}|${wire}|${this.out}`;
    let p = this.pipelines.get(key);
    if (p) return p;
    const d = this.device;
    if (depthOnly) {
      const dd = new Set([...defs].filter((x) => x === 'SKINNED' || x === 'INSTANCED' || x === 'SWAY'));
      void 0;
      p = d.createRenderPipeline({
        layout: this.pipeLayout,
        vertex: { module: this.module('depth', DEPTH, dd), entryPoint: 'vs', buffers: layout },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less-equal' },
      });
    } else {
      const mod = this.module(kind, STANDARD, defs);
      p = d.createRenderPipeline({
        layout: this.pipeLayout,
        vertex: { module: mod, entryPoint: 'vs', buffers: layout },
        fragment: { module: mod, entryPoint: 'fs', targets: [{ format: this.out, blend: mat.transparent ? { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } : undefined }] },
        primitive: { topology: wire ? 'line-list' : 'triangle-list', cullMode: mat.doubleSided || wire ? 'none' : 'back', frontFace: 'ccw' },
        depthStencil: { format: 'depth24plus', depthWriteEnabled: mat.transparent ? false : mat.depthWrite, depthCompare: mat.depthTest ? 'less-equal' : 'always' },
        multisample: { count: SAMPLES },
      });
    }
    this.pipelines.set(key, p);
    return p;
  }

  private drawMesh(pass: GPURenderPassEncoder, m: Mesh, index: number, env = false): void {
    const geo = this.gpuGeo(m.geometry, m instanceof InstancedMesh ? m : undefined);
    this.useEnv = env;
    pass.setPipeline(this.pipeline('standard', m, geo, false));
    this.bindDraw(pass, m, index);
    this.drawGeo(pass, m, geo, m.material.wireframe);
  }

  private drawGeo(pass: GPURenderPassEncoder, m: Mesh, geo: GpuGeo, wire: boolean): void {
    this.slots(this.defines(m, geo), geo).forEach((x, i) => pass.setVertexBuffer(i, x.buffer));
    const instances = m instanceof InstancedMesh ? m.count : 1;
    if (wire) {
      if (!geo.edges) {
        const e = m.geometry.buildEdges();
        const buf = this.device.createBuffer({ size: Math.max(4, e.byteLength), usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
        this.device.queue.writeBuffer(buf, 0, e as Uint32Array<ArrayBuffer>);
        geo.edges = { buf, count: e.length };
      }
      pass.setIndexBuffer(geo.edges.buf, 'uint32');
      pass.drawIndexed(geo.edges.count, instances);
    } else if (geo.index) {
      pass.setIndexBuffer(geo.index, geo.indexFormat);
      pass.drawIndexed(geo.count, instances);
    } else pass.draw(geo.count, instances);
    this.info.drawCalls++;
  }

  private drawLine(pass: GPURenderPassEncoder, l: Line, index: number): void {
    const geo = this.gpuGeo(l.geometry);
    const mat = l.material;
    const key = `line|${l.segments}|${mat.transparent}|${mat.depthTest}|${this.out}`;
    let p = this.pipelines.get(key);
    if (!p) {
      const mod = this.module('line', LINE, this.hdrSet());
      p = this.device.createRenderPipeline({
        layout: this.pipeLayout,
        vertex: { module: mod, entryPoint: 'vs', buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] },
        fragment: { module: mod, entryPoint: 'fs', targets: [{ format: this.out, blend: mat.transparent ? { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } : undefined }] },
        primitive: { topology: l.segments ? 'line-list' : 'line-strip' },
        depthStencil: { format: 'depth24plus', depthWriteEnabled: !mat.transparent, depthCompare: mat.depthTest ? 'less-equal' : 'always' },
        multisample: { count: SAMPLES },
      });
      this.pipelines.set(key, p);
    }
    pass.setPipeline(p);
    this.bindDraw(pass, l, index);
    pass.setVertexBuffer(0, geo.buffers[0]!);
    pass.draw(l.geometry.vertexCount);
    this.info.drawCalls++;
  }

  private buffer(data: ArrayBufferView, usage: number): GPUBuffer {
    const size = Math.max(4, Math.ceil(data.byteLength / 4) * 4);
    const b = this.device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
    new Uint8Array(b.getMappedRange()).set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    b.unmap();
    return b;
  }

  private gpuGeo(geo: Geometry, inst?: InstancedMesh): GpuGeo {
    const key: object = inst ?? geo;
    const version = geo.version * 100000 + (inst?.instanceVersion ?? 0);
    let g = this.geos.get(key);
    if (g && g.version === version) return g;
    if (g) { g.buffers.forEach((b) => b?.destroy()); g.index?.destroy(); g.edges?.buf.destroy(); }
    const V = GPUBufferUsage.VERTEX;
    const opt = (d?: ArrayBufferView) => (d ? this.buffer(d, V) : null);
    // Joints need 4 values per point (some files have them packed tighter).
    const buffers: (GPUBuffer | null)[] = [
      opt(geo.position), opt(geo.normal), opt(geo.uv), opt(geo.color), opt(geo.joints), opt(geo.weights),
      inst ? this.buffer(inst.instanceMatrix, V) : null,
      inst?.instanceColor ? this.buffer(inst.instanceColor, V) : null,
    ];
    let index: GPUBuffer | null = null, indexFormat: GPUIndexFormat = 'uint32', count = geo.vertexCount;
    if (geo.index) {
      const idx = geo.index instanceof Uint16Array && geo.index.length % 2 ? Uint32Array.from(geo.index) : geo.index;
      index = this.buffer(idx, GPUBufferUsage.INDEX);
      indexFormat = idx instanceof Uint16Array ? 'uint16' : 'uint32';
      count = idx.length;
    }
    g = { buffers, index, indexFormat, count, version, colorSize: geo.color ? geo.colorSize : 4 };
    this.geos.set(key, g);
    return g;
  }

  private makeTexture(w: number, h: number, data: Uint8Array): GpuTex {
    const tex = this.device.createTexture({ size: [w, h], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    this.device.queue.writeTexture({ texture: tex }, data as Uint8Array<ArrayBuffer>, { bytesPerRow: w * 4 }, [w, h]);
    return { tex, view: tex.createView(), version: 0 };
  }

  private texture(t: Texture): GpuTex {
    if (!t.source) return this.white;
    let g = this.texs.get(t);
    if (g && g.version === t.version) return g;
    g?.tex.destroy();
    const src = t.source as { width: number; height: number };
    const w = src.width, h = src.height;
    const levels = Math.floor(Math.log2(Math.max(w, h))) + 1;
    const format: GPUTextureFormat = t.srgb ? 'rgba8unorm-srgb' : 'rgba8unorm';
    const tex = this.device.createTexture({ size: [w, h], format, mipLevelCount: levels, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    this.device.queue.copyExternalImageToTexture({ source: t.source as GPUImageCopyExternalImage['source'], flipY: t.flipY }, { texture: tex }, [w, h]);
    this.mipmaps(tex, format, levels);
    g = { tex, view: tex.createView(), version: t.version };
    this.texs.set(t, g);
    this.drawGroups.clear();
    return g;
  }

  private mipmaps(tex: GPUTexture, format: GPUTextureFormat, levels: number): void {
    if (levels < 2) return;
    const d = this.device;
    let p = this.mipPipelines.get(format);
    if (!p) {
      const mod = d.createShaderModule({ code: MIP });
      p = d.createRenderPipeline({
        layout: d.createPipelineLayout({ bindGroupLayouts: [this.layouts.mip] }),
        vertex: { module: mod, entryPoint: 'vs' },
        fragment: { module: mod, entryPoint: 'fs', targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      });
      this.mipPipelines.set(format, p);
    }
    const smp = d.createSampler({ minFilter: 'linear', magFilter: 'linear' });
    const enc = d.createCommandEncoder();
    for (let i = 1; i < levels; i++) {
      const group = d.createBindGroup({ layout: this.layouts.mip, entries: [
        { binding: 0, resource: tex.createView({ baseMipLevel: i - 1, mipLevelCount: 1 }) },
        { binding: 1, resource: smp },
      ] });
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: tex.createView({ baseMipLevel: i, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store' }] });
      pass.setPipeline(p);
      pass.setBindGroup(0, group);
      pass.draw(3);
      pass.end();
    }
    d.queue.submit([enc.finish()]);
  }
}

/** Make a WebGPU renderer, or null when WebGPU cannot be used here. */
export async function makeGpuRenderer(canvas?: HTMLCanvasElement): Promise<GpuRenderer | null> {
  const adapter = await webgpuAdapter();
  if (!adapter) return null;
  try {
    const device = await adapter.requestDevice();
    return new GpuRenderer(device, canvas);
  } catch (e) {
    console.warn('[Roar.js] WebGPU could not start, using WebGL 2:', e);
    return null;
  }
}
