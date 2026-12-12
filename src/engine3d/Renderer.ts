/**
 * Roar's own WebGL 2 renderer.
 * Draws a Scene through a Camera: shadows → main pass → (optional glow) → screen.
 * @internal
 */
import { Vec3, mat4, type Mat4 } from './math';
import {
  AmbientLight, Camera, DirectionalLight, Geometry, HemisphereLight, InstancedMesh, Line, Mesh, Node3D,
  PointLight, Points, Scene, SkinnedMesh, SpotLight, Sprite, StandardMaterial, Texture,
} from './scene';
import * as S from './shaders';
import type { PostChain, PostHost, PostOptions } from './post';

interface GpuGeometry { vao: WebGLVertexArrayObject; buffers: WebGLBuffer[]; version: number; count: number; indexType: number | null; edgeBuf?: WebGLBuffer; edgeCount?: number; }
interface GpuTexture { tex: WebGLTexture; version: number; }
interface Program { prog: WebGLProgram; uniforms: Map<string, WebGLUniformLocation | null>; }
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
  /** Seconds, for effects that move (film grain, glitch). */
  time = 0;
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
  private shadowMat: Mat4 = mat4.create();
  private hasFloatTargets: boolean;
  private anisoExt: any;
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
    if (!camera.parent) camera.updateWorld();
    camera.updateView();
    camera.updateProjection();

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
    if (shadowLight) this.renderShadow(shadowLight, meshes);

    // ---- Main pass ----
    const usePost = this.post.size > 0 && !!this.postChain;
    const useGlow = (!!this.glow && this.hasFloatTargets) || usePost;
    const W = this.canvas.width, H = this.canvas.height;
    if (useGlow) {
      this.ensureHdr(W, H);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.hdr!.msFbo);
    } else gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    const bg = scene.background ?? this.clearColor;
    if (useGlow) gl.clearColor(bg[0], bg[1], bg[2], 0); // alpha 0 marks the background (see COMPOSITE_FS)
    else {
      const enc = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
      gl.clearColor(enc(bg[0]), enc(bg[1]), enc(bg[2]), 1);
    }
    gl.clearDepth(1);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const camPos = camera.worldPosition();
    const lights = { dirs, pts, spots, hemi, ambient, shadowLight };
    const viewZ = (n: Node3D) => {
      const m = n.worldMatrix, v = camera.view;
      return v[2] * m[12] + v[6] * m[13] + v[10] * m[14] + v[14];
    };
    const opaque = meshes.filter((m) => !m.material.transparent);
    const transparent = meshes.filter((m) => m.material.transparent);

    gl.disable(gl.BLEND);
    for (const m of opaque) this.drawMesh(m, scene, camera, camPos, lights, useGlow);
    for (const l of lines.filter((l) => !l.material.transparent)) this.drawLine(l, camera, useGlow);

    // Transparent things, far to near.
    type T = { n: Node3D; z: number; draw: () => void };
    const later: T[] = [
      ...transparent.map((m) => ({ n: m as Node3D, z: viewZ(m), draw: () => this.drawMesh(m, scene, camera, camPos, lights, useGlow) })),
      ...points.map((p) => ({ n: p as Node3D, z: viewZ(p), draw: () => this.drawPoints(p, camera, useGlow) })),
      ...sprites.map((s) => ({ n: s as Node3D, z: viewZ(s), draw: () => this.drawSprite(s, camera, useGlow) })),
      ...lines.filter((l) => l.material.transparent).map((l) => ({ n: l as Node3D, z: viewZ(l), draw: () => this.drawLine(l, camera, useGlow) })),
    ];
    later.sort((a, b) => a.z - b.z);
    gl.enable(gl.BLEND);
    for (const t of later) t.draw();
    gl.disable(gl.BLEND);
    gl.depthMask(true);

    if (useGlow) this.finishGlow(W, H, camera, usePost);
  }

  // ---------- Shadow map ----------

  private renderShadow(light: DirectionalLight, meshes: Mesh[]): void {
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
    const from = light.worldPosition();
    const to = light.target.worldPosition();
    const view = mat4.lookAt(mat4.create(), from, to);
    const a = light.shadow.area;
    const proj = mat4.ortho(mat4.create(), -a, a, -a, a, light.shadow.near, light.shadow.far);
    const vp = mat4.multiply(mat4.create(), proj, view);
    this.shadowMat.set(vp);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.viewport(0, 0, size, size);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.CULL_FACE);
    for (const m of meshes) {
      if (!m.castShadow) continue;
      const defs = this.meshDefines(m, false).filter((d) => d === 'SKINNED' || d === 'INSTANCED');
      const p = this.program('depth', S.DEPTH_VS, S.DEPTH_FS, defs);
      this.gl.useProgram(p.prog);
      this.uMat4(p, 'uModel', m.worldMatrix);
      this.uMat4(p, 'uLightViewProj', vp);
      if (m instanceof SkinnedMesh && m.skeleton) this.bindBones(p, m, 1);
      this.drawGeometry(m.geometry, m instanceof InstancedMesh ? m : undefined, false);
    }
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
    if (hdr) d.push('HDR_OUTPUT');
    return d;
  }

  private drawMesh(m: Mesh, scene: Scene, camera: Camera, camPos: Vec3, L: any, hdr: boolean): void {
    const gl = this.gl;
    const mat = m.material;
    const defs = this.meshDefines(m, hdr);
    if (scene.fog) defs.push('FOG');
    const p = this.program('standard', S.STANDARD_VS, S.STANDARD_FS, defs);
    gl.useProgram(p.prog);

    // Transforms
    this.uMat4(p, 'uModel', m.worldMatrix);
    this.uMat4(p, 'uView', camera.view);
    this.uMat4(p, 'uProj', camera.projection);
    gl.uniformMatrix3fv(this.loc(p, 'uNormalMat'), false, mat4.normalMatrix(new Float32Array(9), m.worldMatrix));
    const rep = mat.map?.repeat ?? [1, 1];
    gl.uniform2f(this.loc(p, 'uUvRepeat'), rep[0], rep[1]);
    gl.uniform3f(this.loc(p, 'uCameraPos'), camPos.x, camPos.y, camPos.z);
    gl.uniform1f(this.loc(p, 'uExposure'), this.exposure);

    // Material
    gl.uniform3fv(this.loc(p, 'uColor'), mat.color);
    gl.uniform1f(this.loc(p, 'uOpacity'), mat.opacity);
    gl.uniform1f(this.loc(p, 'uMetalness'), mat.metalness);
    gl.uniform1f(this.loc(p, 'uRoughness'), mat.roughness);
    gl.uniform3f(this.loc(p, 'uEmissive'), mat.emissive[0] * mat.emissiveIntensity, mat.emissive[1] * mat.emissiveIntensity, mat.emissive[2] * mat.emissiveIntensity);
    gl.uniform1f(this.loc(p, 'uAlphaCutoff'), mat.alphaCutoff);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, mat.map ? this.texture(mat.map) : this.white);
    gl.uniform1i(this.loc(p, 'uMap'), 0);

    // Lights
    const dirDir: number[] = [], dirCol: number[] = [];
    let shadowIndex = -1;
    L.dirs.slice(0, S.MAX_DIR).forEach((d: DirectionalLight, i: number) => {
      const v = d.worldPosition().sub(d.target.worldPosition()).normalize();
      dirDir.push(v.x, v.y, v.z);
      dirCol.push(d.color[0] * d.intensity, d.color[1] * d.intensity, d.color[2] * d.intensity);
      if (d === L.shadowLight) shadowIndex = i;
    });
    gl.uniform1i(this.loc(p, 'uNumDir'), dirDir.length / 3);
    if (dirDir.length) { gl.uniform3fv(this.loc(p, 'uDirDir[0]'), dirDir); gl.uniform3fv(this.loc(p, 'uDirColor[0]'), dirCol); }
    const pp: number[] = [], pc: number[] = [], pr: number[] = [];
    L.pts.slice(0, S.MAX_POINT).forEach((l: PointLight) => {
      const v = l.worldPosition(); pp.push(v.x, v.y, v.z);
      pc.push(l.color[0] * l.intensity, l.color[1] * l.intensity, l.color[2] * l.intensity); pr.push(l.range);
    });
    gl.uniform1i(this.loc(p, 'uNumPoint'), pr.length);
    if (pr.length) { gl.uniform3fv(this.loc(p, 'uPointPos[0]'), pp); gl.uniform3fv(this.loc(p, 'uPointColor[0]'), pc); gl.uniform1fv(this.loc(p, 'uPointRange[0]'), pr); }
    const sp: number[] = [], sd: number[] = [], sc: number[] = [], sr: number[] = [], scone: number[] = [];
    L.spots.slice(0, S.MAX_SPOT).forEach((l: SpotLight) => {
      const v = l.worldPosition(); sp.push(v.x, v.y, v.z);
      const dir = l.target.worldPosition().sub(v).normalize(); sd.push(dir.x, dir.y, dir.z);
      sc.push(l.color[0] * l.intensity, l.color[1] * l.intensity, l.color[2] * l.intensity); sr.push(l.range);
      scone.push(Math.cos(l.angle), Math.cos(l.angle * (1 - l.penumbra)));
    });
    gl.uniform1i(this.loc(p, 'uNumSpot'), sr.length);
    if (sr.length) {
      gl.uniform3fv(this.loc(p, 'uSpotPos[0]'), sp); gl.uniform3fv(this.loc(p, 'uSpotDir[0]'), sd);
      gl.uniform3fv(this.loc(p, 'uSpotColor[0]'), sc); gl.uniform1fv(this.loc(p, 'uSpotRange[0]'), sr);
      gl.uniform2fv(this.loc(p, 'uSpotCone[0]'), scone);
    }
    gl.uniform3fv(this.loc(p, 'uHemiSky'), L.hemi.sky);
    gl.uniform3fv(this.loc(p, 'uHemiGround'), L.hemi.ground);
    gl.uniform3fv(this.loc(p, 'uAmbient'), L.ambient);
    gl.uniform1f(this.loc(p, 'uEnvStrength'), scene.envStrength);

    // Shadows
    const receives = m.receiveShadow && shadowIndex >= 0 && this.shadowTex;
    gl.uniform1i(this.loc(p, 'uShadowLight'), receives ? shadowIndex : -1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex ?? null);
    gl.uniform1i(this.loc(p, 'uShadowMap'), 2);
    if (receives) {
      const sl = L.shadowLight as DirectionalLight;
      this.uMat4(p, 'uShadowMat', this.shadowMat);
      gl.uniform2f(this.loc(p, 'uShadowTexel'), 1 / this.shadowSize, 1 / this.shadowSize);
      gl.uniform1f(this.loc(p, 'uShadowBias'), sl.shadow.bias);
      gl.uniform1f(this.loc(p, 'uShadowNormalBias'), sl.shadow.normalBias);
    }

    if (scene.fog) {
      gl.uniform3fv(this.loc(p, 'uFogColor'), scene.fog.color);
      gl.uniform2f(this.loc(p, 'uFogRange'), scene.fog.near, scene.fog.far);
    }
    if (m instanceof SkinnedMesh && m.skeleton) this.bindBones(p, m, 1);

    // State
    if (mat.doubleSided) gl.disable(gl.CULL_FACE);
    else { gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); }
    gl.depthMask(mat.transparent ? false : mat.depthWrite);
    if (mat.transparent) gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    this.drawGeometry(m.geometry, m instanceof InstancedMesh ? m : undefined, mat.wireframe);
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
    gl.drawArrays(l.segments ? gl.LINES : gl.LINE_STRIP, 0, l.geometry.vertexCount);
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
      this.postChain!.run(this.post, hdr.depthTex, camera, this.time);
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
    const version = geo.version * 100000 + (inst?.instanceVersion ?? 0);
    if (g && g.version === version) return g;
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
    attr(2, geo.uv, 2);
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
    g = { vao, buffers, version, count, indexType };
    this.geometries.set(key, g);
    return g;
  }

  private drawGeometry(geo: Geometry, inst: InstancedMesh | undefined, wireframe: boolean): void {
    const gl = this.gl;
    const g = this.gpuGeometry(geo, inst);
    gl.bindVertexArray(g.vao);
    // Defaults for attributes a geometry does not have.
    if (!geo.color) gl.vertexAttrib4f(3, 1, 1, 1, 1);
    if (!geo.normal) gl.vertexAttrib3f(1, 0, 1, 0);
    if (!inst?.instanceColor) gl.vertexAttrib3f(10, 1, 1, 1);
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
