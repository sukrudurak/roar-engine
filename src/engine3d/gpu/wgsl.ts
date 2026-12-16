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
  shadowInfo: vec4f,    // x texel size, y strength, z number of sunlights, w number of bulbs
  counts: vec4f,        // x number of spotlights, y sky picture's smallest level, z cloud shadow strength, w cloud cover
  dirDir: array<vec4f, ${MAX_DIR}>,
  dirColor: array<vec4f, ${MAX_DIR}>,
  pointPos: array<vec4f, ${MAX_POINT}>,     // w: range
  pointColor: array<vec4f, ${MAX_POINT}>,
  spotPos: array<vec4f, ${MAX_SPOT}>,       // w: range
  spotDir: array<vec4f, ${MAX_SPOT}>,       // w: outer cone (cos)
  spotColor: array<vec4f, ${MAX_SPOT}>,     // w: inner cone (cos)
  bulbShadow: vec4f,
  panels: array<vec4f, ${MAX_POINT*2}>,    // x which bulb (-1 none), y far, z bias, w cloud drift time
  tiles: array<vec4f,4>,
};
struct Draw {
  model: mat4x4f,
  normalMat: mat4x4f,
  color: vec4f,         // a: opacity
  pbr: vec4f,           // x metal, y rough, z alpha cut-off
  emissive: vec4f,      // w: sway
  extra: vec4f,         // xy picture repeat, z wear, w rust
  coat: vec4f,
  film: vec4f,
  surface: vec4f,
  tintTurns: vec4f,
};
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var shadowMap: texture_depth_2d;
@group(0) @binding(2) var shadowSampler: sampler_comparison;
@group(0) @binding(3) var envMap: texture_2d<f32>;
@group(0) @binding(4) var envSampler: sampler;
@group(0) @binding(5) var bulbMap: texture_depth_cube;
@group(1) @binding(0) var<uniform> D: Draw;
@group(1) @binding(1) var map: texture_2d<f32>;
@group(1) @binding(2) var mapSampler: sampler;
@group(1) @binding(3) var<storage, read> bones: array<mat4x4f>;
@group(1) @binding(4) var normalMap: texture_2d<f32>;
@group(1) @binding(5) var backdrop: texture_2d<f32>;
@group(1) @binding(7) var ormMap: texture_2d<f32>;
@group(1) @binding(6) var thicknessMap: texture_2d<f32>;
`;

const VERTEX_IN = /* wgsl */ `
struct VIn {
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec4f,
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
  /*roarVertex*/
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
/*roarFunctions*/
const PI = 3.141592653589793;

struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) worldPos: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec4f,
  @location(3) color: vec4f,
  @location(4) shadowPos: vec4f,
  @location(5) viewDepth: f32,
};

@vertex fn vs(v: VIn) -> VOut {
  let p = place(v);
  var o: VOut;
  o.worldPos = p.world.xyz;
  o.normal = p.normal;
  #if DUAL_UV
  o.uv = v.uv * D.extra.xyxy;
#else
  o.uv = v.uv.xyxy * D.extra.xyxy;
#endif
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
fn equirectUv(d: vec3f) -> vec2f {
  return vec2f(fract(atan2(d.z, d.x) / (2.0 * PI) + 0.5 + D.tintTurns.w), 0.5 - asin(clamp(d.y, -1.0, 1.0)) / PI);
}
fn distanceFade(d: f32, range: f32) -> f32 {
  if (range <= 0.0) { return 1.0; }
  let r = clamp(1.0 - pow(d / range, 4.0), 0.0, 1.0);
  return r * r;
}
fn shadowAmount(sp: vec4f, depth: f32) -> f32 {
  let p = sp.xyz / sp.w;
  let uv = vec2f(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  var at=uv;
  var lower=vec2f(0.);var upper=vec2f(1.);
#if CASCADES
  if(F.tiles[3].w>0. && depth>F.tiles[3].w){return 1.;}
  let level=select(select(select(3u,2u,depth<F.tiles[2].w),1u,depth<F.tiles[1].w),0u,depth<F.tiles[0].w);
  let t=F.tiles[level];
  let centre=(uv-vec2f(.5))*t.x+t.yz*vec2f(.5,-.5);
  if(any(abs(centre)>vec2f(.5))){return 1.;}
  let tile=vec2f(f32(level%2u),f32(level/2u))*.5;
  let margin=vec2f(.5)/vec2f(textureDimensions(shadowMap));
  lower=tile+margin;upper=tile+vec2f(.5)-margin;
  at=tile+vec2f(.25)+centre*.5;
#endif
  var lit = 0.0;
  for (var x = -1; x <= 1; x++) {
    for (var y = -1; y <= 1; y++) {
      lit += textureSampleCompareLevel(shadowMap, shadowSampler, clamp(at + vec2f(f32(x), f32(y)) * F.shadowInfo.xx,lower,upper), p.z + F.fogRange.z);
    }
  }
  let inside = uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0 && p.z <= 1.0;
  return select(1.0, mix(1.0,lit / 9.0,F.shadowInfo.y), inside);
}
fn bulbShadowAt(world: vec3f, lightPos: vec3f) -> f32 {
  let L = world - lightPos;
  let d = length(L) / F.bulbShadow.y - F.bulbShadow.z;
  let r = length(L) * 0.015;
  var lit = textureSampleCompareLevel(bulbMap, shadowSampler, L, d);
  lit += textureSampleCompareLevel(bulbMap, shadowSampler, L + vec3f(r, r, r), d);
  lit += textureSampleCompareLevel(bulbMap, shadowSampler, L + vec3f(-r, -r, r), d);
  lit += textureSampleCompareLevel(bulbMap, shadowSampler, L + vec3f(r, -r, -r), d);
  lit += textureSampleCompareLevel(bulbMap, shadowSampler, L + vec3f(-r, r, -r), d);
  return lit / 5.0;
}
#if CLOUD_SHADOW
// Shadows of the clouds drifting over the ground (the same wind as the sky).
// No sin(): the same pattern on every graphics card.
fn csHash(p: vec2f) -> f32 { var q = fract(vec3f(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
fn csNoise(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(csHash(i), csHash(i + vec2f(1.0, 0.0)), u.x), mix(csHash(i + vec2f(0.0, 1.0)), csHash(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn cloudShade(wp: vec3f, L: vec3f) -> f32 {
  let t = F.bulbShadow.w;
  let p = (wp.xz + L.xz / max(L.y, 0.2) * 30.0) / 45.0 + vec2f(t * 0.06, t * 0.022);
  let f = csNoise(p) * 0.55 + csNoise(p * 2.1 + 3.0) * 0.3 + csNoise(p * 4.3 + 7.0) * 0.15;
  let c = smoothstep(1.0 - F.counts.w * 0.85, 1.12 - F.counts.w * 0.85, f);
  return 1.0 - c * F.counts.z;
}
#endif
fn surfaceLight(N: vec3f, V: vec3f, L: vec3f, radiance: vec3f, diffuse: vec3f, f0: vec3f, a: f32, T: vec3f) -> vec3f {
  let NoL = max(dot(N, L), 0.0);
#if PHYSICAL
  var wrap = D.surface.x * 0.5;
  var soft = max(0.0,(dot(N,L) + wrap) / ((1.0 + wrap) * (1.0 + wrap)));
  var scattered = radiance * diffuse * (soft - NoL) / PI;
  if (NoL <= 0.0) { return scattered; }
#else
  if (NoL <= 0.0) { return vec3f(0.0); }
#endif
  let H = normalize(L + V);
  let NoV = max(dot(N, V), 1e-4);
  let NoH = max(dot(N, H), 0.0);
  let VoH = max(dot(V, H), 0.0);
  let a2 = a * a;
  let d = NoH * NoH * (a2 - 1.0) + 1.0;
  let Dd = a2 / (PI * d * d);
  let vis = 0.5 / (NoL * sqrt(NoV * NoV * (1.0 - a2) + a2) + NoV * sqrt(NoL * NoL * (1.0 - a2) + a2));
  let Fr = f0 + (1.0 - f0) * pow(1.0 - VoH, 5.0);
#if PHYSICAL
  // Anisotropic GGX distribution in the local brushing frame.
  var distribution = Dd;
  if (D.film.z > 0.0) {
    var aspect = sqrt(1.0 - 0.9 * D.film.z);
    var hx = dot(H,T) * aspect / a;
    var hy = dot(H,cross(N,T)) / (a * aspect);
    var h2 = hx*hx + hy*hy + NoH*NoH;
    distribution = 1.0 / max(PI*a2*h2*h2,1e-9);
  }
  var lit = radiance * NoL * (diffuse / PI + distribution * vis * Fr) + scattered;
  // A second dielectric lobe attenuates the base layer.
  var cf = D.coat.x * (0.04 + 0.96 * pow(clamp(1.0 - VoH,0.0,1.0),5.0));
  var ca = max(0.0016,D.coat.y*D.coat.y);
  var cd = NoH*NoH*(ca*ca-1.0)+1.0;
  var coatD = ca*ca / max(PI*cd*cd,1e-10);
  return lit * (1.0-cf) + radiance * (cf * coatD * NoL / (4.0 * max(NoV,NoL)));
#else
  return radiance * NoL * (diffuse / PI + Dd * vis * Fr);
#endif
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
  base *= textureSample(map, mapSampler, o.uv.xy);
#endif
  /*roarSurface*/
#if PHYSICAL
  var px = dpdx(o.worldPos);
  var py = dpdy(o.worldPos);
  var tx = dpdx(o.uv.zw);
  var ty = dpdy(o.uv.zw);
#if NORMAL_MAP
  var detail = textureSample(normalMap, mapSampler, o.uv.zw).rgb * 2.0 - 1.0;
#endif
#endif
  // Shadow look-up before any early exit (texture sampling must stay in uniform control flow).
  let shadow = shadowAmount(o.shadowPos,o.viewDepth);
  if (base.a < D.pbr.z) { discard; }
#if UNLIT
  var color = base.rgb;
#else
  var N = normalize(o.normal);
  if (!front) { N = -N; }
  var T = vec3f(0.0);
#if PHYSICAL
  var hand = sign(tx.x * ty.y - ty.x * tx.y);
  T = (px * ty.y - py * tx.y) * hand;
  T -= N * dot(N, T);
  if (dot(T,T) < 1e-18) {
    T = cross(N,vec3f(0.0,1.0,0.0));
    if (abs(N.y) > 0.98) { T = cross(N,vec3f(1.0,0.0,0.0)); }
  }
  T = normalize(T);
  var B = cross(N,T);
#if NORMAL_MAP
  var perturbed = N * detail.z + (T * detail.x + B * (hand * sign(dot(cross(px,py),N))) * detail.y) * D.surface.z;
  if (dot(perturbed,perturbed) > 1e-10) { N = normalize(perturbed); }
#endif
  T = T * cos(D.film.w) + B * sin(D.film.w);
  T -= N * dot(N,T);
  if (dot(T,T) > 1e-10) { T = normalize(T); }
#endif
  let V = normalize(F.cameraPos.xyz - o.worldPos);
  var orm = vec3f(1.);
#if ORM
  orm = textureSample(ormMap,mapSampler,o.uv.xy).rgb;
#endif
  var rough = clamp(D.pbr.y*orm.g, 0.04, 1.0);
  var metal = D.pbr.x*orm.b;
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
#if PHYSICAL
  var ratio = (D.coat.z-1.0)/(D.coat.z+1.0);
  var nv = clamp(dot(N,V),0.0,1.0);
  var transmit = D.coat.w*(1.0-metal);
  var diffuse = base.rgb * (1.0-metal)*(1.0-D.coat.w);
  var f0 = mix(vec3f(ratio*ratio),base.rgb,metal);
  if (D.film.x > 0.0) {
    // Approximate thin-film interference at red, green and blue wavelengths.
    var phase = 4.0*PI*D.film.y*sqrt(1.69-1.0+nv*nv);
    var tint = vec3f(0.5)+0.5*cos(vec3f(phase)/vec3f(650.0,510.0,475.0));
    f0 = mix(f0, f0+(vec3f(1.0)-f0)*tint*0.45, D.film.x);
  }
  var edge = pow(1.0-nv,5.0);
  var through = transmit*(1.0-edge)*(1.0-ratio*ratio);
#if REFRACT
#else
  base.a *= 1.0-0.85*through;
#endif
#else
  let diffuse = base.rgb * (1.0 - metal);
  let f0 = mix(vec3f(0.04), base.rgb, metal);
#endif
  var color = vec3f(0.0);
  let nDir = i32(F.shadowInfo.z);
  for (var i = 0; i < ${MAX_DIR}; i++) {
    if (i >= nDir) { break; }
    var rad = F.dirColor[i].rgb;
    if (D.pbr.w > 0.5 && f32(i) == F.ambient.w) { rad *= shadow; }
#if CLOUD_SHADOW
    rad *= cloudShade(o.worldPos, F.dirDir[i].xyz);
#endif
    color += surfaceLight(N, V, F.dirDir[i].xyz, rad, diffuse, f0, a, T);
  }
  let nPoint = i32(F.shadowInfo.w);
  for (var i = 0; i < ${MAX_POINT}; i++) {
    if (i >= nPoint) { break; }
    let toL = F.pointPos[i].xyz - o.worldPos;
    let U=F.panels[i*2].xyz;
    let W=F.panels[i*2+1].xyz;
    let axis=cross(U,W);
    if(dot(axis,axis)>0.0){
      for(var j=0;j<16;j++){
        let delta=toL+U*((f32(j%4)+0.5)*0.25-0.5)+W*((f32(j/4)+0.5)*0.25-0.5);
        let d=max(length(delta),0.0001);
        let weight=max(0.0,-dot(axis,delta)/d)*distanceFade(d,F.pointPos[i].w)/(16.0*max(d*d,0.0001));
        color+=surfaceLight(N,V,delta/d,F.pointColor[i].rgb*weight,diffuse,f0,a,T);
      }
      continue;
    }
    let d = max(length(toL),0.0001);
    var rad = F.pointColor[i].rgb * distanceFade(d, F.pointPos[i].w) / max(d * d, 0.01);
    if (D.pbr.w > 0.5 && f32(i) == F.bulbShadow.x) { rad *= bulbShadowAt(o.worldPos, F.pointPos[i].xyz); }
    color += surfaceLight(N, V, toL / d, rad, diffuse, f0, a, T);
  }
  let nSpot = i32(F.counts.x);
  for (var i = 0; i < ${MAX_SPOT}; i++) {
    if (i >= nSpot) { break; }
    let toL = F.spotPos[i].xyz - o.worldPos;
    let d = length(toL);
    let L = toL / d;
    let cone = smoothstep(F.spotDir[i].w, F.spotColor[i].w, dot(-L, F.spotDir[i].xyz));
    let rad = F.spotColor[i].rgb * cone * distanceFade(d, F.spotPos[i].w) / max(d * d, 0.01);
    color += surfaceLight(N, V, L, rad, diffuse, f0, a, T);
  }
  let irradiance = mix(F.hemiGround.rgb, F.hemiSky.rgb, N.y * 0.5 + 0.5) + F.ambient.rgb;
  color += irradiance * diffuse * orm.r / PI;
  let envStrength = F.hemiSky.w;
  if (envStrength > 0.0) {
    let NoV = max(dot(N, V), 1e-4);
    let R = reflect(-V, N);
    var env = vec3f(0.9 + 0.8 * clamp(R.y * 0.5 + 0.5, 0.0, 1.0)) * envStrength;
    var envDiffuse = vec3f(1.35 + 0.4 * (N.y * 0.5 + 0.5)) * envStrength;
#if ENV_MAP
    env = textureSampleLevel(envMap, envSampler, equirectUv(R), rough * F.counts.y).rgb * envStrength;
    envDiffuse = textureSampleLevel(envMap, envSampler, equirectUv(N), F.counts.y - 1.0).rgb * envStrength;
#endif
    let c0 = vec4f(-1.0, -0.0275, -0.572, 0.022);
    let c1 = vec4f(1.0, 0.0425, 1.04, -0.04);
    let r = rough * c0 + c1;
    let a004 = min(r.x * r.x, exp2(-9.28 * NoV)) * r.x + r.y;
    let ab = vec2f(-1.04, 1.04) * a004 + r.zw;
#if PHYSICAL
    var coatF = D.coat.x*(0.04+0.96*edge);
    var coatEnv = env;
#if ENV_MAP
    if (D.coat.x > 0.0) {
      coatEnv = textureSampleLevel(envMap, envSampler, equirectUv(R), D.coat.y*F.counts.y).rgb * envStrength;
    }
#if REFRACT
#else
    if (through > 0.0) {
      var ray = refract(-V,N,1.0/D.coat.z);
      var behind = textureSampleLevel(envMap, envSampler, equirectUv(ray), rough*F.counts.y).rgb;
      color += behind * base.rgb * through * envStrength;
      base.a *= 1.0/(1.0-0.85*through) * (1.0-0.5*through);
    }
#endif
#endif
    color += (env*(f0*ab.x+ab.y)*(1.0-coatF)+coatEnv*coatF)*D.surface.y + orm.r*envDiffuse*diffuse*(1.0-coatF);
#else
    color += env * (f0 * ab.x + ab.y) + orm.r * envDiffuse * diffuse;
#endif
  }
#endif
#if REFRACT
#if THICKNESS_MAP
  let fraction = textureSample(thicknessMap,mapSampler,o.uv.xy).g;
  var tint = vec3f(1.0);
  if (fraction > 0.0) { tint = pow(D.tintTurns.rgb,vec3f(fraction)); }
#else
  let fraction = 1.0;
  let tint = D.tintTurns.rgb;
#endif
  let bent = refract(-V, N, 1.0/D.coat.z);
  let hit = F.proj * F.view * vec4f(o.worldPos + bent*D.surface.w*fraction, 1.0);
  let screen = hit.xy / max(hit.w, 0.0001) * vec2f(0.5,-0.5) + 0.5;
  let border = min(min(screen.x,screen.y),min(1.0-screen.x,1.0-screen.y));
  let visible = smoothstep(0.0,0.04,border) * step(0.0001,hit.w);
  var transmitted = textureSampleLevel(backdrop,mapSampler,clamp(screen,vec2f(0.0),vec2f(1.0)),0.0).rgb;
#if ENV_MAP
  transmitted = mix(textureSampleLevel(envMap,envSampler,equirectUv(bent),rough*F.counts.y).rgb*F.hemiSky.w,transmitted,visible);
#else
  base.a *= 1.0-through*(1.0-visible);
  transmitted *= visible;
#endif
  color += base.rgb * through * transmitted * tint;
#endif
  color += D.emissive.rgb;
  if (F.fogColor.w > 0.5) {
    color = mix(color, F.fogColor.rgb, smoothstep(F.fogRange.x, F.fogRange.y, o.viewDepth));
  }
#if HDR
  return vec4f(color, base.a);
#else
  return vec4f(linearToSRGB(toneMap(color, F.cameraPos.w)), base.a);
#endif
}
`;

/** Depth only, for the sun's shadow picture. */
export const DEPTH = /* wgsl */ `
override cascadeLevel: u32 = 0u;
${FRAME}
${VERTEX_IN}
@vertex fn vs(v: VIn) -> @builtin(position) vec4f {
#if MASK
  return F.proj * F.view * place(v).world;
#else
  let q=F.lightVP * place(v).world;
  let tile=F.tiles[cascadeLevel];
  return vec4f(q.xy*tile.x+tile.yz,q.zw);
#endif
}
#if MASK
@fragment fn fs() -> @location(0) vec4f { return vec4f(1.0); }
#endif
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
#if HDR
  return D.color;
#else
  return vec4f(linearToSRGB(D.color.rgb), D.color.a);
#endif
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

const COLOR_OUT = /* wgsl */ `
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
`;

/** Round soft dots that keep their size on screen (particles, dust, rain). One small square per point. */
export const POINTS = /* wgsl */ `
${FRAME}
${COLOR_OUT}
struct PO { @builtin(position) clip: vec4f, @location(0) c: vec2f };
@vertex fn vs(@builtin(vertex_index) vi: u32, @location(0) pos: vec3f) -> PO {
  var corners = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1));
  let c = corners[vi];
  let mv = F.view * D.model * vec4f(pos, 1.0);
  let clip = F.proj * mv;
  let px = D.pbr.x * (D.pbr.y / max(-mv.z, 0.001));
  return PO(vec4f(clip.xy + c * px / D.pbr.zw * clip.w, clip.zw), c * 0.5);
}
@fragment fn fs(o: PO) -> @location(0) vec4f {
  let d = length(o.c);
  if (d > 0.5) { discard; }
#if HDR
  return vec4f(D.color.rgb, D.color.a * smoothstep(0.5, 0.35, d));
#else
  return vec4f(linearToSRGB(toneMap(D.color.rgb, F.cameraPos.w)), D.color.a * smoothstep(0.5, 0.35, d));
#endif
}
`;

/** Pictures that always face the camera. */
export const SPRITE = /* wgsl */ `
${FRAME}
${COLOR_OUT}
struct SO { @builtin(position) clip: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) vi: u32) -> SO {
  var corners = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1));
  let c = corners[vi] * 0.5;
  var centre = F.view * D.model * vec4f(0.0, 0.0, 0.0, 1.0);
  centre = vec4f(centre.xy + c * D.pbr.xy, centre.zw);
  return SO(F.proj * centre, c + 0.5);
}
@fragment fn fs(o: SO) -> @location(0) vec4f {
  var c = D.color * textureSample(map, mapSampler, o.uv);
  if (c.a < 0.01) { discard; }
#if HDR
  return c;
#else
  return vec4f(linearToSRGB(toneMap(c.rgb, F.cameraPos.w)), c.a);
#endif
}
`;

const SKY_COMMON = /* wgsl */ `
const PI = 3.141592653589793;
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn noise(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1, 0)), u.x), mix(hash(i + vec2f(0, 1)), hash(i + vec2f(1, 1)), u.x), u.y);
}
struct Q { @builtin(position) p: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> Q {
  let xy = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return Q(vec4f(xy * 2.0 - 1.0, 0.0, 1.0), vec2f(xy.x, 1.0 - xy.y));
}
`;

/** The painted sky, baked into a 360° picture whenever it changes (same maths as SKY_BAKE_FS). */
export const SKY_BAKE = /* wgsl */ `
${SKY_COMMON}
struct Sky { sun: vec4f, p: vec4f };   // p: x haze, y brightness
@group(0) @binding(0) var<uniform> S: Sky;
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let lon = (q.uv.x - 0.5) * 2.0 * PI;
  let lat = (0.5 - q.uv.y) * PI;
  let d = vec3f(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon));
  let sun = normalize(S.sun.xyz);
  let sunUp = clamp(sun.y, -0.3, 1.0);
  let day = smoothstep(-0.15, 0.25, sunUp);
  let low = (1.0 - smoothstep(0.0, 0.45, sunUp)) * smoothstep(-0.2, 0.0, sunUp);
  let h = max(d.y, 0.0);
  let zenith = mix(vec3f(0.01, 0.015, 0.04), vec3f(0.10, 0.28, 0.75), day);
  var horizon = mix(vec3f(0.03, 0.04, 0.08), vec3f(0.62, 0.76, 0.95), day);
  horizon = mix(horizon, vec3f(1.0, 0.52, 0.25), low * (0.75 * day + 0.25));
  var col = mix(horizon, zenith, pow(h, 0.5));
  col = mix(col, horizon * 1.1, S.p.x * exp(-h * 6.0));
  let cosA = dot(d, sun);
  let sunCol = mix(vec3f(1.0, 0.45, 0.2), vec3f(1.0, 0.95, 0.85), smoothstep(0.0, 0.5, sunUp));
  col += sunCol * pow(max(cosA, 0.0), 12.0) * (0.25 + 0.5 * low) * day;
  col += sunCol * pow(max(cosA, 0.0), 300.0) * 2.0 * day;
  col += sunCol * smoothstep(0.9993, 0.9996, cosA) * 25.0 * smoothstep(-0.05, 0.02, sunUp);
  let stars = step(0.997, hash(floor(vec2f(q.uv.x, 1.0 - q.uv.y) * vec2f(1024.0, 512.0)))) * (1.0 - smoothstep(-0.12, 0.0, sun.y)) * smoothstep(0.0, 0.2, d.y);
  col += vec3f(stars) * 3.0;
  if (d.y < 0.0) { col = mix(horizon * 0.35, vec3f(0.06, 0.06, 0.07) * (0.3 + day), smoothstep(0.0, 0.25, -d.y)); }
  return vec4f(col * S.p.y, 1.0);
}
`;

/** The sky behind everything, with live drifting clouds, storms and lightning (same maths as SKY_BG_FS). */
export const SKY_BG = /* wgsl */ `
${SKY_COMMON}
${COLOR_OUT}
struct Bg { invVP: mat4x4f, sun: vec4f, a: vec4f, b: vec4f };   // a: clouds, storm, flash, time · b: wind, brightness, plain, exposure
@group(0) @binding(0) var<uniform> B: Bg;
@group(0) @binding(1) var env: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
fn fbm(p0: vec2f) -> f32 { var v = 0.0; var a = 0.5; var p = p0; for (var i = 0; i < 6; i++) { v += a * noise(p); p = p * 2.02 + 3.1; a *= 0.5; } return v; }
fn density(p: vec2f) -> f32 {
  let cover = mix(B.a.x, 1.0, B.a.y * 0.85);
  return smoothstep(1.0 - cover * 0.8, 1.25 - cover * 0.8, fbm(p));
}
fn equirectUv(d: vec3f) -> vec2f { return vec2f(atan2(d.z, d.x) / (2.0 * PI) + 0.5, 0.5 - asin(clamp(d.y, -1.0, 1.0)) / PI); }
#if VOLUME
// Real cloud volumes: march a ray through a layer of 3D noise 1.5–3.5 km up, with light marched towards the sun.
fn h3(p0: vec3f) -> f32 { var p = fract(p0 * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
fn n3(x: vec3f) -> f32 {
  let i = floor(x); var f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3f(1.0, 0.0, 0.0)), f.x), mix(h3(i + vec3f(0.0, 1.0, 0.0)), h3(i + vec3f(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(h3(i + vec3f(0.0, 0.0, 1.0)), h3(i + vec3f(1.0, 0.0, 1.0)), f.x), mix(h3(i + vec3f(0.0, 1.0, 1.0)), h3(i + vec3f(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}
fn cloudAt(p: vec3f, octaves: i32) -> f32 {
  let h = (p.y - 1.5) / 2.0;
  if (h < 0.0 || h > 1.0) { return 0.0; }
  var q = p * 0.42 + vec3f(B.a.w * 0.03, 0.0, B.a.w * 0.011) * B.b.x;
  var v = 0.0; var a = 0.5;
  for (var i = 0; i < 4; i++) { if (i >= octaves) { break; } v += a * n3(q); q = q * 2.03 + vec3f(1.7, 9.2, 3.1); a *= 0.5; }
  let cover = mix(B.a.x, 1.0, B.a.y * 0.85);
  let shape = smoothstep(0.0, 0.15, h) * smoothstep(1.0, 0.45, h);
  return max(v * shape - (1.0 - cover) * 0.72 - 0.1 * shape, 0.0) * 9.0;
}
fn cloudHash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn volumeClouds(d: vec3f, c: vec3f, sun: vec3f, px: vec2f) -> vec3f {
  if (d.y <= 0.01) { return c; }
  let storm = B.a.y; let flash = B.a.z;
  let t0 = 1.5 / d.y; let t1 = min(3.5 / d.y, t0 + 14.0);
  let STEPS = 28;
  let dt = (t1 - t0) / f32(STEPS);
  var t = t0 + dt * cloudHash(px);
  var T = 1.0;
  var acc = vec3f(0.0);
  let day = smoothstep(-0.15, 0.25, sun.y);
  let low = (1.0 - smoothstep(0.0, 0.45, sun.y)) * smoothstep(-0.2, 0.0, sun.y);
  let sunCol = mix(vec3f(1.0, 0.97, 0.92), vec3f(1.0, 0.55, 0.32), low) * 2.2 * day * (1.0 - storm * 0.7);
  let ambient = mix(vec3f(0.5, 0.57, 0.7), vec3f(0.5, 0.4, 0.45), low) * mix(0.05, 0.6, day) * (1.0 - storm * 0.5);
  let mu = dot(d, sun);
  let phase = 0.55 * (1.0 - 0.36) / pow(1.0 + 0.36 - 1.2 * mu, 1.5) / 4.0 + 0.45 * 0.08;
  for (var i = 0; i < STEPS; i++) {
    let p = d * t;
    let dens = cloudAt(p, 4);
    if (dens > 0.001) {
      var l = 0.0;
      for (var j = 1; j <= 3; j++) { l += cloudAt(p + sun * 0.22 * f32(j), 2); }
      let toSun = exp(-l * 0.22 * 2.8);
      let powder = 1.0 - exp(-dens * 2.0);
      var light = sunCol * toSun * (phase * 6.0) * mix(1.0, powder, 0.6) + ambient;
      light += vec3f(0.75, 0.8, 1.0) * flash * 3.0;
      let a = exp(-dens * dt);
      acc += T * (1.0 - a) * light;
      T *= a;
      if (T < 0.03) { break; }
    }
    t += dt;
  }
  let fade = smoothstep(0.01, 0.08, d.y);
  return mix(c, c * T + acc * B.b.y, fade);
}
#endif
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let ndc = vec2f(q.uv.x * 2.0 - 1.0, (1.0 - q.uv.y) * 2.0 - 1.0);
  let p = B.invVP * vec4f(ndc, 1.0, 1.0);
  let n = B.invVP * vec4f(ndc, 0.0, 1.0);
  let d = normalize(p.xyz / p.w - n.xyz / n.w);
  var c = textureSampleLevel(env, smp, equirectUv(d), 0.0).rgb;
  let clouds = B.a.x; let storm = B.a.y; let flash = B.a.z; let time = B.a.w; let wind = B.b.x; let bright = B.b.y;
  if (B.b.z < 0.5) {
    c = mix(c, vec3f(0.16, 0.17, 0.2) * bright, storm * 0.7);
#if VOLUME
    if (clouds > 0.0 || storm > 0.0) { c = volumeClouds(d, c, normalize(B.sun.xyz), q.p.xy); }
#else
    if (d.y > 0.0 && (clouds > 0.0 || storm > 0.0)) {
      let at = d.xz / (d.y + 0.08) * 1.3 + vec2f(time * 0.012, time * 0.004) * wind;
      let dens = density(at);
      let sun = normalize(B.sun.xyz);
      let toSun = normalize(sun.xz + 1e-4) * 0.12;
      let shade = density(at + toSun) * 0.6 + density(at + toSun * 2.0) * 0.4;
      let day = smoothstep(-0.15, 0.25, sun.y);
      let low = (1.0 - smoothstep(0.0, 0.45, sun.y)) * smoothstep(-0.2, 0.0, sun.y);
      let lit = mix(vec3f(1.0), vec3f(1.0, 0.62, 0.42), low) * (0.75 + 0.5 * max(dot(d, sun), 0.0));
      let dark = mix(vec3f(0.32, 0.34, 0.4), vec3f(0.42, 0.3, 0.32), low);
      var cloud = mix(lit, dark, clamp(shade * 0.9 + storm * 0.6, 0.0, 1.0));
      cloud *= mix(0.04, 1.0, day) * (1.0 - storm * 0.55) * bright;
      cloud += vec3f(0.75, 0.8, 1.0) * flash * dens * 3.0;
      c = mix(c, cloud, dens * smoothstep(0.0, mix(0.12, 0.03, storm), d.y) * 0.97);
    }
#endif
    c += vec3f(0.6, 0.65, 0.8) * flash * 0.25;
#if HDR
    return vec4f(c, 1.0);
#else
    return vec4f(linearToSRGB(toneMap(c, B.b.w)), 1.0);
#endif
  }
#if HDR
  return vec4f(c, 0.0);
#else
  return vec4f(linearToSRGB(c), 1.0);
#endif
}
`;

const FINITE = /* wgsl */ `
fn finite(c: vec3f) -> vec3f { return select(c, vec3f(0.0), (c != c) | (abs(c) > vec3f(1e30))); }
`;

/** Glow, step 1: keep only the bright parts. */
export const BRIGHT = /* wgsl */ `
${SKY_COMMON}
${FINITE}
@group(0) @binding(0) var<uniform> U: vec4f;   // x threshold
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let c = finite(textureSampleLevel(src, smp, q.uv, 0.0).rgb);
  let l = dot(c, vec3f(0.2126, 0.7152, 0.0722));
  return vec4f(c * smoothstep(U.x, U.x + 0.01, l), 1.0);
}
`;

/** Glow, step 2: soft blur in one direction. */
export const BLUR = /* wgsl */ `
${SKY_COMMON}
@group(0) @binding(0) var<uniform> U: vec4f;   // xy one step
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let d = U.xy;
  var c = textureSampleLevel(src, smp, q.uv, 0.0).rgb * 0.2270270270;
  c += textureSampleLevel(src, smp, q.uv + d * 1.3846153846, 0.0).rgb * 0.3162162162;
  c += textureSampleLevel(src, smp, q.uv - d * 1.3846153846, 0.0).rgb * 0.3162162162;
  c += textureSampleLevel(src, smp, q.uv + d * 3.2307692308, 0.0).rgb * 0.0702702703;
  c += textureSampleLevel(src, smp, q.uv - d * 3.2307692308, 0.0).rgb * 0.0702702703;
  return vec4f(c, 1.0);
}
`;

/** Glow, step 3: the picture plus five glow sizes, tone mapped onto the screen. */
export const COMPOSITE = /* wgsl */ `
${SKY_COMMON}
${COLOR_OUT}
${FINITE}
@group(0) @binding(0) var<uniform> U: vec4f;   // x strength, y radius, z exposure
@group(0) @binding(1) var scene: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var g0: texture_2d<f32>;
@group(0) @binding(4) var g1: texture_2d<f32>;
@group(0) @binding(5) var g2: texture_2d<f32>;
@group(0) @binding(6) var g3: texture_2d<f32>;
@group(0) @binding(7) var g4: texture_2d<f32>;
fn w(f: f32) -> f32 { return mix(f, 1.2 - f, U.y); }
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let s = textureSampleLevel(scene, smp, q.uv, 0.0);
  var c = finite(s.rgb);
  let g = w(1.0) * textureSampleLevel(g0, smp, q.uv, 0.0).rgb + w(0.8) * textureSampleLevel(g1, smp, q.uv, 0.0).rgb
        + w(0.6) * textureSampleLevel(g2, smp, q.uv, 0.0).rgb + w(0.4) * textureSampleLevel(g3, smp, q.uv, 0.0).rgb
        + w(0.2) * textureSampleLevel(g4, smp, q.uv, 0.0).rgb;
  c += g * U.x;
  let lit = linearToSRGB(toneMap(c, U.z));
  let plain = linearToSRGB(min(c, vec3f(1.0)));
  return vec4f(mix(plain, lit, clamp(s.a, 0.0, 1.0)), 1.0);
}
`;

/** Fire: a card that always faces the camera, with rising noise, adding light (same maths as FLAME_FS). */
export const FLAME = /* wgsl */ `
${FRAME}
${COLOR_OUT}
struct FO { @builtin(position) clip: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@location(0) position: vec3f, @location(2) uv: vec2f) -> FO {
  let centre = (D.model * vec4f(0.0, 0.0, 0.0, 1.0)).xyz;
  let sx = length(D.model[0].xyz); let sy = length(D.model[1].xyz);
  let right = vec3f(F.view[0][0], F.view[1][0], F.view[2][0]);
  let world = centre + right * position.x * sx + vec3f(0.0, 1.0, 0.0) * position.y * sy;
  return FO(F.proj * F.view * vec4f(world, 1.0), uv);
}
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn noise(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1, 0)), u.x), mix(hash(i + vec2f(0, 1)), hash(i + vec2f(1, 1)), u.x), u.y);
}
fn fbm(p0: vec2f) -> f32 { var v = 0.0; var a = 0.5; var p = p0; for (var i = 0; i < 5; i++) { v += a * noise(p); p *= 2.1; a *= 0.5; } return v; }
@fragment fn fs(o: FO) -> @location(0) vec4f {
  let uv = o.uv; let seed = D.pbr.x;
  let t = F.hemiGround.w * 1.6 + seed * 10.0;
  let n = fbm(vec2f(uv.x * 3.0 + seed, uv.y * 2.2 - t));
  let shape = 1.0 - abs(uv.x - 0.5) * 2.0 / max(0.08, (1.0 - uv.y) * 0.9 + 0.1);
  var heat = clamp(shape * (1.2 - uv.y) + (n - 0.5) * 1.1 - uv.y * 0.25, 0.0, 1.0);
  heat *= smoothstep(0.0, 0.08, uv.y);
  var col = mix(D.color.rgb * vec3f(0.8, 0.15, 0.02), D.color.rgb, smoothstep(0.15, 0.55, heat));
  col = mix(col, vec3f(1.0, 0.95, 0.8), smoothstep(0.6, 0.95, heat));
  let alpha = smoothstep(0.08, 0.35, heat);
  let glow = col * (1.0 + 4.0 * heat * heat);
#if HDR
  return vec4f(glow * alpha, alpha);
#else
  return vec4f(linearToSRGB(toneMap(glow, F.cameraPos.w)) * alpha, alpha);
#endif
}
`;

/** Mirrors and water (same maths as REFLECT_VS/FS). Group 1 is the surface's own values and reflection picture. */
export const REFLECT = /* wgsl */ `
${FRAME.replace(/@group\(1\)[^\n]*\n/g, '')}
${COLOR_OUT}
struct Refl { model: mat4x4f, normalMat: mat4x4f, reflMatrix: mat4x4f, color: vec4f, params: vec4f, sky: vec4f };  // params: waves, has picture
@group(1) @binding(0) var<uniform> R: Refl;
@group(1) @binding(1) var picture: texture_2d<f32>;
@group(1) @binding(2) var pictureSampler: sampler;
struct RO { @builtin(position) clip: vec4f, @location(0) worldPos: vec3f, @location(1) normal: vec3f, @location(2) flatPos: vec3f, @location(3) viewDepth: f32, @location(4) depth: f32 };
fn wave(p: vec2f, dir: vec2f, freq: f32, speed: f32) -> f32 { return sin(dot(p, dir) * freq + F.hemiGround.w * speed); }
fn height(p: vec2f) -> f32 {
  return (wave(p, normalize(vec2f(1.0, 0.3)), 0.9, 1.3) * 0.5 + wave(p, normalize(vec2f(-0.4, 1.0)), 1.7, 1.9) * 0.25
        + wave(p, normalize(vec2f(0.7, -0.8)), 3.1, 2.7) * 0.12 + wave(p, normalize(vec2f(-1.0, -0.2)), 5.3, 3.4) * 0.06) * 0.12 * R.params.x;
}
// Slope of one small ripple (direction d, frequency f, speed s, height a), as in REFLECT_FS.
fn rip(p: vec2f, d: vec2f, f: f32, s: f32, a: f32) -> vec2f { return d * (a * f * cos(dot(p, d) * f + F.hemiGround.w * s)); }
fn ripples(p: vec2f) -> vec2f {
  return rip(p, vec2f(0.80, 0.60), 6.1, 1.7, 0.012) + rip(p, vec2f(-0.55, 0.83), 8.3, 2.3, 0.009)
       + rip(p, vec2f(0.17, -0.98), 11.7, 2.9, 0.006) + rip(p, vec2f(-0.93, -0.37), 15.9, 3.6, 0.004)
       + rip(p, vec2f(0.62, -0.78), 21.3, 4.4, 0.003) + rip(p, vec2f(-0.29, 0.96), 27.7, 5.1, 0.002);
}
@vertex fn vs(
  @location(0) position: vec3f,
#if SHORE
  @location(3) shore: vec4f,
#endif
) -> RO {
  var pos = position;
  var nor = vec3f(0.0, 0.0, 1.0);
  var depth = 0.0;
#if WATER
  let h = height(pos.xy);
  let e = 0.05;
  let hx = height(pos.xy + vec2f(e, 0.0)) - h;
  let hy = height(pos.xy + vec2f(0.0, e)) - h;
  nor = normalize(vec3f(-hx / e, -hy / e, 1.0));
  pos.z += h;
#if SHORE
  depth = shore.r + h;
#endif
#endif
  let world = R.model * vec4f(pos, 1.0);
  let nm = mat3x3f(R.normalMat[0].xyz, R.normalMat[1].xyz, R.normalMat[2].xyz);
  let viewPos = F.view * world;
  return RO(F.proj * viewPos, world.xyz, normalize(nm * nor), (R.model * vec4f(position, 1.0)).xyz, -viewPos.z, depth);
}
@fragment fn fs(o: RO) -> @location(0) vec4f {
  var N = normalize(o.normal);
  let V = normalize(F.cameraPos.xyz - o.worldPos);
#if WATER
  let g = ripples(o.flatPos.xz) * clamp(0.35 + 0.65 * R.params.x, 0.0, 2.0) * (1.0 - smoothstep(7.0, 30.0, o.viewDepth));
  N = normalize(N + vec3f(-g.x, 0.0, -g.y));
#endif
  let rp = R.reflMatrix * vec4f(o.flatPos, 1.0);
  var uv = rp.xy / rp.w;
#if WATER
  uv += N.xz * 0.04;
#endif
  let pic = textureSampleLevel(picture, pictureSampler, clamp(uv, vec2f(0.001), vec2f(0.999)), 0.0).rgb;
  let refl = select(R.sky.rgb, pic, R.params.y > 0.5);
#if WATER
  let NoV = max(dot(N, V), 0.0);
  let fresnel = 0.02 + 0.98 * pow(1.0 - NoV, 5.0);
  let sunDir = F.dirDir[0].xyz;
  let sunCol = select(vec3f(0.0), F.dirColor[0].rgb, F.shadowInfo.z > 0.5);
  let deep = R.color.rgb * (0.25 + 0.35 * max(sunDir.y, 0.0));
  var color = mix(deep, refl, clamp(fresnel * 1.2 + 0.15, 0.0, 1.0));
  let H = normalize(sunDir + V);
  color += sunCol * pow(max(dot(N, H), 0.0), 220.0) * 2.5;
  var alpha = clamp(R.color.a + fresnel, 0.0, 1.0);
#if SHORE
  let t = F.hemiGround.w;
  let d = o.depth;
  let sunUp = max(sunDir.y, 0.0);
  let shallow = (1.0 - smoothstep(0.05, 2.4, d)) * (1.0 - fresnel);
  let shoal = mix(R.color.rgb, vec3f(0.30, 0.62, 0.52), 0.6) * (0.35 + 0.45 * sunUp);
  color = mix(color, shoal, shallow * 0.7);
  alpha = mix(alpha, alpha * 0.45, shallow);
  let wobble = 0.5 * sin(o.flatPos.x * 2.3 + t * 0.7) + 0.5 * sin(o.flatPos.z * 3.1 - t * 0.9);
  var foam = (1.0 - smoothstep(0.0, 0.22 + 0.06 * wobble, d)) * (0.6 + 0.4 * sin(d * 36.0 - t * 2.2 + wobble * 3.0));
  foam = clamp(foam * clamp(0.5 + R.params.x * 0.6, 0.0, 1.0), 0.0, 1.0);
  color = mix(color, vec3f(0.92, 0.95, 0.95) * (0.75 + 0.5 * sunUp), foam * 0.8);
  alpha = max(alpha, foam * 0.85) * smoothstep(0.0, 0.04, d);
#endif
#else
  var color = refl * R.color.rgb;
  let alpha = 1.0;
#endif
  if (F.fogColor.w > 0.5) { color = mix(color, F.fogColor.rgb, smoothstep(F.fogRange.x, F.fogRange.y, o.viewDepth)); }
#if HDR
  return vec4f(color, alpha);
#else
  return vec4f(linearToSRGB(toneMap(color, F.cameraPos.w)), alpha);
#endif
}
`;

/** Bulb shadows: distance from the bulb, written as depth into each side of a cube picture. */
export const BULB_DEPTH = /* wgsl */ `
struct Bulb { vp: mat4x4f, light: vec4f };   // light: xyz position, w far
@group(0) @binding(0) var<uniform> P: Bulb;
struct Draw { model: mat4x4f, normalMat: mat4x4f, color: vec4f, pbr: vec4f, emissive: vec4f, extra: vec4f };
@group(1) @binding(0) var<uniform> D: Draw;
@group(1) @binding(3) var<storage, read> bones: array<mat4x4f>;
${VERTEX_IN}
struct BO { @builtin(position) clip: vec4f, @location(0) world: vec3f };
@vertex fn vs(v: VIn) -> BO {
  let w = place(v).world;
  return BO(P.vp * w, w.xyz);
}
@fragment fn fs(o: BO) -> @builtin(frag_depth) f32 {
  return clamp(length(o.world - P.light.xyz) / P.light.w, 0.0, 1.0);
}
`;
