/**
 * Screen effects for Roar's own 3D renderer: a chain of small full-screen shaders that run after the
 * scene is drawn (and after the glow). Downloaded the first time a game switches an effect on.
 * The order is fixed so the result never depends on the order effects were switched on.
 * @internal
 */
import type { Camera, Mesh } from './scene';
import { QUAD_VS } from './shaders';

export interface PostTarget { fbo: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number; }
export interface PostProgram { prog: WebGLProgram; uniforms: Map<string, WebGLUniformLocation | null>; }

/** What the renderer lends to the effects. */
export interface PostHost {
  gl: WebGL2RenderingContext;
  program(kind: string, vs: string, fs: string, defines: string[]): PostProgram;
  loc(p: PostProgram, name: string): WebGLUniformLocation | null;
  bindTex(p: PostProgram, name: string, tex: WebGLTexture, unit: number): void;
  makeTarget(w: number, h: number, ldr?: boolean): PostTarget;
  deleteTarget(t: PostTarget): void;
  bindQuad(): void;
  /** Draw these meshes as solid white into a target (for outlines). */
  drawMask(meshes: Mesh[], camera: Camera, target: PostTarget): void;
}

import { ORDER, GRADES, type PostName, type PostOptions } from './postinfo';
export { ORDER, GRADES };
export type { PostName, PostOptions };

function mulMat(a: ArrayLike<number>, b: ArrayLike<number>): Float32Array {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let v = 0;
    for (let k = 0; k < 4; k++) v += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = v;
  }
  return o;
}
function invert(m: Float32Array): Float32Array {
  const inv = new Float32Array(16);
  const a = m;
  inv[0] = a[5]*a[10]*a[15]-a[5]*a[11]*a[14]-a[9]*a[6]*a[15]+a[9]*a[7]*a[14]+a[13]*a[6]*a[11]-a[13]*a[7]*a[10];
  inv[4] = -a[4]*a[10]*a[15]+a[4]*a[11]*a[14]+a[8]*a[6]*a[15]-a[8]*a[7]*a[14]-a[12]*a[6]*a[11]+a[12]*a[7]*a[10];
  inv[8] = a[4]*a[9]*a[15]-a[4]*a[11]*a[13]-a[8]*a[5]*a[15]+a[8]*a[7]*a[13]+a[12]*a[5]*a[11]-a[12]*a[7]*a[9];
  inv[12] = -a[4]*a[9]*a[14]+a[4]*a[10]*a[13]+a[8]*a[5]*a[14]-a[8]*a[6]*a[13]-a[12]*a[5]*a[10]+a[12]*a[6]*a[9];
  inv[1] = -a[1]*a[10]*a[15]+a[1]*a[11]*a[14]+a[9]*a[2]*a[15]-a[9]*a[3]*a[14]-a[13]*a[2]*a[11]+a[13]*a[3]*a[10];
  inv[5] = a[0]*a[10]*a[15]-a[0]*a[11]*a[14]-a[8]*a[2]*a[15]+a[8]*a[3]*a[14]+a[12]*a[2]*a[11]-a[12]*a[3]*a[10];
  inv[9] = -a[0]*a[9]*a[15]+a[0]*a[11]*a[13]+a[8]*a[1]*a[15]-a[8]*a[3]*a[13]-a[12]*a[1]*a[11]+a[12]*a[3]*a[9];
  inv[13] = a[0]*a[9]*a[14]-a[0]*a[10]*a[13]-a[8]*a[1]*a[14]+a[8]*a[2]*a[13]+a[12]*a[1]*a[10]-a[12]*a[2]*a[9];
  inv[2] = a[1]*a[6]*a[15]-a[1]*a[7]*a[14]-a[5]*a[2]*a[15]+a[5]*a[3]*a[14]+a[13]*a[2]*a[7]-a[13]*a[3]*a[6];
  inv[6] = -a[0]*a[6]*a[15]+a[0]*a[7]*a[14]+a[4]*a[2]*a[15]-a[4]*a[3]*a[14]-a[12]*a[2]*a[7]+a[12]*a[3]*a[6];
  inv[10] = a[0]*a[5]*a[15]-a[0]*a[7]*a[13]-a[4]*a[1]*a[15]+a[4]*a[3]*a[13]+a[12]*a[1]*a[7]-a[12]*a[3]*a[5];
  inv[14] = -a[0]*a[5]*a[14]+a[0]*a[6]*a[13]+a[4]*a[1]*a[14]-a[4]*a[2]*a[13]-a[12]*a[1]*a[6]+a[12]*a[2]*a[5];
  inv[3] = -a[1]*a[6]*a[11]+a[1]*a[7]*a[10]+a[5]*a[2]*a[11]-a[5]*a[3]*a[10]-a[9]*a[2]*a[7]+a[9]*a[3]*a[6];
  inv[7] = a[0]*a[6]*a[11]-a[0]*a[7]*a[10]-a[4]*a[2]*a[11]+a[4]*a[3]*a[10]+a[8]*a[2]*a[7]-a[8]*a[3]*a[6];
  inv[11] = -a[0]*a[5]*a[11]+a[0]*a[7]*a[9]+a[4]*a[1]*a[11]-a[4]*a[3]*a[9]-a[8]*a[1]*a[7]+a[8]*a[3]*a[5];
  inv[15] = a[0]*a[5]*a[10]-a[0]*a[6]*a[9]-a[4]*a[1]*a[10]+a[4]*a[2]*a[9]+a[8]*a[1]*a[6]-a[8]*a[2]*a[5];
  const det = a[0]*inv[0]+a[1]*inv[4]+a[2]*inv[8]+a[3]*inv[12];
  const k = det ? 1 / det : 0;
  for (let i = 0; i < 16; i++) inv[i] *= k;
  return inv;
}

const HEAD = /* glsl */ `
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uRes;      // size in pixels
uniform float uTime;
uniform float uStrength;
out vec4 outColor;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
`;

const DEPTH = /* glsl */ `
uniform highp sampler2D uDepth;
uniform float uNear;
uniform float uFar;
float linearDepth(vec2 uv) {
  float z = texture(uDepth, uv).r * 2.0 - 1.0;
  return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear));
}
`;

const FS: Record<PostName | 'copy', string> = {
  // Reconstruct view-space normals from the closer neighbours to avoid crossing silhouettes.
  ssr: HEAD + DEPTH + /* glsl */ `
uniform vec2 uLens;
uniform float uReach;
vec3 pointAt(vec2 uv) {
  return vec3((uv*2.0-1.0)/uLens,1.0)*linearDepth(uv);
}
vec3 slope(vec3 p,vec2 offset) {
  vec3 a = pointAt(vUv+offset)-p, b = p-pointAt(vUv-offset);
  return abs(a.z)<abs(b.z) ? a : b;
}
void main() {
  vec3 p = pointAt(vUv);
  outColor = texture(uTex,vUv);
  if (p.z>=uFar*0.99 || uStrength<=0.0) return;
  vec3 n = cross(slope(p,vec2(1.0/uRes.x,0.0)),slope(p,vec2(0.0,1.0/uRes.y)));
  if (dot(n,n)<1e-20) return;
  vec3 ray = reflect(normalize(p),normalize(n));
  float prev = 0.0;
  for (int i=1;i<=32;i++) {
    float t = float(i)/32.0;
    float dist = uReach*t*t;
    vec3 hit = p+ray*dist;
    if (hit.z<=uNear) break;
    vec2 uv = (hit.xy*uLens/hit.z+1.0)*0.5;
    vec2 edge = min(uv,1.0-uv);
    if (min(edge.x,edge.y)<=0.0) break;
    float gap = hit.z-linearDepth(uv);
    if (gap>0.0 && prev<0.0 && gap<0.03+uReach*t/16.0) {
      // Binary refinement between the last free sample and the hit.
      float lo = uReach * pow(float(i-1)/32.0,2.0), hi = dist;
      for(int j=0;j<4;j++){
        float mid=(lo+hi)*0.5;
        vec3 probe=p+ray*mid;
        vec2 q=(probe.xy*uLens/probe.z+1.0)*0.5;
        if(probe.z>linearDepth(q)){hi=mid;uv=q;}else{lo=mid;}
      }
      float fade = smoothstep(0.0,0.08,min(edge.x,edge.y))*(1.0-t*t);
      outColor.rgb = mix(outColor.rgb,textureLod(uTex,uv,0.0).rgb,uStrength*fade);
      break;
    }
    prev = gap;
  }
}`,

  // Soft shadows in corners and creases, worked out from the depth picture.
  ao: HEAD + DEPTH + /* glsl */ `
uniform float uRadius;
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  float d = linearDepth(vUv);
  if (d > uFar * 0.99) { outColor = vec4(c, 1.0); return; }
  float occ = 0.0;
  float r = uRadius * 40.0 / max(d, 0.5);           // nearer things get a wider ring
  float a = hash(vUv * uRes) * 6.2831;
  for (int i = 0; i < 12; i++) {
    float t = (float(i) + 0.5) / 12.0;
    float ang = a + float(i) * 2.399963;            // golden angle
    vec2 off = vec2(cos(ang), sin(ang)) * r * sqrt(t) / uRes;
    float s = linearDepth(vUv + off);
    float diff = d - s;                              // the sample is in front of us
    occ += smoothstep(0.02, 0.2, diff) * (1.0 - smoothstep(uRadius * 0.5, uRadius * 2.0, diff));
  }
  occ /= 12.0;
  outColor = vec4(c * (1.0 - occ * uStrength), 1.0);
}`,

  // Depth of field: sharp at one distance, softer further away from it.
  focus: HEAD + DEPTH + /* glsl */ `
uniform float uFocus;
uniform float uBlur;
uniform float uOval;
float coc(vec2 uv) { float d = linearDepth(uv); return clamp(abs(d - uFocus) / max(d, 0.001), 0.0, 1.0); }
void main() {
  float c0 = coc(vUv);
  float maxR = uBlur * 12.0;
  vec3 sum = texture(uTex, vUv).rgb;
  float wsum = 1.0;
  for (int i = 0; i < 32; i++) {
    float t = (float(i) + 0.5) / 32.0;
    float ang = float(i) * 2.399963;
    vec2 off = vec2(cos(ang), sin(ang) * uOval) * sqrt(t) * maxR * c0 / uRes;
    vec2 uv = vUv + off;
    float w = smoothstep(0.0, 0.2, coc(uv) + 0.05);   // keep sharp things from bleeding into the blur
    sum += texture(uTex, uv).rgb * w;
    wsum += w;
  }
  outColor = vec4(sum / wsum, 1.0);
}`,

  // Shafts of sunlight that stream out from behind things (from the sky around the sun).
  godRays: HEAD + DEPTH + /* glsl */ `
uniform vec2 uSunUv;
uniform float uSunOn;
uniform vec3 uSunColor;
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  if (uSunOn < 0.5) { outColor = vec4(c, 1.0); return; }
  vec2 delta = (vUv - uSunUv) / 48.0 * 0.85;
  vec2 uv = vUv;
  float decay = 1.0, light = 0.0;
  for (int i = 0; i < 48; i++) {
    uv -= delta;
    float sky = step(0.9999, texture(uDepth, clamp(uv, 0.0, 1.0)).r);
    vec3 s = texture(uTex, clamp(uv, 0.0, 1.0)).rgb;
    light += sky * max(dot(s, vec3(0.333)) - 0.45, 0.0) * decay;
    decay *= 0.955;
  }
  float fade = 1.0 - smoothstep(0.4, 1.2, length((vUv - uSunUv) * vec2(uRes.x / uRes.y, 1.0)));
  outColor = vec4(c + uSunColor * light * 0.09 * uStrength * fade, 1.0);
}`,

  // The camera's own movement smears the picture a little (from depth and last frame's camera).
  motionBlur: HEAD + DEPTH + /* glsl */ `
uniform mat4 uInvViewProj;
uniform mat4 uPrevViewProj;
void main() {
  float z = texture(uDepth, vUv).r;
  vec4 world = uInvViewProj * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
  world /= world.w;
  vec4 prev = uPrevViewProj * world;
  vec2 prevUv = prev.w > 0.0001 ? prev.xy / prev.w * 0.5 + 0.5 : vUv;
  vec2 vel = clamp((vUv - prevUv) * uStrength, vec2(-0.04), vec2(0.04));
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 10; i++) sum += texture(uTex, vUv - vel * (float(i) / 9.0 - 0.5)).rgb;
  outColor = vec4(sum / 10.0, 1.0);
}`,

  // A coloured line around chosen actors (seen through walls too, like a selection in an editor).
  outline: HEAD + /* glsl */ `
uniform sampler2D uMask;
uniform vec3 uColor;
uniform float uWidth;
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  float m = texture(uMask, vUv).r;
  float edge = 0.0;
  for (int i = 0; i < 8; i++) {
    float ang = float(i) * 0.785398;
    vec2 off = vec2(cos(ang), sin(ang)) * uWidth / uRes;
    edge = max(edge, abs(texture(uMask, vUv + off).r - m));
  }
  outColor = vec4(mix(c, uColor, edge * uStrength), 1.0);
}`,

  // Moving things leave a fading trail.
  trail: HEAD + /* glsl */ `
uniform sampler2D uPrev;
void main() {
  vec3 now = texture(uTex, vUv).rgb;
  vec3 old = texture(uPrev, vUv).rgb * uStrength;
  old *= step(vec3(0.02), old);
  outColor = vec4(max(now, old), 1.0);
}`,

  // Smoother edges (FXAA).
  smooth: HEAD + /* glsl */ `
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec2 px = 1.0 / uRes;
  vec3 rgbM = texture(uTex, vUv).rgb;
  float lNW = luma(texture(uTex, vUv + vec2(-1.0, -1.0) * px).rgb);
  float lNE = luma(texture(uTex, vUv + vec2(1.0, -1.0) * px).rgb);
  float lSW = luma(texture(uTex, vUv + vec2(-1.0, 1.0) * px).rgb);
  float lSE = luma(texture(uTex, vUv + vec2(1.0, 1.0) * px).rgb);
  float lM = luma(rgbM);
  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
  float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  if(lMax-lMin<max(0.03125,lMax*0.125)){outColor=vec4(rgbM,1.0);return;}
  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
  float reduce = max((lNW + lNE + lSW + lSE) * 0.03125, 1.0 / 128.0);
  float rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + reduce);
  dir = clamp(dir * rcp, vec2(-8.0), vec2(8.0)) * px;
  vec3 a = 0.5 * (texture(uTex, vUv + dir * (1.0 / 3.0 - 0.5)).rgb + texture(uTex, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);
  vec3 b = a * 0.5 + 0.25 * (texture(uTex, vUv - dir * 0.5).rgb + texture(uTex, vUv + dir * 0.5).rgb);
  float lB = luma(b);
  outColor = vec4((lB < lMin || lB > lMax) ? a : b, 1.0);
}`,

  // Big chunky pixels (retro look).
  pixel: HEAD + /* glsl */ `
uniform float uSize;
void main() {
  vec2 cell = vec2(max(uSize, 1.0)) / uRes;
  vec2 uv = (floor(vUv / cell) + 0.5) * cell;
  outColor = vec4(texture(uTex, uv).rgb, 1.0);
}`,

  // Colour fringes towards the edges, like a real lens.
  chromatic: HEAD + /* glsl */ `
void main() {
  vec2 d = (vUv - 0.5);
  vec2 off = d * dot(d, d) * 0.06 * uStrength;
  outColor = vec4(texture(uTex, vUv + off).r, texture(uTex, vUv).g, texture(uTex, vUv - off).b, 1.0);
}`,

  // Red and blue split apart, like an old lens.
  rgbShift: HEAD + /* glsl */ `
void main() {
  vec2 off = vec2(uStrength * 0.006, uStrength * 0.002);
  outColor = vec4(texture(uTex, vUv + off).r, texture(uTex, vUv).g, texture(uTex, vUv - off).b, 1.0);
}`,

  // A broken signal: strips jump sideways now and then.
  glitch: HEAD + /* glsl */ `
void main() {
  float t = floor(uTime * 12.0);
  float band = floor(vUv.y * 24.0);
  float on = step(1.0 - 0.25 * uStrength, hash(vec2(band, t)));
  float shift = (hash(vec2(t, band + 7.0)) - 0.5) * 0.12 * uStrength * on;
  vec2 uv = vec2(fract(vUv.x + shift), vUv.y);
  float split = 0.008 * uStrength * on;
  vec3 c = vec3(texture(uTex, uv + vec2(split, 0.0)).r, texture(uTex, uv).g, texture(uTex, uv - vec2(split, 0.0)).b);
  c += (hash(vUv * uRes + t) - 0.5) * 0.15 * uStrength;
  outColor = vec4(c, 1.0);
}`,

  // A grid of dots, like an old newspaper photo (black and white).
  dots: HEAD + /* glsl */ `
uniform float uSize;
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  float grey = dot(c, vec3(0.299, 0.587, 0.114));
  float s = sin(0.785), co = cos(0.785);
  vec2 p = vUv * uRes;
  p = vec2(co * p.x - s * p.y, s * p.x + co * p.y) * (3.14159 / max(uSize, 1.0));
  float pattern = sin(p.x) * sin(p.y) * 4.0;
  outColor = vec4(vec3(grey * 10.0 - 5.0 + pattern), 1.0);
}`,

  // Colour dots on a white page, like comic printing.
  halftone: HEAD + /* glsl */ `
uniform float uSize;
float dotsAt(float v, float angle) {
  vec2 p = vUv * uRes;
  float s = sin(angle), co = cos(angle);
  p = vec2(co * p.x - s * p.y, s * p.x + co * p.y);
  float cell = max(uSize, 2.0);
  vec2 f = fract(p / cell) - 0.5;
  float r = sqrt(clamp(v, 0.0, 1.0)) * 0.7;
  return 1.0 - smoothstep(r - 0.06, r + 0.06, length(f));
}
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  vec3 ink = 1.0 - c;                                   // cyan, magenta, yellow
  float cy = dotsAt(ink.r, 0.26), ma = dotsAt(ink.g, 1.31), ye = dotsAt(ink.b, 0.0);
  outColor = vec4(1.0 - vec3(cy, ma, ye), 1.0);
}`,

  // Colour grading: a film look (saturation, contrast, warmth, coloured shadows and highlights).
  grade: HEAD + /* glsl */ `
uniform float uSat;
uniform float uContrast;
uniform float uWarm;
uniform float uTint;
uniform vec3 uLift;
uniform vec3 uGain;
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  vec3 g = c;
  g += vec3(uWarm, uTint, -uWarm) * 0.5;
  g = g * uGain + uLift * (1.0 - g);
  float l = dot(g, vec3(0.2126, 0.7152, 0.0722));
  g = mix(vec3(l), g, uSat);
  g = (g - 0.5) * uContrast + 0.5;
  outColor = vec4(mix(c, clamp(g, 0.0, 1.0), uStrength), 1.0);
}`,

  posterise: HEAD + /* glsl */ `
uniform float uSize;
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  float n = clamp(floor(uSize), 2.0, 256.0) - 1.0;
  outColor = vec4(mix(c, floor(c * n + 0.5) / n, uStrength), 1.0);
}`,
  invert: HEAD + /* glsl */ `
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  outColor = vec4(mix(c, vec3(1.0) - c, uStrength), 1.0);
}`,

  // Warm brown old-photo colours.
  sepia: HEAD + /* glsl */ `
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  vec3 s = vec3(dot(c, vec3(0.393, 0.769, 0.189)), dot(c, vec3(0.349, 0.686, 0.168)), dot(c, vec3(0.272, 0.534, 0.131)));
  outColor = vec4(mix(c, min(s, vec3(1.0)), uStrength), 1.0);
}`,

  // Film grain and faint lines (optionally black and white).
  film: HEAD + /* glsl */ `
uniform int uGrey;
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  float n = hash(vUv * uRes + fract(uTime) * 100.0) - 0.5;
  c += c * n * uStrength * 0.6;
  c *= 1.0 - uStrength * 0.15 * (0.5 + 0.5 * sin(vUv.y * uRes.y * 1.5));
  if (uGrey == 1) c = vec3(dot(c, vec3(0.3, 0.59, 0.11)));
  outColor = vec4(c, 1.0);
}`,

  // Black cinema bars for a wide film shape (2.39 : 1 unless you choose another).
  letterbox: HEAD + /* glsl */ `
uniform float uShape;
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  float bar = 0.5 * (1.0 - (uRes.x / uRes.y) / uShape);
  float inside = step(bar, vUv.y) * step(vUv.y, 1.0 - bar);
  outColor = vec4(c * inside, 1.0);
}`,

  // Plain copy (used when the trail is the last effect, so the trail can keep its own copy).
  copy: HEAD + /* glsl */ `
void main() { outColor = vec4(texture(uTex, vUv).rgb, 1.0); }`,

  // Darker corners that draw the eye to the middle.
  vignette: HEAD + /* glsl */ `
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  vec2 d = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  float v = smoothstep(0.85, 0.25, length(d) * (0.6 + uStrength * 0.6));
  outColor = vec4(c * mix(1.0, v, clamp(uStrength, 0.0, 1.0)), 1.0);
}`,
};

/** Runs the chain each frame. One per renderer. */
export class PostChain {
  private a?: PostTarget;
  private b?: PostTarget;
  private mask?: PostTarget;
  private prev?: PostTarget;
  private w = 0;
  private h = 0;

  constructor(private host: PostHost) {}

  private ensure(w: number, h: number): void {
    if (this.a && this.w === w && this.h === h) return;
    const H = this.host;
    for (const t of [this.a, this.b, this.mask, this.prev]) if (t) H.deleteTarget(t);
    this.prevViewProj = undefined;
    this.a = H.makeTarget(w, h, true);
    this.b = H.makeTarget(w, h, true);
    this.mask = H.makeTarget(w, h, true);
    this.prev = H.makeTarget(w, h, true);
    this.w = w;
    this.h = h;
  }

  /** Where the renderer should put the finished scene before the effects run. */
  input(w: number, h: number): PostTarget {
    this.ensure(w, h);
    return this.a!;
  }

  private prevViewProj?: Float32Array;
  private motionSettings?: PostOptions;

  run(effects: Map<string, PostOptions>, depth: WebGLTexture, camera: Camera, time: number, sun?: { dir: [number, number, number]; color: [number, number, number] }): void {
    const H = this.host, gl = H.gl;
    const active: (PostName | 'copy')[] = ORDER.filter((n) => effects.has(n));
    if (active[active.length - 1] === 'trail') active.push('copy');
    let src = this.a!, dst = this.b!;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);

    active.forEach((name, i) => {
      const o = effects.get(name) ?? {};
      const last = i === active.length - 1;
      if (name === 'outline') {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.mask!.fbo);
        gl.viewport(0, 0, this.w, this.h);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        H.drawMask(o.meshes ?? [], camera, this.mask!);
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.CULL_FACE);
      }
      const p = H.program(`post-${name}`, QUAD_VS, FS[name], []);
      gl.bindFramebuffer(gl.FRAMEBUFFER, last ? null : dst.fbo);
      gl.viewport(0, 0, this.w, this.h);
      gl.useProgram(p.prog);
      H.bindQuad();
      H.bindTex(p, 'uTex', src.tex, 0);
      gl.uniform2f(H.loc(p, 'uRes'), this.w, this.h);
      gl.uniform1f(H.loc(p, 'uTime'), time);
      gl.uniform1f(H.loc(p, 'uStrength'), o.strength ?? 1);
      if (name === 'ssr' || name === 'ao' || name === 'focus' || name === 'godRays' || name === 'motionBlur') {
        H.bindTex(p, 'uDepth', depth, 1);
        gl.uniform1f(H.loc(p, 'uNear'), camera.near);
        gl.uniform1f(H.loc(p, 'uFar'), camera.far);
      }
      if (name === 'ssr') {
        gl.uniform2f(H.loc(p, 'uLens'), camera.projection[0], camera.projection[5]);
        gl.uniform1f(H.loc(p, 'uReach'), Math.min(camera.far, o.radius ?? 12));
      }
      if (name === 'ao') gl.uniform1f(H.loc(p, 'uRadius'), o.radius ?? 0.5);
      if (name === 'focus') { gl.uniform1f(H.loc(p, 'uFocus'), o.focus ?? 10); gl.uniform1f(H.loc(p, 'uBlur'), o.blur ?? 1); gl.uniform1f(H.loc(p, 'uOval'), o.anamorphic ? 1.8 : 1); }
      if (name === 'godRays') {
        let on = 0, su = 0.5, sv = 0.5;
        if (sun) {
          const cp = camera.worldPosition();
          const w = [cp.x + sun.dir[0] * camera.far * 0.5, cp.y + sun.dir[1] * camera.far * 0.5, cp.z + sun.dir[2] * camera.far * 0.5, 1];
          const vp = mulMat(camera.projection, camera.view);
          const c = [0, 1, 2, 3].map((r) => vp[r] * w[0] + vp[4 + r] * w[1] + vp[8 + r] * w[2] + vp[12 + r] * w[3]);
          if (c[3] > 0) { su = c[0] / c[3] * 0.5 + 0.5; sv = c[1] / c[3] * 0.5 + 0.5; on = 1; }
        }
        gl.uniform2f(H.loc(p, 'uSunUv'), su, sv);
        gl.uniform1f(H.loc(p, 'uSunOn'), on);
        gl.uniform3fv(H.loc(p, 'uSunColor'), sun?.color ?? [1, 0.9, 0.7]);
      }
      if (name === 'motionBlur') {
        const vp = mulMat(camera.projection, camera.view);
        gl.uniformMatrix4fv(H.loc(p, 'uInvViewProj'), false, invert(vp));
        gl.uniformMatrix4fv(H.loc(p, 'uPrevViewProj'), false, (this.motionSettings === effects.get('motionBlur') && this.prevViewProj) || vp);
      }
      if (name === 'grade') {
        const gr = GRADES[o.preset ?? 'film'] ?? GRADES.film;
        gl.uniform1f(H.loc(p, 'uSat'), gr.sat); gl.uniform1f(H.loc(p, 'uContrast'), gr.contrast);
        gl.uniform1f(H.loc(p, 'uWarm'), gr.warm); gl.uniform1f(H.loc(p, 'uTint'), gr.tint);
        gl.uniform3fv(H.loc(p, 'uLift'), gr.lift); gl.uniform3fv(H.loc(p, 'uGain'), gr.gain);
      }
      if (name === 'letterbox') gl.uniform1f(H.loc(p, 'uShape'), o.size ?? 2.39);
      if (name === 'outline') {
        H.bindTex(p, 'uMask', this.mask!.tex, 1);
        gl.uniform3fv(H.loc(p, 'uColor'), o.color ?? [1, 0.55, 0.1]);
        gl.uniform1f(H.loc(p, 'uWidth'), o.size ?? 2);
      }
      if (name === 'trail') H.bindTex(p, 'uPrev', this.prev!.tex, 1);
      if (name === 'pixel' || name === 'dots' || name === 'halftone' || name === 'posterise') gl.uniform1f(H.loc(p, 'uSize'), o.size ?? (name === 'pixel' ? 6 : 6));
      if (name === 'film') gl.uniform1i(H.loc(p, 'uGrey'), o.grey ? 1 : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      // The trail remembers this frame for the next one.
      if (name === 'trail') {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, dst.fbo);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.prev!.fbo);
        gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      }
      if (!last) [src, dst] = [dst, src];
    });
    this.motionSettings = effects.get('motionBlur');
    this.prevViewProj = this.motionSettings ? mulMat(camera.projection, camera.view) : undefined;
    gl.enable(gl.DEPTH_TEST);
  }

  dispose(): void {
    for (const t of [this.a, this.b, this.mask, this.prev]) if (t) this.host.deleteTarget(t);
    this.a = this.b = this.mask = this.prev = undefined;
  }
}
