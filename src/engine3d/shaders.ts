/**
 * Roar 3D shaders (GLSL ES 3.00 for WebGL 2). Written for Roar.js.
 * @internal
 */

export const MAX_DIR = 3;
export const MAX_POINT = 8;
export const MAX_SPOT = 4;

const COMMON = /* glsl */ `
#define PI 3.141592653589793
vec3 linearToSRGB(vec3 c) {
  c = max(c, 0.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
// Filmic tone curve (ACES fit by Stephen Hill), so bright light rolls off softly.
vec3 toneMap(vec3 color, float exposure) {
  color *= exposure / 0.6;
  const mat3 inM = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 outM = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  color = inM * color;
  vec3 a = color * (color + 0.0245786) - 0.000090537;
  vec3 b = color * (0.983729 * color + 0.4329510) + 0.238081;
  color = outM * (a / b);
  return clamp(color, 0.0, 1.0);
}
`;

// =====================================================================
// Standard (lit) material
// =====================================================================

export const STANDARD_VS = /* glsl */ `
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aUv;
layout(location = 3) in vec4 aColor;
layout(location = 4) in vec4 aJoints;
layout(location = 5) in vec4 aWeights;
layout(location = 6) in mat4 aInstance;      // uses locations 6, 7, 8, 9
layout(location = 10) in vec3 aInstanceColor;

uniform mat4 uModel;
uniform mat4 uView;
uniform mat4 uProj;
uniform mat3 uNormalMat;
uniform vec2 uUvRepeat;
#ifdef SWAY
uniform float uSway;
uniform float uSwayTime;
#endif
uniform mat4 uShadowMat;
uniform float uShadowNormalBias;
#ifdef SKINNED
uniform highp sampler2D uBones;
mat4 boneMatrix(float i) {
  int b = int(i);
  return mat4(texelFetch(uBones, ivec2(0, b), 0), texelFetch(uBones, ivec2(1, b), 0),
              texelFetch(uBones, ivec2(2, b), 0), texelFetch(uBones, ivec2(3, b), 0));
}
#endif

out vec3 vWorldPos;
out vec3 vNormal;
out vec4 vUv;
out vec4 vColor;
out vec4 vShadowPos;
out float vViewDepth;

void main() {
  vec4 pos = vec4(aPosition, 1.0);
  vec3 nor = aNormal;
  /*roarVertex*/
#ifdef SKINNED
  mat4 skin = aWeights.x * boneMatrix(aJoints.x) + aWeights.y * boneMatrix(aJoints.y)
            + aWeights.z * boneMatrix(aJoints.z) + aWeights.w * boneMatrix(aJoints.w);
  pos = skin * pos;
  nor = mat3(skin) * nor;
#endif
  mat4 model = uModel;
  mat3 normalMat = uNormalMat;
#ifdef INSTANCED
  model = uModel * aInstance;
  normalMat = transpose(inverse(mat3(model)));
#endif
  vec4 world = model * pos;
#ifdef SWAY
  // Plants bend in the wind: the higher a point (in the model's own height), the further it moves.
  float bend = max(pos.y, 0.0) * uSway;
  float gust = 0.65 + 0.35 * sin(uSwayTime * 0.7 + world.x * 0.06 + world.z * 0.04);
  vec2 wave = vec2(sin(uSwayTime * 1.9 + world.x * 0.45 + world.z * 0.23), cos(uSwayTime * 1.5 + world.z * 0.37 - world.x * 0.15));
  world.xz += (wave * 0.35 + vec2(0.45, 0.18)) * bend * gust;
  world.y -= bend * bend * 0.12;
#endif
  vWorldPos = world.xyz;
  vNormal = normalize(normalMat * nor);
  vUv = aUv * uUvRepeat.xyxy;
#ifndef DUAL_UV
  vUv.zw = vUv.xy;
#endif
  vColor = vec4(1.0);
#ifdef VERTEX_COLORS
  vColor = aColor;
#endif
#ifdef INSTANCED
  vColor.rgb *= aInstanceColor;
#endif
  vShadowPos = uShadowMat * vec4(world.xyz + vNormal * uShadowNormalBias, 1.0);
  vec4 viewPos = uView * world;
  vViewDepth = -viewPos.z;
  gl_Position = uProj * viewPos;
}
`;

export const STANDARD_FS = /* glsl */ `
precision highp float;
precision highp sampler2DShadow;
${COMMON}
in vec3 vWorldPos;
in vec3 vNormal;
in vec4 vUv;
in vec4 vColor;
in vec4 vShadowPos;
in float vViewDepth;
out vec4 outColor;

uniform vec3 uColor;
uniform float uOpacity;
uniform sampler2D uOrm;
uniform float uMetalness;
uniform float uRoughness;
#ifdef PHYSICAL
uniform vec4 uCoat;
uniform vec4 uFilm;
uniform vec4 uSurface;
uniform vec3 uTint;
#ifdef REFRACT
uniform mat4 uView, uProj;
uniform highp sampler2D uBackdrop;
#ifdef THICKNESS_MAP
uniform sampler2D uThicknessMap;
#endif
#endif
#ifdef NORMAL_MAP
uniform sampler2D uNormalMap;
#endif
#endif
uniform vec3 uEmissive;
uniform float uAlphaCutoff;
uniform sampler2D uMap;
uniform vec3 uCameraPos;
uniform float uExposure;

uniform int uNumDir;
uniform vec3 uDirDir[${MAX_DIR}];
uniform vec3 uDirColor[${MAX_DIR}];
uniform int uNumPoint;
uniform vec3 uPanels[${MAX_POINT*2}];
uniform vec3 uPointPos[${MAX_POINT}];
uniform vec3 uPointColor[${MAX_POINT}];
uniform float uPointRange[${MAX_POINT}];
uniform int uNumSpot;
uniform vec3 uSpotPos[${MAX_SPOT}];
uniform vec3 uSpotDir[${MAX_SPOT}];
uniform vec3 uSpotColor[${MAX_SPOT}];
uniform float uSpotRange[${MAX_SPOT}];
uniform vec2 uSpotCone[${MAX_SPOT}];
uniform vec3 uHemiSky;
uniform vec3 uHemiGround;
uniform vec3 uAmbient;
uniform float uEnvStrength;
#ifdef ENV_MAP
uniform sampler2D uEnvMap;     // 360° sky picture (realSky or skybox)
uniform float uEnvMaxLod;
uniform float uTurns;
vec2 equirectUv(vec3 d) { return vec2(fract(atan(d.z, d.x) / (2.0 * PI) + 0.5 + uTurns), asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5); }
#endif
#ifdef POINT_SHADOW
precision highp samplerCubeShadow;
uniform samplerCubeShadow uPointShadowMap;
uniform int uPointShadowIndex;
uniform float uPointShadowFar;
uniform float uPointShadowBias;
float pointShadow(vec3 lightPos) {
  vec3 L = vWorldPos - lightPos;
  float d = length(L) / uPointShadowFar - uPointShadowBias;
  float r = length(L) * 0.015;
  float lit = 0.0;
  lit += texture(uPointShadowMap, vec4(L, d));
  lit += texture(uPointShadowMap, vec4(L + vec3(r, r, r), d));
  lit += texture(uPointShadowMap, vec4(L + vec3(-r, -r, r), d));
  lit += texture(uPointShadowMap, vec4(L + vec3(r, -r, -r), d));
  lit += texture(uPointShadowMap, vec4(L + vec3(-r, r, -r), d));
  return lit / 5.0;
}
#endif

#ifdef CLOUD_SHADOW
// Shadows of the clouds drifting over the ground (the same wind as the sky).
uniform float uCloudShadow;
uniform float uCloudCover;
uniform float uCloudTime;
// No sin(): the same pattern on every graphics card.
float csHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float csNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(csHash(i), csHash(i + vec2(1, 0)), u.x), mix(csHash(i + vec2(0, 1)), csHash(i + vec2(1, 1)), u.x), u.y);
}
float cloudShade(vec3 wp, vec3 L) {
  vec2 p = (wp.xz + L.xz / max(L.y, 0.2) * 30.0) / 45.0 + vec2(uCloudTime * 0.06, uCloudTime * 0.022);
  float f = csNoise(p) * 0.55 + csNoise(p * 2.1 + 3.0) * 0.3 + csNoise(p * 4.3 + 7.0) * 0.15;
  float c = smoothstep(1.0 - uCloudCover * 0.85, 1.12 - uCloudCover * 0.85, f);
  return 1.0 - c * uCloudShadow;
}
#endif
#ifdef WEATHER
uniform float uWear;
uniform float uRust;
float wHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float wNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wHash(i), wHash(i + vec3(1, 0, 0)), f.x), mix(wHash(i + vec3(0, 1, 0)), wHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(wHash(i + vec3(0, 0, 1)), wHash(i + vec3(1, 0, 1)), f.x), mix(wHash(i + vec3(0, 1, 1)), wHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float wFbm(vec3 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * wNoise(p); p *= 2.07; a *= 0.5; } return v; }
#endif

uniform int uShadowLight;
uniform sampler2DShadow uShadowMap;
uniform vec2 uShadowTexel;
uniform vec4 uTiles[4];
uniform float uShadowBias, uShadowStrength;

uniform vec3 uFogColor;
uniform vec2 uFogRange;

float distanceFade(float d, float range) {
  if (range <= 0.0) return 1.0;
  float r = clamp(1.0 - pow(d / range, 4.0), 0.0, 1.0);
  return r * r;
}

float shadowAmount() {
  vec3 p = vShadowPos.xyz / vShadowPos.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  vec2 lower=vec2(0.), upper=vec2(1.);
#ifdef CASCADES
  if(uTiles[3].w>0. && vViewDepth>uTiles[3].w)return 1.;
  int level=vViewDepth<uTiles[0].w?0:(vViewDepth<uTiles[1].w?1:(vViewDepth<uTiles[2].w?2:3));
  vec2 centre=(p.xy-0.5)*uTiles[level].x+uTiles[level].yz*0.5;
  if(any(greaterThan(abs(centre),vec2(.5))))return 1.;
  vec2 tile=vec2(float(level%2),float(level/2))*0.5;
  vec2 margin=vec2(0.5)/vec2(textureSize(uShadowMap,0));
  lower=tile+margin;upper=tile+0.5-margin;
  p.xy=tile+0.25+centre*0.5;
#endif
  float lit = 0.0;
  for (int x = -1; x <= 1; x++)
    for (int y = -1; y <= 1; y++)
      lit += texture(uShadowMap, vec3(clamp(p.xy + vec2(x, y) * uShadowTexel, lower, upper), p.z + uShadowBias));
  return mix(1.0,lit / 9.0,uShadowStrength);
}

// Light that bounces off the surface (microfacet model).
vec3 surfaceLight(vec3 N, vec3 V, vec3 L, vec3 radiance, vec3 diffuse, vec3 f0, float a, vec3 T) {
  float NoL = max(dot(N, L), 0.0);
#ifdef PHYSICAL
  float wrap = uSurface.x * 0.5;
  float soft = max(0.0,(dot(N,L) + wrap) / ((1.0 + wrap) * (1.0 + wrap)));
  vec3 scattered = radiance * diffuse * (soft - NoL) / PI;
  if (NoL <= 0.0) { return scattered; }
#else
  if (NoL <= 0.0) return vec3(0.0);
#endif
  vec3 H = normalize(L + V);
  float NoV = max(dot(N, V), 1e-4);
  float NoH = max(dot(N, H), 0.0);
  float VoH = max(dot(V, H), 0.0);
  float a2 = a * a;
  float d = NoH * NoH * (a2 - 1.0) + 1.0;
  float D = a2 / (PI * d * d);
  float vis = 0.5 / (NoL * sqrt(NoV * NoV * (1.0 - a2) + a2) + NoV * sqrt(NoL * NoL * (1.0 - a2) + a2));
  vec3 F = f0 + (1.0 - f0) * pow(1.0 - VoH, 5.0);
#ifdef PHYSICAL
  // Anisotropic GGX distribution in the local brushing frame.
  float distribution = D;
  if (uFilm.z > 0.0) {
    float aspect = sqrt(1.0 - 0.9 * uFilm.z);
    float hx = dot(H,T) * aspect / a;
    float hy = dot(H,cross(N,T)) / (a * aspect);
    float h2 = hx*hx + hy*hy + NoH*NoH;
    distribution = 1.0 / max(PI*a2*h2*h2,1e-9);
  }
  vec3 lit = radiance * NoL * (diffuse / PI + distribution * vis * F) + scattered;
  // A second dielectric lobe attenuates the base layer.
  float cf = uCoat.x * (0.04 + 0.96 * pow(clamp(1.0 - VoH,0.0,1.0),5.0));
  float ca = max(0.0016,uCoat.y*uCoat.y);
  float cd = NoH*NoH*(ca*ca-1.0)+1.0;
  float coatD = ca*ca / max(PI*cd*cd,1e-10);
  return lit * (1.0-cf) + radiance * (cf * coatD * NoL / (4.0 * max(NoV,NoL)));
#else
  return radiance * NoL * (diffuse / PI + D * vis * F);
#endif
}

/*roarFunctions*/
void main() {
  vec4 base = vec4(uColor, uOpacity) * vColor;
#ifdef USE_MAP
  base *= texture(uMap, vUv.xy);
#endif
  /*roarSurface*/
#ifdef PHYSICAL
  vec3 px = dFdx(vWorldPos);
  vec3 py = dFdy(vWorldPos);
  vec2 tx = dFdx(vUv.zw);
  vec2 ty = dFdy(vUv.zw);
#ifdef NORMAL_MAP
  vec3 detail = texture(uNormalMap, vUv.zw).rgb * 2.0 - 1.0;
#endif
#endif
  if (base.a < uAlphaCutoff) discard;

#ifdef UNLIT
  vec3 color = base.rgb;
#else
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 T = vec3(0.0);
#ifdef PHYSICAL
  float hand = sign(tx.x * ty.y - ty.x * tx.y);
  T = (px * ty.y - py * tx.y) * hand;
  T -= N * dot(N, T);
  if (dot(T,T) < 1e-18) {
    T = cross(N,vec3(0.0,1.0,0.0));
    if (abs(N.y) > 0.98) { T = cross(N,vec3(1.0,0.0,0.0)); }
  }
  T = normalize(T);
  vec3 B = cross(N,T);
#ifdef NORMAL_MAP
  vec3 perturbed = N * detail.z + (T * detail.x + B * (hand * sign(dot(cross(px,py),N))) * detail.y) * uSurface.z;
  if (dot(perturbed,perturbed) > 1e-10) { N = normalize(perturbed); }
#endif
  T = T * cos(uFilm.w) + B * sin(uFilm.w);
  T -= N * dot(N,T);
  if (dot(T,T) > 1e-10) { T = normalize(T); }
#endif
  vec3 V = normalize(uCameraPos - vWorldPos);
  vec3 orm = vec3(1.);
#ifdef ORM
  orm = texture(uOrm,vUv.xy).rgb;
#endif
  float rough = clamp(uRoughness*orm.g, 0.04, 1.0);
  float metal = uMetalness*orm.b;
#ifdef WEATHER
  // Rust: brown patches that are rough and no longer metal.
  float rustMask = smoothstep(1.0 - uRust * 0.85, 1.15 - uRust * 0.85, wFbm(vWorldPos * 1.7));
  vec3 rustCol = mix(vec3(0.18, 0.05, 0.02), vec3(0.45, 0.16, 0.05), wFbm(vWorldPos * 9.0));
  base.rgb = mix(base.rgb, rustCol, rustMask);
  rough = mix(rough, 0.92, rustMask);
  metal = mix(metal, 0.05, rustMask);
  // Wear: grime in patches, lighter scuffs, and a calmer, less glaring shine.
  float grime = wFbm(vWorldPos * 3.1 + 7.0);
  float scuff = smoothstep(0.62, 0.72, wFbm(vWorldPos * 11.0 + 3.0));
  base.rgb *= 1.0 - uWear * 0.45 * grime;
  base.rgb = mix(base.rgb, base.rgb * 1.2 + 0.02, scuff * uWear * 0.35);
  rough = clamp(mix(rough, rough + 0.35, uWear * grime), max(rough, 0.3 * uWear), 1.0);
#endif
  float a = rough * rough;
#ifdef PHYSICAL
  float ratio = (uCoat.z-1.0)/(uCoat.z+1.0);
  float nv = clamp(dot(N,V),0.0,1.0);
  float transmit = uCoat.w*(1.0-metal);
  vec3 diffuse = base.rgb * (1.0-metal)*(1.0-uCoat.w);
  vec3 f0 = mix(vec3(ratio*ratio),base.rgb,metal);
  if (uFilm.x > 0.0) {
    // Approximate thin-film interference at red, green and blue wavelengths.
    float phase = 4.0*PI*uFilm.y*sqrt(1.69-1.0+nv*nv);
    vec3 tint = vec3(0.5)+0.5*cos(vec3(phase)/vec3(650.0,510.0,475.0));
    f0 = mix(f0, f0+(vec3(1.0)-f0)*tint*0.45, uFilm.x);
  }
  float edge = pow(1.0-nv,5.0);
  float through = transmit*(1.0-edge)*(1.0-ratio*ratio);
#ifndef REFRACT
  base.a *= 1.0-0.85*through;
#endif
#else
  vec3 diffuse = base.rgb * (1.0 - metal);
  vec3 f0 = mix(vec3(0.04), base.rgb, metal);
#endif

  vec3 color = vec3(0.0);
  for (int i = 0; i < ${MAX_DIR}; i++) {
    if (i >= uNumDir) break;
    vec3 rad = uDirColor[i];
    if (i == uShadowLight) rad *= shadowAmount();
#ifdef CLOUD_SHADOW
    rad *= cloudShade(vWorldPos, uDirDir[i]);
#endif
    color += surfaceLight(N, V, uDirDir[i], rad, diffuse, f0, a, T);
  }
  for (int i = 0; i < ${MAX_POINT}; i++) {
    if (i >= uNumPoint) break;
    vec3 toL = uPointPos[i] - vWorldPos;
    vec3 U=uPanels[i*2], W=uPanels[i*2+1];
    vec3 axis=cross(U,W);
    if(dot(axis,axis)>0.0){
      for(int j=0;j<16;j++){
        vec3 delta=toL+U*((float(j%4)+0.5)*0.25-0.5)+W*((float(j/4)+0.5)*0.25-0.5);
        float d=max(length(delta),0.0001);
        float weight=max(0.0,-dot(axis,delta)/d)*distanceFade(d,uPointRange[i])/(16.0*max(d*d,0.0001));
        color+=surfaceLight(N,V,delta/d,uPointColor[i]*weight,diffuse,f0,a,T);
      }
      continue;
    }
    float d = max(length(toL),0.0001);
    vec3 rad = uPointColor[i] * distanceFade(d, uPointRange[i]) / max(d * d, 0.01);
#ifdef POINT_SHADOW
    if (i == uPointShadowIndex) rad *= pointShadow(uPointPos[i]);
#endif
    color += surfaceLight(N, V, toL / d, rad, diffuse, f0, a, T);
  }
  for (int i = 0; i < ${MAX_SPOT}; i++) {
    if (i >= uNumSpot) break;
    vec3 toL = uSpotPos[i] - vWorldPos;
    float d = length(toL);
    vec3 L = toL / d;
    float cone = smoothstep(uSpotCone[i].x, uSpotCone[i].y, dot(-L, uSpotDir[i]));
    vec3 rad = uSpotColor[i] * cone * distanceFade(d, uSpotRange[i]) / max(d * d, 0.01);
    color += surfaceLight(N, V, L, rad, diffuse, f0, a, T);
  }

  // Soft light from the sky above and the ground below.
  vec3 irradiance = mix(uHemiGround, uHemiSky, N.y * 0.5 + 0.5) + uAmbient;
  color += irradiance * diffuse * orm.r / PI;

  // Simple "room" reflections: a soft bright surround.
  if (uEnvStrength > 0.0) {
    float NoV = max(dot(N, V), 1e-4);
    vec3 R = reflect(-V, N);
    // A bright room around the scene: light from every side, a little more from above.
    vec3 env = vec3(0.9 + 0.8 * clamp(R.y * 0.5 + 0.5, 0.0, 1.0)) * uEnvStrength;
    vec3 envDiffuse = vec3(1.35 + 0.4 * (N.y * 0.5 + 0.5)) * uEnvStrength;
    // Approximate split-sum reflection (Karis, mobile).
    vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022);
    vec4 c1 = vec4(1.0, 0.0425, 1.04, -0.04);
    vec4 r = rough * c0 + c1;
    float a004 = min(r.x * r.x, exp2(-9.28 * NoV)) * r.x + r.y;
    vec2 ab = vec2(-1.04, 1.04) * a004 + r.zw;
#ifdef ENV_MAP
    // Reflections and soft light from the real sky picture (blurrier for rough surfaces).
    env = textureLod(uEnvMap, equirectUv(R), rough * uEnvMaxLod).rgb * uEnvStrength;
    envDiffuse = textureLod(uEnvMap, equirectUv(N), uEnvMaxLod - 1.0).rgb * uEnvStrength;
#endif
#ifdef PHYSICAL
    float coatF = uCoat.x*(0.04+0.96*edge);
    vec3 coatEnv = env;
#ifdef ENV_MAP
    if (uCoat.x > 0.0) {
      coatEnv = textureLod(uEnvMap, equirectUv(R), uCoat.y*uEnvMaxLod).rgb * uEnvStrength;
    }
#ifndef REFRACT
    if (through > 0.0) {
      vec3 ray = refract(-V,N,1.0/uCoat.z);
      vec3 behind = textureLod(uEnvMap, equirectUv(ray), rough*uEnvMaxLod).rgb;
      color += behind * base.rgb * through * uEnvStrength;
      base.a *= 1.0/(1.0-0.85*through) * (1.0-0.5*through);
    }
#endif
#endif
    color += (env*(f0*ab.x+ab.y)*(1.0-coatF)+coatEnv*coatF)*uSurface.y + orm.r*envDiffuse*diffuse*(1.0-coatF);
#else
    color += env * (f0 * ab.x + ab.y) + orm.r * envDiffuse * diffuse;
#endif
  }
#endif

#ifdef REFRACT
  float fraction = 1.0;
  vec3 tint = uTint;
#ifdef THICKNESS_MAP
  fraction = texture(uThicknessMap,vUv.xy).g;
  tint = fraction > 0.0 ? pow(uTint,vec3(fraction)) : vec3(1.0);
#endif
  vec3 bent = refract(-V, N, 1.0/uCoat.z);
  vec4 hit = uProj * uView * vec4(vWorldPos + bent*uSurface.w*fraction, 1.0);
  vec2 screen = hit.xy / max(hit.w, 0.0001) * 0.5 + 0.5;
  float border = min(min(screen.x,screen.y),min(1.0-screen.x,1.0-screen.y));
  float visible = smoothstep(0.0,0.04,border) * step(0.0001,hit.w);
  vec3 transmitted = texture(uBackdrop,screen).rgb;
#ifdef ENV_MAP
  transmitted = mix(textureLod(uEnvMap,equirectUv(bent),rough*uEnvMaxLod).rgb*uEnvStrength,transmitted,visible);
#else
  base.a *= 1.0-through*(1.0-visible);
  transmitted *= visible;
#endif
  color += base.rgb * through * transmitted * tint;
#endif
  color += uEmissive;

#ifdef FOG
  float fogDist = vViewDepth;
  color = mix(color, uFogColor, smoothstep(uFogRange.x, uFogRange.y, fogDist));
#endif

#ifdef HDR_OUTPUT
  outColor = vec4(color, base.a);
#else
  outColor = vec4(linearToSRGB(toneMap(color, uExposure)), base.a);
#endif
}
`;

// =====================================================================
// Shadow depth
// =====================================================================

export const DEPTH_VS = /* glsl */ `
layout(location = 0) in vec3 aPosition;
layout(location = 4) in vec4 aJoints;
layout(location = 5) in vec4 aWeights;
layout(location = 6) in mat4 aInstance;
uniform mat4 uModel;
uniform mat4 uLightViewProj;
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
  gl_Position = uLightViewProj * model * pos;
}
`;

export const DEPTH_FS = /* glsl */ `
precision mediump float;
void main() {}
`;

// =====================================================================
// Points (snow, stars, sparks)
// =====================================================================

export const POINTS_VS = /* glsl */ `
layout(location = 0) in vec3 aPosition;
uniform mat4 uModel;
uniform mat4 uView;
uniform mat4 uProj;
uniform float uSize;
uniform float uScale;
void main() {
  vec4 mv = uView * uModel * vec4(aPosition, 1.0);
  gl_PointSize = uSize * (uScale / max(-mv.z, 0.001));
  gl_Position = uProj * mv;
}
`;

export const POINTS_FS = /* glsl */ `
precision mediump float;
${COMMON}
uniform vec3 uColor;
uniform float uOpacity;
uniform float uExposure;
out vec4 outColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float alpha = uOpacity * smoothstep(0.5, 0.35, d);
#ifdef HDR_OUTPUT
  outColor = vec4(uColor, alpha);
#else
  outColor = vec4(linearToSRGB(toneMap(uColor, uExposure)), alpha);
#endif
}
`;

// =====================================================================
// Sprites (pictures that always face the camera)
// =====================================================================

export const SPRITE_VS = /* glsl */ `
layout(location = 0) in vec3 aPosition;
layout(location = 2) in vec2 aUv;
uniform mat4 uModel;
uniform mat4 uView;
uniform mat4 uProj;
uniform vec2 uSize;
out vec2 vUv;
void main() {
  vec4 centre = uView * uModel * vec4(0.0, 0.0, 0.0, 1.0);
  centre.xy += aPosition.xy * uSize;
  vUv = aUv;
  gl_Position = uProj * centre;
}
`;

export const SPRITE_FS = /* glsl */ `
precision mediump float;
${COMMON}
in vec2 vUv;
uniform sampler2D uMap;
uniform int uHasMap;
uniform vec3 uColor;
uniform float uOpacity;
uniform float uExposure;
out vec4 outColor;
void main() {
  vec4 c = vec4(uColor, uOpacity);
  if (uHasMap == 1) c *= texture(uMap, vUv);
  if (c.a < 0.01) discard;
#ifdef HDR_OUTPUT
  outColor = c;
#else
  outColor = vec4(linearToSRGB(toneMap(c.rgb, uExposure)), c.a);
#endif
}
`;

// =====================================================================
// Lines
// =====================================================================

export const LINE_VS = /* glsl */ `
layout(location = 0) in vec3 aPosition;
uniform mat4 uModel;
uniform mat4 uView;
uniform mat4 uProj;
void main() { gl_Position = uProj * uView * uModel * vec4(aPosition, 1.0); }
`;

export const LINE_FS = /* glsl */ `
precision mediump float;
${COMMON}
uniform vec3 uColor;
uniform float uOpacity;
uniform float uExposure;
out vec4 outColor;
void main() {
#ifdef HDR_OUTPUT
  outColor = vec4(uColor, uOpacity);
#else
  outColor = vec4(linearToSRGB(toneMap(uColor, uExposure)), uOpacity);
#endif
}
`;

// =====================================================================
// Full-screen passes (glow effect)
// =====================================================================

export const QUAD_VS = /* glsl */ `
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }
`;

/** Keep only the bright parts. */
export const BRIGHT_FS = /* glsl */ `
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform float uThreshold;
out vec4 outColor;
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0);     // one broken pixel must not spread through the glow
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float k = smoothstep(uThreshold, uThreshold + 0.01, l);
  outColor = vec4(c * k, 1.0);
}
`;

/** Gaussian blur in one direction. */
export const BLUR_FS = /* glsl */ `
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uDir;
out vec4 outColor;
void main() {
  vec3 c = texture(uTex, vUv).rgb * 0.2270270270;
  c += texture(uTex, vUv + uDir * 1.3846153846).rgb * 0.3162162162;
  c += texture(uTex, vUv - uDir * 1.3846153846).rgb * 0.3162162162;
  c += texture(uTex, vUv + uDir * 3.2307692308).rgb * 0.0702702703;
  c += texture(uTex, vUv - uDir * 3.2307692308).rgb * 0.0702702703;
  outColor = vec4(c, 1.0);
}
`;

/** Scene + glow levels → tone map → screen. */
export const COMPOSITE_FS = /* glsl */ `
precision highp float;
${COMMON}
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uGlow0;
uniform sampler2D uGlow1;
uniform sampler2D uGlow2;
uniform sampler2D uGlow3;
uniform sampler2D uGlow4;
uniform float uStrength;
uniform float uRadius;
uniform float uExposure;
uniform int uGlowOn;
out vec4 outColor;
float mixW(float f) { return mix(f, 1.2 - f, uRadius); }
void main() {
  vec4 s = texture(uScene, vUv);
  vec3 c = s.rgb;
  if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0);
  if (uGlowOn == 1) {
    vec3 g = mixW(1.0) * texture(uGlow0, vUv).rgb + mixW(0.8) * texture(uGlow1, vUv).rgb
           + mixW(0.6) * texture(uGlow2, vUv).rgb + mixW(0.4) * texture(uGlow3, vUv).rgb
           + mixW(0.2) * texture(uGlow4, vUv).rgb;
    c += g * uStrength;
  }
  // Alpha 0 = sky / background: shown as its own colour, like without effects. Lit things are tone-mapped.
  vec3 lit = linearToSRGB(toneMap(c, uExposure));
  vec3 plain = linearToSRGB(min(c, vec3(1.0)));
  outColor = vec4(mix(plain, lit, clamp(s.a, 0.0, 1.0)), 1.0);
}
`;
