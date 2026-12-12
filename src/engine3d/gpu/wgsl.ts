/**
 * WGSL shaders for Roar's WebGPU renderer: the same lighting as the WebGL 2 shaders (shaders.ts), so a scene looks
 * the same on both. Lines starting with #if / #else / #endif are kept or dropped by variant() before compiling.
 * @internal
 */

export const MAX_DIR = 3;
export const MAX_POINT = 8;
export const MAX_SPOT = 4;

/** Keep the parts of a shader that a variant needs. */
export function variant(src: string, defines: Set<string>): string {
  const out: string[] = [];
  const keep: boolean[] = [true];
  for (const line of src.split('\n')) {
    const t = line.trim();
    if (t.startsWith('#if ')) { const on = defines.has(t.slice(4).trim()); keep.push(keep[keep.length - 1] && on); continue; }
    if (t === '#else') { const on = keep.pop()!; const parent = keep[keep.length - 1]; keep.push(parent && !on && parent); continue; }
    if (t === '#endif') { keep.pop(); continue; }
    if (keep[keep.length - 1]) out.push(line);
  }
  return out.join('\n');
}

const FRAME = /* wgsl */ `
struct Frame {
  view: mat4x4f,
  proj: mat4x4f,
  lightVP: mat4x4f,
  cameraPos: vec4f,     // w: exposure
  hemiSky: vec4f,       // w: room light strength
  hemiGround: vec4f,    // w: time
  ambient: vec4f,       // w: which sunlight casts shadows (-1 none)
  fogColor: vec4f,      // w: fog on
  fogRange: vec4f,      // x near, y far, z shadow bias, w shadow normal bias
  shadowInfo: vec4f,    // xy texel size, z number of sunlights, w number of bulbs
  counts: vec4f,        // x number of spotlights
  dirDir: array<vec4f, ${MAX_DIR}>,
  dirColor: array<vec4f, ${MAX_DIR}>,
  pointPos: array<vec4f, ${MAX_POINT}>,     // w: range
  pointColor: array<vec4f, ${MAX_POINT}>,
  spotPos: array<vec4f, ${MAX_SPOT}>,       // w: range
  spotDir: array<vec4f, ${MAX_SPOT}>,       // w: outer cone (cos)
  spotColor: array<vec4f, ${MAX_SPOT}>,     // w: inner cone (cos)
};
struct Draw {
  model: mat4x4f,
  normalMat: mat4x4f,
  color: vec4f,         // a: opacity
  pbr: vec4f,           // x metal, y rough, z alpha cut-off
  emissive: vec4f,      // w: sway
  extra: vec4f,         // xy picture repeat, z wear, w rust
};
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var shadowMap: texture_depth_2d;
@group(0) @binding(2) var shadowSampler: sampler_comparison;
@group(1) @binding(0) var<uniform> D: Draw;
@group(1) @binding(1) var map: texture_2d<f32>;
@group(1) @binding(2) var mapSampler: sampler;
@group(1) @binding(3) var<storage, read> bones: array<mat4x4f>;
`;

const VERTEX_IN = /* wgsl */ `
struct VIn {
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
  @location(3) color: vec4f,
#if SKINNED
  @location(4) joints: vec4u,
  @location(5) weights: vec4f,
#endif
#if INSTANCED
  @location(6) i0: vec4f,
  @location(7) i1: vec4f,
  @location(8) i2: vec4f,
  @location(9) i3: vec4f,
  @location(10) icolor: vec3f,
#endif
};

struct Placed { world: vec4f, normal: vec3f, local: vec4f };

fn place(v: VIn) -> Placed {
  var pos = vec4f(v.position, 1.0);
  var nor = v.normal;
#if SKINNED
  let skin = v.weights.x * bones[v.joints.x] + v.weights.y * bones[v.joints.y]
           + v.weights.z * bones[v.joints.z] + v.weights.w * bones[v.joints.w];
  pos = skin * pos;
  nor = (skin * vec4f(nor, 0.0)).xyz;
#endif
  var model = D.model;
  var nm = mat3x3f(D.normalMat[0].xyz, D.normalMat[1].xyz, D.normalMat[2].xyz);
#if INSTANCED
  model = D.model * mat4x4f(v.i0, v.i1, v.i2, v.i3);
  let m3 = mat3x3f(model[0].xyz, model[1].xyz, model[2].xyz);
  nm = transpose(inverse3(m3));
#endif
  var world = model * pos;
#if SWAY
  let bend = max(pos.y, 0.0) * D.emissive.w;
  let t = F.hemiGround.w;
  let gust = 0.65 + 0.35 * sin(t * 0.7 + world.x * 0.06 + world.z * 0.04);
  let wave = vec2f(sin(t * 1.9 + world.x * 0.45 + world.z * 0.23), cos(t * 1.5 + world.z * 0.37 - world.x * 0.15));
  let push = (wave * 0.35 + vec2f(0.45, 0.18)) * bend * gust;
  world = vec4f(world.x + push.x, world.y - bend * bend * 0.12, world.z + push.y, world.w);
#endif
  return Placed(world, normalize(nm * nor), pos);
}

fn inverse3(m: mat3x3f) -> mat3x3f {
  let a = m[0]; let b = m[1]; let c = m[2];
  let r0 = cross(b, c); let r1 = cross(c, a); let r2 = cross(a, b);
  let det = dot(a, r0);
  return transpose(mat3x3f(r0, r1, r2)) * (1.0 / det);
}
`;

export const STANDARD = /* wgsl */ `
${FRAME}
${VERTEX_IN}
const PI = 3.141592653589793;

struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) worldPos: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
  @location(3) color: vec4f,
  @location(4) shadowPos: vec4f,
  @location(5) viewDepth: f32,
};

@vertex fn vs(v: VIn) -> VOut {
  let p = place(v);
  var o: VOut;
  o.worldPos = p.world.xyz;
  o.normal = p.normal;
  o.uv = v.uv * D.extra.xy;
  o.color = vec4f(1.0);
#if VERTEX_COLORS
  o.color = v.color;
#endif
#if INSTANCED
  o.color = vec4f(o.color.rgb * v.icolor, o.color.a);
#endif
  o.shadowPos = F.lightVP * vec4f(p.world.xyz + p.normal * F.fogRange.w, 1.0);
  let viewPos = F.view * p.world;
  o.viewDepth = -viewPos.z;
  o.clip = F.proj * viewPos;
  return o;
}

fn linearToSRGB(c0: vec3f) -> vec3f {
  let c = max(c0, vec3f(0.0));
  return select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308));
}
fn toneMap(c0: vec3f, exposure: f32) -> vec3f {
  let inM = mat3x3f(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  let outM = mat3x3f(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  let c = inM * (c0 * exposure / 0.6);
  let a = c * (c + 0.0245786) - 0.000090537;
  let b = c * (0.983729 * c + 0.4329510) + 0.238081;
  return clamp(outM * (a / b), vec3f(0.0), vec3f(1.0));
}
fn distanceFade(d: f32, range: f32) -> f32 {
  if (range <= 0.0) { return 1.0; }
  let r = clamp(1.0 - pow(d / range, 4.0), 0.0, 1.0);
  return r * r;
}
fn shadowAmount(sp: vec4f) -> f32 {
  let p = sp.xyz / sp.w;
  let uv = vec2f(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  var lit = 0.0;
  for (var x = -1; x <= 1; x++) {
    for (var y = -1; y <= 1; y++) {
      lit += textureSampleCompareLevel(shadowMap, shadowSampler, uv + vec2f(f32(x), f32(y)) * F.shadowInfo.xy, p.z + F.fogRange.z);
    }
  }
  let inside = uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0 && p.z <= 1.0;
  return select(1.0, lit / 9.0, inside);
}
fn surfaceLight(N: vec3f, V: vec3f, L: vec3f, radiance: vec3f, diffuse: vec3f, f0: vec3f, a: f32) -> vec3f {
  let NoL = max(dot(N, L), 0.0);
  if (NoL <= 0.0) { return vec3f(0.0); }
  let H = normalize(L + V);
  let NoV = max(dot(N, V), 1e-4);
  let NoH = max(dot(N, H), 0.0);
  let VoH = max(dot(V, H), 0.0);
  let a2 = a * a;
  let d = NoH * NoH * (a2 - 1.0) + 1.0;
  let Dd = a2 / (PI * d * d);
  let vis = 0.5 / (NoL * sqrt(NoV * NoV * (1.0 - a2) + a2) + NoV * sqrt(NoL * NoL * (1.0 - a2) + a2));
  let Fr = f0 + (1.0 - f0) * pow(1.0 - VoH, 5.0);
  return radiance * NoL * (diffuse / PI + Dd * vis * Fr);
}
#if WEATHER
fn wHash(p: vec3f) -> f32 { return fract(sin(dot(p, vec3f(127.1, 311.7, 74.7))) * 43758.5453); }
fn wNoise(p0: vec3f) -> f32 {
  let i = floor(p0); var f = fract(p0); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wHash(i), wHash(i + vec3f(1, 0, 0)), f.x), mix(wHash(i + vec3f(0, 1, 0)), wHash(i + vec3f(1, 1, 0)), f.x), f.y),
             mix(mix(wHash(i + vec3f(0, 0, 1)), wHash(i + vec3f(1, 0, 1)), f.x), mix(wHash(i + vec3f(0, 1, 1)), wHash(i + vec3f(1, 1, 1)), f.x), f.y), f.z);
}
fn wFbm(p0: vec3f) -> f32 { var v = 0.0; var a = 0.5; var p = p0; for (var i = 0; i < 4; i++) { v += a * wNoise(p); p *= 2.07; a *= 0.5; } return v; }
#endif

@fragment fn fs(o: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  var base = vec4f(D.color.rgb, D.color.a) * o.color;
#if USE_MAP
  base *= textureSample(map, mapSampler, o.uv);
#endif
  // Shadow look-up before any early exit (texture sampling must stay in uniform control flow).
  let shadow = shadowAmount(o.shadowPos);
  if (base.a < D.pbr.z) { discard; }
#if UNLIT
  var color = base.rgb;
#else
  var N = normalize(o.normal);
  if (!front) { N = -N; }
  let V = normalize(F.cameraPos.xyz - o.worldPos);
  var rough = clamp(D.pbr.y, 0.04, 1.0);
  var metal = D.pbr.x;
#if WEATHER
  let rustMask = smoothstep(1.0 - D.extra.w * 0.85, 1.15 - D.extra.w * 0.85, wFbm(o.worldPos * 1.7));
  let rustCol = mix(vec3f(0.18, 0.05, 0.02), vec3f(0.45, 0.16, 0.05), wFbm(o.worldPos * 9.0));
  base = vec4f(mix(base.rgb, rustCol, rustMask), base.a);
  rough = mix(rough, 0.92, rustMask);
  metal = mix(metal, 0.05, rustMask);
  let grime = wFbm(o.worldPos * 3.1 + 7.0);
  let scuff = smoothstep(0.62, 0.72, wFbm(o.worldPos * 11.0 + 3.0));
  let wear = D.extra.z;
  base = vec4f(base.rgb * (1.0 - wear * 0.45 * grime), base.a);
  base = vec4f(mix(base.rgb, base.rgb * 1.2 + 0.02, scuff * wear * 0.35), base.a);
  rough = clamp(mix(rough, rough + 0.35, wear * grime), max(rough, 0.3 * wear), 1.0);
#endif
  let a = rough * rough;
  let diffuse = base.rgb * (1.0 - metal);
  let f0 = mix(vec3f(0.04), base.rgb, metal);
  var color = vec3f(0.0);
  let nDir = i32(F.shadowInfo.z);
  for (var i = 0; i < ${MAX_DIR}; i++) {
    if (i >= nDir) { break; }
    var rad = F.dirColor[i].rgb;
    if (f32(i) == F.ambient.w) { rad *= shadow; }
    color += surfaceLight(N, V, F.dirDir[i].xyz, rad, diffuse, f0, a);
  }
  let nPoint = i32(F.shadowInfo.w);
  for (var i = 0; i < ${MAX_POINT}; i++) {
    if (i >= nPoint) { break; }
    let toL = F.pointPos[i].xyz - o.worldPos;
    let d = length(toL);
    let rad = F.pointColor[i].rgb * distanceFade(d, F.pointPos[i].w) / max(d * d, 0.01);
    color += surfaceLight(N, V, toL / d, rad, diffuse, f0, a);
  }
  let nSpot = i32(F.counts.x);
  for (var i = 0; i < ${MAX_SPOT}; i++) {
    if (i >= nSpot) { break; }
    let toL = F.spotPos[i].xyz - o.worldPos;
    let d = length(toL);
    let L = toL / d;
    let cone = smoothstep(F.spotDir[i].w, F.spotColor[i].w, dot(-L, F.spotDir[i].xyz));
    let rad = F.spotColor[i].rgb * cone * distanceFade(d, F.spotPos[i].w) / max(d * d, 0.01);
    color += surfaceLight(N, V, L, rad, diffuse, f0, a);
  }
  let irradiance = mix(F.hemiGround.rgb, F.hemiSky.rgb, N.y * 0.5 + 0.5) + F.ambient.rgb;
  color += irradiance * diffuse / PI;
  let envStrength = F.hemiSky.w;
  if (envStrength > 0.0) {
    let NoV = max(dot(N, V), 1e-4);
    let R = reflect(-V, N);
    let env = vec3f(0.9 + 0.8 * clamp(R.y * 0.5 + 0.5, 0.0, 1.0)) * envStrength;
    let envDiffuse = vec3f(1.35 + 0.4 * (N.y * 0.5 + 0.5)) * envStrength;
    let c0 = vec4f(-1.0, -0.0275, -0.572, 0.022);
    let c1 = vec4f(1.0, 0.0425, 1.04, -0.04);
    let r = rough * c0 + c1;
    let a004 = min(r.x * r.x, exp2(-9.28 * NoV)) * r.x + r.y;
    let ab = vec2f(-1.04, 1.04) * a004 + r.zw;
    color += env * (f0 * ab.x + ab.y) + envDiffuse * diffuse;
  }
#endif
  color += D.emissive.rgb;
  if (F.fogColor.w > 0.5) {
    color = mix(color, F.fogColor.rgb, smoothstep(F.fogRange.x, F.fogRange.y, o.viewDepth));
  }
  return vec4f(linearToSRGB(toneMap(color, F.cameraPos.w)), base.a);
}
`;

/** Depth only, for the sun's shadow picture. */
export const DEPTH = /* wgsl */ `
${FRAME}
${VERTEX_IN}
@vertex fn vs(v: VIn) -> @builtin(position) vec4f {
  return F.lightVP * place(v).world;
}
`;

/** Lines (debug lines, skeleton views, outlines). */
export const LINE = /* wgsl */ `
${FRAME}
@vertex fn vs(@location(0) position: vec3f) -> @builtin(position) vec4f {
  return F.proj * F.view * D.model * vec4f(position, 1.0);
}
fn linearToSRGB(c0: vec3f) -> vec3f {
  let c = max(c0, vec3f(0.0));
  return select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308));
}
@fragment fn fs() -> @location(0) vec4f {
  return vec4f(linearToSRGB(D.color.rgb), D.color.a);
}
`;

/** Makes the smaller copies of a picture (mipmaps). */
export const MIP = /* wgsl */ `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
struct O { @builtin(position) p: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> O {
  let xy = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return O(vec4f(xy * 2.0 - 1.0, 0.0, 1.0), vec2f(xy.x, 1.0 - xy.y));
}
@fragment fn fs(o: O) -> @location(0) vec4f { return textureSample(src, smp, o.uv); }
`;
