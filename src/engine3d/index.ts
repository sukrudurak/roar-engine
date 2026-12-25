/**
 * Roar's own 3D engine, for advanced students (scene.advanced()).
 * Downloaded only when asked for.
 * Used by the advanced 3D API.
 */
// Only runtime values belong in the dynamically loaded module. Explicit exports keep
// bundled declarations from treating shared type aliases as constructors.
export { Vec3, Euler, mat4, quat, colorToLinear, DEG } from './math';
export {
  Node3D, Geometry, shapes, Texture, StandardMaterial, PointsMaterial, SpriteMaterial,
  LineMaterial, Mesh, InstancedMesh, Skeleton, SkinnedMesh, Points, Sprite, Line,
  Light, AmbientLight, HemisphereLight, DirectionalLight, PointLight, SpotLight, Camera, Scene,
} from './scene';
export * from './animation';
export { Renderer, canRun3D } from './Renderer';
export { cameraRay, raycast } from './pick';
export { loadGLTF, parseGLTF, cloneTree } from './gltf';
export { OrbitControls } from './orbit';
export { LookControls, DragControls } from './controls';
