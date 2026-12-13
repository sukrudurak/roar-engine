const loaders = {
  '3mf': () => import('./addons/loaders/3MFLoader.js').then(m => m.ThreeMFLoader),
  '3ds': () => import('./addons/loaders/TDSLoader.js').then(m => m.TDSLoader),
  dae: () => import('./addons/loaders/ColladaLoader.js').then(m => m.ColladaLoader),
  usd: () => import('./addons/loaders/USDLoader.js').then(m => m.USDLoader),
  kmz: () => import('./addons/loaders/KMZLoader.js').then(m => m.KMZLoader),
  wrl: () => import('./addons/loaders/VRMLLoader.js').then(m => m.VRMLLoader),
  amf: () => import('./addons/loaders/AMFLoader.js').then(m => m.AMFLoader),
  vtk: () => import('./addons/loaders/VTKLoader.js').then(m => m.VTKLoader),
  md2: () => import('./addons/loaders/MD2Loader.js').then(m => m.MD2Loader)
};
loaders.usdz = loaders.usda = loaders.usdc = loaders.usd;
loaders.vrml = loaders.wrl;

export async function artwork(scene,url, x=0, y=0, z=0, look={}) {
    const ext = url.split(/[?#]/)[0].split('.').pop().toLowerCase();
    if (['glb','gltf','obj','stl','ply','fbx'].includes(ext)) return scene.model(url,x,y,z,{look});
    if (!Object.hasOwn(loaders, ext)) throw Error('Unsupported artwork format: ' + ext);
    const Loader = await loaders[ext]();
    scene.signal.throwIfAborted();
    const result = await new Loader().loadAsync(url);
    scene.signal.throwIfAborted();
    if (result.isBufferGeometry) return scene.mesh(result,x,y,z,look);
    const tree = result.scene ?? result;
    const actor = await scene.adopt(tree, tree.animations?.length ? tree.animations : result.animations);
    return actor.moveTo(x,y,z);
  }

export async function tool(name) {
    if (name === 'graphics') return import('./index.js');
    if (name === 'webgpu') return import('./core/Three.WebGPU.js');
    if (name === 'tsl') return import('./core/Three.TSL.js');
    const { tools } = await import('./tools.js');
    if (!Object.hasOwn(tools,name)) throw Error('Unknown graphics tool: '+name);
    return tools[name]();
  }


export async function advancedSolid(scene,...args) {
  const {Studio3D}=await import('./studio.js');
  return Studio3D.prototype.solid.call(scene,...args);
}
export async function adopt(scene,object,clips) {
  const {toRoar}=await import('./index.js');
  return toRoar(scene,object,clips);
}
export async function stage(...args) {
  const mod=await import('./stage.js');
  return mod.stage(...args);
}
