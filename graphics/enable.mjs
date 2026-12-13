// Optional legacy import paths for npm consumers. Scene3D works without this step.
import {readFileSync,writeFileSync} from 'node:fs';
const file=new URL('../package.json',import.meta.url);
const pkg=JSON.parse(readFileSync(file,'utf8'));
if(pkg.name!=='roar-engine')throw Error('Place graphics beside the Roar dist folder first');
Object.assign(pkg.exports,{
  "./graphics": "./graphics/index.js",
  "./studio": {
    "types": "./graphics/studio.d.ts",
    "import": "./graphics/studio.js"
  },
  "./webgpu": "./graphics/core/Three.WebGPU.js",
  "./tsl": "./graphics/core/Three.TSL.js",
  "./addons": "./graphics/addons/Addons.js",
  "./addons/*": "./graphics/addons/*",
  "./graphics/*": "./graphics/core/*"
});
writeFileSync(file,JSON.stringify(pkg,null,2)+'\n');
