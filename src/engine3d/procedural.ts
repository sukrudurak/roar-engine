import { transport } from './frames';
import { Vec3 } from './math';
import { Geometry, shapes } from './scene';

type Point = {x:number; y:number; z:number};
type Pair = [number,number];
const tau = 2 * Math.PI;
const vec = (p:Point) => new Vec3(p.x,p.y,p.z);
export function positive(...values:number[]) {
  if (values.some(v=>!Number.isFinite(v)||v<=0)) throw RangeError('Expected positive dimensions');
}
export function steps(n:number, minimum=1) {
  if (!Number.isInteger(n)||n<minimum||n>4096) throw RangeError('Invalid subdivision count');
  return n;
}

export class Draft {
  positions:number[]=[];
  uv:number[]=[];
  indices:number[]=[];
  normals:number[]=[];
  add(p:Point,u=0,v=0,n?:Point) {
    if (![p.x,p.y,p.z,u,v].every(x=>Number.isFinite(Math.fround(x)))) throw RangeError('Invalid vertex');
    this.positions.push(p.x,p.y,p.z);
    this.uv.push(u,v);
    if(n)this.normals.push(n.x,n.y,n.z);
    return this.positions.length/3-1;
  }
  grid(cols:number,rows:number,point:(u:number,v:number)=>void) {
    steps(cols); steps(rows);
    if ((cols+1)*(rows+1)>1_000_000) throw RangeError('Too many vertices');
    for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
      const a=this.positions.length/3,b=a+cols+1;
      point(i/cols,j/rows);
      if(i<cols&&j<rows)this.indices.push(a,a+1,b,b,a+1,b+1);
    }
  }
  finish() {
    const Index=this.positions.length/3>65535?Uint32Array:Uint16Array;
    return new Geometry(new Float32Array(this.positions),{
      index:new Index(this.indices),uv:new Float32Array(this.uv),
      normal:this.normals.length?new Float32Array(this.normals):undefined
    });
  }
}

export function surface(point:(u:number,v:number)=>Point,cols:number,rows:number) {
  const d=new Draft();
  d.grid(cols,rows,(u,v)=>d.add(point(u,v),u,v));
  return d.finish();
}

export function roundedBox(size:number|Point,r:number,segments=4) {
  const half=typeof size==='number'?[size/2,size/2,size/2]:[size.x/2,size.y/2,size.z/2];
  positive(...half);
  if(!Number.isFinite(r)||r<0)throw RangeError('Invalid rounding');
  if(!r)return shapes.box(2*half[0],2*half[1],2*half[2]);
  r=Math.min(r,...half);
  const d=new Draft(), stepsPerFace=2*steps(segments)+1;
  // Each face is projected from a smaller box onto circular edge and corner patches.
  for(let k=0;k<3;k++)for(const sign of [-1,1]){
    const a=(k+1)%3,b=(k+2)%3;
    const along=(t:number,h:number)=>{
      const i=t*stepsPerFace;
      return i<=segments ? -h+r*i/segments : h-r*(stepsPerFace-i)/segments;
    };
    d.grid(stepsPerFace,stepsPerFace,(u,v)=>{
      const p=[0,0,0];p[k]=sign*half[k];p[a]=sign*along(u,half[a]);p[b]=along(v,half[b]);
      const q=p.map((t,i)=>Math.max(r-half[i],Math.min(half[i]-r,t)));
      const n=new Vec3(p[0]-q[0],p[1]-q[1],p[2]-q[2]).normalize();
      d.add(new Vec3(...q).add(n.clone().scale(r)),u,v,n);
    });
  }
  return d.finish();
}

// Carry the cross section along the curve and distribute any twist at a closed seam.
function sweep(path:Vec3[],radius:number,sides:number,closed:boolean) {
  positive(radius);steps(sides,3);
  const last=path.length-1;
  const {axes}=transport(path,closed);
  const d=new Draft();
  d.grid(sides,last,(u,v)=>{
    const j=Math.round(v*last),a=tau*u;
    const normal=axes[j][0].clone().scale(Math.cos(a)).add(axes[j][1].clone().scale(Math.sin(a)));
    d.add(path[j].clone().add(normal.clone().scale(radius)),v,u,normal);
  });
  return d.finish();
}
export function knot(radius=1,tube=.25,segments=128,sides=16,p=2,q=3){
  positive(radius);steps(segments,8);steps(p);steps(q);
  const path=Array.from({length:segments+1},(_,i)=>{
    const t=tau*i/segments,r=radius*(1+.5*Math.cos(q*t));
    return new Vec3(r*Math.cos(p*t),r*Math.sin(p*t),.5*radius*Math.sin(q*t));
  });
  return sweep(path,tube,sides,true);
}

export function pipe(points:Point[],radius:number,closed:boolean){
  const count=points.length;
  if(count<(closed?3:2)||count>512)throw RangeError('Invalid pipe control point count');
  const at=(i:number)=>vec(points[closed?(i+count)%count:Math.max(0,Math.min(i,count-1))]);
  const path:Vec3[]=[], spans=closed?count:count-1;
  for(let i=0;i<spans;i++){
    const a=at(i),b=at(i+1),m=b.clone().sub(at(i-1)).scale(.5),n=at(i+2).sub(a).scale(.5);
    if(a.distanceTo(b)<1e-9)throw Error('Repeated pipe point');
    for(let j=0;j<8;j++){
      const t=j/8,s=1-t;
      path.push(a.clone().scale(s*s*(1+2*t)).add(b.clone().scale(t*t*(1+2*s)))
        .add(m.clone().scale(t*s*s)).sub(n.clone().scale(s*t*t)));
    }
  }
  path.push(at(spans));
  return sweep(path,radius,12,closed);
}

export function vase(profile:Pair[],segments=48,start=0,span=tau){
  if(profile.length<2||profile.some(([r,h])=>r<0||!Number.isFinite(r+h)))throw Error('Invalid radius and height profile');
  steps(segments,3);
  const d=new Draft();
  d.grid(segments,profile.length-1,(u,v)=>{
    const i=Math.round(v*(profile.length-1)),[r,h]=profile[i];
    const a=profile[i-1]??profile[i],b=profile[i+1]??profile[i];
    const s=Math.sin(start+u*span),c=Math.cos(start+u*span),dy=b[1]-a[1];
    d.add(new Vec3(r*s,h,r*c),u,v,new Vec3(dy*s,a[0]-b[0],dy*c).normalize());
  });
  return d.finish();
}

// Ear clipping for a simple polygon. Duplicate cap and side vertices for sharp edges.
export function triangulate(input:Pair[]){
  const pts=input.slice();
  if(pts.length>1&&pts[0][0]===pts[pts.length-1][0]&&pts[0][1]===pts[pts.length-1][1])pts.pop();
  const count=pts.length;
  if(count<3||count>1024)throw RangeError('Invalid polygon size');
  const turn=([x,y]:Pair,[a,b]:Pair,[c,e]:Pair)=>(a-x)*(e-y)-(b-y)*(c-x);
  if(pts.reduce((sum,p,i)=>sum+turn([0,0],p,pts[(i+1)%count]),0)<0)pts.reverse();
  const triangles:number[]=[];
  const ring=pts.map((_,i)=>i);
  while(ring.length>2){
    const i=ring.findIndex((b,j)=>{
      const a=ring[(j+ring.length-1)%ring.length],c=ring[(j+1)%ring.length];
      if(turn(pts[a],pts[b],pts[c])<=0)return false;
      return !ring.some(k=>k!==a&&k!==b&&k!==c&&turn(pts[a],pts[b],pts[k])>=0&&turn(pts[b],pts[c],pts[k])>=0&&turn(pts[c],pts[a],pts[k])>=0);
    });
    if(i<0)throw Error('Use a simple outline without repeated points');
    const a=ring[(i+ring.length-1)%ring.length],b=ring[i],c=ring[(i+1)%ring.length];
    triangles.push(a,b,c);
    ring.splice(i,1);
  }
  return {pts,triangles};
}

export function extrude(input:Pair[],depth:number){
  positive(depth);
  const {pts,triangles}=triangulate(input),count=pts.length,d=new Draft();
  for(const z of [0,depth])for(const [x,y] of pts)d.add(new Vec3(x,y,z),x,y);
  for(let i=0;i<triangles.length;i+=3){
    const a=triangles[i],b=triangles[i+1],c=triangles[i+2];
    d.indices.push(c,b,a,a+count,b+count,c+count);
  }
  pts.forEach(([x,y],i)=>{
    const [a,b]=pts[(i+1)%count];
    d.grid(1,1,(u,v)=>d.add(new Vec3(x+u*(a-x),y+u*(b-y),depth*v),u,v));
  });
  return d.finish();
}

// Incremental convex hull. Faces are oriented away from the initial tetrahedron's centre.
export function hull(points:Point[]){
  if(points.length<4||points.length>4096)throw RangeError('Expected 4 to 4096 points');
  const p=points.map(vec),origin=p[0];
  const farthest=(score:(v:Vec3)=>number)=>p.reduce((best,v,i)=>score(v)>score(p[best])?i:best,0);
  const a=farthest(v=>v.distanceTo(origin)),axis=p[a].clone().sub(origin);
  const b=farthest(v=>v.clone().sub(origin).cross(axis).length());
  const normal=axis.clone().cross(p[b].clone().sub(origin)).normalize();
  const c=farthest(v=>Math.abs(v.clone().sub(origin).dot(normal)));
  const eps=axis.length()*1e-8;
  if(Math.abs(p[c].clone().sub(origin).dot(normal))<=eps)throw Error('Hull points must span three dimensions');
  const centre=origin.clone().add(p[a]).add(p[b]).add(p[c]).scale(.25);
  const face=(i:number,j:number,k:number)=>{
    const n=p[j].clone().sub(p[i]).cross(p[k].clone().sub(p[i])).normalize();
    if(centre.clone().sub(p[i]).dot(n)>0){[j,k]=[k,j];n.scale(-1);}
    return {ids:[i,j,k],n};
  };
  let faces=[face(0,a,b),face(0,b,c),face(0,c,a),face(a,b,c)];
  p.forEach((v,k)=>{
    const edges=new Map<number,Pair>();
    faces=faces.filter(({ids,n})=>{
      if(v.clone().sub(p[ids[0]]).dot(n)<=eps)return true;
      ids.forEach((i,t)=>{
        const j=ids[(t+1)%3],key=Math.min(i,j)*p.length+Math.max(i,j);
        if(!edges.delete(key))edges.set(key,[i,j]);
      });
      return false;
    });
    for(const [i,j] of edges.values())faces.push(face(i,j,k));
  });
  const d=new Draft();
  for(const {ids,n} of faces)ids.forEach((i,j)=>d.indices.push(d.add(p[i],j===1?1:0,j===2?1:0,n)));
  return d.finish();
}

function regular(kind:string,radius:number){
  positive(radius);
  const pts:Vec3[]=[],phi=(1+Math.sqrt(5))/2;
  for(const x of [-1,1]){
    if(kind==='octahedron')pts.push(new Vec3(x,0,0),new Vec3(0,x,0),new Vec3(0,0,x));
    for(const y of [-1,1]){
      if(kind==='tetrahedron')pts.push(new Vec3(x,y,x*y));
      if(kind==='icosahedron'||kind==='dodecahedron'){
        const a=kind==='icosahedron'?x:x/phi,b=y*phi;
        pts.push(new Vec3(0,a,b),new Vec3(b,0,a),new Vec3(a,b,0));
        if(kind==='dodecahedron')for(const z of [-1,1])pts.push(new Vec3(x,y,z));
      }
    }
  }
  return hull(pts.map(p=>p.normalize().scale(radius)));
}

export function solid(kind:string,args:number[]){
  if(!args.every(v=>v===undefined||Number.isFinite(v)))throw Error('Use finite shape parameters');
  const [a=1,b=1,c=1]=args;
  const seg=(i:number,n:number,min=3)=>steps(args[i]??n,min);
  const gridSize=(w:number,h:number)=>{
    if ((w+1)*(h+1)>1_000_000)throw RangeError('Too many subdivisions');
  };
  switch(kind){
    case 'teapot':return teapot(a,args[1]??12);
    case 'torusKnot':return knot(...args);
    case 'roundedBox':return roundedBox({x:a,y:b,z:c},args[4]??.1,args[3]??2);
    case 'box':return shapes.box(a,b,c);
    case 'sphere':gridSize(seg(1,32),seg(2,16,2));return shapes.sphere(a,seg(1,32),seg(2,16,2));
    case 'cone':return shapes.cylinder(0,a,b,seg(2,32));
    case 'cylinder':return shapes.cylinder(a,b,c,seg(3,32));
    case 'capsule':gridSize(2*seg(2,8)+2,seg(3,16));return shapes.capsule(a,b,seg(2,8),seg(3,16));
    case 'torus':gridSize(seg(2,16),seg(3,48));return shapes.torus(a,args[1]??.4,seg(2,16),seg(3,48));
    case 'plane':gridSize(seg(2,1,1),seg(3,1,1));return shapes.plane(a,b,seg(2,1,1),seg(3,1,1));
    case 'circle':case 'ring':{
      const circle=kind==='circle',inner=circle?0:args[0]??.5,outer=circle?a:b;
      const start=args[circle?2:4]??0,span=args[circle?3:5]??tau;
      if(inner<0||outer<=inner||span<=0)throw Error('Invalid circular shape');
      const d=new Draft();
      d.grid(seg(circle?1:2,32),circle?1:seg(3,1,1),(u,v)=>{
        const r=outer-v*(outer-inner),t=start+span*u;
        const x=r*Math.cos(t),y=r*Math.sin(t);
        d.add(new Vec3(x,y,0),.5+x/(2*outer),.5+y/(2*outer),new Vec3(0,0,1));
      });
      return d.finish();
    }
    case 'tetrahedron':case 'octahedron':case 'icosahedron':case 'dodecahedron':return regular(kind,a);
    default:throw Error('Unknown native shape. Use await this.advancedSolid() for optional geometry.');
  }
}

// Original turned pot with a hollow rising spout and swept handle.
export function teapot(size:number,segments:number) {
  positive(size);
  const sides=Math.min(256,steps(segments,3)*4);
  const body=vase([[0,-.8],[.56,-.8],[.62,-.74],[.62,-.68],[.82,-.57],
    [.99,-.35],[1.05,-.1],[1.02,.14],[.92,.36],[.73,.53],[.65,.56],
    [.68,.61],[.68,.64],[.58,.64],[.55,.68],[.32,.77],[.12,.79],
    [.09,.84],[.16,.9],[.14,.97],[.07,1],[0,1]],sides);
  const handle=pipe([[-.78,.38],[-1.22,.53],[-1.57,.39],[-1.61,.06],
    [-1.42,-.28],[-.9,-.46]].map(([x,y])=>new Vec3(x,y,0)),.105,false);
  const spout=surface((u,v)=>{
    const t=v*tau, angle=1.05*Math.sin(Math.PI*u);
    const radius=.12+.18*(1-u)**3+.085*u**8;
    return new Vec3(.81+u-.17*Math.sin(t)*Math.sin(angle),
      -.19+.88*u*u*(3-2*u)+radius*Math.sin(t)*Math.cos(angle),radius*Math.cos(t));
  },sides,24);
  const d=new Draft();
  for(const part of [body,handle,spout]){
    const offset=d.positions.length/3;
    for(const f of part.position)d.positions.push(f*size);
    for(const f of part.normal!)d.normals.push(f);
    for(const f of part.uv!)d.uv.push(f);
    for(const i of part.index!)d.indices.push(i+offset);
  }
  return d.finish();
}

/** Sweep a user-defined path with the same frame transport as native pipes. */
export function tube(path:(t:number)=>Point,segments=64,radius=1,sides=8,closed=false){
  steps(segments,closed?3:1);
  const points=Array.from({length:segments+1},(_,i)=>vec(path(closed&&i===segments?0:i/segments)));
  return sweep(points,radius,sides,closed);
}

export interface LoftOptions {
  closed?: boolean;
  capStart?: boolean;
  capEnd?: boolean;
  /** Map U along the loft and V around each section by physical distance. */
  distanceUV?: boolean;
}
/** Join a sequence of matching sections. Boolean calls retain the original UV layout. */
export function loft(sections: Point[][], options: boolean | LoftOptions = true) {
  const {
    closed = true,
    capStart = false,
    capEnd = false,
    distanceUV = false,
  } = typeof options === 'boolean' ? { closed: options } : options;
  const count = sections[0]?.length;
  if (sections.length < 2 || count < (closed ? 3 : 2) || sections.some((s) => s.length !== count))
    throw Error('Expected matching cross-sections');
  if (!closed && (capStart || capEnd)) throw RangeError('Caps require closed sections');
  const cols = closed ? count : count - 1,
    rows = sections.length - 1,
    d = new Draft();
  d.grid(cols, rows, (u, v) => d.add(sections[Math.round(v * rows)][Math.round(u * cols) % count], u, v));
  if (distanceUV) {
    const along = [0];
    for (let i = 1; i <= rows; i++) {
      const length = sections[i].reduce((sum, p, j) => sum + vec(p).distanceTo(sections[i - 1][j]), 0);
      along.push(along[i - 1] + length / count);
    }
    sections.forEach((ring, i) => {
      const around = [0];
      for (let j = 1; j <= cols; j++)
        around.push(around[j - 1] + vec(ring[j - 1]).distanceTo(ring[j % count]));
      for (let j = 0; j <= cols; j++) {
        const k = 2 * (i * (cols + 1) + j);
        d.uv[k] = along[rows] ? along[i] / along[rows] : i / rows;
        d.uv[k + 1] = around[cols] ? around[j] / around[cols] : j / cols;
      }
    });
  }
  function cap(row: number, neighbour: number) {
    if (count > 1024) throw RangeError("Loft caps support up to 1024 vertices");
    const ring = sections[row],
      origin = vec(ring[0]);
    const local = ring.map((p) => vec(p).sub(origin));
    const n = new Vec3(),
      out = new Vec3();
    local.forEach((a, i) => {
      n.add(a.clone().cross(local[(i + 1) % count]));
      out.add(vec(ring[i]).sub(vec(sections[neighbour][i])));
    });
    if (!n.length()) throw RangeError('Degenerate loft cap');
    n.normalize();
    if (n.dot(out) < 0) n.scale(-1);
    const x = local[1].clone().normalize(),
      y = n.clone().cross(x);
    const scale = Math.max(...local.map((a) => a.length()));
    if (local.some((a) => Math.abs(a.dot(n)) > scale * 1e-6))
      throw RangeError('Expected a planar loft cap');
    const flat: Pair[] = local.map((a) => [a.dot(x), a.dot(y)]);
    const { pts, triangles } = triangulate(flat);
    const ids = pts.map((p) =>
      d.add(ring[flat.indexOf(p)], 0.5 + (0.5 * p[0]) / scale, 0.5 + (0.5 * p[1]) / scale),
    );
    for (const id of triangles) d.indices.push(ids[id]);
  }
  if (capStart) cap(0, 1);
  if (capEnd) cap(rows, rows - 1);
  const mesh = d.finish();
  if (closed) {
    const normals = mesh.normal!;
    for (let i = 0; i <= rows; i++) {
      const a = i * (cols + 1) * 3,
        b = a + cols * 3;
      const n = new Vec3(
        normals[a] + normals[b],
        normals[a + 1] + normals[b + 1],
        normals[a + 2] + normals[b + 2],
      ).normalize();
      for (const k of [a, b]) normals.set([n.x, n.y, n.z], k);
    }
  }
  return mesh;
}
