import { atlas } from './assets/curriculum.js';
import { KineticPlayer } from '../dist/kinetic.js';
export const lessons = atlas.chapters.flatMap(c=>c.lessons);

export async function experiment(scene, number, x, y, z, width=6, height=3.375) {
  if(typeof number==='string'){
    const slug=number.toLowerCase().trim().replace(/ +/g,'-');
    const aliases={projectile:4,gravity:3,pendulum:21,blackbody:46};
    number=Object.hasOwn(aliases,slug)?aliases[slug]:lessons.findIndex(row=>row.shader.slice(11,-5)===slug)+1;
  }
  const lesson = lessons[number-1];
  if (!Number.isInteger(number) || !lesson) throw RangeError('Choose experiment 1 to 50');
  const file = new URL('./'+lesson.shader,import.meta.url);
  const response = await fetch(file,{signal:scene.signal});
  if (!response.ok) throw Error('Cannot load experiment '+number);
  const source = await response.text();
  scene.signal.throwIfAborted();
  const canvas = document.createElement('canvas');
  canvas.width=640;
  canvas.height=Math.max(1,Math.min(1024,Math.round(640*height/width)));
  const gl = canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,preserveDrawingBuffer:true});
  if (!gl) throw Error('Experiments require WebGL 2');
  const player = new KineticPlayer(gl,1);
  const state = {time:0, speed:1, value:lesson.initial, yaw:0, playing:true};
  let previous=[];
  const draw = dt => {
    if (state.playing) state.time+=dt*state.speed;
    const frame=[state.time,state.value,state.yaw];
    if (frame.every((n,i)=>n===previous[i])) return false;
    player.draw(source,...frame);
    previous=frame;
  };
  canvas.addEventListener('webglcontextrestored',()=>{previous=[];});
  const dispose = () => {
    player.dispose();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  };
  try {
    draw(0);
    const actor=scene.screen(canvas,x,y,z,width,height,draw,dispose);
    return Object.assign(actor,{lesson,controls:state});
  } catch(e) { dispose(); throw e; }
}
