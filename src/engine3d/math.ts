/**
 * Roar 3D maths: vectors, 4x4 matrices and quaternions.
 * Matrices are column-major Float32Arrays (the layout WebGL expects).
 * Internal to Roar, but some public types (an actor's position, rotation and scale) use these classes, so their
 * declarations stay in the published types (no stripping tag here: it removed them and broke strict type checks).
 */

export type Mat4 = Float32Array;
export type Quat = Float32Array; // x, y, z, w

export class Vec3 {
  constructor(public x = 0, public y = 0, public z = 0) {}
  set(x: number, y: number, z: number): this { this.x = x; this.y = y; this.z = z; return this; }
  copy(v: { x: number; y: number; z: number }): this { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  clone(): Vec3 { return new Vec3(this.x, this.y, this.z); }
  setScalar(s: number): this { this.x = this.y = this.z = s; return this; }
  add(v: Vec3): this { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  sub(v: Vec3): this { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  scale(s: number): this { this.x *= s; this.y *= s; this.z *= s; return this; }
  dot(v: Vec3): number { return this.x * v.x + this.y * v.y + this.z * v.z; }
  length(): number { return Math.hypot(this.x, this.y, this.z); }
  normalize(): this { const l = this.length() || 1; return this.scale(1 / l); }
  distanceTo(v: { x: number; y: number; z: number }): number { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); }
  lerp(v: Vec3, t: number): this { this.x += (v.x - this.x) * t; this.y += (v.y - this.y) * t; this.z += (v.z - this.z) * t; return this; }
  cross(v: Vec3): this {
    const { x, y, z } = this;
    return this.set(y * v.z - z * v.y, z * v.x - x * v.z, x * v.y - y * v.x);
  }
  applyMat4(m: Mat4): this {
    const { x, y, z } = this;
    const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1;
    return this.set((m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w);
  }
  /** Direction only (ignores translation). */
  applyMat4Dir(m: Mat4): this {
    const { x, y, z } = this;
    return this.set(m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z);
  }
}

/** Rotation angles in RADIANS, applied in X then Y then Z order. */
export class Euler {
  constructor(public x = 0, public y = 0, public z = 0) {}
  set(x: number, y: number, z: number): this { this.x = x; this.y = y; this.z = z; return this; }
}

// ---------- Mat4 ----------

export const mat4 = {
  create(): Mat4 { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; },
  identity(out: Mat4): Mat4 { out.fill(0); out[0] = out[5] = out[10] = out[15] = 1; return out; },
  copy(out: Mat4, a: Mat4): Mat4 { out.set(a); return out; },

  multiply(out: Mat4, a: Mat4, b: Mat4): Mat4 {
    const r = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let row = 0; row < 4; row++) {
        r[c * 4 + row] = a[row] * b[c * 4] + a[4 + row] * b[c * 4 + 1] + a[8 + row] * b[c * 4 + 2] + a[12 + row] * b[c * 4 + 3];
      }
    }
    out.set(r);
    return out;
  },

  invert(out: Mat4, m: Mat4): Mat4 | null {
    const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
    const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
    const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
    const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10;
    const b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30;
    const b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return null;
    det = 1 / det;
    out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
    out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
    out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
    out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
    out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
    out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
    out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
    out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
    out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return out;
  },

  perspective(out: Mat4, fovYRad: number, aspect: number, near: number, far: number): Mat4 {
    const f = 1 / Math.tan(fovYRad / 2);
    out.fill(0);
    out[0] = f / aspect;
    out[5] = f;
    out[10] = (far + near) / (near - far);
    out[11] = -1;
    out[14] = (2 * far * near) / (near - far);
    return out;
  },

  ortho(out: Mat4, l: number, r: number, b: number, t: number, n: number, f: number): Mat4 {
    out.fill(0);
    out[0] = 2 / (r - l);
    out[5] = 2 / (t - b);
    out[10] = -2 / (f - n);
    out[12] = -(r + l) / (r - l);
    out[13] = -(t + b) / (t - b);
    out[14] = -(f + n) / (f - n);
    out[15] = 1;
    return out;
  },

  /** A view matrix looking from eye to target. */
  lookAt(out: Mat4, eye: Vec3, target: Vec3, up = new Vec3(0, 1, 0)): Mat4 {
    const z = eye.clone().sub(target).normalize();
    if (z.length() === 0) z.set(0, 0, 1);
    let x = up.clone().cross(z);
    if (x.length() < 1e-6) x = new Vec3(1, 0, 0);
    x.normalize();
    const y = z.clone().cross(x);
    out[0] = x.x; out[1] = y.x; out[2] = z.x; out[3] = 0;
    out[4] = x.y; out[5] = y.y; out[6] = z.y; out[7] = 0;
    out[8] = x.z; out[9] = y.z; out[10] = z.z; out[11] = 0;
    out[12] = -x.dot(eye); out[13] = -y.dot(eye); out[14] = -z.dot(eye); out[15] = 1;
    return out;
  },

  /** Build a matrix from position, rotation (quaternion) and scale. */
  compose(out: Mat4, p: Vec3, q: Quat, s: Vec3): Mat4 {
    const [x, y, z, w] = q;
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;
    out[0] = (1 - (yy + zz)) * s.x; out[1] = (xy + wz) * s.x; out[2] = (xz - wy) * s.x; out[3] = 0;
    out[4] = (xy - wz) * s.y; out[5] = (1 - (xx + zz)) * s.y; out[6] = (yz + wx) * s.y; out[7] = 0;
    out[8] = (xz + wy) * s.z; out[9] = (yz - wx) * s.z; out[10] = (1 - (xx + yy)) * s.z; out[11] = 0;
    out[12] = p.x; out[13] = p.y; out[14] = p.z; out[15] = 1;
    return out;
  },

  /** Split a matrix into position, rotation and scale. */
  decompose(m: Mat4, p: Vec3, q: Quat, s: Vec3): void {
    let sx = Math.hypot(m[0], m[1], m[2]);
    const sy = Math.hypot(m[4], m[5], m[6]);
    const sz = Math.hypot(m[8], m[9], m[10]);
    const det = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
    if (det < 0) sx = -sx;
    p.set(m[12], m[13], m[14]);
    s.set(sx, sy, sz);
    const r = new Float32Array([m[0] / sx, m[1] / sx, m[2] / sx, m[4] / sy, m[5] / sy, m[6] / sy, m[8] / sz, m[9] / sz, m[10] / sz]);
    quat.fromRotMat3(q, r);
  },

  /** The 3x3 "normal matrix" (inverse transpose of the upper-left part). */
  normalMatrix(out: Float32Array, m: Mat4): Float32Array {
    const inv = mat4.invert(new Float32Array(16), m) ?? mat4.create();
    out[0] = inv[0]; out[1] = inv[4]; out[2] = inv[8];
    out[3] = inv[1]; out[4] = inv[5]; out[5] = inv[9];
    out[6] = inv[2]; out[7] = inv[6]; out[8] = inv[10];
    return out;
  },
};

// ---------- Quaternions ----------

export const quat = {
  create(): Quat { return new Float32Array([0, 0, 0, 1]); },

  /** From Euler angles (radians), XYZ order. */
  fromEuler(out: Quat, x: number, y: number, z: number): Quat {
    const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2);
    const s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
    out[0] = s1 * c2 * c3 + c1 * s2 * s3;
    out[1] = c1 * s2 * c3 - s1 * c2 * s3;
    out[2] = c1 * c2 * s3 + s1 * s2 * c3;
    out[3] = c1 * c2 * c3 - s1 * s2 * s3;
    return out;
  },

  /** Back to Euler angles (radians), XYZ order. */
  toEuler(q: Quat, e: Euler): Euler {
    const [x, y, z, w] = q;
    const m11 = 1 - 2 * (y * y + z * z), m12 = 2 * (x * y - w * z), m13 = 2 * (x * z + w * y);
    const m22 = 1 - 2 * (x * x + z * z), m23 = 2 * (y * z - w * x);
    const m32 = 2 * (y * z + w * x), m33 = 1 - 2 * (x * x + y * y);
    e.y = Math.asin(Math.max(-1, Math.min(1, m13)));
    if (Math.abs(m13) < 0.9999999) {
      e.x = Math.atan2(-m23, m33);
      e.z = Math.atan2(-m12, m11);
    } else {
      e.x = Math.atan2(m32, m22);
      e.z = 0;
    }
    return e;
  },

  fromAxisAngle(out: Quat, axis: Vec3, angle: number): Quat {
    const s = Math.sin(angle / 2);
    out[0] = axis.x * s; out[1] = axis.y * s; out[2] = axis.z * s; out[3] = Math.cos(angle / 2);
    return out;
  },

  /** From a 3x3 rotation matrix stored column-major. */
  fromRotMat3(out: Quat, m: Float32Array): Quat {
    const m11 = m[0], m12 = m[3], m13 = m[6], m21 = m[1], m22 = m[4], m23 = m[7], m31 = m[2], m32 = m[5], m33 = m[8];
    const tr = m11 + m22 + m33;
    if (tr > 0) {
      const s = 0.5 / Math.sqrt(tr + 1);
      out[3] = 0.25 / s; out[0] = (m32 - m23) * s; out[1] = (m13 - m31) * s; out[2] = (m21 - m12) * s;
    } else if (m11 > m22 && m11 > m33) {
      const s = 2 * Math.sqrt(1 + m11 - m22 - m33);
      out[3] = (m32 - m23) / s; out[0] = 0.25 * s; out[1] = (m12 + m21) / s; out[2] = (m13 + m31) / s;
    } else if (m22 > m33) {
      const s = 2 * Math.sqrt(1 + m22 - m11 - m33);
      out[3] = (m13 - m31) / s; out[0] = (m12 + m21) / s; out[1] = 0.25 * s; out[2] = (m23 + m32) / s;
    } else {
      const s = 2 * Math.sqrt(1 + m33 - m11 - m22);
      out[3] = (m21 - m12) / s; out[0] = (m13 + m31) / s; out[1] = (m23 + m32) / s; out[2] = 0.25 * s;
    }
    return out;
  },

  /** Smooth rotation between a and b (t = 0..1). */
  slerp(out: Quat, a: Quat, b: Quat, t: number): Quat {
    let [bx, by, bz, bw] = b;
    let cos = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
    if (cos < 0) { cos = -cos; bx = -bx; by = -by; bz = -bz; bw = -bw; }
    let k0: number, k1: number;
    if (cos > 0.9995) { k0 = 1 - t; k1 = t; }
    else {
      const sin = Math.sqrt(1 - cos * cos);
      const ang = Math.atan2(sin, cos);
      k0 = Math.sin((1 - t) * ang) / sin;
      k1 = Math.sin(t * ang) / sin;
    }
    out[0] = a[0] * k0 + bx * k1; out[1] = a[1] * k0 + by * k1; out[2] = a[2] * k0 + bz * k1; out[3] = a[3] * k0 + bw * k1;
    return quat.normalize(out, out);
  },

  normalize(out: Quat, q: Quat): Quat {
    const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
    out[0] = q[0] / l; out[1] = q[1] / l; out[2] = q[2] / l; out[3] = q[3] / l;
    return out;
  },
};

// ---------- Colour ----------

/** Turn '#ff8800', 'orange'-free hex or 0xff8800 into LINEAR red/green/blue (0..1). */
export function colorToLinear(c: number | string): [number, number, number] {
  let hex: number;
  if (typeof c === 'number') hex = c;
  else {
    let s = c.trim().replace('#', '');
    if (s.length === 3) s = s.split('').map((ch) => ch + ch).join('');
    hex = parseInt(s.slice(0, 6), 16) || 0;
  }
  const lin = (v: number) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return [lin((hex >> 16) & 255), lin((hex >> 8) & 255), lin(hex & 255)];
}

export const DEG = Math.PI / 180;
