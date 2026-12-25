import { sunMatrix } from './sun';
import { baseFinish } from './finish';
/**
 * Roar's own WebGL 2 renderer.
 * Draws a Scene through a Camera: shadows → main pass → (optional glow) → screen.
 * Used by the advanced 3D API.
 */
import { Vec3, mat4, type Mat4 } from './math';
import {
  AmbientLight, Camera, DirectionalLight, Geometry, HemisphereLight, InstancedMesh, Line, Mesh, Node3D,
  PointLight, Points, Scene, SkinnedMesh, SpotLight, Sprite, StandardMaterial, Texture,
} from './scene';
import * as S from './shaders';
import type { PostChain, PostHost, PostOptions } from './post';

interface GpuGeometry { instanceVersion: number; vao: WebGLVertexArrayObject; buffers: WebGLBuffer[]; version: number; count: number; indexType: number | null; edgeBuf?: WebGLBuffer; edgeCount?: number; }
interface GpuTexture { tex: WebGLTexture; version: number; }
interface Program {
  prog: WebGLProgram;
  uniforms: Map<string, WebGLUniformLocation | null>;
  /** The drawing pass whose camera, lights and fog this program already has (they are sent once per pass). */
  pass?: number;
  /** The same for the shadow settings, sent with the first object in the pass that receives shadows. */
  shadowPass?: number;
}
interface RenderTarget { fbo: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number; }

const MASK_FS = /* glsl */ `
precision mediump float;
out vec4 outColor;
void main() { outColor = vec4(1.0); }
`;

export interface GlowSettings { strength: number; radius: number; threshold: number; }

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  readonly gl: WebGL2RenderingContext;
  exposure = 1;
  shadows = true;
  /** Glow (bloom) effect; null = off. */
  glow: GlowSettings | null = null;
  /** Screen effects that are on (see post.ts); they run when `postChain` has been loaded. */
  post = new Map<string, PostOptions>();
  /** @internal set by the effects module the first time an effect is switched on */
  postChain?: PostChain;
  /** @internal draw into this framebuffer area instead of the screen (each eye of a VR headset) */
  target: { fbo: WebGLFramebuffer | null; x: number; y: number; w: number; h: number } | null = null;
  /** Seconds, for effects that move (film grain, glitch, waves). */
  time = 0;
  /** @internal world features (sky, mirrors, water, bulb shadows), set the first time a game uses one */
  fx?: typeof import('./worldfx');
  private frameEnv: { tex: WebGLTexture; maxLod: number; plain: boolean } | null = null;
  private framePointShadow?: { light: PointLight; far: number };
  private frameSun?: { dir: [number, number, number]; color: [number, number, number] };
  private skyEnv?: { tex: WebGLTexture; fbo: WebGLFramebuffer; version: number };
  private cubeShadow?: { tex: WebGLTexture; fbo: WebGLFramebuffer; size: number };
  private mirrors = new WeakMap<Mesh, RenderTarget & { depth: WebGLRenderbuffer; matrix: Mat4; ok: boolean }>();
  private mirrorCam = new Camera();
  private flameSeeds = new WeakMap<Mesh, number>();
  clearColor: [number, number, number] = [0.08, 0.08, 0.12];
  info = { drawCalls: 0 };

  private pixelRatio = 1;
  private width = 1;
  private height = 1;
  private programs = new Map<string, Program>();
  private geometries = new WeakMap<object, GpuGeometry>();
  private textures = new WeakMap<Texture, GpuTexture>();
  private boneTextures = new WeakMap<SkinnedMesh, WebGLTexture>();
  private white!: WebGLTexture;
  private quadVao!: WebGLVertexArrayObject;
  private spriteGeo = new Geometry(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), {
    uv: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    index: new Uint16Array([0, 1, 2, 0, 2, 3]),
    normal: new Float32Array(12),
  });
  private shadowFbo?: WebGLFramebuffer;
  private shadowTex?: WebGLTexture;
  private shadowSize = 0;
  private shadowTiles = new Float32Array(16);
  private shadowMat: Mat4 = mat4.create();
  private hasFloatTargets: boolean;
  private anisoExt: any;
  private backdrop?: WebGLTexture;
  private hdr?: { msFbo: WebGLFramebuffer; msRb: WebGLRenderbuffer; depthRb: WebGLRenderbuffer; resolve: RenderTarget; depthFbo: WebGLFramebuffer; depthTex: WebGLTexture; w: number; h: number };
  private glowTargets: { a: RenderTarget; b: RenderTarget }[] = [];
  private bright?: RenderTarget;

  constructor(opts: { canvas?: HTMLCanvasElement; antialias?: boolean } = {}) {
    this.canvas = opts.canvas ?? document.createElement('canvas');
    const gl = this.canvas.getContext('webgl2', { antialias: opts.antialias !== false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('[Roar.js] This browser cannot run 3D (WebGL 2 is not available).');
    this.gl = gl;
    this.hasFloatTargets = !!gl.getExtension('EXT_color_buffer_float');
    this.anisoExt = gl.getExtension('EXT_texture_filter_anisotropic');
    this.white = this.makeTexture(1, 1, new Uint8Array([255, 255, 255, 255]));
    const quad = gl.createVertexArray()!;
    gl.bindVertexArray(quad);
    const qb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, qb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.quadVao = quad;
  }

  getContext(): WebGL2RenderingContext { return this.gl; }
  get domElement(): HTMLCanvasElement { return this.canvas; }

  setPixelRatio(r: number): void { this.pixelRatio = r; this.setSize(this.width, this.height, false); }
  getPixelRatio(): number { return this.pixelRatio; }

  setSize(w: number, h: number, updateStyle = true): void {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.canvas.width = Math.floor(this.width * this.pixelRatio);
    this.canvas.height = Math.floor(this.height * this.pixelRatio);
    if (updateStyle) { this.canvas.style.width = `${w}px`; this.canvas.style.height = `${h}px`; }
  }

  // =====================================================================
  // Drawing
  // =====================================================================

  render(scene: Scene, camera: Camera): void {
    const gl = this.gl;
    this.info.drawCalls = 0;
    scene.updateWorld();
    scene.updateIndirect?.();
    if (!camera.manual) {
      if (!camera.parent) camera.updateWorld();
      camera.updateView();
      camera.updateProjection();
    }

    // ---- Gather ----
    const meshes: Mesh[] = [], points: Points[] = [], sprites: Sprite[] = [], lines: Line[] = [];
    const dirs: DirectionalLight[] = [], pts: PointLight[] = [], spots: SpotLight[] = [];
    const hemi = { sky: [0, 0, 0], ground: [0, 0, 0] };
    const ambient = [0, 0, 0];
    const visit = (n: Node3D) => {
      if (!n.visible) return;
      if (n instanceof Mesh) meshes.push(n);
      else if (n instanceof Points) points.push(n);
      else if (n instanceof Sprite) sprites.push(n);
      else if (n instanceof Line) lines.push(n);
      else if (n instanceof DirectionalLight) dirs.push(n);
      else if (n instanceof SpotLight) spots.push(n);
      else if (n instanceof PointLight) pts.push(n);
      else if (n instanceof HemisphereLight) {
        for (let i = 0; i < 3; i++) { hemi.sky[i] += n.color[i] * n.intensity; hemi.ground[i] += n.groundColor[i] * n.intensity; }
      } else if (n instanceof AmbientLight) for (let i = 0; i < 3; i++) ambient[i] += n.color[i] * n.intensity;
      for (const c of n.children) visit(c);
    };
    visit(scene);
    for (const m of meshes) if (m instanceof SkinnedMesh && m.skeleton) m.skeleton.update(m.worldMatrix);

    // ---- Shadows (first directional light that casts them) ----
    const shadowLight = this.shadows ? dirs.find((d) => d.castShadow) : undefined;
    if (shadowLight) this.renderShadow(shadowLight, meshes, camera);

    // ---- Sky picture, bulb shadow and mirrors (world features, once loaded) ----
    this.frameEnv = this.prepareEnv(scene);
    const sunLight = dirs[0];
    if (sunLight) {
      const v = sunLight.worldPosition().sub(sunLight.target.worldPosition()).normalize();
      const k = Math.max(sunLight.color[0], sunLight.color[1], sunLight.color[2]) || 1;
      this.frameSun = { dir: [v.x, v.y, v.z], color: [sunLight.color[0] / k, sunLight.color[1] / k, sunLight.color[2] / k] };
    } else this.frameSun = undefined;
    this.framePointShadow = this.renderPointShadow(pts, meshes);
    const lists = { meshes, points, sprites, lines };
    const lights = { dirs, pts, spots, hemi, ambient, shadowLight };
    if (this.fx) for (const m of meshes) if (m.material.kind === 'mirror' || m.material.kind === 'water') this.renderReflection(m, scene, camera, lists, lights);

    // ---- Main pass ----
    const t = this.target;
    if (t) {
      // A headset eye: straight into its picture (no glow or screen effects in VR).
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.viewport(t.x, t.y, t.w, t.h);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(t.x, t.y, t.w, t.h);
      this.drawWorld(scene, camera, lists, lights, false, false);
      gl.disable(gl.SCISSOR_TEST);
      return;
    }
    const usePost = this.post.size > 0 && !!this.postChain;
    const glass = lists.meshes.some(m => m.material.refractive);
    const useGlow = (!!this.glow && this.hasFloatTargets) || usePost || glass;
    const W = this.canvas.width, H = this.canvas.height;
    if (useGlow) {
      this.ensureHdr(W, H);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.hdr!.msFbo);
    } else gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    this.drawWorld(scene, camera, lists, lights, useGlow, false, glass);
    if (useGlow) this.finishGlow(W, H, camera, usePost);
  }

  /** Clear, sky, solid things, then see-through things far to near — into whatever is bound. */
  private drawWorld(scene: Scene, camera: Camera, lists: { meshes: Mesh[]; points: Points[]; sprites: Sprite[]; lines: Line[] }, lights: any, hdr: boolean, reflection: boolean, glass = false): void {
    const gl = this.gl;
    // A new pass: one camera, one set of lights. Values that are the same for every object are sent once per
    // program in each pass (sending them for every object was most of the processor time in big scenes).
    this.passId++;
    const bg = scene.background ?? this.clearColor;
    if (hdr) gl.clearColor(bg[0], bg[1], bg[2], 0); // alpha 0 marks the background (see COMPOSITE_FS)
    else {
      const enc = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
      gl.clearColor(enc(bg[0]), enc(bg[1]), enc(bg[2]), 1);
    }
    gl.clearDepth(1);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (this.frameEnv && scene.skyBackground) this.drawSkyBackground(scene, camera, hdr);

    const camPos = camera.worldPosition();
    const viewZ = (n: Node3D) => {
      const m = n.worldMatrix, v = camera.view;
      return v[2] * m[12] + v[6] * m[13] + v[10] * m[14] + v[14];
    };
    // In a mirror's own picture, mirrors and water are left out (no endless mirror-in-mirror).
    const meshes = reflection ? lists.meshes.filter((m) => m.material.kind !== 'mirror' && m.material.kind !== 'water') : lists.meshes;
    const opaque = meshes.filter((m) => !m.material.blended);
    const transparent = meshes.filter((m) => m.material.blended);

    gl.disable(gl.BLEND);
    for (const m of opaque) this.drawMesh(m, scene, camera, camPos, lights, hdr);
    for (const l of lists.lines.filter((l) => !l.material.transparent)) this.drawLine(l, camera, hdr);

    // Snapshot opaque colour once. The transparent pass still depth-tests against the original MSAA target.
    if (glass) {
      const { resolve, msFbo, w, h } = this.hdr!;
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, resolve.fbo);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, msFbo);
      this.backdrop = resolve.tex;
    }

    // Transparent things, far to near.
    type T = { n: Node3D; z: number; draw: () => void };
    const later: T[] = [
      ...transparent.map((m) => ({ n: m as Node3D, z: viewZ(m), draw: () => this.drawMesh(m, scene, camera, camPos, lights, hdr) })),
      ...lists.points.map((p) => ({ n: p as Node3D, z: viewZ(p), draw: () => this.drawPoints(p, camera, hdr) })),
      ...lists.sprites.map((s) => ({ n: s as Node3D, z: viewZ(s), draw: () => this.drawSprite(s, camera, hdr) })),
      ...lists.lines.filter((l) => l.material.transparent).map((l) => ({ n: l as Node3D, z: viewZ(l), draw: () => this.drawLine(l, camera, hdr) })),
    ];
    later.sort((a, b) => a.z - b.z);
    gl.enable(gl.BLEND);
    for (const t of later) t.draw();
    this.backdrop = undefined;
    gl.disable(gl.BLEND);
    gl.depthMask(true);
  }


  // =====================================================================
  // World features: sky picture, bulb shadows, mirrors and water (worldfx.ts)
  // =====================================================================

  /** The 360° sky picture for this frame: a photo, or the painted sky baked when it changes. */
  private prepareEnv(scene: Scene): { tex: WebGLTexture; maxLod: number; plain: boolean } | null {
    const gl = this.gl;
    const pic = scene.skyPicture;
    if (pic?.source) {
      const src = pic.source as { width: number; height: number };
      return { tex: this.texture(pic), maxLod: Math.log2(Math.max(src.width, src.height)), plain: true };
    }
    if (!scene.sky || !this.fx) return null;
    const W = 1024, H = 512, levels = 11;
    if (!this.skyEnv) {
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, levels, this.hasFloatTargets ? gl.RGBA16F : gl.RGBA8, W, H);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      this.skyEnv = { tex, fbo, version: -1 };
    }
    const sky = scene.sky;
    if (this.skyEnv.version !== sky.version) {
      const p = this.program('skybake', this.fx.QUAD_VS, this.fx.SKY_BAKE_FS, []);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.skyEnv.fbo);
      gl.viewport(0, 0, W, H);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
      gl.useProgram(p.prog);
      gl.uniform3fv(this.loc(p, 'uSun'), sky.sun);
      gl.uniform1f(this.loc(p, 'uClouds'), 0);                // clouds are drawn live (drawSkyBackground)
      gl.uniform1f(this.loc(p, 'uHaze'), sky.haze);
      gl.uniform1f(this.loc(p, 'uBrightness'), sky.brightness * (1 - 0.6 * sky.storm));
      gl.bindVertexArray(this.quadVao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindTexture(gl.TEXTURE_2D, this.skyEnv.tex);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.enable(gl.DEPTH_TEST);
      this.skyEnv.version = sky.version;
    }
    return { tex: this.skyEnv.tex, maxLod: levels - 1, plain: false };
  }

  private drawSkyBackground(scene: Scene, camera: Camera, hdr: boolean): void {
    const gl = this.gl, env = this.frameEnv!;
    const fx = this.fx;
    if (!fx) return;
    const defs = hdr ? ['HDR_OUTPUT'] : [];
    if (scene.sky?.volume) defs.push('VOLUME_CLOUDS');
    const p = this.program('skybg', fx.QUAD_VS, fx.SKY_BG_FS, defs);
    gl.useProgram(p.prog);
    const vp = mat4.multiply(mat4.create(), camera.projection, camera.view);
    this.uMat4(p, 'uInvViewProj', mat4.invert(mat4.create(), vp) ?? mat4.create());
    this.bindTex(p, 'uEnvMap', env.tex, 0);
    gl.uniform1f(this.loc(p, 'uExposure'), this.exposure);
    gl.uniform1i(this.loc(p, 'uPlain'), env.plain ? 1 : 0);
    const sky = scene.sky;
    gl.uniform3fv(this.loc(p, 'uSun'), sky?.sun ?? [0, 1, 0]);
    gl.uniform1f(this.loc(p, 'uClouds'), sky?.clouds ?? 0);
    gl.uniform1f(this.loc(p, 'uStorm'), sky?.storm ?? 0);
    gl.uniform1f(this.loc(p, 'uFlash'), sky?.flash ?? 0);
    gl.uniform1f(this.loc(p, 'uWind'), sky?.wind ?? 1);
    gl.uniform1f(this.loc(p, 'uBrightness'), sky?.brightness ?? 1);
    gl.uniform1f(this.loc(p, 'uTime'), this.time);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    this.info.drawCalls++;
  }

  /** Shadows from the first bulb that casts them: distance pictures in six directions. */
  private renderPointShadow(pts: PointLight[], meshes: Mesh[]): { light: PointLight; far: number } | undefined {
    const fx = this.fx;
    if (!this.shadows || !fx) return undefined;
    const light = pts.slice(0, S.MAX_POINT).find((l) => l.castShadow);
    if (!light) return undefined;
    const gl = this.gl;
    const size = light.shadow.mapSize;
    if (!this.cubeShadow || this.cubeShadow.size !== size) {
      if (this.cubeShadow) { gl.deleteTexture(this.cubeShadow.tex); gl.deleteFramebuffer(this.cubeShadow.fbo); }
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
      gl.texStorage2D(gl.TEXTURE_CUBE_MAP, 1, gl.DEPTH_COMPONENT24, size, size);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
      this.cubeShadow = { tex, fbo: gl.createFramebuffer()!, size };
    }
    const far = light.range > 0 ? light.range : 50;
    const pos = light.worldPosition();
    const proj = mat4.perspective(mat4.create(), Math.PI / 2, 1, light.shadow.near, far);
    const faces: [number[], number[]][] = [
      [[1, 0, 0], [0, -1, 0]], [[-1, 0, 0], [0, -1, 0]], [[0, 1, 0], [0, 0, 1]],
      [[0, -1, 0], [0, 0, -1]], [[0, 0, 1], [0, -1, 0]], [[0, 0, -1], [0, -1, 0]],
    ];
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.cubeShadow.fbo);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.viewport(0, 0, size, size);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    const view = mat4.create(), vp = mat4.create();
    faces.forEach(([dir, up], i) => {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, this.cubeShadow!.tex, 0);
      gl.clearDepth(1);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      mat4.lookAt(view, pos, new Vec3(pos.x + dir[0], pos.y + dir[1], pos.z + dir[2]), new Vec3(up[0], up[1], up[2]));
      mat4.multiply(vp, proj, view);
      for (const m of meshes) {
        if (!m.castShadow || m.material.kind !== 'standard') continue;
        const defs = this.meshDefines(m, false).filter((d) => d === 'SKINNED' || d === 'INSTANCED');
        const p = this.program('pointdepth', fx.POINT_DEPTH_VS, fx.POINT_DEPTH_FS, defs);
        gl.useProgram(p.prog);
        this.uMat4(p, 'uModel', m.worldMatrix);
        this.uMat4(p, 'uLightViewProj', vp);
        gl.uniform3f(this.loc(p, 'uLightPos'), pos.x, pos.y, pos.z);
        gl.uniform1f(this.loc(p, 'uFar'), far);
        if (m instanceof SkinnedMesh && m.skeleton) this.bindBones(p, m, 1);
        this.drawGeometry(m.geometry, m instanceof InstancedMesh ? m : undefined, false);
      }
    });
    return { light, far };
  }

  /** Draw the world seen in a mirror or water surface into that surface's own picture. */
  private renderReflection(m: Mesh, scene: Scene, camera: Camera, lists: any, lights: any): void {
    const gl = this.gl;
    const wm = m.worldMatrix;
    const p = new Vec3(wm[12], wm[13], wm[14]);
    const n = new Vec3(wm[8], wm[9], wm[10]).normalize();      // the surface faces its local +Z
    let r = this.mirrors.get(m);
    const W = Math.max(1, this.canvas.width >> 1), H = Math.max(1, this.canvas.height >> 1);
    if (!r || r.w !== W || r.h !== H) {
      if (r) { this.deleteTarget(r); gl.deleteRenderbuffer(r.depth); }
      const t = this.makeTarget(W, H);
      const depth = gl.createRenderbuffer()!;
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, W, H);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
      r = { ...t, depth, matrix: mat4.create(), ok: false };
      this.mirrors.set(m, r);
    }
    const camPos = camera.worldPosition();
    r.ok = camPos.clone().sub(p).dot(n) > 0;                   // only from the front
    if (!r.ok) return;

    // Mirror the camera in the surface.
    const d = p.dot(n);
    const R = new Float32Array([
      1 - 2 * n.x * n.x, -2 * n.x * n.y, -2 * n.x * n.z, 0,
      -2 * n.x * n.y, 1 - 2 * n.y * n.y, -2 * n.y * n.z, 0,
      -2 * n.x * n.z, -2 * n.y * n.z, 1 - 2 * n.z * n.z, 0,
      2 * d * n.x, 2 * d * n.y, 2 * d * n.z, 1,
    ]);
    const rc = this.mirrorCam;
    mat4.multiply(rc.worldMatrix, R, camera.worldMatrix);
    mat4.invert(rc.view, rc.worldMatrix);
    rc.projection.set(camera.projection);
    rc.near = camera.near; rc.far = camera.far;
    // Cut away everything behind the surface (oblique near plane).
    const nv = new Vec3(
      rc.view[0] * n.x + rc.view[4] * n.y + rc.view[8] * n.z,
      rc.view[1] * n.x + rc.view[5] * n.y + rc.view[9] * n.z,
      rc.view[2] * n.x + rc.view[6] * n.y + rc.view[10] * n.z,
    ).normalize();
    const pv = new Vec3(
      rc.view[0] * p.x + rc.view[4] * p.y + rc.view[8] * p.z + rc.view[12],
      rc.view[1] * p.x + rc.view[5] * p.y + rc.view[9] * p.z + rc.view[13],
      rc.view[2] * p.x + rc.view[6] * p.y + rc.view[10] * p.z + rc.view[14],
    );
    const clip = [nv.x, nv.y, nv.z, -nv.dot(pv) - 0.02];
    const P = rc.projection;
    const q = [(Math.sign(clip[0]) + P[8]) / P[0], (Math.sign(clip[1]) + P[9]) / P[5], -1, (1 + P[10]) / P[14]];
    const dot = clip[0] * q[0] + clip[1] * q[1] + clip[2] * q[2] + clip[3] * q[3];
    const k = 2 / dot;
    P[2] = clip[0] * k; P[6] = clip[1] * k; P[10] = clip[2] * k + 1; P[14] = clip[3] * k;

    const hdr = this.hasFloatTargets;
    gl.bindFramebuffer(gl.FRAMEBUFFER, r.fbo);
    gl.viewport(0, 0, W, H);
    gl.frontFace(gl.CW);                                        // a mirror swaps left and right
    this.drawWorld(scene, rc, lists, lights, hdr, true);
    gl.frontFace(gl.CCW);
    // World → reflection picture (0..1).
    const bias = new Float32Array([0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0.5, 0, 0.5, 0.5, 0.5, 1]);
    mat4.multiply(r.matrix, bias, mat4.multiply(mat4.create(), rc.projection, rc.view));
  }

  /** Draw a flame card (always facing the camera, added light). */
  private drawFlame(m: Mesh, camera: Camera, hdr: boolean): void {
    const gl = this.gl, fx = this.fx!;
    const p = this.program('flame', fx.FLAME_VS, fx.FLAME_FS, hdr ? ['HDR_OUTPUT'] : []);
    gl.useProgram(p.prog);
    this.uMat4(p, 'uModel', m.worldMatrix);
    this.uMat4(p, 'uView', camera.view);
    this.uMat4(p, 'uProj', camera.projection);
    gl.uniform1f(this.loc(p, 'uTime'), this.time);
    let seed = this.flameSeeds.get(m);
    if (seed === undefined) { seed = Math.random(); this.flameSeeds.set(m, seed); }
    gl.uniform1f(this.loc(p, 'uSeed'), seed);
    gl.uniform3fv(this.loc(p, 'uColor'), m.material.color);
    gl.uniform1f(this.loc(p, 'uExposure'), this.exposure);
    gl.disable(gl.CULL_FACE);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE);       // fire adds light
    this.drawGeometry(m.geometry, undefined, false);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.info.drawCalls++;
  }

  /** Draw a mirror or a water surface. */
  private drawReflector(m: Mesh, scene: Scene, camera: Camera, camPos: Vec3, L: any, hdr: boolean): void {
    const gl = this.gl, fx = this.fx!, mat = m.material;
    const defs = [mat.kind === 'water' ? 'WATER' : 'MIRROR'];
    if (mat.kind === 'water' && mat.vertexColors && m.geometry.color) defs.push('SHORE');
    if (hdr) defs.push('HDR_OUTPUT');
    if (scene.fog) defs.push('FOG');
    const p = this.program('reflect', fx.REFLECT_VS, fx.REFLECT_FS, defs);
    gl.useProgram(p.prog);
    this.uMat4(p, 'uModel', m.worldMatrix);
    this.uMat4(p, 'uView', camera.view);
    this.uMat4(p, 'uProj', camera.projection);
    gl.uniformMatrix3fv(this.loc(p, 'uNormalMat'), false, mat4.normalMatrix(new Float32Array(9), m.worldMatrix));
    gl.uniform1f(this.loc(p, 'uTime'), this.time);
    gl.uniform1f(this.loc(p, 'uWaves'), mat.waves);
    const r = this.mirrors.get(m);
    gl.uniform1i(this.loc(p, 'uHasReflection'), r?.ok ? 1 : 0);
    this.bindTex(p, 'uReflection', r?.ok ? r.tex : this.white, 0);
    if (r) this.uMat4(p, 'uReflMatrix', r.matrix);
    gl.uniform3fv(this.loc(p, 'uColor'), mat.color);
    gl.uniform1f(this.loc(p, 'uOpacity'), mat.opacity);
    gl.uniform3f(this.loc(p, 'uCameraPos'), camPos.x, camPos.y, camPos.z);
    gl.uniform1f(this.loc(p, 'uExposure'), this.exposure);
    const sun = L.dirs[0] as DirectionalLight | undefined;
    if (sun) {
      const v = sun.worldPosition().sub(sun.target.worldPosition()).normalize();
      gl.uniform3f(this.loc(p, 'uSunDir'), v.x, v.y, v.z);
      gl.uniform3f(this.loc(p, 'uSunColor'), sun.color[0] * sun.intensity, sun.color[1] * sun.intensity, sun.color[2] * sun.intensity);
    } else { gl.uniform3f(this.loc(p, 'uSunDir'), 0, 1, 0); gl.uniform3f(this.loc(p, 'uSunColor'), 0, 0, 0); }
    gl.uniform3fv(this.loc(p, 'uSkyColor'), scene.background ?? this.clearColor);
    if (scene.fog) {
      gl.uniform3fv(this.loc(p, 'uFogColor'), scene.fog.color);
      gl.uniform2f(this.loc(p, 'uFogRange'), scene.fog.near, scene.fog.far);
    }
    gl.disable(gl.CULL_FACE);
    gl.depthMask(!mat.transparent);
    if (mat.transparent) gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.drawGeometry(m.geometry, undefined, false);
    this.info.drawCalls++;
  }

  // ---------- Shadow map ----------

  private renderShadow(light: DirectionalLight, meshes: Mesh[], camera: Camera): void {
    const gl = this.gl;
    const size = light.shadow.mapSize;
    if (!this.shadowFbo || this.shadowSize !== size) {
      if (this.shadowTex) gl.deleteTexture(this.shadowTex);
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
      this.shadowFbo = this.shadowFbo ?? gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      this.shadowTex = tex;
      this.shadowSize = size;
    }
    const vp = sunMatrix(light, camera, this.shadowTiles);
    this.shadowMat.set(vp);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.viewport(0, 0, size, size);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.CULL_FACE);
    // Four camera depth slices share one depth atlas.
    const count = light.shadow.cascades ? 4 : 1;
    for (let level = 0; level < count; level++) {
      const tile = count === 4 ? size / 2 : size;
      gl.viewport((level % 2) * tile, (level >> 1) * tile, tile, tile);
      const matrix = vp.slice();
      for (let i = 0; i < 16; i++) if (i % 4 < 2) matrix[i] *= this.shadowTiles[4*level];
      matrix[12] += this.shadowTiles[4*level+1];
      matrix[13] += this.shadowTiles[4*level+2];
      for (const m of meshes) {
        if (!m.castShadow) continue;
        const defs = this.meshDefines(m, false).filter((d) => d === 'SKINNED' || d === 'INSTANCED');
        const p = this.program('depth', S.DEPTH_VS, S.DEPTH_FS, defs);
        this.gl.useProgram(p.prog);
        this.uMat4(p, 'uModel', m.worldMatrix);
        this.uMat4(p, 'uLightViewProj', matrix);
        if (m instanceof SkinnedMesh && m.skeleton) this.bindBones(p, m, 1);
        this.drawGeometry(m.geometry, m instanceof InstancedMesh ? m : undefined, false);
      }
    }
    gl.viewport(0, 0, size, size);
  }

  // ---------- Meshes ----------

  private meshDefines(m: Mesh, hdr: boolean): string[] {
    const mat = m.material;
    const d: string[] = [];
    if (m instanceof SkinnedMesh && m.skeleton && m.geometry.joints) d.push('SKINNED');
    if (m instanceof InstancedMesh) d.push('INSTANCED');
    if (mat.map) d.push('USE_MAP');
    if (mat.vertexColors && m.geometry.color) d.push('VERTEX_COLORS');
    if (mat.unlit) d.push('UNLIT');
    if (mat.sway > 0) d.push('SWAY');
    if (hdr) d.push('HDR_OUTPUT');
    return d;
  }

  /** Which drawing pass this is (see drawWorld). */
  private passId = 0;
  private normalScratch = new Float32Array(9);

  /** The lights as the shader wants them, worked out once per pass (not once per object). */
  private lightArrays(L: any): { dirDir: number[]; dirCol: number[]; shadowIndex: number; pp: number[]; pc: number[]; pr: number[]; panels: number[]; sp: number[]; sd: number[]; sc: number[]; sr: number[]; scone: number[] } {
    if (L.__arrays && L.__pass === this.passId) return L.__arrays;
    const dirDir: number[] = [], dirCol: number[] = [];
    let shadowIndex = -1;
    L.dirs.slice(0, S.MAX_DIR).forEach((d: DirectionalLight, i: number) => {
      const v = d.worldPosition().sub(d.target.worldPosition()).normalize();
      dirDir.push(v.x, v.y, v.z);
      dirCol.push(d.color[0] * d.intensity, d.color[1] * d.intensity, d.color[2] * d.intensity);
      if (d === L.shadowLight) shadowIndex = i;
    });
    const pp: number[] = [], pc: number[] = [], pr: number[] = [], panels: number[] = [];
    L.pts.slice(0, S.MAX_POINT).forEach((l: PointLight) => {
      const v = l.worldPosition(); pp.push(v.x, v.y, v.z);
      pc.push(l.color[0] * l.intensity, l.color[1] * l.intensity, l.color[2] * l.intensity); pr.push(l.range); panels.push(...l.panelEdges());
    });
    const sp: number[] = [], sd: number[] = [], sc: number[] = [], sr: number[] = [], scone: number[] = [];
    L.spots.slice(0, S.MAX_SPOT).forEach((l: SpotLight) => {
      const v = l.worldPosition(); sp.push(v.x, v.y, v.z);
      const dir = l.target.worldPosition().sub(v).normalize(); sd.push(dir.x, dir.y, dir.z);
      sc.push(l.color[0] * l.intensity, l.color[1] * l.intensity, l.color[2] * l.intensity); sr.push(l.range);
      scone.push(Math.cos(l.angle), Math.cos(l.angle * (1 - l.penumbra)));
    });
    L.__pass = this.passId;
    return (L.__arrays = { dirDir, dirCol, shadowIndex, pp, pc, pr, panels, sp, sd, sc, sr, scone });
  }

  private drawMesh(m: Mesh, scene: Scene, camera: Camera, camPos: Vec3, L: any, hdr: boolean): void {
    const gl = this.gl;
    const mat = m.material;
    if (mat.kind === 'flame') { if (this.fx) this.drawFlame(m, camera, hdr); return; }
    if (mat.kind !== 'standard' && this.fx) return this.drawReflector(m, scene, camera, camPos, L, hdr);
    const defs = this.meshDefines(m, hdr);
    if (L.shadowLight?.shadow.cascades) defs.push('CASCADES');
    if (scene.fog) defs.push('FOG');
    const env = this.frameEnv && scene.envStrength > 0 ? this.frameEnv : null;
    if (env) defs.push('ENV_MAP');
    const ps = this.framePointShadow && m.receiveShadow ? this.framePointShadow : undefined;
    const psIndex = ps ? L.pts.slice(0, S.MAX_POINT).indexOf(ps.light) : -1;
    if (psIndex >= 0) defs.push('POINT_SHADOW');
    if (mat.wear > 0 || mat.rust > 0) defs.push('WEATHER');
    if (mat.finish || mat.normalMap) defs.push('PHYSICAL');
    if (m.geometry.normalUv) defs.push('DUAL_UV');
    if (mat.ormMap?.source) defs.push('ORM');
    if (mat.normalMap?.source) defs.push('NORMAL_MAP');
    if (mat.thicknessMap?.source && mat.refractive && this.backdrop) defs.push('THICKNESS_MAP');
    if (mat.refractive && this.backdrop) defs.push('REFRACT');
    const sky = scene.sky;
    const cloudShadow = sky && (sky.shadows ?? 0) > 0 && (sky.clouds > 0 || sky.storm > 0) && m.receiveShadow;
    if (cloudShadow) defs.push('CLOUD_SHADOW');
    const hook = mat.meshShader;
    const p = hook ? this.program(hook.key, hook.vertex(S.STANDARD_VS), hook.fragment(S.STANDARD_FS), defs)
      : this.program('standard', S.STANDARD_VS, S.STANDARD_FS, defs);
    gl.useProgram(p.prog);

    // The same for every object in this pass: sent once per program per pass.
    const firstInPass = p.pass !== this.passId;
    p.pass = this.passId;
    const LA = this.lightArrays(L);
    if (firstInPass) {
      this.uMat4(p, 'uView', camera.view);
      this.uMat4(p, 'uProj', camera.projection);
      gl.uniform3f(this.loc(p, 'uCameraPos'), camPos.x, camPos.y, camPos.z);
      gl.uniform1f(this.loc(p, 'uExposure'), this.exposure);
      if (hook) gl.uniform1f(this.loc(p, 'roarSeconds'), this.time);
      if (cloudShadow) {
        gl.uniform1f(this.loc(p, 'uCloudShadow'), sky!.shadows!);
        gl.uniform1f(this.loc(p, 'uCloudCover'), Math.min(1, sky!.clouds + sky!.storm * 0.85));
        gl.uniform1f(this.loc(p, 'uCloudTime'), this.time * (sky!.wind ?? 1));
      }
      gl.uniform1i(this.loc(p, 'uNumDir'), LA.dirDir.length / 3);
      if (LA.dirDir.length) { gl.uniform3fv(this.loc(p, 'uDirDir[0]'), LA.dirDir); gl.uniform3fv(this.loc(p, 'uDirColor[0]'), LA.dirCol); }
      gl.uniform1i(this.loc(p, 'uNumPoint'), LA.pr.length);
      if (LA.pr.length) { gl.uniform3fv(this.loc(p, 'uPanels[0]'), LA.panels); gl.uniform3fv(this.loc(p, 'uPointPos[0]'), LA.pp); gl.uniform3fv(this.loc(p, 'uPointColor[0]'), LA.pc); gl.uniform1fv(this.loc(p, 'uPointRange[0]'), LA.pr); }
      gl.uniform1i(this.loc(p, 'uNumSpot'), LA.sr.length);
      if (LA.sr.length) {
        gl.uniform3fv(this.loc(p, 'uSpotPos[0]'), LA.sp); gl.uniform3fv(this.loc(p, 'uSpotDir[0]'), LA.sd);
        gl.uniform3fv(this.loc(p, 'uSpotColor[0]'), LA.sc); gl.uniform1fv(this.loc(p, 'uSpotRange[0]'), LA.sr);
        gl.uniform2fv(this.loc(p, 'uSpotCone[0]'), LA.scone);
      }
      gl.uniform3fv(this.loc(p, 'uHemiSky'), L.hemi.sky);
      gl.uniform3fv(this.loc(p, 'uHemiGround'), L.hemi.ground);
      gl.uniform3fv(this.loc(p, 'uAmbient'), L.ambient);
      gl.uniform1f(this.loc(p, 'uTurns'), scene.reflectionTurns);
      gl.uniform1f(this.loc(p, 'uEnvStrength'), scene.envStrength);
      gl.uniform1i(this.loc(p, 'uMap'), 0);
      gl.uniform1i(this.loc(p, 'uShadowMap'), 2);
      if (scene.fog) {
        gl.uniform3fv(this.loc(p, 'uFogColor'), scene.fog.color);
        gl.uniform2f(this.loc(p, 'uFogRange'), scene.fog.near, scene.fog.far);
      }
      if (env) gl.uniform1f(this.loc(p, 'uEnvMaxLod'), env.maxLod);
    }

    // This object
    this.uMat4(p, 'uModel', m.worldMatrix);
    gl.uniformMatrix3fv(this.loc(p, 'uNormalMat'), false, mat4.normalMatrix(this.normalScratch, m.worldMatrix));
    const rep = mat.map?.repeat ?? mat.ormMap?.repeat ??  mat.thicknessMap?.repeat ?? mat.normalMap?.repeat ?? [1, 1];
    gl.uniform2f(this.loc(p, 'uUvRepeat'), rep[0], rep[1]);
    if (mat.sway > 0) { gl.uniform1f(this.loc(p, 'uSway'), mat.sway); gl.uniform1f(this.loc(p, 'uSwayTime'), this.time); }

    // Material
    gl.uniform3fv(this.loc(p, 'uColor'), mat.color);
    gl.uniform1f(this.loc(p, 'uOpacity'), mat.opacity);
    if (mat.finish || mat.normalMap) {
      const v = mat.finish ?? baseFinish;
      gl.uniform4f(this.loc(p,'uCoat'), v.clearcoat, v.coatRoughness, v.ior, v.transmission);
      gl.uniform4f(this.loc(p,'uFilm'), v.iridescence, v.filmThickness, v.anisotropy, v.anisotropyRotation);
      if (mat.refractive) gl.uniform3fv(this.loc(p,'uTint'),mat.transmissionTint());
      gl.uniform4f(this.loc(p,'uSurface'), v.scatter, v.reflection, v.normalScale, v.thickness);
      if (mat.refractive && this.backdrop) this.bindTex(p, 'uBackdrop', this.backdrop, 6);
      if (mat.thicknessMap?.source && mat.refractive && this.backdrop) {
        gl.activeTexture(gl.TEXTURE7);
        gl.bindTexture(gl.TEXTURE_2D, this.texture(mat.thicknessMap));
        gl.uniform1i(this.loc(p,'uThicknessMap'), 7);
      }
      if (mat.normalMap?.source) {
        gl.activeTexture(gl.TEXTURE5);
        gl.bindTexture(gl.TEXTURE_2D, this.texture(mat.normalMap));
        gl.uniform1i(this.loc(p,'uNormalMap'), 5);
      }
    }
    if (mat.ormMap?.source) {
      gl.activeTexture(gl.TEXTURE8);
      gl.bindTexture(gl.TEXTURE_2D, this.texture(mat.ormMap));
      gl.uniform1i(this.loc(p,'uOrm'), 8);
    }
    gl.uniform1f(this.loc(p, 'uMetalness'), mat.metalness);
    gl.uniform1f(this.loc(p, 'uRoughness'), mat.roughness);
    gl.uniform3f(this.loc(p, 'uEmissive'), mat.emissive[0] * mat.emissiveIntensity + (m.indirect?.[0] ?? 0), mat.emissive[1] * mat.emissiveIntensity + (m.indirect?.[1] ?? 0), mat.emissive[2] * mat.emissiveIntensity + (m.indirect?.[2] ?? 0));
    gl.uniform1f(this.loc(p, 'uAlphaCutoff'), mat.alphaCutoff);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, mat.map ? this.texture(mat.map) : this.white);

    // Shadows
    const receives = m.receiveShadow && LA.shadowIndex >= 0 && this.shadowTex;
    gl.uniform1i(this.loc(p, 'uShadowLight'), receives ? LA.shadowIndex : -1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex ?? null);
    if (receives && p.shadowPass !== this.passId) {
      p.shadowPass = this.passId;
      const sl = L.shadowLight as DirectionalLight;
      this.uMat4(p, 'uShadowMat', this.shadowMat);
      if (sl.shadow.cascades) gl.uniform4fv(this.loc(p, 'uTiles[0]'), this.shadowTiles);
      gl.uniform2f(this.loc(p, 'uShadowTexel'), sl.shadow.softness / this.shadowSize, sl.shadow.softness / this.shadowSize);
      gl.uniform1f(this.loc(p, 'uShadowStrength'), sl.shadow.strength);
      gl.uniform1f(this.loc(p, 'uShadowBias'), sl.shadow.bias);
      gl.uniform1f(this.loc(p, 'uShadowNormalBias'), sl.shadow.normalBias);
    }

    if (mat.wear > 0 || mat.rust > 0) {
      gl.uniform1f(this.loc(p, 'uWear'), mat.wear);
      gl.uniform1f(this.loc(p, 'uRust'), mat.rust);
    }
    if (env) {
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, env.tex);
      if (firstInPass) gl.uniform1i(this.loc(p, 'uEnvMap'), 3);
    }
    if (psIndex >= 0) {
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.cubeShadow!.tex);
      gl.uniform1i(this.loc(p, 'uPointShadowMap'), 4);
      gl.uniform1i(this.loc(p, 'uPointShadowIndex'), psIndex);
      gl.uniform1f(this.loc(p, 'uPointShadowFar'), ps!.far);
      gl.uniform1f(this.loc(p, 'uPointShadowBias'), ps!.light.shadow.bias);
    }
    if (m instanceof SkinnedMesh && m.skeleton) this.bindBones(p, m, 1);

    // State
    if (mat.doubleSided) gl.disable(gl.CULL_FACE);
    else { gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); }
    gl.depthMask(mat.blended ? false : mat.depthWrite);
    if (mat.blended) gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    if (!mat.depthTest) gl.disable(gl.DEPTH_TEST);
    this.drawGeometry(m.geometry, m instanceof InstancedMesh ? m : undefined, mat.wireframe);
    if (!mat.depthTest) gl.enable(gl.DEPTH_TEST);
  }

  // ---------- Points, sprites, lines ----------

  private drawPoints(pts: Points, camera: Camera, hdr: boolean): void {
    const gl = this.gl;
    const p = this.program('points', S.POINTS_VS, S.POINTS_FS, hdr ? ['HDR_OUTPUT'] : []);
    gl.useProgram(p.prog);
    this.uMat4(p, 'uModel', pts.worldMatrix);
    this.uMat4(p, 'uView', camera.view);
    this.uMat4(p, 'uProj', camera.projection);
    const mat = pts.material;
    gl.uniform1f(this.loc(p, 'uSize'), mat.size);
    gl.uniform1f(this.loc(p, 'uScale'), (this.canvas.height / 2) / Math.tan((camera.fov * Math.PI) / 360));
    gl.uniform3fv(this.loc(p, 'uColor'), mat.color);
    gl.uniform1f(this.loc(p, 'uOpacity'), mat.opacity);
    gl.uniform1f(this.loc(p, 'uExposure'), this.exposure);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    if (mat.additive) gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    else gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const g = this.gpuGeometry(pts.geometry);
    gl.bindVertexArray(g.vao);
    gl.drawArrays(gl.POINTS, 0, pts.geometry.vertexCount);
    this.info.drawCalls++;
  }

  private drawSprite(s: Sprite, camera: Camera, hdr: boolean): void {
    const gl = this.gl;
    const p = this.program('sprite', S.SPRITE_VS, S.SPRITE_FS, hdr ? ['HDR_OUTPUT'] : []);
    gl.useProgram(p.prog);
    this.uMat4(p, 'uModel', s.worldMatrix);
    this.uMat4(p, 'uView', camera.view);
    this.uMat4(p, 'uProj', camera.projection);
    const sx = Math.hypot(s.worldMatrix[0], s.worldMatrix[1], s.worldMatrix[2]);
    const sy = Math.hypot(s.worldMatrix[4], s.worldMatrix[5], s.worldMatrix[6]);
    gl.uniform2f(this.loc(p, 'uSize'), sx, sy);
    const mat = s.material;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, mat.map ? this.texture(mat.map) : this.white);
    gl.uniform1i(this.loc(p, 'uMap'), 0);
    gl.uniform1i(this.loc(p, 'uHasMap'), mat.map ? 1 : 0);
    gl.uniform3fv(this.loc(p, 'uColor'), mat.color);
    gl.uniform1f(this.loc(p, 'uOpacity'), mat.opacity);
    gl.uniform1f(this.loc(p, 'uExposure'), this.exposure);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.drawGeometry(this.spriteGeo, undefined, false);
  }

  private drawLine(l: Line, camera: Camera, hdr: boolean): void {
    const gl = this.gl;
    const p = this.program('line', S.LINE_VS, S.LINE_FS, hdr ? ['HDR_OUTPUT'] : []);
    gl.useProgram(p.prog);
    this.uMat4(p, 'uModel', l.worldMatrix);
    this.uMat4(p, 'uView', camera.view);
    this.uMat4(p, 'uProj', camera.projection);
    gl.uniform3fv(this.loc(p, 'uColor'), l.material.color);
    gl.uniform1f(this.loc(p, 'uOpacity'), l.material.opacity);
    gl.uniform1f(this.loc(p, 'uExposure'), this.exposure);
    if (l.material.transparent) { gl.depthMask(false); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); }
    const g = this.gpuGeometry(l.geometry);
    gl.bindVertexArray(g.vao);
    if (!l.material.depthTest) gl.disable(gl.DEPTH_TEST);
    gl.drawArrays(l.segments ? gl.LINES : gl.LINE_STRIP, 0, l.geometry.vertexCount);
    if (!l.material.depthTest) gl.enable(gl.DEPTH_TEST);
    this.info.drawCalls++;
  }

  // =====================================================================
  // Glow (bloom) effect
  // =====================================================================

  private ensureHdr(w: number, h: number): void {
    const gl = this.gl;
    if (this.hdr && this.hdr.w === w && this.hdr.h === h) return;
    if (this.hdr) {
      gl.deleteFramebuffer(this.hdr.msFbo); gl.deleteRenderbuffer(this.hdr.msRb); gl.deleteRenderbuffer(this.hdr.depthRb);
      this.deleteTarget(this.hdr.resolve);
      gl.deleteFramebuffer(this.hdr.depthFbo); gl.deleteTexture(this.hdr.depthTex);
      this.glowTargets.forEach((t) => { this.deleteTarget(t.a); this.deleteTarget(t.b); });
      if (this.bright) this.deleteTarget(this.bright);
    }
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
    const msFbo = gl.createFramebuffer()!;
    const msRb = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, msRb);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, this.hasFloatTargets ? gl.RGBA16F : gl.RGBA8, w, h);
    const depthRb = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, depthRb);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, msFbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, msRb);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRb);
    const resolve = this.makeTarget(w, h);
    this.bright = this.makeTarget(Math.max(1, w >> 1), Math.max(1, h >> 1));
    this.glowTargets = [];
    for (let i = 1; i <= 5; i++) {
      const tw = Math.max(1, w >> i), th = Math.max(1, h >> i);
      this.glowTargets.push({ a: this.makeTarget(tw, th), b: this.makeTarget(tw, th) });
    }
    // A depth picture for effects that need distance (focus, ao).
    const depthTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, depthTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const depthFbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, depthFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    this.hdr = { msFbo, msRb, depthRb, resolve, depthFbo, depthTex, w, h };
  }

  private finishGlow(W: number, H: number, camera: Camera, usePost: boolean): void {
    const gl = this.gl;
    const hdr = this.hdr!;
    const glow = this.hasFloatTargets ? this.glow : null;
    // Resolve the antialiased picture into a texture (and the depth, for effects that need it).
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, hdr.msFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, hdr.resolve.fbo);
    gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    if (usePost) {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, hdr.depthFbo);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    }
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.quadVao);
    if (glow) this.glowPasses(hdr, glow);
    // Put it all together: on screen, or into the first effect.
    const comp = this.program('composite', S.QUAD_VS, S.COMPOSITE_FS, []);
    const into = usePost ? this.postChain!.input(W, H) : null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, into ? into.fbo : null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(comp.prog);
    gl.bindVertexArray(this.quadVao);
    this.bindTex(comp, 'uScene', hdr.resolve.tex, 0);
    this.glowTargets.forEach((t, i) => this.bindTex(comp, `uGlow${i}`, t.b.tex, i + 1));
    gl.uniform1f(this.loc(comp, 'uStrength'), glow?.strength ?? 0);
    gl.uniform1f(this.loc(comp, 'uRadius'), glow?.radius ?? 0);
    gl.uniform1f(this.loc(comp, 'uExposure'), this.exposure);
    gl.uniform1i(this.loc(comp, 'uGlowOn'), glow ? 1 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.info.drawCalls += glow ? 12 : 1;
    if (usePost) {
      this.postChain!.run(this.post, hdr.depthTex, camera, this.time, this.frameSun);
      this.info.drawCalls += this.post.size;
    }
    gl.enable(gl.DEPTH_TEST);
  }

  private glowPasses(hdr: NonNullable<Renderer['hdr']>, glow: GlowSettings): void {
    const gl = this.gl;

    // Bright parts only.
    const bright = this.program('bright', S.QUAD_VS, S.BRIGHT_FS, []);
    this.pass(bright, this.bright!, () => {
      this.bindTex(bright, 'uTex', hdr.resolve.tex, 0);
      gl.uniform1f(this.loc(bright, 'uThreshold'), glow.threshold);
    });
    // Blur at 5 sizes.
    const blur = this.program('blur', S.QUAD_VS, S.BLUR_FS, []);
    let src = this.bright!;
    for (const t of this.glowTargets) {
      this.pass(blur, t.a, () => { this.bindTex(blur, 'uTex', src.tex, 0); gl.uniform2f(this.loc(blur, 'uDir'), 1 / src.w, 0); });
      this.pass(blur, t.b, () => { this.bindTex(blur, 'uTex', t.a.tex, 0); gl.uniform2f(this.loc(blur, 'uDir'), 0, 1 / t.a.h); });
      src = t.b;
    }
  }

  private pass(p: Program, target: RenderTarget, setup: () => void): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.w, target.h);
    gl.useProgram(p.prog);
    setup();
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private makeTarget(w: number, h: number, ldr = false): RenderTarget {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, ldr || !this.hasFloatTargets ? gl.RGBA8 : gl.RGBA16F, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { fbo, tex, w, h };
  }

  private deleteTarget(t: RenderTarget): void {
    this.gl.deleteFramebuffer(t.fbo);
    this.gl.deleteTexture(t.tex);
  }

  // =====================================================================
  // Screen effects (post.ts) borrow these
  // =====================================================================

  /** @internal what the effects module may use */
  postHost(): PostHost {
    return {
      gl: this.gl,
      program: (k, vs, fs, d) => this.program(k, vs, fs, d),
      loc: (p, n) => this.loc(p, n),
      bindTex: (p, n, t, u) => this.bindTex(p, n, t, u),
      makeTarget: (w, h, ldr) => this.makeTarget(w, h, ldr),
      deleteTarget: (t) => this.deleteTarget(t),
      bindQuad: () => this.gl.bindVertexArray(this.quadVao),
      drawMask: (meshes, camera) => this.drawMask(meshes, camera),
    };
  }

  /** Draw meshes as plain white (into whatever is bound) — the shape for outlines. */
  private drawMask(meshes: Mesh[], camera: Camera): void {
    const gl = this.gl;
    const vp = mat4.multiply(mat4.create(), camera.projection, camera.view);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    for (const m of meshes) {
      const defs = this.meshDefines(m, false).filter((d) => d === 'SKINNED' || d === 'INSTANCED');
      const p = this.program('mask', S.DEPTH_VS, MASK_FS, defs);
      gl.useProgram(p.prog);
      this.uMat4(p, 'uModel', m.worldMatrix);
      this.uMat4(p, 'uLightViewProj', vp);
      if (m instanceof SkinnedMesh && m.skeleton) this.bindBones(p, m, 1);
      this.drawGeometry(m.geometry, m instanceof InstancedMesh ? m : undefined, false);
    }
    gl.bindVertexArray(this.quadVao);
  }

  // =====================================================================
  // GPU resources
  // =====================================================================

  private program(kind: string, vs: string, fs: string, defines: string[]): Program {
    const key = `${kind}|${defines.join(',')}`;
    let p = this.programs.get(key);
    if (p) return p;
    const gl = this.gl;
    const head = `#version 300 es\n${defines.map((d) => `#define ${d}`).join('\n')}\n`;
    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, head + src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(`[Roar.js] Shader error (${kind}): ${gl.getShaderInfoLog(sh)}`);
      return sh;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`[Roar.js] Shader link error (${kind}): ${gl.getProgramInfoLog(prog)}`);
    p = { prog, uniforms: new Map() };
    this.programs.set(key, p);
    return p;
  }

  private loc(p: Program, name: string): WebGLUniformLocation | null {
    if (!p.uniforms.has(name)) p.uniforms.set(name, this.gl.getUniformLocation(p.prog, name));
    return p.uniforms.get(name)!;
  }

  private uMat4(p: Program, name: string, m: Mat4): void {
    this.gl.uniformMatrix4fv(this.loc(p, name), false, m);
  }

  private bindTex(p: Program, name: string, tex: WebGLTexture, unit: number): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(this.loc(p, name), unit);
  }

  private bindBones(p: Program, m: SkinnedMesh, unit: number): void {
    const gl = this.gl;
    const sk = m.skeleton;
    let tex = this.boneTextures.get(m);
    if (!tex) {
      tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, 4, sk.bones.length);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      this.boneTextures.set(m, tex);
    }
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 4, sk.bones.length, gl.RGBA, gl.FLOAT, sk.boneMatrices);
    gl.uniform1i(this.loc(p, 'uBones'), unit);
  }

  private makeTexture(w: number, h: number, data: Uint8Array): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return t;
  }

  private texture(t: Texture): WebGLTexture {
    if (!t.source) return this.white;
    const gl = this.gl;
    let g = this.textures.get(t);
    if (g && g.version === t.version) return g.tex;
    const tex = g?.tex ?? gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, t.flipY);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, t.srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, t.source as TexImageSource);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    const wrap = t.wrap === 'repeat' ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (this.anisoExt) gl.texParameterf(gl.TEXTURE_2D, this.anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    this.textures.set(t, { tex, version: t.version });
    return tex;
  }

  /** @internal Free the GPU copy of a texture. */
  disposeTexture(t: Texture): void {
    const g = this.textures.get(t);
    if (g) { this.gl.deleteTexture(g.tex); this.textures.delete(t); }
  }

  /** @internal Free the GPU copy of a geometry. */
  disposeGeometry(geo: Geometry): void {
    const g = this.geometries.get(geo);
    if (!g) return;
    g.buffers.forEach((b) => this.gl.deleteBuffer(b));
    if (g.edgeBuf) this.gl.deleteBuffer(g.edgeBuf);
    this.gl.deleteVertexArray(g.vao);
    this.geometries.delete(geo);
  }

  private gpuGeometry(geo: Geometry, inst?: InstancedMesh): GpuGeometry {
    const gl = this.gl;
    const key: object = inst ?? geo;
    let g = this.geometries.get(key);
    const version = geo.version, instanceVersion = inst?.instanceVersion ?? 0;
    if (g && g.version === version && g.instanceVersion === instanceVersion) return g;
    if (g) { g.buffers.forEach((b) => gl.deleteBuffer(b)); gl.deleteVertexArray(g.vao); }
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const buffers: WebGLBuffer[] = [];
    const attr = (loc: number, data: ArrayBufferView | undefined, size: number, type: number = gl.FLOAT) => {
      if (!data) { gl.disableVertexAttribArray(loc); return; }
      const b = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, type, false, 0, 0);
      buffers.push(b);
    };
    attr(0, geo.position, 3);
    attr(1, geo.normal, 3);
    attr(2, geo.textureCoordinates(), geo.normalUv ? 4 : 2);
    attr(3, geo.color, geo.colorSize);
    attr(4, geo.joints, 4, gl.UNSIGNED_SHORT);
    attr(5, geo.weights, 4);
    if (inst) {
      const b = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, inst.instanceMatrix, gl.DYNAMIC_DRAW);
      for (let i = 0; i < 4; i++) {
        gl.enableVertexAttribArray(6 + i);
        gl.vertexAttribPointer(6 + i, 4, gl.FLOAT, false, 64, i * 16);
        gl.vertexAttribDivisor(6 + i, 1);
      }
      buffers.push(b);
      if (inst.instanceColor) {
        const c = gl.createBuffer()!;
        gl.bindBuffer(gl.ARRAY_BUFFER, c);
        gl.bufferData(gl.ARRAY_BUFFER, inst.instanceColor, gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(10);
        gl.vertexAttribPointer(10, 3, gl.FLOAT, false, 0, 0);
        gl.vertexAttribDivisor(10, 1);
        buffers.push(c);
      }
    }
    let indexType: number | null = null;
    let count = geo.vertexCount;
    if (geo.index) {
      const ib = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geo.index, gl.STATIC_DRAW);
      buffers.push(ib);
      indexType = geo.index instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
      count = geo.index.length;
    }
    gl.bindVertexArray(null);
    g = { vao, buffers, instanceVersion, version, count, indexType };
    this.geometries.set(key, g);
    return g;
  }

  private defaultsSet = false;

  private drawGeometry(geo: Geometry, inst: InstancedMesh | undefined, wireframe: boolean): void {
    const gl = this.gl;
    const g = this.gpuGeometry(geo, inst);
    gl.bindVertexArray(g.vao);
    // Defaults for attributes a geometry does not have. They are context-wide and never change, so set them once.
    if (!this.defaultsSet) {
      gl.vertexAttrib4f(3, 1, 1, 1, 1);
      gl.vertexAttrib3f(1, 0, 1, 0);
      gl.vertexAttrib3f(10, 1, 1, 1);
      this.defaultsSet = true;
    }
    const n = inst ? inst.count : 1;
    if (wireframe) {
      if (!g.edgeBuf) {
        const edges = geo.buildEdges();
        g.edgeBuf = gl.createBuffer()!;
        g.edgeCount = edges.length;
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.edgeBuf);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, edges, gl.STATIC_DRAW);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.edgeBuf);
      gl.drawElementsInstanced(gl.LINES, g.edgeCount!, gl.UNSIGNED_INT, 0, n);
      // Put the normal index buffer back for the next triangle draw.
      if (geo.index) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.buffers[g.buffers.length - 1]);
    } else if (g.indexType !== null) gl.drawElementsInstanced(gl.TRIANGLES, g.count, g.indexType, 0, n);
    else gl.drawArraysInstanced(gl.TRIANGLES, 0, g.count, n);
    gl.bindVertexArray(null);
    this.info.drawCalls++;
  }
}

/** True if this browser can run Roar 3D. */
export function canRun3D(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

export { StandardMaterial };
