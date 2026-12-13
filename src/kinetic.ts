/** Full-screen WebGL 2 experiments. Give each player a dedicated canvas. */
export class KineticPlayer {
  private readonly cache = new Map<string, { program: WebGLProgram; uniforms: (WebGLUniformLocation|null)[] }>();
  private readonly clear = () => {
    for (const item of this.cache.values()) this.gl.deleteProgram(item.program);
    this.cache.clear();
  };
  private readonly lost = (event: Event) => { event.preventDefault(); this.clear(); };
  private disposed = false;

  constructor(private readonly gl: WebGL2RenderingContext, private readonly capacity = 6) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) throw RangeError('Invalid shader cache size');
    gl.canvas.addEventListener('webglcontextlost', this.lost);
  }

  /** Sources are immutable strings so edited shaders recompile automatically. */
  draw(source: string, time: number, parameter: number, yaw = 0): void {
    if (this.disposed) throw Error('Player disposed');
    const gl = this.gl;
    if (gl.isContextLost()) return;
    let item = this.cache.get(source);
    if (!item) {
      const program = gl.createProgram();
      if (!program) throw Error('Cannot allocate program');
      try {
        this.attach(program, gl.VERTEX_SHADER, `#version 300 es
void main(){
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0., 1.);
}`);
        this.attach(program, gl.FRAGMENT_SHADER, source);
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program) || 'Link failed');
        const uniforms = ['uResolution','uTime','uParam','uYaw'].map(name => gl.getUniformLocation(program, name));
        item = { program, uniforms };
      } catch (error) {
        gl.deleteProgram(program);
        throw error;
      }
      if (this.cache.size >= this.capacity) {
        const [oldest, entry] = this.cache.entries().next().value!;
        gl.deleteProgram(entry.program);
        this.cache.delete(oldest);
      }
    }
    this.cache.delete(source);
    this.cache.set(source, item);
    const [resolution, clock, control, angle] = item.uniforms;
    const {drawingBufferWidth: w, drawingBufferHeight: h} = gl;
    gl.viewport(0, 0, w, h);
    gl.useProgram(item.program);
    gl.uniform2f(resolution, w, h);
    gl.uniform1f(clock, time);
    gl.uniform1f(control, parameter);
    gl.uniform1f(angle, yaw);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private attach(program: WebGLProgram, type: number, source: string): void {
    const gl = this.gl;
    const shader = gl.createShader(type);
    if (!shader) throw Error('Cannot allocate shader');
    try {
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader) || 'Compile failed');
      gl.attachShader(program, shader);
    } finally { gl.deleteShader(shader); }
  }

  dispose(): void {
    if (this.disposed) return;
    this.gl.canvas.removeEventListener('webglcontextlost', this.lost);
    if ([...this.cache.values()].some(x => x.program === this.gl.getParameter(this.gl.CURRENT_PROGRAM))) this.gl.useProgram(null);
    this.clear();
    this.disposed = true;
  }
}
