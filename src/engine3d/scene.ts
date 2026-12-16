import type { Finish } from './finish';
/**
 * Roar 3D scene building blocks: nodes, geometry, textures, materials,
 * meshes, lights, cameras and the scene itself.
 * Internal to Roar, but public types refer to some of these (Node3D, Mesh), so they stay in the published types.
 */
import { Euler, Vec3, colorToLinear, mat4, quat, type Mat4, type Quat } from './math';

let nextId = 1;

// =====================================================================
// Node3D — anything with a position in the world
// =====================================================================

export class Node3D {
  readonly id = nextId++;
  name = '';
  readonly position = new Vec3();
  /** Rotation in radians (XYZ order). Used unless useQuaternion is true. */
  readonly rotation = new Euler();
  /** Rotation as a quaternion (models and animations use this). */
  readonly quaternion: Quat = quat.create();
  useQuaternion = false;
  readonly scale = new Vec3(1, 1, 1);
  visible = true;
  castShadow = false;
  receiveShadow = false;
  readonly children: Node3D[] = [];
  parent: Node3D | null = null;
  userData: Record<string, unknown> = {};
  readonly matrix: Mat4 = mat4.create();
  readonly worldMatrix: Mat4 = mat4.create();
  /** Set false to provide matrix yourself. */
  matrixAuto = true;

  add(...nodes: Node3D[]): this {
    for (const n of nodes) {
      for (let p: Node3D | null = this; p; p = p.parent)
        if (p === n) throw RangeError('Cyclic scene graph');
      n.removeFromParent();
      n.parent = this;
      this.children.push(n);
    }
    return this;
  }

  remove(n: Node3D): this {
    const i = this.children.indexOf(n);
    if (i >= 0) { this.children.splice(i, 1); n.parent = null; }
    return this;
  }

  removeFromParent(): this {
    this.parent?.remove(this);
    return this;
  }

  traverse(fn: (n: Node3D) => void): void {
    fn(this);
    for (const c of this.children) c.traverse(fn);
  }

  /** The quaternion this node uses right now. */
  currentQuat(): Quat {
    if (!this.useQuaternion) quat.fromEuler(this.quaternion, this.rotation.x, this.rotation.y, this.rotation.z);
    return this.quaternion;
  }

  updateMatrix(): void {
    if (this.matrixAuto) mat4.compose(this.matrix, this.position, this.currentQuat(), this.scale);
  }

  /** Update this node's world matrix and its children's. */
  updateWorld(parentWorld?: Mat4): void {
    this.updateMatrix();
    if (parentWorld) mat4.multiply(this.worldMatrix, parentWorld, this.matrix);
    else this.worldMatrix.set(this.matrix);
    for (const c of this.children) c.updateWorld(this.worldMatrix);
  }

  /** Make sure world matrices are fresh, all the way from the top. */
  updateWorldFromRoot(): void {
    let top: Node3D = this;
    while (top.parent) top = top.parent;
    top.updateWorld();
  }

  worldPosition(out = new Vec3()): Vec3 {
    const m = this.worldMatrix;
    return out.set(m[12], m[13], m[14]);
  }

  /** Turn so the +Z side faces a point (cameras override this to face with -Z). */
  lookAt(x: number, y: number, z: number): void {
    const pos = this.worldPosition();
    const target = new Vec3(x, y, z);
    this.setRotationFromAxes(target.sub(pos).normalize());
  }

  protected setRotationFromAxes(zAxis: Vec3): void {
    if (zAxis.length() < 1e-9) return;
    let xAxis = new Vec3(0, 1, 0).cross(zAxis);
    if (xAxis.length() < 1e-6) xAxis = new Vec3(1, 0, 0);
    xAxis.normalize();
    const yAxis = zAxis.clone().cross(xAxis);
    const m = new Float32Array([xAxis.x, xAxis.y, xAxis.z, yAxis.x, yAxis.y, yAxis.z, zAxis.x, zAxis.y, zAxis.z]);
    quat.fromRotMat3(this.quaternion, m);
    if (!this.useQuaternion) quat.toEuler(this.quaternion, this.rotation);
  }
}

// =====================================================================
// Geometry
// =====================================================================

export class Geometry {
  position: Float32Array;
  normal?: Float32Array;
  uv?: Float32Array;
  normalUv?: Float32Array;
  /** Keep the common single UV layout compact. */
  textureCoordinates() {
    if (!this.normalUv) return this.uv;
    const data = new Float32Array(this.normalUv.length * 2);
    for (let i = 0; i < this.normalUv.length; i += 2) {
      data[2*i] = this.uv?.[i] ?? 0;
      data[2*i+1] = this.uv?.[i+1] ?? 0;
      data[2*i+2] = this.normalUv[i];
      data[2*i+3] = this.normalUv[i+1];
    }
    return data;
  }
  color?: Float32Array;
  colorSize: 3 | 4 = 3;
  joints?: Uint16Array;
  weights?: Float32Array;
  index?: Uint16Array | Uint32Array;
  /** Increase after changing data, so the GPU copy is refreshed. */
  version = 0;
  min = new Vec3();
  max = new Vec3();
  sphereCenter = new Vec3();
  sphereRadius = 0;
  /** @internal Line list made from triangle edges (for wireframe). */
  edges?: Uint32Array;

  constructor(position: Float32Array, opts: { normal?: Float32Array; uv?: Float32Array; index?: Uint16Array | Uint32Array } = {}) {
    this.position = position;
    this.normal = opts.normal;
    this.uv = opts.uv;
    this.index = opts.index;
    if (!this.normal && this.index) this.computeNormals();
    this.computeBounds();
  }

  get vertexCount(): number { return this.position.length / 3; }

  computeBounds(): void {
    const p = this.position;
    if (!p.length) { this.min.set(0, 0, 0); this.max.set(0, 0, 0); this.sphereCenter.set(0, 0, 0); this.sphereRadius = 0; return; }
    this.min.set(Infinity, Infinity, Infinity);
    this.max.set(-Infinity, -Infinity, -Infinity);
    for (let i = 0; i < p.length; i += 3) {
      this.min.x = Math.min(this.min.x, p[i]); this.max.x = Math.max(this.max.x, p[i]);
      this.min.y = Math.min(this.min.y, p[i + 1]); this.max.y = Math.max(this.max.y, p[i + 1]);
      this.min.z = Math.min(this.min.z, p[i + 2]); this.max.z = Math.max(this.max.z, p[i + 2]);
    }
    this.sphereCenter.set((this.min.x + this.max.x) / 2, (this.min.y + this.max.y) / 2, (this.min.z + this.max.z) / 2);
    let r = 0;
    for (let i = 0; i < p.length; i += 3) {
      r = Math.max(r, Math.hypot(p[i] - this.sphereCenter.x, p[i + 1] - this.sphereCenter.y, p[i + 2] - this.sphereCenter.z));
    }
    this.sphereRadius = r;
  }

  /** Smooth normals from the triangles. */
  computeNormals(): void {
    const p = this.position;
    const n = new Float32Array(p.length);
    const idx = this.index ?? Uint32Array.from({ length: p.length / 3 }, (_, i) => i);
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
      const e1x = p[b] - p[a], e1y = p[b + 1] - p[a + 1], e1z = p[b + 2] - p[a + 2];
      const e2x = p[c] - p[a], e2y = p[c + 1] - p[a + 1], e2z = p[c + 2] - p[a + 2];
      const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      for (const v of [a, b, c]) { n[v] += nx; n[v + 1] += ny; n[v + 2] += nz; }
    }
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
      n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
    }
    this.normal = n;
    this.version++;
  }

  /** Move every point. */
  translate(x: number, y: number, z: number): this {
    const p = this.position;
    for (let i = 0; i < p.length; i += 3) { p[i] += x; p[i + 1] += y; p[i + 2] += z; }
    this.computeBounds();
    this.version++;
    return this;
  }

  /** Rotate every point around the X axis (radians). */
  rotateX(a: number): this {
    const c = Math.cos(a), s = Math.sin(a);
    const rot = (arr?: Float32Array) => {
      if (!arr) return;
      for (let i = 0; i < arr.length; i += 3) {
        const y = arr[i + 1], z = arr[i + 2];
        arr[i + 1] = y * c - z * s;
        arr[i + 2] = y * s + z * c;
      }
    };
    rot(this.position);
    rot(this.normal);
    this.computeBounds();
    this.version++;
    return this;
  }

  /** Put the middle of the shape at 0,0,0. */
  center(): this {
    this.computeBounds();
    return this.translate(-this.sphereCenter.x, -this.sphereCenter.y, -this.sphereCenter.z);
  }

  /** @internal */
  buildEdges(): Uint32Array {
    if (this.edges) return this.edges;
    const idx = this.index ?? Uint32Array.from({ length: this.vertexCount }, (_, i) => i);
    const seen = new Set<string>();
    const out: number[] = [];
    for (let i = 0; i < idx.length; i += 3) {
      for (const [a, b] of [[idx[i], idx[i + 1]], [idx[i + 1], idx[i + 2]], [idx[i + 2], idx[i]]]) {
        const key = a < b ? `${a}_${b}` : `${b}_${a}`;
        if (!seen.has(key)) { seen.add(key); out.push(a, b); }
      }
    }
    return (this.edges = Uint32Array.from(out));
  }
}

// ---------- Shape builders ----------

function build(pos: number[], nor: number[], uv: number[], idx: number[]): Geometry {
  const big = pos.length / 3 > 65535;
  return new Geometry(new Float32Array(pos), {
    normal: new Float32Array(nor),
    uv: new Float32Array(uv),
    index: big ? new Uint32Array(idx) : new Uint16Array(idx),
  });
}

export const shapes = {
  box(w = 1, h = 1, d = 1): Geometry {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
    const face = (o: number[], u: number[], v: number[], n: number[]) => {
      const base = pos.length / 3;
      for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        pos.push(o[0] + u[0] * s + v[0] * t, o[1] + u[1] * s + v[1] * t, o[2] + u[2] * s + v[2] * t);
        nor.push(...n);
        uv.push(s, t);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    const x = w / 2, y = h / 2, z = d / 2;
    face([-x, -y, z], [w, 0, 0], [0, h, 0], [0, 0, 1]);
    face([x, -y, -z], [-w, 0, 0], [0, h, 0], [0, 0, -1]);
    face([x, -y, z], [0, 0, -d], [0, h, 0], [1, 0, 0]);
    face([-x, -y, -z], [0, 0, d], [0, h, 0], [-1, 0, 0]);
    face([-x, y, z], [w, 0, 0], [0, 0, -d], [0, 1, 0]);
    face([-x, -y, -z], [w, 0, 0], [0, 0, d], [0, -1, 0]);
    return build(pos, nor, uv, idx);
  },

  sphere(r = 0.5, wSeg = 32, hSeg = 16): Geometry {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let iy = 0; iy <= hSeg; iy++) {
      const v = iy / hSeg, phi = v * Math.PI;
      for (let ix = 0; ix <= wSeg; ix++) {
        const u = ix / wSeg, th = u * Math.PI * 2;
        const nx = -Math.cos(th) * Math.sin(phi), ny = Math.cos(phi), nz = Math.sin(th) * Math.sin(phi);
        pos.push(nx * r, ny * r, nz * r); nor.push(nx, ny, nz); uv.push(u, 1 - v);
      }
    }
    const row = wSeg + 1;
    for (let iy = 0; iy < hSeg; iy++) for (let ix = 0; ix < wSeg; ix++) {
      const a = iy * row + ix, b = a + row;
      if (iy !== 0) idx.push(a, b, a + 1);
      if (iy !== hSeg - 1) idx.push(a + 1, b, b + 1);
    }
    return build(pos, nor, uv, idx);
  },

  /** Tube; rTop = 0 makes a cone. */
  cylinder(rTop = 0.5, rBottom = 0.5, h = 1, radial = 32, caps = true): Geometry {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
    const slope = (rBottom - rTop) / h;
    for (let iy = 0; iy <= 1; iy++) {
      const r = iy ? rTop : rBottom, y = iy ? h / 2 : -h / 2;
      for (let ix = 0; ix <= radial; ix++) {
        const u = ix / radial, th = u * Math.PI * 2;
        const s = Math.sin(th), c = Math.cos(th);
        pos.push(r * s, y, r * c);
        const n = new Vec3(s, slope, c).normalize();
        nor.push(n.x, n.y, n.z); uv.push(u, iy);
      }
    }
    const row = radial + 1;
    for (let ix = 0; ix < radial; ix++) idx.push(ix, ix + 1, row + ix, ix + 1, row + ix + 1, row + ix);
    if (caps) {
      for (const top of [true, false]) {
        const r = top ? rTop : rBottom;
        if (r <= 0) continue;
        const y = top ? h / 2 : -h / 2, ny = top ? 1 : -1;
        const centre = pos.length / 3;
        pos.push(0, y, 0); nor.push(0, ny, 0); uv.push(0.5, 0.5);
        for (let ix = 0; ix <= radial; ix++) {
          const th = (ix / radial) * Math.PI * 2;
          pos.push(r * Math.sin(th), y, r * Math.cos(th)); nor.push(0, ny, 0);
          uv.push(Math.sin(th) * 0.5 + 0.5, Math.cos(th) * 0.5 + 0.5);
        }
        for (let ix = 0; ix < radial; ix++) {
          const a = centre + 1 + ix, b = a + 1;
          if (top) idx.push(centre, a, b); else idx.push(centre, b, a);
        }
      }
    }
    return build(pos, nor, uv, idx);
  },

  /** A pill: a tube of `length` with half-balls on both ends. */
  capsule(r = 0.4, length = 1, capSeg = 8, radial = 16): Geometry {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
    const rings = capSeg * 2 + 2;
    for (let i = 0; i < rings; i++) {
      // Top half-ball, then bottom half-ball (the tube is the gap between them).
      const top = i <= capSeg;
      const k = top ? i / capSeg : (i - capSeg - 1) / capSeg;
      const phi = top ? k * (Math.PI / 2) : Math.PI / 2 + k * (Math.PI / 2);
      const y = Math.cos(phi) * r + (top ? length / 2 : -length / 2);
      const rr = Math.sin(phi) * r;
      for (let j = 0; j <= radial; j++) {
        const th = (j / radial) * Math.PI * 2;
        const nx = Math.sin(th) * Math.sin(phi), ny = Math.cos(phi), nz = Math.cos(th) * Math.sin(phi);
        pos.push(Math.sin(th) * rr, y, Math.cos(th) * rr); nor.push(nx, ny, nz); uv.push(j / radial, 1 - i / (rings - 1));
      }
    }
    const row = radial + 1;
    for (let i = 0; i < rings - 1; i++) for (let j = 0; j < radial; j++) {
      const a = i * row + j, b = a + row;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    return build(pos, nor, uv, idx);
  },

  torus(R = 0.6, tube = 0.15, radialSeg = 16, tubularSeg = 48): Geometry {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let j = 0; j <= radialSeg; j++) {
      for (let i = 0; i <= tubularSeg; i++) {
        const u = (i / tubularSeg) * Math.PI * 2, v = (j / radialSeg) * Math.PI * 2;
        const cx = Math.cos(u) * R, cy = Math.sin(u) * R;
        const x = (R + tube * Math.cos(v)) * Math.cos(u), y = (R + tube * Math.cos(v)) * Math.sin(u), z = tube * Math.sin(v);
        pos.push(x, y, z);
        const n = new Vec3(x - cx, y - cy, z).normalize();
        nor.push(n.x, n.y, n.z); uv.push(i / tubularSeg, j / radialSeg);
      }
    }
    const row = tubularSeg + 1;
    for (let j = 1; j <= radialSeg; j++) for (let i = 1; i <= tubularSeg; i++) {
      const a = row * j + i - 1, b = row * (j - 1) + i - 1, c = row * (j - 1) + i, d = row * j + i;
      idx.push(a, b, d, b, c, d);
    }
    return build(pos, nor, uv, idx);
  },

  /** A flat rectangle facing +Z. */
  plane(w = 1, h = 1, segW = 1, segH = 1): Geometry {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let iy = 0; iy <= segH; iy++) for (let ix = 0; ix <= segW; ix++) {
      pos.push((ix / segW - 0.5) * w, (0.5 - iy / segH) * h, 0); nor.push(0, 0, 1); uv.push(ix / segW, 1 - iy / segH);
    }
    const row = segW + 1;
    for (let iy = 0; iy < segH; iy++) for (let ix = 0; ix < segW; ix++) {
      const a = iy * row + ix, b = a + row;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    return build(pos, nor, uv, idx);
  },
};

// =====================================================================
// Textures
// =====================================================================

type Source = HTMLImageElement | HTMLCanvasElement | ImageBitmap | OffscreenCanvas;

export class Texture {
  source: Source | null = null;
  /** Colour pictures are sRGB; data pictures (normals...) are not. */
  srgb = true;
  flipY = true;
  repeat: [number, number] = [1, 1];
  wrap: 'repeat' | 'clamp' = 'repeat';
  version = 0;
  ready: Promise<void>;
  private resolve!: () => void;

  constructor(source?: Source) {
    this.ready = new Promise((r) => (this.resolve = r));
    if (source) this.setSource(source);
  }

  setSource(source: Source): void {
    this.source = source;
    this.version++;
    this.resolve();
  }

  static fromUrl(url: string): Texture {
    const t = new Texture();
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => t.setSource(img);
    img.onerror = () => console.warn(`[Roar.js] Could not load picture: ${url.slice(0, 80)}`);
    img.src = url;
    return t;
  }
}

// =====================================================================
// Materials
// =====================================================================

export interface MeshShader {
  readonly key: string;
  vertex(source: string): string;
  fragment(source: string): string;
  webgpu(source: string): string;
}
export class StandardMaterial {
  meshShader?: MeshShader;
  finish?: Required<Finish>;
  attenuationColor: [number,number,number] = [1,1,1];
  attenuationDistance = Infinity;
  transmissionTint() {
    const power = (this.finish?.thickness ?? 0) / this.attenuationDistance;
    return this.attenuationColor.map(c => c ** power);
  }
  /** Linear green channel scales volume thickness using the base UV layout. */
  thicknessMap: Texture | null = null;
  /** Linear occlusion, roughness and metalness in RGB. */
  ormMap: Texture | null = null;
  normalMap: Texture | null = null;
  get refractive(): boolean {
    return this.kind === 'standard' && !this.unlit && !!this.finish?.transmission && !!this.finish.thickness;
  }
  get blended(): boolean { return this.transparent || (!this.unlit && !!this.finish?.transmission); }
  /** standard = lit surface; mirror and water reflect the world (see Reflector). */
  kind: 'standard' | 'mirror' | 'water' | 'flame' = 'standard';
  /** Dirt, scuffs and dull spots (0–1). */
  wear = 0;
  /** Patches of rust (0–1). */
  rust = 0;
  /** water: wave height (0 = flat). */
  waves = 1;
  color: [number, number, number] = [1, 1, 1];
  map: Texture | null = null;
  metalness = 0;
  roughness = 0.6;
  emissive: [number, number, number] = [0, 0, 0];
  emissiveIntensity = 1;
  opacity = 1;
  transparent = false;
  wireframe = false;
  unlit = false;
  vertexColors = false;
  doubleSided = false;
  /** Bend in the wind (metres at the top of the model; grass and plants). 0 = still. */
  sway = 0;
  depthWrite = true;
  /** false = always drawn on top (gizmos, outlines in an editor). */
  depthTest = true;
  alphaCutoff = 0;

  setColor(c: number | string): this { this.color = colorToLinear(c); return this; }
  setEmissive(c: number | string): this { this.emissive = colorToLinear(c); return this; }
}

export class PointsMaterial {
  color: [number, number, number] = [1, 1, 1];
  size = 0.1;
  opacity = 1;
  additive = false;
  transparent = true;
}

export class SpriteMaterial {
  map: Texture | null = null;
  color: [number, number, number] = [1, 1, 1];
  opacity = 1;
  transparent = true;
}

export class LineMaterial {
  color: [number, number, number] = [1, 1, 1];
  opacity = 1;
  transparent = false;
  /** false = always drawn on top (skeleton views, helpers). */
  depthTest = true;
}

// =====================================================================
// Drawable objects
// =====================================================================

export class Mesh extends Node3D {
  /** Mirror custom vertex displacement on a private XYZ copy for motion and light transport. */
  deformPose?: (positions: Float32Array) => void;
  indirect?: number[];
  constructor(public geometry: Geometry, public material: StandardMaterial) { super(); }
}

export class InstancedMesh extends Mesh {
  readonly instanceMatrix: Float32Array;
  instanceColor: Float32Array | null = null;
  instanceVersion = 0;
  constructor(geometry: Geometry, material: StandardMaterial, public count: number) {
    super(geometry, material);
    this.instanceMatrix = new Float32Array(count * 16);
    for (let i = 0; i < count; i++) this.instanceMatrix.set(mat4.create(), i * 16);
  }
  setMatrixAt(i: number, m: Mat4): void {
    if (!Number.isInteger(i) || i < 0 || i >= this.count || m.length !== 16 || !m.every(Number.isFinite))
      throw RangeError('Invalid instance matrix');
    this.instanceMatrix.set(m, i * 16);
    this.instanceVersion++;
  }
  setColorAt(i: number, c: number | string): void {
    if (!this.instanceColor) this.instanceColor = new Float32Array(this.count * 3).fill(1);
    this.instanceColor.set(colorToLinear(c), i * 3);
    this.instanceVersion++;
  }
}

/** Bones and their "bind pose" for a skinned mesh. */
export class Skeleton {
  readonly boneMatrices: Float32Array;
  constructor(public bones: Node3D[], public inverseBind: Mat4[]) {
    this.boneMatrices = new Float32Array(bones.length * 16);
  }
  /** @internal Work out the current bone matrices for a mesh. */
  update(meshWorld: Mat4): void {
    const inv = mat4.invert(new Float32Array(16), meshWorld) ?? mat4.create();
    const tmp = new Float32Array(16);
    this.bones.forEach((b, i) => {
      mat4.multiply(tmp, b.worldMatrix, this.inverseBind[i]);
      mat4.multiply(tmp, inv, tmp);
      this.boneMatrices.set(tmp, i * 16);
    });
  }
}

export class SkinnedMesh extends Mesh {
  skeleton!: Skeleton;
}

export class Points extends Node3D {
  constructor(public geometry: Geometry, public material: PointsMaterial) { super(); }
}

export class Sprite extends Node3D {
  constructor(public material: SpriteMaterial) { super(); }
}

export class Line extends Node3D {
  constructor(public geometry: Geometry, public material: LineMaterial, public segments = false) { super(); }
}

// =====================================================================
// Lights
// =====================================================================

export class Light extends Node3D {
  color: [number, number, number];
  constructor(color: number | string, public intensity: number) {
    super();
    this.color = colorToLinear(color);
  }
}

export class AmbientLight extends Light {}

export class HemisphereLight extends Light {
  groundColor: [number, number, number];
  constructor(sky: number | string, ground: number | string, intensity: number) {
    super(sky, intensity);
    this.groundColor = colorToLinear(ground);
  }
}

export class DirectionalLight extends Light {
  target = new Node3D();
  shadow = { cascades: false, strength: 1, softness: 1, area: 25, mapSize: 2048, bias: -0.0005, normalBias: 0.02, near: 0.5, far: 200 };
}

export class PointLight extends Light {
  /** Full local X and Z edge lengths of a downward rectangular emitter. */
  panel?: [number,number];
  panelEdges() {
    const m=this.worldMatrix,[u,v]=this.panel??[0,0];
    return [m[0]*u,m[1]*u,m[2]*u,m[8]*v,m[9]*v,m[10]*v];
  }
  /** Shadows in every direction (one bulb at a time casts them). */
  shadow = { mapSize: 512, bias: 0.015, near: 0.1 };
  constructor(color: number | string, intensity: number, public range = 20) { super(color, intensity); }
}

export class SpotLight extends Light {
  target = new Node3D();
  angle = Math.PI / 6;
  penumbra = 0.4;
  constructor(color: number | string, intensity: number, public range = 0) { super(color, intensity); }
}

// =====================================================================
// Camera and scene
// =====================================================================

export class Camera extends Node3D {
  fov = 60;
  near = 0.1;
  far = 2000;
  readonly view: Mat4 = mat4.create();
  readonly projection: Mat4 = mat4.create();
  /** @internal true when something else (a VR headset) sets the matrices directly */
  manual = false;

  constructor(public aspect = 1) { super(); }

  /** Cameras look along their -Z side. */
  lookAt(x: number, y: number, z: number): void {
    const pos = this.worldPosition();
    this.setRotationFromAxes(pos.sub(new Vec3(x, y, z)).normalize());
  }

  updateProjection(): void {
    mat4.perspective(this.projection, this.fov * (Math.PI / 180), this.aspect, this.near, this.far);
  }

  /** @internal */
  updateView(): void {
    mat4.invert(this.view, this.worldMatrix);
  }
}

export class Scene extends Node3D {
  updateIndirect?: () => void;
  background: [number, number, number] | null = null;
  fog: { color: [number, number, number]; near: number; far: number } | null = null;
  /** Soft "room" reflections strength (0 = off). */
  reflectionTurns = 0;
  envStrength = 0;
  /** A painted sky (sun, haze, clouds); the renderer bakes it into a 360° picture. */
  sky: SkySettings | null = null;
  /** A 360° photo (equirectangular) as the sky. */
  skyPicture: Texture | null = null;
  /** Show the sky / sky picture behind everything (false = only use it for reflections and light). */
  skyBackground = true;
}

export interface SkySettings {
  /** Direction towards the sun (normalised). */
  sun: [number, number, number];
  clouds: number;
  haze: number;
  brightness: number;
  /** Dark storm clouds (0–1). */
  storm: number;
  /** Lightning flash brightness right now (0 = none). */
  flash: number;
  /** Cloud drift speed. */
  wind: number;
  /** Real 3D cloud volumes (heavier to draw; best for film shots). */
  volume?: boolean;
  /** How dark the drifting cloud shadows on the ground are (0 = none, 1 = strong). */
  shadows?: number;
  /** Change this to bake the sky again. */
  version: number;
}
