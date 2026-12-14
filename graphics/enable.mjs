// Print a browser import map for projects using legacy module names.
// Nothing is installed and no package manifest is changed.
const base = process.argv[2] ?? './roar-extras/graphics/';
if (!base.endsWith('/')) throw Error('Supply a directory ending in /');
const imports = {
  'roar-engine/graphics': base + 'index.js',
  'roar-engine/studio': base + 'studio.js',
  'roar-engine/webgpu': base + 'core/Three.WebGPU.js',
  'roar-engine/tsl': base + 'core/Three.TSL.js',
  'roar-engine/addons': base + 'addons/Addons.js',
  'roar-engine/addons/': base + 'addons/',
  'roar-engine/graphics/': base + 'core/',
};
console.log(JSON.stringify({ imports }, null, 2));
