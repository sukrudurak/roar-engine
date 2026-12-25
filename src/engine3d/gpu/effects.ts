/**
 * The screen effects in WGSL, ported line by line from the WebGL chain (post.ts) so both look the same.
 * Inside each effect `uv` runs like WebGL's (0,0 at the bottom left); tex() and depthAt() turn it the WebGPU way.
 * @internal
 */

const HEAD = /* wgsl */ `
struct P {
  res: vec2f, time: f32, strength: f32,
  near: f32, far: f32, a: f32, b: f32,      // a, b: each effect's own numbers (radius, focus, blur, size, shape …)
  c: vec4f,                                 // colour, sun place, or grading numbers
  lift: vec4f, gain: vec4f, sunColor: vec4f,
  inv: mat4x4f, prev: mat4x4f,
};
@group(0) @binding(0) var<uniform> U: P;
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var depthMap: texture_depth_multisampled_2d;
@group(0) @binding(4) var extra: texture_2d<f32>;
struct Q { @builtin(position) p: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> Q {
  let xy = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return Q(vec4f(xy * 2.0 - 1.0, 0.0, 1.0), xy);   // uv: 0,0 bottom left, like WebGL
}
fn flip(uv: vec2f) -> vec2f { return vec2f(uv.x, 1.0 - uv.y); }
fn tex(uv: vec2f) -> vec3f { return textureSampleLevel(src, smp, flip(uv), 0.0).rgb; }
fn tex2(uv: vec2f) -> vec3f { return textureSampleLevel(extra, smp, flip(uv), 0.0).rgb; }
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(12.9898, 78.233))) * 43758.5453); }
fn rawDepth(uv: vec2f) -> f32 {
  let size = vec2f(textureDimensions(depthMap));
  let c = clamp(vec2i(flip(clamp(uv, vec2f(0.0), vec2f(1.0))) * size), vec2i(0), vec2i(size) - 1);
  return textureLoad(depthMap, c, 0);
}
fn linearDepth(uv: vec2f) -> f32 {
  let z = rawDepth(uv) * 2.0 - 1.0;
  return 2.0 * U.near * U.far / (U.far + U.near - z * (U.far - U.near));
}
`;

const fx = (body: string) => HEAD + body;

export const EFFECTS: Record<string, string> = {
  ssr: fx(`
fn pointAt(uv: vec2f) -> vec3f {
  return vec3f((uv*2.0-1.0)/U.c.xy,1.0)*linearDepth(uv);
}
fn slope(p: vec3f,uv: vec2f,delta: vec2f) -> vec3f {
  let a = pointAt(uv+delta)-p;
  let b = p-pointAt(uv-delta);
  return select(b,a,abs(a.z)<abs(b.z));
}
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let p = pointAt(q.uv);
  let original = vec4f(tex(q.uv),1.0);
  if (p.z>=U.far*0.99 || U.strength<=0.0) { return original; }
  let n = cross(slope(p,q.uv,vec2f(1.0/U.res.x,0.0)),slope(p,q.uv,vec2f(0.0,1.0/U.res.y)));
  if (dot(n,n)<1e-20) { return original; }
  let ray = reflect(normalize(p),normalize(n));
  var prev = 0.0;
  for (var i=1;i<=32;i++) {
    let t = f32(i)/32.0;
    let dist = U.a*t*t;
    let hit = p+ray*dist;
    if (hit.z<=U.near) { break; }
    let uv = (hit.xy*U.c.xy/hit.z+1.0)*0.5;
    let edge = min(uv,1.0-uv);
    if (min(edge.x,edge.y)<=0.0) { break; }
    let gap = hit.z-linearDepth(uv);
    if (gap>0.0 && prev<0.0 && gap<0.03+U.a*t/16.0) {
      var lo=U.a*pow(f32(i-1)/32.0,2.0);
      var hi=dist;
      var refined=uv;
      for(var j=0;j<4;j++){
        let mid=(lo+hi)*0.5;
        let probe=p+ray*mid;
        let coord=(probe.xy*U.c.xy/probe.z+1.0)*0.5;
        if(probe.z>linearDepth(coord)){hi=mid;refined=coord;}else{lo=mid;}
      }
      let fade = smoothstep(0.0,0.08,min(edge.x,edge.y))*(1.0-t*t);
      return vec4f(mix(original.rgb,tex(refined),U.strength*fade),1.0);
    }
    prev = gap;
  }
  return original;
}`),
  ao: fx(`
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let uv = q.uv; let c = tex(uv); let d = linearDepth(uv);
  if (d > U.far * 0.99) { return vec4f(c, 1.0); }
  var occ = 0.0;
  let r = U.a * 40.0 / max(d, 0.5);
  let a = hash(uv * U.res) * 6.2831;
  for (var i = 0; i < 12; i++) {
    let t = (f32(i) + 0.5) / 12.0;
    let ang = a + f32(i) * 2.399963;
    let off = vec2f(cos(ang), sin(ang)) * r * sqrt(t) / U.res;
    let diff = d - linearDepth(uv + off);
    occ += smoothstep(0.02, 0.2, diff) * (1.0 - smoothstep(U.a * 0.5, U.a * 2.0, diff));
  }
  return vec4f(c * (1.0 - occ / 12.0 * U.strength), 1.0);
}`),
  focus: fx(`
fn coc(uv: vec2f) -> f32 { let d = linearDepth(uv); return clamp(abs(d - U.a) / max(d, 0.001), 0.0, 1.0); }
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let uv0 = q.uv; let c0 = coc(uv0); let maxR = U.b * 12.0;
  var sum = tex(uv0); var wsum = 1.0;
  for (var i = 0; i < 32; i++) {
    let t = (f32(i) + 0.5) / 32.0; let ang = f32(i) * 2.399963;
    let off = vec2f(cos(ang), sin(ang) * U.c.x) * sqrt(t) * maxR * c0 / U.res;
    let uv = uv0 + off;
    let w = smoothstep(0.0, 0.2, coc(uv) + 0.05);
    sum += tex(uv) * w; wsum += w;
  }
  return vec4f(sum / wsum, 1.0);
}`),
  godRays: fx(`
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let c = tex(q.uv);
  if (U.c.z < 0.5) { return vec4f(c, 1.0); }
  let sunUv = U.c.xy;
  let delta = (q.uv - sunUv) / 48.0 * 0.85;
  var uv = q.uv; var decay = 1.0; var light = 0.0;
  for (var i = 0; i < 48; i++) {
    uv -= delta;
    let cu = clamp(uv, vec2f(0.0), vec2f(1.0));
    let sky = step(0.9999, rawDepth(cu));
    light += sky * max(dot(tex(cu), vec3f(0.333)) - 0.45, 0.0) * decay;
    decay *= 0.955;
  }
  let fade = 1.0 - smoothstep(0.4, 1.2, length((q.uv - sunUv) * vec2f(U.res.x / U.res.y, 1.0)));
  return vec4f(c + U.sunColor.rgb * light * 0.09 * U.strength * fade, 1.0);
}`),
  motionBlur: fx(`
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let z = rawDepth(q.uv);
  var world = U.inv * vec4f(q.uv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
  world /= world.w;
  let prev = U.prev * world;
  let prevUv = select(q.uv, prev.xy / max(prev.w,0.0001) * 0.5 + 0.5, prev.w > 0.0001);
  let vel = clamp((q.uv - prevUv) * U.strength, vec2f(-0.04), vec2f(0.04));
  var sum = vec3f(0.0);
  for (var i = 0; i < 10; i++) { sum += tex(q.uv - vel * (f32(i) / 9.0 - 0.5)); }
  return vec4f(sum / 10.0, 1.0);
}`),
  outline: fx(`
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let c = tex(q.uv); let m = tex2(q.uv).r;
  var edge = 0.0;
  for (var i = 0; i < 8; i++) {
    let ang = f32(i) * 0.785398;
    let off = vec2f(cos(ang), sin(ang)) * U.a / U.res;
    edge = max(edge, abs(tex2(q.uv + off).r - m));
  }
  return vec4f(mix(c, U.c.rgb, edge * U.strength), 1.0);
}`),
  trail: fx(`
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let now = tex(q.uv);
  var old = tex2(q.uv) * U.strength;
  old *= step(vec3f(0.02), old);
  return vec4f(max(now, old), 1.0);
}`),
  smooth: fx(`
fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.299, 0.587, 0.114)); }
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let uv = q.uv; let px = 1.0 / U.res;
  let rgbM = tex(uv);
  let lNW = luma(tex(uv + vec2f(-1.0, -1.0) * px)); let lNE = luma(tex(uv + vec2f(1.0, -1.0) * px));
  let lSW = luma(tex(uv + vec2f(-1.0, 1.0) * px)); let lSE = luma(tex(uv + vec2f(1.0, 1.0) * px));
  let lM = luma(rgbM);
  let lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
  let lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  if(lMax-lMin<max(0.03125,lMax*0.125)){return vec4f(rgbM,1.0);}
  var dir = vec2f(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
  let reduce = max((lNW + lNE + lSW + lSE) * 0.03125, 1.0 / 128.0);
  let rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + reduce);
  dir = clamp(dir * rcp, vec2f(-8.0), vec2f(8.0)) * px;
  let a = 0.5 * (tex(uv + dir * (1.0 / 3.0 - 0.5)) + tex(uv + dir * (2.0 / 3.0 - 0.5)));
  let b = a * 0.5 + 0.25 * (tex(uv - dir * 0.5) + tex(uv + dir * 0.5));
  let lB = luma(b);
  return vec4f(select(b, a, lB < lMin || lB > lMax), 1.0);
}`),
  pixel: fx(`
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let cell = vec2f(max(U.a, 1.0)) / U.res;
  return vec4f(tex((floor(q.uv / cell) + 0.5) * cell), 1.0);
}`),
  chromatic: fx(`
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let d = q.uv - 0.5;
  let off = d * dot(d, d) * 0.06 * U.strength;
  return vec4f(tex(q.uv + off).r, tex(q.uv).g, tex(q.uv - off).b, 1.0);
}`),
  rgbShift: fx(`
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let off = vec2f(U.strength * 0.006, U.strength * 0.002);
  return vec4f(tex(q.uv + off).r, tex(q.uv).g, tex(q.uv - off).b, 1.0);
}`),
  glitch: fx(`
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let t = floor(U.time * 12.0);
  let band = floor(q.uv.y * 24.0);
  let on = step(1.0 - 0.25 * U.strength, hash(vec2f(band, t)));
  let shift = (hash(vec2f(t, band + 7.0)) - 0.5) * 0.12 * U.strength * on;
  let uv = vec2f(fract(q.uv.x + shift), q.uv.y);
  let split = 0.008 * U.strength * on;
  var c = vec3f(tex(uv + vec2f(split, 0.0)).r, tex(uv).g, tex(uv - vec2f(split, 0.0)).b);
  c += (hash(q.uv * U.res + t) - 0.5) * 0.15 * U.strength;
  return vec4f(c, 1.0);
}`),
  dots: fx(`
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let c = tex(q.uv);
  let grey = dot(c, vec3f(0.299, 0.587, 0.114));
  let s = sin(0.785); let co = cos(0.785);
  var p = q.uv * U.res;
  p = vec2f(co * p.x - s * p.y, s * p.x + co * p.y) * (3.14159 / max(U.a, 1.0));
  let pattern = sin(p.x) * sin(p.y) * 4.0;
  return vec4f(vec3f(grey * 10.0 - 5.0 + pattern), 1.0);
}`),
  halftone: fx(`
fn dotsAt(uv: vec2f, v: f32, angle: f32) -> f32 {
  var p = uv * U.res;
  let s = sin(angle); let co = cos(angle);
  p = vec2f(co * p.x - s * p.y, s * p.x + co * p.y);
  let cell = max(U.a, 2.0);
  let f = fract(p / cell) - 0.5;
  let r = sqrt(clamp(v, 0.0, 1.0)) * 0.7;
  return 1.0 - smoothstep(r - 0.06, r + 0.06, length(f));
}
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let ink = 1.0 - tex(q.uv);
  return vec4f(1.0 - vec3f(dotsAt(q.uv, ink.r, 0.26), dotsAt(q.uv, ink.g, 1.31), dotsAt(q.uv, ink.b, 0.0)), 1.0);
}`),
  grade: fx(`
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let c = tex(q.uv);
  var g = c + vec3f(U.c.z, U.c.w, -U.c.z) * 0.5;
  g = g * U.gain.rgb + U.lift.rgb * (1.0 - g);
  let l = dot(g, vec3f(0.2126, 0.7152, 0.0722));
  g = mix(vec3f(l), g, U.c.x);
  g = (g - 0.5) * U.c.y + 0.5;
  return vec4f(mix(c, clamp(g, vec3f(0.0), vec3f(1.0)), U.strength), 1.0);
}`),
  posterise: fx(`
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let c = tex(q.uv);
  let n = clamp(floor(U.a), 2.0, 256.0) - 1.0;
  return vec4f(mix(c, floor(c * n + vec3f(0.5)) / n, U.strength), 1.0);
}`),
  invert: fx(`
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let c = tex(q.uv);
  return vec4f(mix(c, vec3f(1.0) - c, U.strength), 1.0);
}`),
  sepia: fx(`
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let c = tex(q.uv);
  let s = vec3f(dot(c, vec3f(0.393, 0.769, 0.189)), dot(c, vec3f(0.349, 0.686, 0.168)), dot(c, vec3f(0.272, 0.534, 0.131)));
  return vec4f(mix(c, min(s, vec3f(1.0)), U.strength), 1.0);
}`),
  film: fx(`
@fragment fn fs(q: Q) -> @location(0) vec4f {
  var c = tex(q.uv);
  let n = hash(q.uv * U.res + fract(U.time) * 100.0) - 0.5;
  c += c * n * U.strength * 0.6;
  c *= 1.0 - U.strength * 0.15 * (0.5 + 0.5 * sin(q.uv.y * U.res.y * 1.5));
  if (U.a > 0.5) { c = vec3f(dot(c, vec3f(0.3, 0.59, 0.11))); }
  return vec4f(c, 1.0);
}`),
  letterbox: fx(`
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let bar = 0.5 * (1.0 - (U.res.x / U.res.y) / U.a);
  let inside = step(bar, q.uv.y) * step(q.uv.y, 1.0 - bar);
  return vec4f(tex(q.uv) * inside, 1.0);
}`),
  vignette: fx(`
@fragment fn fs(q: Q) -> @location(0) vec4f {
  let d = (q.uv - 0.5) * vec2f(U.res.x / U.res.y, 1.0);
  let v = smoothstep(0.85, 0.25, length(d) * (0.6 + U.strength * 0.6));
  return vec4f(tex(q.uv) * mix(1.0, v, clamp(U.strength, 0.0, 1.0)), 1.0);
}`),
  copy: fx(`
@fragment fn fs(q: Q) -> @location(0) vec4f { return vec4f(tex(q.uv), 1.0); }`),
};
