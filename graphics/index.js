export * from './core/Three.js';

/** Snapshot a compatible scene tree into a native Roar actor using in-memory GLB. */
export async function toRoar(scene, object, animations = object.animations ?? []) {
  const { GLTFExporter } = await import('./addons/exporters/GLTFExporter.js');
  const bytes = await new GLTFExporter().parseAsync(object, {
    binary: true, animations, onlyVisible: false
  });
  return scene.fromGLB(bytes);
}
