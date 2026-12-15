import { baseFinish } from '../finish';
/**
 * Roar's WebGPU renderer (stage 1): draws shapes, models, skinned characters, many copies, lights, sun shadows, fog,
 * see-through things, wireframes, lines and swaying plants — with the same look as the WebGL 2 renderer.
 * Features it cannot draw yet (screen effects, the painted sky, mirrors, water, particles, sprites, fire, bulb
 * shadows) are skipped with one console note each; choose renderer: 'webgl' for those.
 * Downloaded only when a game asks for WebGPU and the browser has it.
 * @internal
 */
import { mat4, Vec3, type Mat4 } from '../math';
import {
  AmbientLight, Camera, DirectionalLight, Geometry, HemisphereLight, InstancedMesh, Line, Mesh, Node3D,
  PointLight, Points, Scene, SkinnedMesh, SpotLight, Sprite, Texture,
} from '../scene';

import { ORDER, GRADES, type PostOptions } from '../postinfo';
import { BLUR, BRIGHT, BULB_DEPTH, COMPOSITE, DEPTH, FLAME, LINE, REFLECT, MAX_DIR, MAX_POINT, MAX_SPOT, MIP, POINTS, SKY_BAKE, SKY_BG, SPRITE, STANDARD, variant } from './wgsl';

const FRAME_SIZE = 880 + 32 * MAX_POINT;
const DRAW_STRIDE = 256;
const DRAW_SIZE = 256;
const SAMPLES = 4;

/** WebGL clip space is -1..1 in depth; WebGPU uses 0..1. */
const CLIP_FIX = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0.5, 0, 0, 0, 0.5, 1]);

interface GpuGeo { instanceVersion: number; buffers: (GPUBuffer | null)[]; index: GPUBuffer | null; indexFormat: GPUIndexFormat; count: number; version: number; colorSize: number; edges?: { buf: GPUBuffer; count: number } }
interface GpuTex { tex: GPUTexture; view: GPUTextureView; version: number }

interface Lists {
  meshes: Mesh[]; lines: Line[]; points: Points[]; sprites: Sprite[]; flames: Mesh[]; reflectors: Mesh[];
  dirs: DirectionalLight[]; pts: PointLight[]; spots: SpotLight[];
  hemi: { sky: number[]; ground: number[] }; ambient: number[];
}

const said = new Set<string>();
/** Say once that something is not drawn by WebGPU yet. */
export function note(what: string): void {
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
  post = new Map<string, PostOptions>();
  /** Effects run inside this renderer, so the WebGL effects module is never loaded. */
  postChain: unknown = 'webgpu';
  private shaders?: Record<string, string>;
  async prepareEffects() {
    this.shaders ??= (await import('./effects')).EFFECTS;
  }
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
  private layouts: { frame: GPUBindGroupLayout; draw: GPUBindGroupLayout; mip: GPUBindGroupLayout; sky: GPUBindGroupLayout; bake: GPUBindGroupLayout; refl: GPUBindGroupLayout; bulb: GPUBindGroupLayout };
  private pipeLayout: GPUPipelineLayout;
  private pipelines = new Map<string, GPURenderPipeline>();
  private modules = new Map<string, GPUShaderModule>();
  /** @internal Float4 positions from a compute kernel on this device. */
  readonly animatedPositions = new WeakMap<Mesh, GPUBuffer>();
  get computeDevice() { return this.device; }
  private geos = new WeakMap<object, GpuGeo>();
  private texs = new WeakMap<Texture, GpuTex>();
  private bones = new WeakMap<SkinnedMesh, GPUBuffer>();
  private defaults: { normal: GPUBuffer; uv: GPUBuffer; color: GPUBuffer; icolor: GPUBuffer; bones: GPUBuffer };
  private white: GpuTex;
  private samplers = new Map<string, GPUSampler>();
  private shadowTex?: GPUTexture;
  private cascades = false;
  private shadowSize = 0;
  private dummyShadow: GPUTexture;
  private compareSampler: GPUSampler;
  private skyEnv?: { tex: GPUTexture; version: number };
  private skyBuf: GPUBuffer;
  private bgBuf: GPUBuffer;
  private envSampler: GPUSampler;
  private dummyCube: GPUTexture;
  private bulbCube?: GPUTexture;
  private bulbBuf: GPUBuffer;
  /** Pipeline state for the pass being drawn: samples (4 on screen, 1 for reflections) and mirrored winding. */
  private samples = SAMPLES;
  private mirrored = false;
  private mirrors = new WeakMap<Mesh, { tex: GPUTexture; depth: GPUTexture; frame: GPUBuffer; bg: GPUBuffer; uni: GPUBuffer; matrix: Float32Array; ok: boolean; w: number; h: number }>();
  private seeds = new WeakMap<Mesh, number>();
  private drawGroups = new Map<string, GPUBindGroup>();
  private mipPipelines = new Map<string, GPURenderPipeline>();

  /** @internal Resolves if the graphics card stops (driver reset, card unplugged, too much memory). */
  get lost(): Promise<{ reason?: string; message?: string }> { return this.device.lost as Promise<{ reason?: string; message?: string }>; }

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
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth', viewDimension: 'cube' } },
      ] }),
      refl: d.createBindGroupLayout({ entries: [
        { binding: 0, visibility: vis, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ] }),
      bulb: d.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 80 } }] }),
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
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 7, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 6, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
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
    this.dummyCube = d.createTexture({ size: [1, 1, 6], format: 'depth32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT });
    this.bulbBuf = d.createBuffer({ size: 256 * 6, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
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
  disposeTexture(t: Texture): void { const g = this.texs.get(t); if (g) { g.tex.destroy(); this.texs.delete(t); this.drawGroups.clear(); } }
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
    scene.updateWorld();
    if (!camera.manual) {
      if (!camera.parent) camera.updateWorld();
      camera.updateView();
      camera.updateProjection();
    }
    const L: Lists = { meshes: [], lines: [], points: [], sprites: [], flames: [], reflectors: [], dirs: [], pts: [], spots: [], hemi: { sky: [0, 0, 0], ground: [0, 0, 0] }, ambient: [0, 0, 0] };
    const visit = (n: Node3D) => {
      if (!n.visible) return;
      if (n instanceof Mesh) {
        const k = n.material.kind;
        if (k === 'standard') L.meshes.push(n);
        else if (k === 'flame') L.flames.push(n);
        else L.reflectors.push(n);
      } else if (n instanceof Line) L.lines.push(n);
      else if (n instanceof Points) L.points.push(n);
      else if (n instanceof Sprite) L.sprites.push(n);
      else if (n instanceof DirectionalLight) L.dirs.push(n);
      else if (n instanceof SpotLight) L.spots.push(n);
      else if (n instanceof PointLight) L.pts.push(n);
      else if (n instanceof HemisphereLight) {
        for (let i = 0; i < 3; i++) { L.hemi.sky[i] += n.color[i] * n.intensity; L.hemi.ground[i] += n.groundColor[i] * n.intensity; }
      } else if (n instanceof AmbientLight) for (let i = 0; i < 3; i++) L.ambient[i] += n.color[i] * n.intensity;
      for (const c of n.children) visit(c);
    };
    visit(scene);
    // Cloud shadows on things that take shadows (the same drift as the clouds in the sky).
    const sk = scene.sky;
    this.cloudShadow = !!sk && (sk.shadows ?? 0) > 0 && (sk.clouds > 0 || sk.storm > 0);
    const env = this.prepareSky(scene);
    for (const m of L.meshes) if (m instanceof SkinnedMesh && m.skeleton) m.skeleton.update(m.worldMatrix);

    // ---- Shadows: the sun's flat picture and the bulb's cube picture ----
    const shadowLight = this.shadows ? L.dirs.find((l) => l.castShadow) : undefined;
    const bulb = this.shadows ? L.pts.slice(0, MAX_POINT).find((l) => l.castShadow) : undefined;
    const bulbFar = bulb ? (bulb.range > 0 ? bulb.range : 50) : 1;
    this.cascades = !!shadowLight?.shadow.cascades;
    const frame = this.frameData(scene, camera, L, shadowLight, env?.maxLod ?? 0, bulb, bulbFar);
    d.queue.writeBuffer(this.frameBuf, 0, frame);

    this.pointScale = (this.canvas.height / 2) / Math.tan((camera.fov * Math.PI) / 360);
    // ---- Per-draw values (one slot per drawn thing) ----
    const drawn: Node3D[] = [...L.meshes, ...L.lines, ...L.points, ...L.sprites, ...L.flames];
    if (drawn.length > this.drawCap) this.drawBuf = this.growDraw(drawn.length * 2);
    const slot = new Map<Node3D, number>();
    drawn.forEach((n, i) => { slot.set(n, i); this.writeDraw(i, n); this.drawData[i * 64 + 63] = scene.reflectionTurns; });
    d.queue.writeBuffer(this.drawBuf, 0, this.drawData, 0, (drawn.length * DRAW_STRIDE) / 4);

    const enc = d.createCommandEncoder();
    let shadowTex = this.dummyShadow;
    const envTex = env?.tex ?? this.white.tex;
    if (shadowLight) {
      if (!this.shadowTex || this.shadowSize !== shadowLight.shadow.mapSize) {
        this.shadowTex?.destroy();
        this.shadowSize = shadowLight.shadow.mapSize;
        this.shadowTex = d.createTexture({ size: [this.shadowSize, this.shadowSize], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
      }
      shadowTex = this.shadowTex;
      // The frame group samples the shadow pictures, so shadow passes use one with stand-ins.
      const pass = enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: shadowTex.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } });
      pass.setBindGroup(0, this.frameGroupFor(this.frameBuf, this.dummyShadow, envTex, this.dummyCube));
      const tile = this.cascades ? this.shadowSize / 2 : this.shadowSize;
      for (let level = 0; level < (this.cascades ? 4 : 1); level++) {
        pass.setViewport((level % 2) * tile, (level >> 1) * tile, tile, tile, 0, 1);
        for (const m of L.meshes) {
          if (!m.castShadow) continue;
          const geo = this.gpuGeo(m.geometry, m instanceof InstancedMesh ? m : undefined);
          pass.setPipeline(this.pipeline('depth', m, geo, true, level));
          this.bindDraw(pass, m, slot.get(m)!);
          this.drawGeo(pass, m, geo, false);
        }
      }
      pass.end();
    }
    const cube = bulb ? this.renderBulbShadow(enc, bulb, bulbFar, L.meshes, slot) : this.dummyCube;

    // ---- Mirrors and water: the world again from a mirrored camera, into each surface's picture ----
    for (const r of L.reflectors) this.renderReflection(enc, r, scene, camera, L, slot, frame, shadowTex, envTex, cube, env);

    // ---- Main pass (into a bright-colour picture first when glow is on) ----
    const glass = L.meshes.some(m => m.material.refractive);
    this.hdr = !!this.glow || glass;
    this.out = this.hdr ? 'rgba16float' : this.format;
    this.samples = SAMPLES;
    this.mirrored = false;
    const W = this.canvas.width, H = this.canvas.height;
    if (!this.msaa || this.msaa.width !== W || this.msaa.height !== H) {
      this.msaa?.destroy(); this.depth?.destroy();
      this.msaa = d.createTexture({ size: [W, H], format: this.format, sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT });
      this.depth = d.createTexture({ size: [W, H], format: 'depth24plus', sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    }
    const bg = scene.background ?? this.clearColor;
    const encS = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
    const out = this.ctx.getCurrentTexture();
    const hdrT = this.hdr ? this.ensureHdr(W, H) : undefined;
    // With screen effects on, the finished picture goes into a texture first and the effects write to the screen.
    const effects = this.shaders ? ORDER.filter((n) => this.post.has(n)) : [];
    const fxT = effects.length ? this.ensureFx(W, H) : undefined;
    const pic = fxT ? fxT.a : out;
    if (glass && !this.backdrop) {
      this.backdrop = d.createTexture({ size: [W,H], format: 'rgba16float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    }
    let pass = enc.beginRenderPass({
      colorAttachments: [hdrT
        ? { view: hdrT.ms.createView(), resolveTarget: (glass ? this.backdrop! : hdrT.scene).createView(), clearValue: { r: bg[0], g: bg[1], b: bg[2], a: 0 }, loadOp: 'clear', storeOp: glass ? 'store' : 'discard' }
        : { view: this.msaa.createView(), resolveTarget: pic.createView(), clearValue: { r: encS(bg[0]), g: encS(bg[1]), b: encS(bg[2]), a: 1 }, loadOp: 'clear', storeOp: 'discard' }],
      depthStencilAttachment: { view: this.depth!.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: glass || fxT ? 'store' : 'discard' },
    });
    if (env && scene.skyBackground) this.drawSky(pass, scene, camera, env, this.bgBuf);
    pass.setBindGroup(0, this.frameGroupFor(this.frameBuf, shadowTex, envTex, cube));
    const useEnv = !!env && scene.envStrength > 0;
    if (glass) {
      // Resolve opaque colour once and preserve multisampled colour and depth for transparent geometry.
      this.drawOpaque(pass, L, slot, useEnv, true, scene);
      pass.end();
      pass = enc.beginRenderPass({
        colorAttachments: [{ view: hdrT!.ms.createView(), resolveTarget: hdrT!.scene.createView(), loadOp: 'load', storeOp: 'discard' }],
        depthStencilAttachment: { view: this.depth!.createView(), depthLoadOp: 'load', depthStoreOp: fxT ? 'store' : 'discard' },
      });
      pass.setBindGroup(0, this.frameGroupFor(this.frameBuf, shadowTex, envTex, cube));
    }
    this.refracting = glass;
    this.drawLists(pass, L, camera, slot, useEnv, true, scene);
    this.refracting = false;
    pass.end();
    if (hdrT) this.glowPasses(enc, hdrT, pic);
    if (fxT) this.effectPasses(enc, fxT, out, effects, camera, L, slot, envTex);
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

  private drawOpaque(pass: GPURenderPassEncoder, L: Lists, slot: Map<Node3D, number>, useEnv: boolean, withReflectors: boolean, scene: Scene): void {
    for (const m of L.meshes) if (!m.material.blended) this.drawMesh(pass, m, slot.get(m)!, useEnv);
    for (const l of L.lines) if (!l.material.transparent) this.drawLine(pass, l, slot.get(l)!);
    if (withReflectors) for (const r of L.reflectors) if (!r.material.transparent) this.drawReflector(pass, r, scene);
  }

  /** Everything after the sky: solid things, lines, then see-through things back to front (and the surfaces and fire). */
  private drawLists(pass: GPURenderPassEncoder, L: Lists, camera: Camera, slot: Map<Node3D, number>, useEnv: boolean, withReflectors: boolean, scene: Scene): void {
    if (!this.refracting) this.drawOpaque(pass, L, slot, useEnv, withReflectors, scene);
    const viewZ = (n: Node3D) => { const m = n.worldMatrix, v = camera.view; return v[2] * m[12] + v[6] * m[13] + v[10] * m[14] + v[14]; };
    const later: Node3D[] = [
      ...L.meshes.filter((m) => m.material.blended), ...L.lines.filter((l) => l.material.transparent), ...L.points, ...L.sprites, ...L.flames,
      ...(withReflectors ? L.reflectors.filter((r) => r.material.transparent) : []),
    ].sort((a, b) => viewZ(a) - viewZ(b));
    for (const n of later) {
      if (n instanceof Mesh) {
        if (n.material.kind === 'flame') this.drawFlame(pass, n, slot.get(n)!);
        else if (n.material.kind === 'standard') this.drawMesh(pass, n, slot.get(n)!, useEnv);
        else this.drawReflector(pass, n, scene);
      } else if (n instanceof Line) this.drawLine(pass, n, slot.get(n)!);
      else if (n instanceof Points) this.drawPoints(pass, n, slot.get(n)!);
      else this.drawSprite(pass, n as Sprite, slot.get(n)!);
    }
  }

  /** Camera, lights, fog and shadow values for one view. */
  private frameData(scene: Scene, camera: Camera, L: Lists, shadowLight: DirectionalLight | undefined, envLod: number, bulb: PointLight | undefined, bulbFar: number, view = camera.view, proj = camera.projection, camPos = camera.worldPosition()): Float32Array<ArrayBuffer> {
    const fd = new Float32Array(FRAME_SIZE / 4);
    fd.set(view, 0);
    fd.set(mat4.multiply(mat4.create(), CLIP_FIX, proj), 16);
    let lightVP: Mat4 = mat4.create();
    if (shadowLight) {
      const from = shadowLight.worldPosition(), to = shadowLight.target.worldPosition();
      const lv = mat4.lookAt(mat4.create(), from, to);
      const a = shadowLight.shadow.area;
      const lp = mat4.ortho(mat4.create(), -a, a, -a, a, shadowLight.shadow.near, shadowLight.shadow.far);
      lightVP = mat4.multiply(mat4.create(), mat4.multiply(mat4.create(), CLIP_FIX, lp), lv);
    }
    fd.set(lightVP, 32);
    fd.set([camPos.x, camPos.y, camPos.z, this.exposure], 48);
    fd.set([...L.hemi.sky, scene.envStrength], 52);
    fd.set([...L.hemi.ground, this.time], 56);
    const lit = L.dirs.slice(0, MAX_DIR);
    fd.set([...L.ambient, shadowLight ? lit.indexOf(shadowLight) : -1], 60);
    fd.set([...(scene.fog?.color ?? [0, 0, 0]), scene.fog ? 1 : 0], 64);
    const size = shadowLight?.shadow.mapSize ?? 1;
    fd.set([scene.fog?.near ?? 0, scene.fog?.far ?? 1, shadowLight?.shadow.bias ?? 0, shadowLight?.shadow.normalBias ?? 0], 68);
    const filter = (shadowLight?.shadow.softness ?? 1) / size;
    fd.set([filter, shadowLight?.shadow.strength ?? 1, lit.length, Math.min(L.pts.length, MAX_POINT)], 72);
    const sk = scene.sky;
    fd.set([Math.min(L.spots.length, MAX_SPOT), envLod, this.cloudShadow ? sk!.shadows! : 0, sk ? Math.min(1, sk.clouds + sk.storm * 0.85) : 0], 76);
    let o = 80;
    lit.forEach((l, i) => {
      const v = l.worldPosition().sub(l.target.worldPosition()).normalize();
      fd.set([v.x, v.y, v.z, 0], o + i * 4);
      fd.set([l.color[0] * l.intensity, l.color[1] * l.intensity, l.color[2] * l.intensity, 0], o + (MAX_DIR + i) * 4);
    });
    o += MAX_DIR * 8;
    const pts = L.pts.slice(0, MAX_POINT);
    pts.forEach((l, i) => {
      const v = l.worldPosition();
      fd.set([v.x, v.y, v.z, l.range], o + i * 4);
      fd.set([l.color[0] * l.intensity, l.color[1] * l.intensity, l.color[2] * l.intensity, 0], o + (MAX_POINT + i) * 4);
    });
    o += MAX_POINT * 8;
    L.spots.slice(0, MAX_SPOT).forEach((l, i) => {
      const v = l.worldPosition();
      const dir = l.target.worldPosition().sub(v).normalize();
      fd.set([v.x, v.y, v.z, l.range], o + i * 4);
      fd.set([dir.x, dir.y, dir.z, Math.cos(l.angle)], o + (MAX_SPOT + i) * 4);
      fd.set([l.color[0] * l.intensity, l.color[1] * l.intensity, l.color[2] * l.intensity, Math.cos(l.angle * (1 - l.penumbra))], o + (MAX_SPOT * 2 + i) * 4);
    });
    o += MAX_SPOT * 12;
    fd.set([bulb ? pts.indexOf(bulb) : -1, bulbFar, bulb?.shadow.bias ?? 0.005, this.time * (scene.sky?.wind ?? 1)], o);
    pts.forEach((light,i)=>{
      const edges=light.panelEdges();
      fd.set(edges.slice(0,3),o+4+i*8);
      fd.set(edges.slice(3),o+8+i*8);
    });
    return fd;
  }

  /** The bulb's six-sided shadow picture (distance from the bulb). */
  private renderBulbShadow(enc: GPUCommandEncoder, light: PointLight, far: number, meshes: Mesh[], slot: Map<Node3D, number>): GPUTexture {
    const d = this.device, size = light.shadow.mapSize;
    if (!this.bulbCube || this.bulbCube.width !== size) {
      this.bulbCube?.destroy();
      this.bulbCube = d.createTexture({ size: [size, size, 6], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    }
    const pos = light.worldPosition();
    const proj = mat4.perspective(mat4.create(), Math.PI / 2, 1, light.shadow.near, far);
    // Same faces and up directions as WebGL; WebGPU draws with y downwards, so the picture is flipped back here.
    const flipY = new Float32Array([1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const faces: [number[], number[]][] = [
      [[1, 0, 0], [0, -1, 0]], [[-1, 0, 0], [0, -1, 0]], [[0, 1, 0], [0, 0, 1]],
      [[0, -1, 0], [0, 0, -1]], [[0, 0, 1], [0, -1, 0]], [[0, 0, -1], [0, -1, 0]],
    ];
    const data = new Float32Array(64 * 6);
    faces.forEach(([dir, up], i) => {
      const view = mat4.lookAt(mat4.create(), pos, new Vec3(pos.x + dir[0], pos.y + dir[1], pos.z + dir[2]), new Vec3(up[0], up[1], up[2]));
      const vp = mat4.multiply(mat4.create(), mat4.multiply(mat4.create(), flipY, mat4.multiply(mat4.create(), CLIP_FIX, proj)), view);
      data.set(vp, i * 64);
      data.set([pos.x, pos.y, pos.z, far], i * 64 + 16);
    });
    d.queue.writeBuffer(this.bulbBuf, 0, data);
    const group = d.createBindGroup({ layout: this.layouts.bulb, entries: [{ binding: 0, resource: { buffer: this.bulbBuf, size: 80 } }] });
    for (let i = 0; i < 6; i++) {
      const pass = enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: this.bulbCube.createView({ dimension: '2d', baseArrayLayer: i, arrayLayerCount: 1 }), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } });
      pass.setBindGroup(0, group, [i * 256]);
      for (const m of meshes) {
        if (!m.castShadow) continue;
        const geo = this.gpuGeo(m.geometry, m instanceof InstancedMesh ? m : undefined);
        pass.setPipeline(this.bulbPipeline(m, geo));
        this.bindDraw(pass, m, slot.get(m)!);
        this.drawGeo(pass, m, geo, false);
      }
      pass.end();
    }
    return this.bulbCube;
  }

  private bulbPipeline(m: Mesh, geo: GpuGeo): GPURenderPipeline {
    const defs = new Set([...this.defines(m, geo)].filter((x) => x === 'COMPUTED' || x === 'SKINNED' || x === 'INSTANCED'));
    const layout = this.slots(defs, geo).map((x) => x.layout);
    const key = `bulb|${[...defs].sort()}|${layout.map((b) => (b.arrayStride === 0 ? 0 : 1)).join('')}|${geo.colorSize}`;
    let p = this.pipelines.get(key);
    if (!p) {
      const mod = this.module('bulb', BULB_DEPTH, defs);
      p = this.device.createRenderPipeline({
        layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.layouts.bulb, this.layouts.draw] }),
        vertex: { module: mod, entryPoint: 'vs', buffers: layout },
        fragment: { module: mod, entryPoint: 'fs', targets: [] },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less-equal' },
      });
      this.pipelines.set(key, p);
    }
    return p;
  }

  /** Draw the world seen in a mirror or water surface into that surface's own picture (like the WebGL renderer). */
  private renderReflection(enc: GPUCommandEncoder, m: Mesh, scene: Scene, camera: Camera, L: Lists, slot: Map<Node3D, number>, frame: Float32Array, shadowTex: GPUTexture, envTex: GPUTexture, cube: GPUTexture, env: { tex: GPUTexture; maxLod: number; plain: boolean } | null): void {
    const d = this.device;
    const wm = m.worldMatrix;
    const p = new Vec3(wm[12], wm[13], wm[14]);
    const n = new Vec3(wm[8], wm[9], wm[10]).normalize();
    const W = Math.max(1, this.canvas.width >> 1), H = Math.max(1, this.canvas.height >> 1);
    let r = this.mirrors.get(m);
    if (!r || r.w !== W || r.h !== H) {
      r?.tex.destroy(); r?.depth.destroy();
      const buf = (size: number) => d.createBuffer({ size, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      r = {
        tex: d.createTexture({ size: [W, H], format: 'rgba16float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING }),
        depth: d.createTexture({ size: [W, H], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT }),
        frame: r?.frame ?? buf(FRAME_SIZE), bg: r?.bg ?? buf(112), uni: r?.uni ?? buf(256), matrix: new Float32Array(16), ok: false, w: W, h: H,
      };
      this.mirrors.set(m, r);
    }
    const camPos = camera.worldPosition();
    r.ok = camPos.clone().sub(p).dot(n) > 0;
    if (!r.ok) return;
    const dd = p.dot(n);
    const R = new Float32Array([
      1 - 2 * n.x * n.x, -2 * n.x * n.y, -2 * n.x * n.z, 0,
      -2 * n.x * n.y, 1 - 2 * n.y * n.y, -2 * n.y * n.z, 0,
      -2 * n.x * n.z, -2 * n.y * n.z, 1 - 2 * n.z * n.z, 0,
      2 * dd * n.x, 2 * dd * n.y, 2 * dd * n.z, 1,
    ]);
    const world = mat4.multiply(mat4.create(), R, camera.worldMatrix);
    const view = mat4.invert(mat4.create(), world) ?? mat4.create();
    const P = new Float32Array(camera.projection);
    // Cut away everything behind the surface (oblique near plane), worked out in WebGL's clip space.
    const nv = new Vec3(view[0] * n.x + view[4] * n.y + view[8] * n.z, view[1] * n.x + view[5] * n.y + view[9] * n.z, view[2] * n.x + view[6] * n.y + view[10] * n.z).normalize();
    const pv = new Vec3(view[0] * p.x + view[4] * p.y + view[8] * p.z + view[12], view[1] * p.x + view[5] * p.y + view[9] * p.z + view[13], view[2] * p.x + view[6] * p.y + view[10] * p.z + view[14]);
    const clip = [nv.x, nv.y, nv.z, -nv.dot(pv) - 0.02];
    const q = [(Math.sign(clip[0]) + P[8]) / P[0], (Math.sign(clip[1]) + P[9]) / P[5], -1, (1 + P[10]) / P[14]];
    const k = 2 / (clip[0] * q[0] + clip[1] * q[1] + clip[2] * q[2] + clip[3] * q[3]);
    P[2] = clip[0] * k; P[6] = clip[1] * k; P[10] = clip[2] * k + 1; P[14] = clip[3] * k;
    const mirrorPos = new Vec3(world[12], world[13], world[14]);
    const fd = new Float32Array(frame);
    fd.set(view, 0);
    fd.set(mat4.multiply(mat4.create(), CLIP_FIX, P), 16);
    fd.set([mirrorPos.x, mirrorPos.y, mirrorPos.z, this.exposure], 48);
    d.queue.writeBuffer(r.frame, 0, fd);
    // World → reflection picture (0..1, y downwards).
    const bias = new Float32Array([0.5, 0, 0, 0, 0, -0.5, 0, 0, 0, 0, 1, 0, 0.5, 0.5, 0, 1]);
    r.matrix.set(mat4.multiply(mat4.create(), bias, mat4.multiply(mat4.create(), mat4.multiply(mat4.create(), CLIP_FIX, P), view)));

    this.hdr = true;
    this.out = 'rgba16float';
    this.samples = 1;
    this.mirrored = true;
    const bg = scene.background ?? this.clearColor;
    const pass = enc.beginRenderPass({
      colorAttachments: [{ view: r.tex.createView(), clearValue: { r: bg[0], g: bg[1], b: bg[2], a: 1 }, loadOp: 'clear', storeOp: 'store' }],
      depthStencilAttachment: { view: r.depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
    });
    const mcam = { view, projection: P, worldPosition: () => mirrorPos } as unknown as Camera;
    if (env && scene.skyBackground) this.drawSky(pass, scene, mcam, env, r.bg);
    pass.setBindGroup(0, this.frameGroupFor(r.frame, shadowTex, envTex, cube));
    this.drawLists(pass, L, mcam, slot, !!env && scene.envStrength > 0, false, scene);
    pass.end();
  }

  private drawReflector(pass: GPURenderPassEncoder, m: Mesh, scene: Scene): void {
    const d = this.device, mat = m.material, r = this.mirrors.get(m);
    if (!r) return;
    const water = mat.kind === 'water';
    const u = new Float32Array(64);
    u.set(m.worldMatrix, 0);
    const nm = mat4.normalMatrix(new Float32Array(9), m.worldMatrix);
    u.set([nm[0], nm[1], nm[2], 0, nm[3], nm[4], nm[5], 0, nm[6], nm[7], nm[8], 0, 0, 0, 0, 1], 16);
    u.set(r.matrix, 32);
    u.set([...mat.color, mat.opacity], 48);
    u.set([mat.waves, r.ok ? 1 : 0, 0, 0], 52);
    u.set([...(scene.background ?? this.clearColor), 1], 56);
    d.queue.writeBuffer(r.uni, 0, u);
    const geo = this.gpuGeo(m.geometry);
    const shore = water && mat.vertexColors && !!geo.buffers[3];
    const key = `refl|${water}|${shore}|${geo.colorSize}|${mat.transparent}|${this.out}|${this.samples}`;
    let p = this.pipelines.get(key);
    if (!p) {
      const defs = new Set<string>(water ? ['WATER'] : []);
      if (shore) defs.add('SHORE');
      if (this.hdr) defs.add('HDR');
      const mod = this.module('refl', REFLECT, defs);
      p = d.createRenderPipeline({
        layout: d.createPipelineLayout({ bindGroupLayouts: [this.layouts.frame, this.layouts.refl] }),
        vertex: { module: mod, entryPoint: 'vs', buffers: [
          { arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] },
          ...(shore ? [{ arrayStride: geo.colorSize * 4, attributes: [{ shaderLocation: 3, offset: 0, format: (geo.colorSize === 3 ? 'float32x3' : 'float32x4') as GPUVertexFormat }] }] : []),
        ] },
        fragment: { module: mod, entryPoint: 'fs', targets: [{ format: this.out, blend: mat.transparent ? { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } : undefined }] },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: { format: 'depth24plus', depthWriteEnabled: !mat.transparent, depthCompare: 'less-equal' },
        multisample: { count: this.samples },
      });
      this.pipelines.set(key, p);
    }
    pass.setPipeline(p);
    pass.setBindGroup(1, d.createBindGroup({ layout: this.layouts.refl, entries: [
      { binding: 0, resource: { buffer: r.uni } },
      { binding: 1, resource: r.tex.createView() },
      { binding: 2, resource: this.sampler('clamp-to-edge') },
    ] }));
    pass.setVertexBuffer(0, geo.buffers[0]!);
    if (shore) pass.setVertexBuffer(1, geo.buffers[3]!);
    if (geo.index) { pass.setIndexBuffer(geo.index, geo.indexFormat); pass.drawIndexed(geo.count); } else pass.draw(geo.count);
    this.info.drawCalls++;
  }

  private drawFlame(pass: GPURenderPassEncoder, m: Mesh, index: number): void {
    const key = `flame|${this.out}|${this.samples}`;
    let p = this.pipelines.get(key);
    if (!p) {
      const mod = this.module('flame', FLAME, this.hdrSet());
      p = this.device.createRenderPipeline({
        layout: this.pipeLayout,
        vertex: { module: mod, entryPoint: 'vs', buffers: [
          { arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] },
          { arrayStride: 8, attributes: [{ shaderLocation: 2, offset: 0, format: 'float32x2' }] },
        ] },
        fragment: { module: mod, entryPoint: 'fs', targets: [{ format: this.out, blend: { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } } }] },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal' },
        multisample: { count: this.samples },
      });
      this.pipelines.set(key, p);
    }
    const geo = this.gpuGeo(m.geometry);
    pass.setPipeline(p);
    this.bindDraw(pass, m, index);
    pass.setVertexBuffer(0, geo.buffers[0]!);
    pass.setVertexBuffer(1, geo.buffers[2] ?? this.defaults.uv);
    if (geo.index) { pass.setIndexBuffer(geo.index, geo.indexFormat); pass.drawIndexed(geo.count); } else pass.draw(geo.count);
    this.info.drawCalls++;
  }

  private pointScale = 1;
  private hdr = false;
  private backdrop?: GPUTexture;
  private refracting = false;
  private out: GPUTextureFormat = 'bgra8unorm';
  private hdrTargets?: { w: number; h: number; ms: GPUTexture; scene: GPUTexture; bright: GPUTexture; levels: { a: GPUTexture; b: GPUTexture }[] };
  private postBufs: GPUBuffer[] = [];
  private fxTargets?: { w: number; h: number; a: GPUTexture; b: GPUTexture; mask: GPUTexture; prev: GPUTexture };
  private fxBufs: GPUBuffer[] = [];
  private fxLayout?: GPUBindGroupLayout;
  private prevViewProj?: Float32Array;
  private motionSettings?: PostOptions;
  private useEnv = false;
  private cloudShadow = false;
  private wanted: ((img: ImageData) => void)[] = [];
  /** @internal Free the graphics card memory (when the game goes back to WebGL). */
  destroy(): void {
    this.device.destroy();
  }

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
    if (n instanceof Mesh && n.material.kind === 'flame') {
      let seed = this.seeds.get(n);
      if (seed === undefined) { seed = Math.random(); this.seeds.set(n, seed); }
      f.set([...n.material.color, 1], o + 32);
      f.set([seed, 0, 0, 0], o + 36);
    } else if (n instanceof Mesh) {
      const nm = mat4.normalMatrix(new Float32Array(9), n.worldMatrix);
      f.set([nm[0], nm[1], nm[2], 0, nm[3], nm[4], nm[5], 0, nm[6], nm[7], nm[8], 0, 0, 0, 0, 1], o + 16);
      const m = n.material;
      f.set([m.color[0], m.color[1], m.color[2], m.opacity], o + 32);
      f.set([m.metalness, m.roughness, m.alphaCutoff, n.receiveShadow ? 1 : 0], o + 36);
      f.set([m.emissive[0] * m.emissiveIntensity, m.emissive[1] * m.emissiveIntensity, m.emissive[2] * m.emissiveIntensity, m.sway], o + 40);
      const rep = m.map?.repeat ?? m.ormMap?.repeat ?? m.thicknessMap?.repeat ?? m.normalMap?.repeat ?? [1, 1];
      f.set([rep[0], rep[1], m.wear, m.rust], o + 44);
      if (m.refractive) f.set(m.transmissionTint(), o + 60);
      if (m.finish || m.normalMap) {
        const v = m.finish ?? baseFinish;
        f.set([v.clearcoat, v.coatRoughness, v.ior, v.transmission, v.iridescence, v.filmThickness,
          v.anisotropy, v.anisotropyRotation, v.scatter, v.reflection, v.normalScale, v.thickness], o + 48);
      }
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

  private frameGroups = new Map<string, GPUBindGroup>();
  private frameGroupFor(buf: GPUBuffer, shadow: GPUTexture, env: GPUTexture, cube: GPUTexture): GPUBindGroup {
    const id = (x: object) => ((x as any).__id ??= Math.random());
    const key = `${id(buf)}|${id(shadow)}|${id(env)}|${id(cube)}`;
    let g = this.frameGroups.get(key);
    if (!g) {
      if (this.frameGroups.size > 64) this.frameGroups.clear();
      g = this.device.createBindGroup({ layout: this.layouts.frame, entries: [
        { binding: 0, resource: { buffer: buf } },
        { binding: 1, resource: shadow.createView() },
        { binding: 2, resource: this.compareSampler },
        { binding: 3, resource: env.createView() },
        { binding: 4, resource: this.envSampler },
        { binding: 5, resource: cube.createView({ dimension: 'cube' }) },
      ] });
      this.frameGroups.set(key, g);
    }
    return g;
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

  private drawSky(pass: GPURenderPassEncoder, scene: Scene, camera: Camera, env: { tex: GPUTexture; plain: boolean }, buf: GPUBuffer): void {
    const sky = scene.sky;
    const vp = mat4.multiply(mat4.create(), mat4.multiply(mat4.create(), CLIP_FIX, camera.projection), camera.view);
    const inv = mat4.invert(mat4.create(), vp) ?? mat4.create();
    const u = new Float32Array(28);
    u.set(inv, 0);
    u.set([...(sky?.sun ?? [0, 1, 0]), 0], 16);
    u.set([sky?.clouds ?? 0, sky?.storm ?? 0, sky?.flash ?? 0, this.time], 20);
    u.set([sky?.wind ?? 1, sky?.brightness ?? 1, env.plain ? 1 : 0, this.exposure], 24);
    this.device.queue.writeBuffer(buf, 0, u);
    pass.setPipeline(this.simplePipeline(sky?.volume && !env.plain ? 'skybg-volume' : 'skybg', SKY_BG, this.layouts.sky, this.out, true, sky?.volume && !env.plain ? ['VOLUME'] : []));
    pass.setBindGroup(0, this.device.createBindGroup({ layout: this.layouts.sky, entries: [
      { binding: 0, resource: { buffer: buf } },
      { binding: 1, resource: env.tex.createView() },
      { binding: 2, resource: this.envSampler },
    ] }));
    pass.draw(3);
    this.info.drawCalls++;
  }

  /** A full-screen pipeline with one bind group (sky bake and sky background). */
  private simplePipeline(name: string, code: string, layout: GPUBindGroupLayout, format: GPUTextureFormat, main: boolean, extra: string[] = []): GPURenderPipeline {
    const key = `simple|${name}|${format}|${main && this.hdr}|${main ? this.samples : 0}`;
    let p = this.pipelines.get(key);
    if (p) return p;
    const mod = this.module(name, code, new Set([...(main ? this.hdrSet() : []), ...extra]));
    p = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      vertex: { module: mod, entryPoint: 'vs' },
      fragment: { module: mod, entryPoint: 'fs', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
      ...(main ? { depthStencil: { format: 'depth24plus' as GPUTextureFormat, depthWriteEnabled: false, depthCompare: 'always' as GPUCompareFunction }, multisample: { count: this.samples } } : {}),
    });
    this.pipelines.set(key, p);
    return p;
  }

  private hdrSet(): Set<string> { return new Set(this.hdr ? ['HDR'] : []); }

  private ensureHdr(W: number, H: number) {
    const t = this.hdrTargets;
    if (t && t.w === W && t.h === H) return t;
    if (this.backdrop) {
      this.backdrop.destroy();
      this.backdrop = undefined;
      this.drawGroups.clear();
    }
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
    const d = this.device, g = this.glow ?? { strength: 0, radius: 0, threshold: 0 };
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
    if (this.glow) {
      run('bright', BRIGHT, t.bright, 'rgba16float', [{ binding: 0, resource: { buffer: uni([g.threshold]) } }, { binding: 1, resource: t.scene.createView() }, { binding: 2, resource: smp }]);
      let src = t.bright;
      for (const l of t.levels) {
        run('blur', BLUR, l.a, 'rgba16float', [{ binding: 0, resource: { buffer: uni([1 / src.width, 0]) } }, { binding: 1, resource: src.createView() }, { binding: 2, resource: smp }]);
        run('blur', BLUR, l.b, 'rgba16float', [{ binding: 0, resource: { buffer: uni([0, 1 / l.a.height]) } }, { binding: 1, resource: l.a.createView() }, { binding: 2, resource: smp }]);
        src = l.b;
      }
    }
    run('composite', COMPOSITE, out, this.format, [
      { binding: 0, resource: { buffer: uni([g.strength, g.radius, this.exposure]) } },
      { binding: 1, resource: t.scene.createView() },
      { binding: 2, resource: smp },
      ...t.levels.map((l, i) => ({ binding: 3 + i, resource: l.b.createView() })),
    ]);
  }

  private ensureFx(W: number, H: number) {
    const t = this.fxTargets;
    if (t && t.w === W && t.h === H) return t;
    this.prevViewProj = undefined;
    if (t) for (const x of [t.a, t.b, t.mask, t.prev]) x.destroy();
    const U = GPUTextureUsage;
    const tex = (format: GPUTextureFormat) => this.device.createTexture({ size: [W, H], format, usage: U.RENDER_ATTACHMENT | U.TEXTURE_BINDING | U.COPY_SRC | U.COPY_DST });
    this.fxTargets = { w: W, h: H, a: tex(this.format), b: tex(this.format), mask: tex('rgba8unorm'), prev: tex(this.format) };
    // The trail starts from a black picture.
    const enc = this.device.createCommandEncoder();
    enc.beginRenderPass({ colorAttachments: [{ view: this.fxTargets.prev.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] }).end();
    this.device.queue.submit([enc.finish()]);
    return this.fxTargets;
  }

  /** The screen effects, in the same fixed order as the WebGL chain: picture → effect → effect → … → screen. */
  private effectPasses(enc: GPUCommandEncoder, t: NonNullable<GpuRenderer['fxTargets']>, out: GPUTexture, names: string[], camera: Camera, L: Lists, slot: Map<Node3D, number>, envTex: GPUTexture): void {
    const d = this.device;
    const list = [...names];
    if (list[list.length - 1] === 'trail') list.push('copy');
    const smp = this.samplers.get('glow') ?? (() => { const x = d.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' }); this.samplers.set('glow', x); return x; })();
    this.fxLayout ??= d.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth', multisampled: SAMPLES > 1 } },
      { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
    ] });
    const vp = mat4.multiply(mat4.create(), camera.projection, camera.view) as Float32Array;
    const inv = (mat4.invert(mat4.create(), vp) ?? mat4.create()) as Float32Array;
    // Where the sun is on screen (god rays).
    let sunOn = 0, su = 0.5, sv = 0.5, sunColor: number[] = [1, 0.9, 0.7];
    const sun = L.dirs[0];
    if (sun) {
      const v = sun.worldPosition().sub(sun.target.worldPosition()).normalize();
      const k = Math.max(sun.color[0], sun.color[1], sun.color[2]) || 1;
      sunColor = [sun.color[0] / k, sun.color[1] / k, sun.color[2] / k];
      const cp = camera.worldPosition(), far = camera.far * 0.5;
      const w = [cp.x + v.x * far, cp.y + v.y * far, cp.z + v.z * far, 1];
      const c = [0, 1, 2, 3].map((r) => vp[r] * w[0] + vp[4 + r] * w[1] + vp[8 + r] * w[2] + vp[12 + r] * w[3]);
      if (c[3] > 0) { su = c[0] / c[3] * 0.5 + 0.5; sv = c[1] / c[3] * 0.5 + 0.5; sunOn = 1; }
    }
    let src = t.a, dst = t.b;
    list.forEach((name, i) => {
      const o = (this.post.get(name) ?? {}) as PostOptions;
      const last = i === list.length - 1;
      if (name === 'outline') this.outlineMask(enc, t.mask, o.meshes ?? [], slot, envTex);
      // Each effect's numbers: see the struct P at the top of effects.ts.
      const u = new Float32Array(56);
      u.set([t.w, t.h, this.time, o.strength ?? 1, camera.near, camera.far]);
      let a = 0, b = 0, c: number[] = [0, 0, 0, 0];
      if (name === 'ssr') {
        a = Math.min(camera.far, o.radius ?? 12);
        c = [camera.projection[0], camera.projection[5], 0, 0];
      } else if (name === 'ao') a = o.radius ?? 0.5;
      else if (name === 'focus') { a = o.focus ?? 10; b = o.blur ?? 1; c = [o.anamorphic ? 1.8 : 1, 0, 0, 0]; }
      else if (name === 'godRays') { c = [su, sv, sunOn, 0]; u.set([...sunColor, 0], 20); }
      else if (name === 'outline') { a = o.size ?? 2; c = [...(o.color ?? [1, 0.55, 0.1]), 0]; }
      else if (name === 'pixel' || name === 'dots' || name === 'halftone' || name === 'posterise') a = o.size ?? 6;
      else if (name === 'film') a = o.grey ? 1 : 0;
      else if (name === 'letterbox') a = o.size ?? 2.39;
      else if (name === 'grade') {
        const g = GRADES[o.preset ?? 'film'] ?? GRADES.film;
        c = [g.sat, g.contrast, g.warm, g.tint];
        u.set([...g.lift, 0], 12); u.set([...g.gain, 0], 16);
      }
      u[6] = a; u[7] = b; u.set(c, 8);
      u.set(inv, 24); u.set((this.motionSettings === this.post.get('motionBlur') && this.prevViewProj) || vp, 40);
      let buf = this.fxBufs[i];
      if (!buf) { buf = d.createBuffer({ size: u.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); this.fxBufs[i] = buf; }
      d.queue.writeBuffer(buf, 0, u);
      const target = last ? out : dst;
      const key = `fx|${name}|${this.format}`;
      let p = this.pipelines.get(key);
      if (!p) {
        const mod = this.module(`fx-${name}`, this.shaders![name], new Set());
        p = d.createRenderPipeline({ layout: d.createPipelineLayout({ bindGroupLayouts: [this.fxLayout!] }), vertex: { module: mod, entryPoint: 'vs' }, fragment: { module: mod, entryPoint: 'fs', targets: [{ format: this.format }] }, primitive: { topology: 'triangle-list' } });
        this.pipelines.set(key, p);
      }
      const extra = name === 'outline' ? t.mask : name === 'trail' ? t.prev : this.white.tex;
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: target.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
      pass.setPipeline(p);
      pass.setBindGroup(0, d.createBindGroup({ layout: this.fxLayout!, entries: [
        { binding: 0, resource: { buffer: buf } },
        { binding: 1, resource: src.createView() },
        { binding: 2, resource: smp },
        { binding: 3, resource: this.depth!.createView() },
        { binding: 4, resource: extra.createView() },
      ] }));
      pass.draw(3);
      pass.end();
      this.info.drawCalls++;
      // The trail remembers this frame for the next one.
      if (name === 'trail') enc.copyTextureToTexture({ texture: dst }, { texture: t.prev }, [t.w, t.h]);
      if (!last) [src, dst] = [dst, src];
    });
    this.motionSettings = this.post.get('motionBlur');
    this.prevViewProj = this.motionSettings ? vp : undefined;
  }

  /** Chosen actors drawn plain white, seen through walls (for outlines). */
  private outlineMask(enc: GPUCommandEncoder, mask: GPUTexture, meshes: Mesh[], slot: Map<Node3D, number>, envTex: GPUTexture): void {
    const pass = enc.beginRenderPass({ colorAttachments: [{ view: mask.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
    pass.setBindGroup(0, this.frameGroupFor(this.frameBuf, this.dummyShadow, envTex, this.dummyCube));
    for (const m of meshes) {
      const i = slot.get(m);
      if (i === undefined) continue;
      const geo = this.gpuGeo(m.geometry, m instanceof InstancedMesh ? m : undefined);
      const defs = new Set([...this.defines(m, geo)].filter((x) => x === 'COMPUTED' || x === 'SKINNED' || x === 'INSTANCED' || x === 'SWAY'));
      const layout = this.slots(this.defines(m, geo), geo).map((x) => x.layout);
      const key = `mask|${[...defs].sort()}|${layout.map((x) => (x.arrayStride === 0 ? 0 : 1)).join('')}|${geo.colorSize}`;
      let p = this.pipelines.get(key);
      if (!p) {
        const mod = this.module('mask', DEPTH, new Set([...defs, 'MASK']));
        p = this.device.createRenderPipeline({ layout: this.pipeLayout, vertex: { module: mod, entryPoint: 'vs', buffers: layout }, fragment: { module: mod, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] }, primitive: { topology: 'triangle-list', cullMode: 'none' } });
        this.pipelines.set(key, p);
      }
      pass.setPipeline(p);
      this.bindDraw(pass, m, i);
      this.drawGeo(pass, m, geo, false);
    }
    pass.end();
  }

  private drawPoints(pass: GPURenderPassEncoder, n: Points, index: number): void {
    const geo = this.gpuGeo(n.geometry);
    const add = n.material.additive;
    const key = `points|${add}|${this.out}|${this.samples}`;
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
        multisample: { count: this.samples },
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
    const key = `sprite|${this.out}|${this.samples}`;
    let p = this.pipelines.get(key);
    if (!p) {
      const mod = this.module('sprite', SPRITE, this.hdrSet());
      p = this.device.createRenderPipeline({
        layout: this.pipeLayout,
        vertex: { module: mod, entryPoint: 'vs' },
        fragment: { module: mod, entryPoint: 'fs', targets: [{ format: this.out, blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal' },
        multisample: { count: this.samples },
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
    const normal = m?.material.normalMap?.source ? this.texture(m.material.normalMap) : this.white;
    const orm = m?.material.ormMap?.source ? this.texture(m.material.ormMap) : this.white;
    const thickness = m?.material.thicknessMap?.source ? this.texture(m.material.thicknessMap) : this.white;
    const wrap = (m?.material.map ?? m?.material.ormMap ?? m?.material.thicknessMap ?? m?.material.normalMap)?.wrap === 'clamp' ? 'clamp-to-edge' : 'repeat';
    const glass = this.refracting && m?.material.refractive;
    const key = `${glass}|${(orm as any).__id ??= Math.random()}|${(thickness as any).__id ??= Math.random()}|${(tex as any).__id ??= Math.random()}|${(bonesBuf as any).__id ??= Math.random()}|${wrap}|${(normal as any).__id ??= Math.random()}`;
    let g = this.drawGroups.get(key);
    if (!g) {
      g = this.device.createBindGroup({ layout: this.layouts.draw, entries: [
        { binding: 0, resource: { buffer: this.drawBuf, size: DRAW_SIZE } },
        { binding: 1, resource: tex.view },
        { binding: 2, resource: this.sampler(wrap) },
        { binding: 3, resource: { buffer: bonesBuf } },
        { binding: 4, resource: normal.view },
        { binding: 6, resource: thickness.view },
        { binding: 7, resource: orm.view },
        { binding: 5, resource: glass ? this.backdrop!.createView() : this.white.view },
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
    if (this.cascades) s.add('CASCADES');
    if (this.animatedPositions.has(m)) s.add('COMPUTED');
    if (m instanceof SkinnedMesh && m.skeleton && m.geometry.joints) s.add('SKINNED');
    if (m instanceof InstancedMesh) s.add('INSTANCED');
    if (mat.map) s.add('USE_MAP');
    if (mat.finish || mat.normalMap) s.add('PHYSICAL');
    if (m.geometry.normalUv) s.add('DUAL_UV');
    if (mat.ormMap?.source) s.add('ORM');
    if (mat.normalMap?.source) s.add('NORMAL_MAP');
    if (this.refracting && mat.refractive) {
      s.add('REFRACT');
      if (mat.thicknessMap?.source) s.add('THICKNESS_MAP');
    }
    if (mat.vertexColors && m.geometry.color) s.add('VERTEX_COLORS');
    if (mat.unlit) s.add('UNLIT');
    if (mat.sway > 0) s.add('SWAY');
    if (mat.wear > 0 || mat.rust > 0) s.add('WEATHER');
    if (this.useEnv) s.add('ENV_MAP');
    if (this.cloudShadow && m.receiveShadow) s.add('CLOUD_SHADOW');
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
      { buffer: geo.buffers[0]!, layout: { arrayStride: defs.has('COMPUTED') ? 16 : 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] } as GPUVertexBufferLayout },
      one(geo.buffers[1], D.normal, { arrayStride: 12, attributes: [{ shaderLocation: 1, offset: 0, format: 'float32x3' }] }),
      one(geo.buffers[2], D.uv, defs.has('DUAL_UV') ? { arrayStride: 16, attributes: [{ shaderLocation: 2, offset: 0, format: 'float32x4' }] } : { arrayStride: 8, attributes: [{ shaderLocation: 2, offset: 0, format: 'float32x2' }] }),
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

  private pipeline(kind: 'standard' | 'depth', m: Mesh, geo: GpuGeo, depthOnly: boolean, level = 0): GPURenderPipeline {
    const defs = this.defines(m, geo);
    const mat = m.material;
    const wire = !depthOnly && mat.wireframe;
    const layout = this.slots(defs, geo).map((x) => x.layout);
    const missing = layout.map((b) => (b.arrayStride === 0 ? 0 : 1)).join('');
    const key = depthOnly
      ? `depth|${level}|${[...defs].filter((d) => d === 'COMPUTED' || d === 'SKINNED' || d === 'INSTANCED' || d === 'SWAY').sort()}|${missing}|${geo.colorSize}`
      : `std|${mat.meshShader?.key ?? ""}|${[...defs].sort()}|${missing}|${geo.colorSize}|${mat.blended}|${mat.depthWrite}|${mat.depthTest}|${mat.doubleSided}|${wire}|${this.out}|${this.samples}|${this.mirrored}`;
    let p = this.pipelines.get(key);
    if (p) return p;
    const d = this.device;
    if (depthOnly) {
      const dd = new Set([...defs].filter((x) => x === 'COMPUTED' || x === 'SKINNED' || x === 'INSTANCED' || x === 'SWAY'));
      void 0;
      p = d.createRenderPipeline({
        layout: this.pipeLayout,
        vertex: { module: this.module('depth', DEPTH, dd), entryPoint: 'vs', constants: { cascadeScale: 1 << level }, buffers: layout },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less-equal' },
      });
    } else {
      const hook = mat.meshShader;
      const mod = this.module(hook?.key ?? kind, hook ? hook.webgpu(STANDARD) : STANDARD, defs);
      p = d.createRenderPipeline({
        layout: this.pipeLayout,
        vertex: { module: mod, entryPoint: 'vs', buffers: layout },
        fragment: { module: mod, entryPoint: 'fs', targets: [{ format: this.out, blend: mat.blended ? { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } : undefined }] },
        primitive: { topology: wire ? 'line-list' : 'triangle-list', cullMode: mat.doubleSided || wire ? 'none' : 'back', frontFace: this.mirrored ? 'cw' : 'ccw' },
        depthStencil: { format: 'depth24plus', depthWriteEnabled: mat.blended ? false : mat.depthWrite, depthCompare: mat.depthTest ? 'less-equal' : 'always' },
        multisample: { count: this.samples },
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
    const animated = this.animatedPositions.get(m);
    this.slots(this.defines(m, geo), geo).forEach((x, i) => pass.setVertexBuffer(i, i === 0 && animated ? animated : x.buffer));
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
    const key = `line|${l.segments}|${mat.transparent}|${mat.depthTest}|${this.out}|${this.samples}`;
    let p = this.pipelines.get(key);
    if (!p) {
      const mod = this.module('line', LINE, this.hdrSet());
      p = this.device.createRenderPipeline({
        layout: this.pipeLayout,
        vertex: { module: mod, entryPoint: 'vs', buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] },
        fragment: { module: mod, entryPoint: 'fs', targets: [{ format: this.out, blend: mat.transparent ? { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } : undefined }] },
        primitive: { topology: l.segments ? 'line-list' : 'line-strip' },
        depthStencil: { format: 'depth24plus', depthWriteEnabled: !mat.transparent, depthCompare: mat.depthTest ? 'less-equal' : 'always' },
        multisample: { count: this.samples },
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
    const version = geo.version, instanceVersion = inst?.instanceVersion ?? 0;
    let g = this.geos.get(key);
    if (g && g.version === version && g.instanceVersion === instanceVersion) return g;
    if (g) { g.buffers.forEach((b) => b?.destroy()); g.index?.destroy(); g.edges?.buf.destroy(); }
    const V = GPUBufferUsage.VERTEX;
    const opt = (d?: ArrayBufferView) => (d ? this.buffer(d, V) : null);
    // Joints need 4 values per point (some files have them packed tighter).
    const buffers: (GPUBuffer | null)[] = [
      opt(geo.position), opt(geo.normal), opt(geo.textureCoordinates()), opt(geo.color), opt(geo.joints), opt(geo.weights),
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
    g = { buffers, instanceVersion, index, indexFormat, count, version, colorSize: geo.color ? geo.colorSize : 4 };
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
export async function makeGpuRenderer(canvas?: HTMLCanvasElement, opts: { allowSoftware?: boolean } = {}): Promise<GpuRenderer | null> {
  let adapter: GPUAdapter | null;
  try { adapter = await webgpuAdapter(); } catch (e) { console.warn('[Roar.js] WebGPU could not start, using WebGL 2:', e); return null; }
  if (!adapter) return null;
  // A WebGPU drawn by the processor alone is slower than WebGL, so 'auto' only takes a real graphics card.
  const a = adapter as GPUAdapter & { isFallbackAdapter?: boolean; info?: { isFallbackAdapter?: boolean } };
  if (!opts.allowSoftware && (a.info?.isFallbackAdapter || a.isFallbackAdapter)) return null;
  try {
    const device = await adapter.requestDevice();
    return new GpuRenderer(device, canvas);
  } catch (e) {
    console.warn('[Roar.js] WebGPU could not start, using WebGL 2:', e);
    return null;
  }
}
