import type { Look, Scene3D } from './Scene3D';
import type { Actor3D } from './Actor3D';
export interface Stage {
  world:any;
  camera:any;
  renderer:any;
  add<T>(object:T,x?:number,y?:number,z?:number):T;
  own<T>(object:T):T;
  everyFrame(fn:(dt:number)=>void):()=>boolean;
  light(x?:number,y?:number,z?:number,color?:string|number,strength?:number):any;
  mesh(geometry:unknown,x?:number,y?:number,z?:number,look?:object):any;
  box(x?:number,y?:number,z?:number,size?:number,look?:Look):any;
  sphere(x?:number,y?:number,z?:number,radius?:number,look?:Look):any;
  effects(...passes:unknown[]):Promise<any>;
  draw?:(dt:number)=>void;
}
export interface Experiment {
  lesson:{title:string; question:string; equation:string; explanation:string; initial:number; min:number; max:number; unit:string; step:number; control:string; shader:string; clip:string};
  controls:{time:number; speed:number; value:number; yaw:number; playing:boolean};
}

export interface StageOptions { backend?:'native'|'compatibility'; width?:number; height?:number; pixels?:number; background?:string|number; gpu?:boolean }
interface Adapter {
  stage(owner:Scene3D,x:number,y:number,z:number,options:StageOptions):Promise<Actor3D & {stage:Stage}>;
  tool(name:string):Promise<Record<string,any>>;
  adopt(owner:Scene3D,object:unknown,clips?:unknown[]):Promise<Actor3D>;
  advancedSolid(owner:Scene3D,kind:string,x:number,y:number,z:number,args:unknown[],look:Look):Promise<Actor3D>;
  artwork(owner:Scene3D,url:string,x:number,y:number,z:number,look:Look):Promise<Actor3D>;
}
interface Lab {
  experiment(scene:Scene3D,id:number|string,x:number,y:number,z:number,width?:number,height?:number):Promise<Actor3D & Experiment>;
}

// Both src/ and dist/ sit beside the optional asset folders. A variable import
// keeps the standalone player and native distribution free of optional code.
const load = (file:string) => import(/* @vite-ignore */ file);
export async function graphics():Promise<Adapter> {
  try { return await load('../graphics/bridge.js'); }
  catch (cause) {
    throw Object.assign(new Error('This feature needs the optional graphics folder beside dist.'),{cause});
  }
}
export async function lab():Promise<Lab> {
  try { return await load('../atlas/player.js'); }
  catch (cause) {
    throw Object.assign(new Error('Roar Lab needs the optional atlas folder beside dist. See STUDIO.md for setup.'),{cause});
  }
}
