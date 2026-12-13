import { Scene3D } from '../dist/3d.js';
import * as shapes from './core/geometries/Geometries.js';
import { RoundedBoxGeometry } from './addons/geometries/RoundedBoxGeometry.js';
import { TeapotGeometry } from './addons/geometries/TeapotGeometry.js';
import { ConvexGeometry } from './addons/geometries/ConvexGeometry.js';
import { ParametricGeometry } from './addons/geometries/ParametricGeometry.js';
import { TextGeometry } from './addons/geometries/TextGeometry.js';
import { LoftGeometry } from './addons/geometries/LoftGeometry.js';

export { Game3D, Actor3D } from '../dist/3d.js';

const extra = {RoundedBoxGeometry, TeapotGeometry, ConvexGeometry, ParametricGeometry, TextGeometry, LoftGeometry};
/** Compatibility for projects using synchronous add-on geometry. */
export class Studio3D extends Scene3D {
  stage(x=0,y=0,z=0,options={}) {
    return super.stage(x,y,z,{backend:'compatibility',...options});
  }
  tool(name) {
    return super.tool('compatibility/'+name);
  }
  artwork(url,x=0,y=0,z=0,look={},mode='compatibility') {
    return super.artwork(url,x,y,z,look,mode);
  }
  async advancedSolid(kind,x,y,z,args=[],look={}) {
    return this.solid(kind,x,y,z,args,look);
  }
  solid(kind, x, y, z, args = [], look = {}) {
    const name = kind.charAt(0).toUpperCase() + kind.slice(1) + 'Geometry';
    const Geometry = shapes[name] ?? extra[name];
    if (!Geometry || ['EdgesGeometry','WireframeGeometry'].includes(name)) throw Error('Unknown triangle shape: ' + kind);
    const data = new Geometry(...args);
    try { return this.mesh(data, x, y, z, look); }
    finally { data.dispose(); }
  }

}
