import * as G from './core/Three.js';

/** Render an advanced scene onto a Roar actor without sharing either renderer's state. */
export async function stage(owner,x,y,z,options={}) {
  const {width=6,height=3.375,pixels=640,background='#152033',gpu=false}=options;
  const canvas=document.createElement('canvas');
  const renderer=gpu
    ? new (await import('./core/Three.WebGPU.js')).WebGPURenderer({canvas,antialias:true})
    : new G.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true});
  const world=new G.Scene();
  const camera=new G.PerspectiveCamera(45,width/height,.05,1000);
  const owned=new Set();
  const timers=new Set();
  function dispose(){
    for(const item of owned)item.dispose?.();
    timers.clear();
    renderer.dispose();
    renderer.forceContextLoss?.();
  }
  try {
    if(gpu)await renderer.init();
    owner.signal.throwIfAborted();
    renderer.setSize(pixels,Math.max(1,Math.round(pixels*height/width)),false);
    world.background=new G.Color(background);
    camera.position.z=6;
    const paint=dt=>{
      for(const callback of timers)callback(dt);
      if(api.draw)api.draw(dt);
      else renderer.render(world,camera);
    };
    const api={
      world,camera,renderer,
      add(object,px=0,py=0,pz=0){
        object.position.set(px,py,pz);
        world.add(object);
        return object;
      },
      own(item){owned.add(item);return item;},
      everyFrame(fn){timers.add(fn);return ()=>timers.delete(fn);},
      light(px=4,py=6,pz=3,color='white',strength=3){
        return this.add(new G.DirectionalLight(color,strength),px,py,pz);
      },
      mesh(geometry,px=0,py=0,pz=0,look={}){
        const material=look.isMaterial?look:this.own(new G.MeshStandardMaterial({
          color:look.color??'white',roughness:look.rough??.5,metalness:look.metal??0,
          wireframe:!!look.wireframe,transparent:look.opacity<1,opacity:look.opacity??1
        }));
        return this.add(new G.Mesh(geometry,material),px,py,pz);
      },
      box(px=0,py=0,pz=0,size=1,look={}){
        return this.mesh(this.own(new G.BoxGeometry(size,size,size)),px,py,pz,look);
      },
      sphere(px=0,py=0,pz=0,radius=1,look={}){
        return this.mesh(this.own(new G.SphereGeometry(radius,48,24)),px,py,pz,look);
      },
      async effects(...passes){
        const {EffectComposer}=await import('./addons/postprocessing/EffectComposer.js');
        const {RenderPass}=await import('./addons/postprocessing/RenderPass.js');
        const {OutputPass}=await import('./addons/postprocessing/OutputPass.js');
        owner.signal.throwIfAborted();
        if(gpu)throw Error('Use a node render pipeline for a GPU stage');
        const composer=this.own(new EffectComposer(renderer));
        composer.addPass(this.own(new RenderPass(world,camera)));
        for(const pass of passes)composer.addPass(this.own(pass));
        composer.addPass(this.own(new OutputPass()));
        this.draw=dt=>composer.render(dt);
        return composer;
      }
    };
    return Object.assign(owner.screen(canvas,x,y,z,width,height,paint,dispose),{stage:api});
  }catch(error){dispose();throw error;}
}
