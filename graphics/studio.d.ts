import { Scene3D, type Look, type Actor3D } from '../dist/3d.js';
export { Actor3D, Game3D, type Experiment, type Stage } from '../dist/3d.js';
export class Studio3D extends Scene3D {
  solid(kind:string,x:number,y:number,z:number,args?:unknown[],look?:Look):Actor3D;
}
