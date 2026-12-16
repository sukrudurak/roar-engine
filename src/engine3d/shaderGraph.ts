import { Texture } from './scene';
export type NodeKind =
  | 'colour'
  | 'uv'
  | 'time'
  | 'parameter'
  | 'image'
  | 'light'
  | 'add'
  | 'multiply'
  | 'sine'
  | 'mix'
  | 'noise'
  | 'subtract'
  | 'minimum'
  | 'maximum'
  | 'invert'
  | 'saturate'
  | 'absolute'
  | 'fraction'
  | 'luminance'
  | 'sampleUV';
export interface ShaderNode {
  id: string;
  kind: NodeKind;
  inputs: string[];
  value?: [number, number, number];
}
export interface ShaderGraph {
  layout?: [string, number[]][];
  nodes: ShaderNode[];
  output: string;
}
export interface ShaderPair {
  vertex: string;
  fragment: string;
}
export const sockets: Record<NodeKind, number> = {
  colour: 0,
  uv: 0,
  time: 0,
  parameter: 0,
  image: 0,
  light: 0,
  add: 2,
  multiply: 2,
  sine: 1,
  mix: 3,
  noise: 1,
  subtract: 2,
  minimum: 2,
  maximum: 2,
  invert: 1,
  saturate: 1,
  absolute: 1,
  fraction: 1,
  luminance: 1,
  sampleUV: 1,
};
export const starterGraph = (): ShaderGraph => ({
  nodes: [
    { id: 'base', kind: 'colour', inputs: [], value: [0.16, 0.64, 0.98] },
    { id: 'coord', kind: 'uv', inputs: [] },
    { id: 'clock', kind: 'time', inputs: [] },
    { id: 'phase', kind: 'add', inputs: ['coord', 'clock'] },
    { id: 'pulse', kind: 'sine', inputs: ['phase'] },
    { id: 'paint', kind: 'multiply', inputs: ['base', 'pulse'] },
    { id: 'key', kind: 'light', inputs: [] },
    { id: 'lit', kind: 'multiply', inputs: ['paint', 'key'] },
  ],
  output: 'lit',
});
const vertex = `#version 300 es
out vec2 uv;
void main(){
 vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
 uv=p; gl_Position=vec4(p*2.-1.,0.,1.);
}`;
/** Emit one expression per node. Never splice graph labels into shader source. */
function emit(graph: ShaderGraph, wgsl: boolean) {
  if (!Array.isArray(graph.nodes) || graph.nodes.length > 128) throw RangeError('Graph limit is 128 nodes');
  const nodes = new Map<string, ShaderNode>();
  for (const n of graph.nodes) {
    if (
      !n ||
      typeof n.kind !== 'string' ||
      typeof n.id !== 'string' ||
      !n.id ||
      nodes.has(n.id) ||
      !Object.prototype.hasOwnProperty.call(sockets, n.kind) ||
      !Array.isArray(n.inputs) ||
      n.inputs.length !== sockets[n.kind]
    )
      throw Error('Invalid shader node ' + n?.id);
    nodes.set(n.id, n);
  }
  const names = new Map<string, string>(),
    active = new Set<string>(),
    lines: string[] = [];
  function visit(id: string): string {
    if (names.has(id)) return names.get(id)!;
    if (active.has(id)) throw Error('Cycle at ' + id);
    const n = nodes.get(id);
    if (!n) throw Error('Missing shader input ' + id);
    active.add(id);
    const [a, b, c] = n.inputs.map(visit);
    const v = n.value === undefined ? [1, 1, 1] : n.value;
    if (!Array.isArray(v) || v.length !== 3 || v.some((x) => !Number.isFinite(x) || Math.abs(x) > 1e5))
      throw RangeError('Invalid colour at ' + id);
    const expression: Record<NodeKind, string> = {
      colour: 'vec3(' + v.map((x) => x.toFixed(7)).join(',') + ')',
      uv: 'vec3(uv,0.)',
      time: 'vec3(seconds)',
      parameter: 'vec3(amount)',
      image: 'texture(picture,uv).rgb',
      light: 'previewLight(uv)',
      subtract: a + '-' + b,
      minimum: 'min(' + a + ',' + b + ')',
      maximum: 'max(' + a + ',' + b + ')',
      invert: 'vec3(1.)-' + a,
      saturate: 'clamp(' + a + ',vec3(0.),vec3(1.))',
      absolute: 'abs(' + a + ')',
      fraction: 'fract(' + a + ')',
      luminance: 'vec3(dot(' + a + ',vec3(.2126,.7152,.0722)))',
      sampleUV: wgsl
        ? 'textureSample(picture,filtering,' + a + '.xy).rgb'
        : 'texture(picture,' + a + '.xy).rgb',
      add: a + '+' + b,
      multiply: a + '*' + b,
      sine: '(.5+.5*sin(' + a + '*6.2831853))',
      mix: 'mix(' + a + ',' + b + ',clamp(' + c + ',0.,1.))',
      noise: 'vec3(hash(' + a + '.xy))',
    };
    const name = 'node' + names.size;
    if (wgsl) {
      expression.sine = '(vec3f(.5)+.5*sin(' + a + '*6.2831853))';
      expression.mix = 'mix(' + a + ',' + b + ',clamp(' + c + ',vec3f(0.),vec3f(1.)))';
      expression.image = 'textureSample(picture,filtering,uv).rgb';
      lines.push('let ' + name + '=' + expression[n.kind].replace(/vec3\(/g, 'vec3f(') + ';');
    } else lines.push('vec3 ' + name + '=' + expression[n.kind] + ';');
    active.delete(id);
    names.set(id, name);
    return name;
  }
  const output = visit(graph.output);
  nodes.forEach((_, id) => visit(id));
  return { lines, output };
}
export function shaderSource(graph: ShaderGraph): ShaderPair {
  const { lines, output } = emit(graph, false);
  return {
    vertex,
    fragment: `#version 300 es
precision highp float;
in vec2 uv;
uniform float seconds, amount;
uniform sampler2D picture;
out vec4 result;
${glFunctions}void main(){
${lines.join('\n')}
result=vec4(${output},1.);
}`,
  };
}
/** Render a procedural material into a Roar texture. Retains the last working program after an edit error. */
export function shaderCanvas(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false });
  if (!gl) throw Error('WebGL 2 unavailable');
  const texture = new Texture(canvas);
  let programs = new Map<string, WebGLProgram>(),
    current: ShaderPair | undefined,
    program: WebGLProgram | undefined;
  let image: TexImageSource | undefined,
    picture: WebGLTexture | null = null,
    disposed = false;
  function upload(source?: TexImageSource) {
    if (disposed) throw Error('Shader disposed');
    image = source;
    if (!picture) picture = gl!.createTexture();
    gl!.bindTexture(gl!.TEXTURE_2D, picture);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR);
    gl!.pixelStorei(gl!.UNPACK_FLIP_Y_WEBGL, 1);
    if (source) gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, gl!.RGBA, gl!.UNSIGNED_BYTE, source);
    else
      gl!.texImage2D(
        gl!.TEXTURE_2D,
        0,
        gl!.RGBA,
        1,
        1,
        0,
        gl!.RGBA,
        gl!.UNSIGNED_BYTE,
        new Uint8Array([255, 255, 255, 255]),
      );
  }
  function set(pair: ShaderPair) {
    if (disposed) throw Error('Shader disposed');
    const g = gl!,
      key = JSON.stringify([pair.vertex, pair.fragment]);
    if (!programs.has(key)) {
      const p = g.createProgram();
      if (!p) throw Error('Cannot allocate shader');
      try {
        for (const [type, code] of [
          [g.VERTEX_SHADER, pair.vertex],
          [g.FRAGMENT_SHADER, pair.fragment],
        ] as const) {
          const shader = g.createShader(type);
          if (!shader) throw Error('No shader context');
          g.shaderSource(shader, code);
          g.compileShader(shader);
          g.attachShader(p, shader);
          g.deleteShader(shader);
          if (!g.getShaderParameter(shader, g.COMPILE_STATUS))
            throw Error((type === g.VERTEX_SHADER ? 'Vertex ' : 'Fragment ') + g.getShaderInfoLog(shader));
        }
        g.linkProgram(p);
        if (!g.getProgramParameter(p, g.LINK_STATUS)) throw Error(g.getProgramInfoLog(p) ?? 'Link failed');
      } catch (error) {
        g.deleteProgram(p);
        throw error;
      }
      if (programs.size >= 12) {
        const first = programs.keys().next().value!;
        g.deleteProgram(programs.get(first)!);
        programs.delete(first);
      }
      programs.set(key, p);
    }
    current = { ...pair };
    program = programs.get(key);
  }
  const lost = (e: Event) => e.preventDefault();
  const restore = () => {
    programs.clear();
    picture = null;
    upload(image);
    if (current) set(current);
  };
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restore);
  upload();
  return {
    texture,
    set,
    upload,
    draw(seconds: number, amount = 1) {
      if (disposed || !program) throw Error('No active shader');
      if (!Number.isFinite(seconds) || !Number.isFinite(amount)) throw RangeError('Invalid uniforms');
      if (gl.isContextLost()) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(program);
      gl.uniform1f(gl.getUniformLocation(program, 'seconds'), seconds);
      gl.uniform1f(gl.getUniformLocation(program, 'amount'), amount);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      texture.version++;
    },
    dispose() {
      disposed = true;
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restore);
      gl.useProgram(null);
      programs.forEach((p) => gl.deleteProgram(p));
      programs.clear();
      gl.deleteTexture(picture);
      image = undefined;
    },
  };
}

/** WGSL variant. Group 0 uses a vec2f time/amount uniform followed by an image and sampler. */
export function shaderWGSL(graph: ShaderGraph) {
  const { lines, output } = emit(graph, true);
  return `
struct Vertex { @builtin(position) position:vec4f, @location(0) uv:vec2f }
@vertex fn vs(@builtin(vertex_index) i:u32)->Vertex{
 let p=vec2f(f32((i<<1u)&2u),f32(i&2u));
 return Vertex(vec4f(p*2.-1.,0.,1.),p);
}
@group(0) @binding(0) var<uniform> settings:vec2f;
@group(0) @binding(1) var picture:texture_2d<f32>;
@group(0) @binding(2) var filtering:sampler;
${gpuFunctions}@fragment fn fs(input:Vertex)->@location(0) vec4f{
 let uv=input.uv;let seconds=settings.x;let amount=settings.y;
 ${lines.join('\n')}
 return vec4f(${output},1.);
}`;
}

const glFunctions = `float hash(vec2 p){return fract(sin(dot(floor(p*50.),vec2(12.9898,78.233)))*43758.5453);}
vec3 previewLight(vec2 p){
 vec2 q=p*2.-1.;float r=dot(q,q);
 vec3 n=vec3(q,sqrt(max(0.,1.-r)));
 return vec3(r>1.?0.:.17+.83*max(dot(n,normalize(vec3(-.5,.7,.65))),0.));
}
`;

const gpuFunctions = `fn hash(p:vec2f)->f32{return fract(sin(dot(floor(p*50.),vec2f(12.9898,78.233)))*43758.5453);}
fn previewLight(p:vec2f)->vec3f{
 let q=p*2.-1.;let r=dot(q,q);
 let n=vec3f(q,sqrt(max(0.,1.-r)));
 return vec3f(select(.17+.83*max(dot(n,normalize(vec3f(-.5,.7,.65))),0.),0.,r>1.));
}
`;

/** Trusted mesh hooks execute before skinning and before physical shading.
 * Vertex snippets receive pos and nor. Surface snippets receive base and interpolated mesh data. */
export function meshShader(
  gl: ShaderPair,
  gpu: ShaderPair,
  functions = { gl: '', gpu: '' },
): import('./scene').MeshShader {
  const parts = [gl.vertex, gl.fragment, gpu.vertex, gpu.fragment, functions.gl, functions.gpu];
  if (parts.some((s) => typeof s !== 'string' || s.length > 65536)) throw RangeError('Invalid mesh shader');
  const [gv, gf, wv, wf, g, w] = parts;
  const patch = (vertex: string, surface: string, helpers: string) => {
    let input: string, code: string;
    return (source: string) => {
      if (source !== input) {
        input = source;
        code = source
          .replace('/*roarVertex*/', () => vertex)
          .replace('/*roarFunctions*/', () => helpers)
          .replace('/*roarSurface*/', () => surface);
      }
      return code;
    };
  };
  return {
    key: 'mesh' + JSON.stringify(parts),
    vertex: patch(gv, '', ''),
    fragment: patch('', gf, 'uniform float roarSeconds;\n' + g),
    webgpu: patch(wv, wf, w),
  };
}

/** Multiply the standard material colour by the graph result using the mesh UVs and renderer clock. */
export function graphMaterial(graph: ShaderGraph, amount = 1) {
  if (!Number.isFinite(amount) || Math.abs(amount) > 1e5) throw RangeError('Invalid parameter');
  const gl = emit(graph, false),
    gpu = emit(graph, true);
  const parameter = amount.toFixed(7);
  const lines = (src: string[]) =>
    src
      .join('\n')
      .replace(/\bpicture\b/g, 'map')
      .replace(/\bfiltering\b/g, 'mapSampler');
  return meshShader(
    {
      vertex: '',
      fragment: `{vec2 uv=vUv.xy;float seconds=roarSeconds;float amount=${parameter};
 ${gl.lines.join('\n').replace(/\bpicture\b/g, 'uMap')}
 base.rgb*=${gl.output};}`,
    },
    {
      vertex: '',
      fragment: `{let uv=o.uv.xy;let seconds=F.hemiGround.w;let amount=${parameter};
 ${lines(gpu.lines)}
 base=vec4f(base.rgb*${gpu.output},base.a);}`,
    },
    { gl: glFunctions, gpu: gpuFunctions },
  );
}
