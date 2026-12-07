/**
 * Lazy loaders.
 *
 * Every extra feature lives in its own small file that is downloaded
 * ONLY the first time a game uses it. A game that never calls
 * scene.effect('glitch') never downloads the glitch code.
 *
 * @internal
 */
const cache = new Map<string, Promise<any>>();

function once<T>(key: string, load: () => Promise<T>): () => Promise<T> {
  return () => {
    if (!cache.has(key)) cache.set(key, load());
    return cache.get(key)! as Promise<T>;
  };
}

// ---------- Model loaders ----------
export const loadGLTF = once('gltf', () => import('three/examples/jsm/loaders/GLTFLoader.js'));
export const loadMeshopt = once('meshopt', () => import('three/examples/jsm/libs/meshopt_decoder.module.js'));
export const loadFBX = once('fbx', () => import('three/examples/jsm/loaders/FBXLoader.js'));
export const loadOBJ = once('obj', () => import('three/examples/jsm/loaders/OBJLoader.js'));
export const loadMTL = once('mtl', () => import('three/examples/jsm/loaders/MTLLoader.js'));
export const loadSTL = once('stl', () => import('three/examples/jsm/loaders/STLLoader.js'));
export const loadPLY = once('ply', () => import('three/examples/jsm/loaders/PLYLoader.js'));
export const loadSkeletonUtils = once('skel', () => import('three/examples/jsm/utils/SkeletonUtils.js'));

// ---------- Sky, environment and special objects ----------
export const loadHDR = once('hdr', () => import('three/examples/jsm/loaders/HDRLoader.js'));
export const loadEXR = once('exr', () => import('three/examples/jsm/loaders/EXRLoader.js'));
export const loadRoomEnv = once('room', () => import('three/examples/jsm/environments/RoomEnvironment.js'));
export const loadSky = once('sky', () => import('three/examples/jsm/objects/Sky.js'));
export const loadReflector = once('reflector', () => import('three/examples/jsm/objects/Reflector.js'));
export const loadWater = once('water', () => import('three/examples/jsm/objects/Water.js'));

// ---------- 3D text and labels ----------
export const loadFontLoader = once('fontloader', () => import('three/examples/jsm/loaders/FontLoader.js'));
export const loadTextGeometry = once('textgeo', () => import('three/examples/jsm/geometries/TextGeometry.js'));
export const loadFontData = once('fontdata', () => import('./assets/font-bold.json'));
export const loadCSS2D = once('css2d', () => import('three/examples/jsm/renderers/CSS2DRenderer.js'));

// ---------- Effects (post-processing) ----------
export const loadComposer = once('composer', async () => {
  const [c, r, o] = await Promise.all([
    import('three/examples/jsm/postprocessing/EffectComposer.js'),
    import('three/examples/jsm/postprocessing/RenderPass.js'),
    import('three/examples/jsm/postprocessing/OutputPass.js'),
  ]);
  return { EffectComposer: c.EffectComposer, RenderPass: r.RenderPass, OutputPass: o.OutputPass };
});
export const loadBloom = once('bloom', () => import('three/examples/jsm/postprocessing/UnrealBloomPass.js'));
export const loadOutline = once('outline', () => import('three/examples/jsm/postprocessing/OutlinePass.js'));
export const loadBokeh = once('bokeh', () => import('three/examples/jsm/postprocessing/BokehPass.js'));
export const loadGTAO = once('gtao', () => import('three/examples/jsm/postprocessing/GTAOPass.js'));
export const loadFilm = once('film', () => import('three/examples/jsm/postprocessing/FilmPass.js'));
export const loadGlitch = once('glitch', () => import('three/examples/jsm/postprocessing/GlitchPass.js'));
export const loadPixel = once('pixel', () => import('three/examples/jsm/postprocessing/RenderPixelatedPass.js'));
export const loadAfterimage = once('afterimage', () => import('three/examples/jsm/postprocessing/AfterimagePass.js'));
export const loadSMAA = once('smaa', () => import('three/examples/jsm/postprocessing/SMAAPass.js'));
export const loadHalftone = once('halftone', () => import('three/examples/jsm/postprocessing/HalftonePass.js'));
export const loadDotScreen = once('dots', () => import('three/examples/jsm/postprocessing/DotScreenPass.js'));
export const loadShaderPass = once('shaderpass', () => import('three/examples/jsm/postprocessing/ShaderPass.js'));
export const loadVignette = once('vignette', () => import('three/examples/jsm/shaders/VignetteShader.js'));
export const loadSepia = once('sepia', () => import('three/examples/jsm/shaders/SepiaShader.js'));
export const loadRGBShift = once('rgbshift', () => import('three/examples/jsm/shaders/RGBShiftShader.js'));

// ---------- Controls ----------
export const loadPointerLock = once('pointerlock', () => import('three/examples/jsm/controls/PointerLockControls.js'));
export const loadFly = once('fly', () => import('three/examples/jsm/controls/FlyControls.js'));
export const loadDrag = once('drag', () => import('three/examples/jsm/controls/DragControls.js'));
export const loadTransform = once('transform', () => import('three/examples/jsm/controls/TransformControls.js'));
export const loadOrbit = once('orbit', () => import('three/examples/jsm/controls/OrbitControls.js'));

// ---------- Tools ----------
export const loadStats = once('stats', () => import('three/examples/jsm/libs/stats.module.js'));
export const loadVRButton = once('vr', () => import('three/examples/jsm/webxr/VRButton.js'));
export const loadExporter = once('exporter', () => import('three/examples/jsm/exporters/GLTFExporter.js'));
export const loadEverything = once('everything', () => import('three'));
