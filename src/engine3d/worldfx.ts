/**
 * Shaders for the bigger world features of Roar's 3D renderer: the painted sky (realSky), 360° sky
 * pictures (skybox), mirrors, water with waves and shadows from bulbs. Downloaded the first time a game
 * uses one of them; the renderer keeps a reference once loaded.
 * @internal
 */

const COMMON = /* glsl */ `
#define PI 3.141592653589793
vec3 linearToSRGB(vec3 c) {
  c = max(c, 0.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
vec3 toneMap(vec3 color, float exposure) {
  color *= exposure / 0.6;
  const mat3 inM = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 outM = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  color = inM * color;
  vec3 a = color * (color + 0.0245786) - 0.000090537;
  vec3 b = color * (0.983729 * color + 0.4329510) + 0.238081;
  return clamp(outM * (a / b), 0.0, 1.0);
}
vec2 equirectUv(vec3 d) {
  return vec2(atan(d.z, d.x) / (2.0 * PI) + 0.5, asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5);
}
`;

/** Full-screen triangle strip (same quad as the other passes). */
export const QUAD_VS = /* glsl */ `
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }
`;

/**
 * Paint the sky into a 360° picture (equirectangular): blue overhead, pale at the horizon,
 * warm near a low sun, a bright sun disc, soft clouds, dark ground below.
 */
export const SKY_BAKE_FS = /* glsl */ `
precision highp float;
${COMMON}
in vec2 vUv;
uniform vec3 uSun;
uniform float uClouds;
uniform float uHaze;
uniform float uBrightness;
out vec4 outColor;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}

void main() {
  // Direction for this pixel of the 360° picture.
  float lon = (vUv.x - 0.5) * 2.0 * PI;
  float lat = (vUv.y - 0.5) * PI;
  vec3 d = vec3(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon));
  vec3 sun = normalize(uSun);
  float sunUp = clamp(sun.y, -0.3, 1.0);
  float day = smoothstep(-0.15, 0.25, sunUp);            // 0 night … 1 day
  float low = (1.0 - smoothstep(0.0, 0.45, sunUp)) * smoothstep(-0.2, 0.0, sunUp);  // sunset / sunrise warmth (gone at night)
  float h = max(d.y, 0.0);

  vec3 zenith = mix(vec3(0.01, 0.015, 0.04), vec3(0.10, 0.28, 0.75), day);
  vec3 horizon = mix(vec3(0.03, 0.04, 0.08), vec3(0.62, 0.76, 0.95), day);
  horizon = mix(horizon, vec3(1.0, 0.52, 0.25), low * (0.75 * day + 0.25));
  vec3 col = mix(horizon, zenith, pow(h, 0.5));

  // Haze: the air near the horizon is paler.
  col = mix(col, horizon * 1.1, uHaze * exp(-h * 6.0));

  // Glow around the sun and the sun itself.
  float cosA = dot(d, sun);
  vec3 sunCol = mix(vec3(1.0, 0.45, 0.2), vec3(1.0, 0.95, 0.85), smoothstep(0.0, 0.5, sunUp));
  col += sunCol * pow(max(cosA, 0.0), 12.0) * (0.25 + 0.5 * low) * day;
  col += sunCol * pow(max(cosA, 0.0), 300.0) * 2.0 * day;
  col += sunCol * smoothstep(0.9993, 0.9996, cosA) * 25.0 * smoothstep(-0.05, 0.02, sunUp);

  // Clouds on a flat ceiling high above.
  if (d.y > 0.0 && uClouds > 0.0) {
    vec2 p = d.xz / (d.y + 0.08) * 1.4;
    float n = fbm(p + 3.7);
    float cover = smoothstep(1.0 - uClouds * 0.75, 1.0 - uClouds * 0.75 + 0.35, n);
    float lit = 0.6 + 0.4 * max(dot(normalize(vec3(d.x, 0.4, d.z)), sun), 0.0);
    vec3 cloud = mix(vec3(0.05, 0.05, 0.08), mix(vec3(1.0, 0.6, 0.4), vec3(1.0), 1.0 - low), day) * lit;
    col = mix(col, cloud, cover * smoothstep(0.0, 0.15, d.y) * 0.95);
  }

  // A few stars at night.
  float stars = step(0.997, hash(floor(vUv * vec2(1024.0, 512.0)))) * (1.0 - smoothstep(-0.12, 0.0, sun.y)) * smoothstep(0.0, 0.2, d.y);
  col += vec3(stars) * 3.0;

  // Ground below the horizon: dim and a little of the sky colour.
  if (d.y < 0.0) col = mix(horizon * 0.35, vec3(0.06, 0.06, 0.07) * (0.3 + day), smoothstep(0.0, 0.25, -d.y));

  outColor = vec4(col * uBrightness, 1.0);
}`;

/** Draw the 360° sky picture behind everything; a painted sky also gets live, drifting clouds. */
export const SKY_BG_FS = /* glsl */ `
precision highp float;
${COMMON}
in vec2 vUv;
uniform sampler2D uEnvMap;
uniform mat4 uInvViewProj;
uniform float uExposure;
uniform int uPlain;           // 1 = a photo: show its own colours (no tone curve)
uniform vec3 uSun;
uniform float uClouds;
uniform float uStorm;
uniform float uFlash;
uniform float uTime;
uniform float uWind;
uniform float uBrightness;
out vec4 outColor;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { v += a * noise(p); p = p * 2.02 + 3.1; a *= 0.5; } return v; }
#ifdef VOLUME_CLOUDS
// Real cloud volumes: march a ray through a layer of 3D noise 1.5–3.5 km up, with light marched towards the sun.
float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float cloudAt(vec3 p, int octaves) {
  float h = (p.y - 1.5) / 2.0;
  if (h < 0.0 || h > 1.0) return 0.0;
  vec3 q = p * 0.42 + vec3(uTime * 0.03, 0.0, uTime * 0.011) * uWind;
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { if (i >= octaves) break; v += a * n3(q); q = q * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; }
  float cover = mix(uClouds, 1.0, uStorm * 0.85);
  float shape = smoothstep(0.0, 0.15, h) * smoothstep(1.0, 0.45, h);   // flat bottoms, rounded tops
  return max(v * shape - (1.0 - cover) * 0.72 - 0.1 * shape, 0.0) * 9.0;
}
vec3 volumeClouds(vec3 d, vec3 c, vec3 sun) {
  if (d.y <= 0.01) return c;
  float t0 = 1.5 / d.y, t1 = min(3.5 / d.y, t0 + 14.0);
  const int STEPS = 28;
  float dt = (t1 - t0) / float(STEPS);
  float t = t0 + dt * hash(gl_FragCoord.xy);            // jitter hides banding
  float T = 1.0;
  vec3 acc = vec3(0.0);
  float day = smoothstep(-0.15, 0.25, sun.y);
  float low = (1.0 - smoothstep(0.0, 0.45, sun.y)) * smoothstep(-0.2, 0.0, sun.y);
  vec3 sunCol = mix(vec3(1.0, 0.97, 0.92), vec3(1.0, 0.55, 0.32), low) * 2.2 * day * (1.0 - uStorm * 0.7);
  vec3 ambient = mix(vec3(0.5, 0.57, 0.7), vec3(0.5, 0.4, 0.45), low) * mix(0.05, 0.6, day) * (1.0 - uStorm * 0.5);
  float mu = dot(d, sun);
  float phase = 0.55 * (1.0 - 0.36) / pow(1.0 + 0.36 - 1.2 * mu, 1.5) / 4.0 + 0.45 * 0.08;   // forward glow near the sun
  for (int i = 0; i < STEPS; i++) {
    vec3 p = d * t;
    float dens = cloudAt(p, 4);
    if (dens > 0.001) {
      float l = 0.0;
      for (int j = 1; j <= 3; j++) l += cloudAt(p + sun * 0.22 * float(j), 2);
      float toSun = exp(-l * 0.22 * 2.8);
      float powder = 1.0 - exp(-dens * 2.0);
      vec3 light = sunCol * toSun * (phase * 6.0) * mix(1.0, powder, 0.6) + ambient;
      light += vec3(0.75, 0.8, 1.0) * uFlash * 3.0;
      float a = exp(-dens * dt);
      acc += T * (1.0 - a) * light;
      T *= a;
      if (T < 0.03) break;
    }
    t += dt;
  }
  float fade = smoothstep(0.01, 0.08, d.y);
  return mix(c, c * T + acc * uBrightness, fade);
}
#endif
float density(vec2 p) {
  float cover = mix(uClouds, 1.0, uStorm * 0.85);
  return smoothstep(1.0 - cover * 0.8, 1.25 - cover * 0.8, fbm(p));
}

void main() {
  vec4 p = uInvViewProj * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec4 q = uInvViewProj * vec4(vUv * 2.0 - 1.0, -1.0, 1.0);
  vec3 d = normalize(p.xyz / p.w - q.xyz / q.w);
  vec3 c = textureLod(uEnvMap, equirectUv(d), 0.0).rgb;
  if (uPlain == 0) {
    c = mix(c, vec3(0.16, 0.17, 0.2) * uBrightness, uStorm * 0.7);   // a storm turns the whole sky grey and dark
#ifdef VOLUME_CLOUDS
    if (uClouds > 0.0 || uStorm > 0.0) c = volumeClouds(d, c, normalize(uSun));
#else
    if (d.y > 0.0 && (uClouds > 0.0 || uStorm > 0.0)) {
      // A cloud ceiling high above: soft edges, lit from the sun's side, darker underneath (fake volume).
      vec2 at = d.xz / (d.y + 0.08) * 1.3 + vec2(uTime * 0.012, uTime * 0.004) * uWind;
      float dens = density(at);
      vec3 sun = normalize(uSun);
      vec2 toSun = normalize(sun.xz + 1e-4) * 0.12;
      float shade = density(at + toSun) * 0.6 + density(at + toSun * 2.0) * 0.4;    // more cloud towards the sun = darker
      float day = smoothstep(-0.15, 0.25, sun.y);
      float low = (1.0 - smoothstep(0.0, 0.45, sun.y)) * smoothstep(-0.2, 0.0, sun.y);
      vec3 lit = mix(vec3(1.0), vec3(1.0, 0.62, 0.42), low) * (0.75 + 0.5 * max(dot(d, sun), 0.0));
      vec3 dark = mix(vec3(0.32, 0.34, 0.4), vec3(0.42, 0.3, 0.32), low);
      vec3 cloud = mix(lit, dark, clamp(shade * 0.9 + uStorm * 0.6, 0.0, 1.0));
      cloud *= mix(0.04, 1.0, day) * (1.0 - uStorm * 0.55) * uBrightness;
      cloud += vec3(0.75, 0.8, 1.0) * uFlash * dens * 3.0;       // lightning lights the clouds from inside
      c = mix(c, cloud, dens * smoothstep(0.0, mix(0.12, 0.03, uStorm), d.y) * 0.97);
    }
#endif
    c += vec3(0.6, 0.65, 0.8) * uFlash * 0.25;
  }
#ifdef HDR_OUTPUT
  outColor = vec4(c, uPlain == 1 ? 0.0 : 1.0);
#else
  outColor = vec4(uPlain == 1 ? linearToSRGB(c) : linearToSRGB(toneMap(c, uExposure)), 1.0);
#endif
}`;

/** Fire: a picture of flames on a card that always faces the camera, drawn with added light. */
export const FLAME_VS = /* glsl */ `
layout(location = 0) in vec3 aPosition;
layout(location = 2) in vec2 aUv;
uniform mat4 uModel;
uniform mat4 uView;
uniform mat4 uProj;
out vec2 vUv;
void main() {
  vec3 centre = (uModel * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float sx = length(uModel[0].xyz), sy = length(uModel[1].xyz);
  vec3 right = vec3(uView[0][0], uView[1][0], uView[2][0]);
  vec3 world = centre + right * aPosition.x * sx + vec3(0.0, 1.0, 0.0) * aPosition.y * sy;
  vUv = aUv;
  gl_Position = uProj * uView * vec4(world, 1.0);
}`;

export const FLAME_FS = /* glsl */ `
precision highp float;
${COMMON}
in vec2 vUv;
uniform float uTime;
uniform float uSeed;
uniform vec3 uColor;
uniform float uExposure;
out vec4 outColor;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.1; a *= 0.5; } return v; }
void main() {
  vec2 uv = vUv;
  float t = uTime * 1.6 + uSeed * 10.0;
  // Rising, curling noise; the flame is wide at the bottom and pointed at the top.
  float n = fbm(vec2(uv.x * 3.0 + uSeed, uv.y * 2.2 - t));
  float shape = 1.0 - abs(uv.x - 0.5) * 2.0 / max(0.08, (1.0 - uv.y) * 0.9 + 0.1);
  float heat = clamp(shape * (1.2 - uv.y) + (n - 0.5) * 1.1 - uv.y * 0.25, 0.0, 1.0);
  heat *= smoothstep(0.0, 0.08, uv.y);
  vec3 col = mix(uColor * vec3(0.8, 0.15, 0.02), uColor, smoothstep(0.15, 0.55, heat));
  col = mix(col, vec3(1.0, 0.95, 0.8), smoothstep(0.6, 0.95, heat));
  float alpha = smoothstep(0.08, 0.35, heat);
  vec3 glow = col * (1.0 + 4.0 * heat * heat);
#ifdef HDR_OUTPUT
  outColor = vec4(glow * alpha, alpha);
#else
  outColor = vec4(linearToSRGB(toneMap(glow, uExposure)) * alpha, alpha);
#endif
}`;

/** Mirrors and water: the world drawn from a mirrored camera, plus waves for water. */
export const REFLECT_VS = /* glsl */ `
layout(location = 0) in vec3 aPosition;
uniform mat4 uModel;
uniform mat4 uView;
uniform mat4 uProj;
uniform mat3 uNormalMat;
uniform float uTime;
uniform float uWaves;
out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vFlatPos;
out float vViewDepth;
#ifdef SHORE
layout(location = 3) in vec4 aColor;   // red: depth below the resting surface, in metres
out float vDepth;
#endif

// Height of the water at a point (local plane coordinates): a few rolling waves.
float wave(vec2 p, vec2 dir, float freq, float speed) { return sin(dot(p, dir) * freq + uTime * speed); }
float height(vec2 p) {
  return (wave(p, normalize(vec2(1.0, 0.3)), 0.9, 1.3) * 0.5
        + wave(p, normalize(vec2(-0.4, 1.0)), 1.7, 1.9) * 0.25
        + wave(p, normalize(vec2(0.7, -0.8)), 3.1, 2.7) * 0.12
        + wave(p, normalize(vec2(-1.0, -0.2)), 5.3, 3.4) * 0.06) * 0.12 * uWaves;
}

void main() {
  vec3 pos = aPosition;
  vec3 nor = vec3(0.0, 0.0, 1.0);
#ifdef WATER
  float h = height(pos.xy);
  float e = 0.05;
  float hx = height(pos.xy + vec2(e, 0.0)) - h;
  float hy = height(pos.xy + vec2(0.0, e)) - h;
  nor = normalize(vec3(-hx / e, -hy / e, 1.0));
  pos.z += h;
#endif
#ifdef SHORE
  vDepth = aColor.r + h;
#endif
  vec4 world = uModel * vec4(pos, 1.0);
  vWorldPos = world.xyz;
  vFlatPos = (uModel * vec4(aPosition, 1.0)).xyz;
  vNormal = normalize(uNormalMat * nor);
  vec4 viewPos = uView * world;
  vViewDepth = -viewPos.z;
  gl_Position = uProj * viewPos;
}`;

export const REFLECT_FS = /* glsl */ `
precision highp float;
${COMMON}
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vFlatPos;
in float vViewDepth;
uniform sampler2D uReflection;
uniform mat4 uReflMatrix;     // world → reflection picture
uniform int uHasReflection;
uniform vec3 uColor;
uniform float uOpacity;
uniform vec3 uCameraPos;
uniform float uExposure;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;       // used when there is no reflection picture
uniform vec3 uFogColor;
uniform vec2 uFogRange;
#ifdef WATER
uniform float uTime;
uniform float uWaves;
#endif
#ifdef SHORE
in float vDepth;
#endif
out vec4 outColor;
#ifdef WATER
// Slope of one small ripple (direction d, frequency f, speed s, height a).
vec2 rip(vec2 p, vec2 d, float f, float s, float a) { return d * (a * f * cos(dot(p, d) * f + uTime * s)); }
// Fine ripples on top of the rolling waves: their slope, so they only bend the light.
vec2 ripples(vec2 p) {
  return rip(p, vec2(0.80, 0.60), 6.1, 1.7, 0.012) + rip(p, vec2(-0.55, 0.83), 8.3, 2.3, 0.009)
       + rip(p, vec2(0.17, -0.98), 11.7, 2.9, 0.006) + rip(p, vec2(-0.93, -0.37), 15.9, 3.6, 0.004)
       + rip(p, vec2(0.62, -0.78), 21.3, 4.4, 0.003) + rip(p, vec2(-0.29, 0.96), 27.7, 5.1, 0.002);
}
#endif
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCameraPos - vWorldPos);
#ifdef WATER
  // Ripples fade out with distance, where they would only shimmer.
  vec2 g = ripples(vFlatPos.xz) * clamp(0.35 + 0.65 * uWaves, 0.0, 2.0) * (1.0 - smoothstep(7.0, 30.0, vViewDepth));
  N = normalize(N + vec3(-g.x, 0.0, -g.y));
#endif
  vec4 rp = uReflMatrix * vec4(vFlatPos, 1.0);
  vec2 uv = rp.xy / rp.w;
#ifdef WATER
  uv += N.xz * 0.04;            // waves bend the reflection
#endif
  vec3 refl = uHasReflection == 1 ? texture(uReflection, clamp(uv, 0.001, 0.999)).rgb : uSkyColor;
#ifdef WATER
  float NoV = max(dot(N, V), 0.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - NoV, 5.0);
  vec3 deep = uColor * (0.25 + 0.35 * max(uSunDir.y, 0.0));
  vec3 color = mix(deep, refl, clamp(fresnel * 1.2 + 0.15, 0.0, 1.0));
  vec3 H = normalize(uSunDir + V);
  color += uSunColor * pow(max(dot(N, H), 0.0), 220.0) * 2.5;      // sparkle of the sun
  float alpha = clamp(uOpacity + fresnel, 0.0, 1.0);
#ifdef SHORE
  // Shallow water is clearer and turquoise; a foam line laps at the shore; the very edge fades out.
  float d = vDepth;
  float sunUp = max(uSunDir.y, 0.0);
  float shallow = (1.0 - smoothstep(0.05, 2.4, d)) * (1.0 - fresnel);
  vec3 shoal = mix(uColor, vec3(0.30, 0.62, 0.52), 0.6) * (0.35 + 0.45 * sunUp);
  color = mix(color, shoal, shallow * 0.7);
  alpha = mix(alpha, alpha * 0.45, shallow);
  float wobble = 0.5 * sin(vFlatPos.x * 2.3 + uTime * 0.7) + 0.5 * sin(vFlatPos.z * 3.1 - uTime * 0.9);
  float foam = (1.0 - smoothstep(0.0, 0.22 + 0.06 * wobble, d)) * (0.6 + 0.4 * sin(d * 36.0 - uTime * 2.2 + wobble * 3.0));
  foam = clamp(foam * clamp(0.5 + uWaves * 0.6, 0.0, 1.0), 0.0, 1.0);
  color = mix(color, vec3(0.92, 0.95, 0.95) * (0.75 + 0.5 * sunUp), foam * 0.8);
  alpha = max(alpha, foam * 0.85) * smoothstep(0.0, 0.04, d);
#endif
#else
  vec3 color = refl * uColor;
  float alpha = 1.0;
#endif
#ifdef FOG
  color = mix(color, uFogColor, smoothstep(uFogRange.x, uFogRange.y, vViewDepth));
#endif
#ifdef HDR_OUTPUT
  outColor = vec4(color, alpha);
#else
  outColor = vec4(linearToSRGB(toneMap(color, uExposure)), alpha);
#endif
}`;

/** Bulb shadows: distance from the bulb into a six-sided (cube) depth picture. */
export const POINT_DEPTH_VS = /* glsl */ `
layout(location = 0) in vec3 aPosition;
layout(location = 4) in vec4 aJoints;
layout(location = 5) in vec4 aWeights;
layout(location = 6) in mat4 aInstance;
uniform mat4 uModel;
uniform mat4 uLightViewProj;
out vec3 vWorld;
#ifdef SKINNED
uniform highp sampler2D uBones;
mat4 boneMatrix(float i) {
  int b = int(i);
  return mat4(texelFetch(uBones, ivec2(0, b), 0), texelFetch(uBones, ivec2(1, b), 0),
              texelFetch(uBones, ivec2(2, b), 0), texelFetch(uBones, ivec2(3, b), 0));
}
#endif
void main() {
  vec4 pos = vec4(aPosition, 1.0);
#ifdef SKINNED
  pos = (aWeights.x * boneMatrix(aJoints.x) + aWeights.y * boneMatrix(aJoints.y)
       + aWeights.z * boneMatrix(aJoints.z) + aWeights.w * boneMatrix(aJoints.w)) * pos;
#endif
  mat4 model = uModel;
#ifdef INSTANCED
  model = uModel * aInstance;
#endif
  vec4 w = model * pos;
  vWorld = w.xyz;
  gl_Position = uLightViewProj * w;
}`;

export const POINT_DEPTH_FS = /* glsl */ `
precision highp float;
in vec3 vWorld;
uniform vec3 uLightPos;
uniform float uFar;
void main() { gl_FragDepth = clamp(length(vWorld - uLightPos) / uFar, 0.0, 1.0); }`;
