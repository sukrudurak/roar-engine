import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: [
    '--enable-precise-memory-info',
    '--js-flags=--expose-gc',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--enable-unsafe-webgpu',
    '--enable-features=Vulkan',
    '--use-vulkan=swiftshader',
    '--use-webgpu-adapter=swiftshader',
  ],
});
try {
  const p = await browser.newPage();
  const errors = [];
  const timings = [];
  const benchmark = process.argv.includes('--bench');
  if (benchmark) await p.exposeFunction('recordGlassTiming', row => timings.push(row));
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (e) => {
    if (e.type() === 'error' || /validation error|shader compilation/i.test(e.text())) errors.push(e.text());
  });
  // Load only the engine on the same origin as the studio.
  await p.route('**/studio.html', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }),
  );
  await p.goto(process.env.BASE + '/studio.html');
  const samples = [];
  for (const renderer of ['webgl', 'webgpu'])
    samples.push(
      await p.evaluate(async (renderer) => {
        const { Game3D, Scene3D } = await import('/dist/3d.js');
        const g = new Game3D({ width: 128, height: 128, renderer }),
          s = new Scene3D();
        await g.start(s);
        s.sky('#386aaa');
        const r = g.renderer;
        const sample = async () => {
          const frame = g.rendererName === 'webgpu' ? r.capture() : null;
          r.render(s.world, s.camera.cam);
          if (frame) return [...(await frame).data.slice((63 * 128 + 64) * 4, (63 * 128 + 64) * 4 + 3)];
          const gl = r.getContext(),
            out = new Uint8Array(4);
          gl.readPixels(64, 64, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
          return [...out.slice(0, 3)];
        };
        const result = [g.rendererName];
        if(g.rendererName==='webgpu'){
          const {curveModifier,bezier,surface}=await import('/dist/geometry.js');
          const path=bezier([{x:0,y:0},{x:1,y:3,z:2},{x:4,y:0}]);
          const mod=curveModifier(path,{span:1});
          const gpu=await mod.compute(r);
          try {
            if(gpu.backend!=='webgpu')throw Error('GPU curve fell back');
            const source=surface((u,v)=>({x:u,y:v*.3,z:v*.1}),24,5);
            for(const t of [0,.125,-.125]){
              const a=mod.apply(source,t),b=await gpu.apply(source,t);
              if(!b.position.every((v,i)=>Math.abs(v-a.position[i])<.00001)) throw Error('Curve displacement mismatch');
            }
          }finally{gpu.dispose()}
        }
        const {gpuMotionPass}=await import('/dist/studio.js');
        const motion=await gpuMotionPass(r,65,65);
        if(motion.backend!==g.rendererName)throw Error('Unexpected motion backend');
        const box=s.box(0,0,0,1),wall=s.box(0,0,-7,10);
        s.camera.moveTo(0,0,5).lookAt(0,0,0);
        const first=await motion.capture(s);
        box.x=.25;box.y=.125;
        const second=await motion.capture(s);
        const k=32*65+32;
        const dx=32.5*Math.sqrt(3)*.25/4.5;
        if(Math.abs(first.depth[k]-4.5)>.001||Math.abs(first.velocity[2*k])>.001||
          Math.abs(second.velocity[2*k]-dx)>.001||Math.abs(second.velocity[2*k+1]+dx/2)>.001||
          Math.abs(second.velocity[2*(k-20)])>.001)throw Error('Motion mismatch '+[motion.backend,first.depth[k],first.velocity[2*k],second.velocity[2*k],second.velocity[2*k+1],second.velocity[2*(k-20)],dx]);
        box.obj.deformPose=p=>{for(let i=0;i<p.length;i+=3)p[i]-=.25};
        const warped=await motion.capture(s);
        if(Math.abs(warped.velocity[2*k]+dx)>.001)throw Error("Deformation motion mismatch");
        delete box.obj.deformPose;
        const {animateMesh: animateBox}=await import('/dist/studio.js');
        const simulation=await animateBox(r,box.obj,{wgsl:'return vec4f(v.x+dt,v.yzw);',cpu(v,dt){v[0]+=dt}});
        await simulation.advance(.125);
        const computed=await motion.capture(s);
        if(Math.abs(computed.velocity[2*k]-1.5*dx)>.001)throw Error('Compute motion mismatch '+computed.velocity[2*k]);
        simulation.dispose();
        motion.reset();
        const mesh=box.obj, geometry=mesh.geometry;
        geometry.joints=new Uint16Array(geometry.vertexCount*4);
        geometry.weights=new Float32Array(geometry.vertexCount*4);
        for(let i=0;i<geometry.weights.length;i+=4)geometry.weights[i]=1;
        const bone=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
        mesh.skeleton={update(){},boneMatrices:bone};
        await motion.capture(s);
        bone[12]=-.25;
        const posed=await motion.capture(s);
        if(Math.abs(posed.velocity[2*k]+dx)>.001)throw Error('Bone motion mismatch');
        delete geometry.joints;delete geometry.weights;delete mesh.skeleton;
        motion.dispose();box.destroy();wall.destroy();
        const probe = s.sphere(5, 0, 0, 0.5);
        probe.obj.geometry.normalUv = probe.obj.geometry.uv.map(x => 1 - x);
        probe.visible = false;
        s.camera.moveTo(0, 0, 4).lookAt(0, 0, 0);
        const sun = s.sun(1, 2, 3, { shadowStrength: 0.45, area: 8, cascades: true });
        if (sun.obj.shadow.strength !== 0.45) throw Error("Shadow setting lost");
        await s.reflections(0.6, Math.PI);
        if (s.world.reflectionTurns !== 0.5) throw Error("Reflection rotation lost");
        const m = s.sphere(0, 0, 0, 1, { color: '#a1401d', rough: 0.45 });
        result.push(await sample());
        for (const setting of [
          { clearcoat: 1, coatRoughness: 0.6 },
          { transmission: 0.7, ior: 1.7 },
          { iridescence: 1 },
          { anisotropy: 0.75 },
          { scatter: 0.8 },
        ]) {
          m.finish(setting);
          result.push(await sample());
        }
        const { Texture } = await s.tool('roar');
        const c = document.createElement('canvas');
        c.width = c.height = 4;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#4ad4ec';
        ctx.fillRect(0, 0, 4, 4);
        const map = new Texture(c);
        map.srgb = false;
        const panel=s.areaLight(0,0,3,2,2,{strength:12});
        panel.rx=90;
        const litPanel=await sample();
        panel.rx=-90;
        const darkPanel=await sample();
        if(litPanel.reduce((s,x)=>s+x,0)<=darkPanel.reduce((s,x)=>s+x,0)+3)throw Error('Area direction failed '+[litPanel,darkPanel]);
        panel.destroy();
        const ormProbe = s.sphere(0, 0, 0, 1.1, { metal: 1, rough: 0.8 });
        const unpacked = await sample();
        ormProbe.obj.material.ormMap = map;
        const packed = await sample();
        result.push(unpacked, packed);
        if (unpacked.join() === packed.join()) throw Error('Packed material had no effect');
        const { animateMesh, graphMaterial, meshShader, starterGraph } = await import('/dist/studio.js');
        const graph = starterGraph();
        graph.output = 'base';
        ormProbe.obj.material.meshShader = graphMaterial(graph);
        const graphTint = await sample();
        if (graphTint.join() === packed.join()) throw Error('Mesh graph did not change output');
        ormProbe.obj.material.meshShader = meshShader(
          { vertex: 'pos.x += 5.0;', fragment: 'base.rgb *= 0.0;' },
          { vertex: 'pos.x += 5.0;', fragment: 'base = vec4f(0.,0.,0.,base.a);' }
        );
        const shifted = await sample();
        ormProbe.obj.material.meshShader = undefined;
        if ((await sample()).join() !== packed.join()) throw Error('Mesh program not restored');
        const animation = await animateMesh(r, ormProbe.obj, {
          wgsl: 'return vec4f(v.x+dt,v.yzw);', cpu(v,dt){ v[0] += dt; }
        });
        if (g.rendererName==='webgpu' && animation.backend!=='webgpu') throw Error('No GPU animation');
        await animation.advance(5);
        if ((await sample()).join() !== shifted.join()) throw Error('Computed positions not drawn');
        animation.dispose();
        if ((await sample()).join() !== packed.join()) throw Error('Mesh animation was not detached');
        ormProbe.destroy();
        if (shifted.join() !== (await sample()).join()) throw Error('Custom vertex did not move mesh');
        result.push(graphTint, shifted);
        m.obj.material.normalMap = map;
        probe.obj.material.normalMap = map;
        // Round trip a real embedded PNG with distinct base and normal UVs.
        const { parseGLTF } = await s.tool('roar');
        map.flipY = false;
        probe.obj.material.map = map;
        probe.visible = true;
        const bytes = await (await s.exportModel()).arrayBuffer();
        const checkUVs = async (reverse) => {
          const model = await parseGLTF(bytes);
          let matched = false;
          model.scene.traverse(n => {
            if (!n.material?.map || !n.material.normalMap) return;
            const src = probe.obj.geometry;
            const expected = reverse ? [src.normalUv, src.uv] : [src.uv, src.normalUv];
            for (const [i, uv] of [n.geometry.uv, n.geometry.normalUv].entries()) {
              if (uv?.length !== expected[i].length || uv.some((x,j) => x !== expected[i][j]))
                throw Error('UV set changed during GLB round trip');
            }
            matched = true;
          });
          if (!matched) throw Error('Missing embedded colour or normal map');
        };
        await checkUVs(false);
        // Swap the indices in place so the binary chunk offsets stay valid.
        const json = new Uint8Array(bytes, 20, new DataView(bytes).getUint32(12, true));
        const doc = JSON.parse(new TextDecoder().decode(json));
        const mat = doc.materials.find(m => m.normalTexture?.texCoord === 1);
        mat.pbrMetallicRoughness.baseColorTexture.texCoord = 1;
        delete mat.normalTexture.texCoord;
        json.fill(32);
        json.set(new TextEncoder().encode(JSON.stringify(doc)));
        await checkUVs(true);
        probe.obj.material.map = null;
        map.flipY = true;
        probe.x = 1;
        await sample();
        probe.visible = false;
        result.push(await sample());
        s.world.skyPicture = map;
        s.world.skyBackground = false;
        result.push(await sample());
        // Compare a striped wall through a clear sphere before and after bending the rays.
        s.world.skyPicture = null;
        s.world.envStrength = 0;
        m.obj.material.normalMap = null;
        m.color = '#ffffff';
        m.finish({ transmission: 1, clearcoat: 0, anisotropy: 0, iridescence: 0, scatter: 0, ior: 1.5 });
        for (let i = -8; i <= 8; i++)
          s.box(
            i * 0.28,
            0,
            -2,
            { x: 0.28, y: 8, z: 0.1 },
            { color: i % 2 ? '#ed2615' : '#1423ff', unlit: true },
          );
        async function pixels() {
          const frame = g.rendererName === 'webgpu' ? r.capture() : null;
          r.render(s.world, s.camera.cam);
          if (frame) return (await frame).data;
          const gl = r.getContext(),
            bytes = new Uint8Array(128 * 128 * 4);
          gl.readPixels(0, 0, 128, 128, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
          if (gl.getError()) throw Error('WebGL readback failed');
          return bytes;
        }
        const changed = (a, b) => {
          let count = 0;
          for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > 40) count++;
          return count;
        };
        const original = await pixels();
        m.finish({ thickness: 1 });
        const bent = await pixels();
        m.obj.material.attenuationDistance = 1;
        m.obj.material.attenuationColor = [0.02, 1, 1];
        if (changed(bent, await pixels()) < 100) throw Error("Glass did not absorb red light");
        const tinted = await pixels();
        let material = m.obj.material;
        const makeMap = (green) => {
          const image = document.createElement('canvas');
          image.width = image.height = 4;
          const pen = image.getContext('2d');
          pen.fillStyle = green === 0 ? '#ff00ff' : 'rgb(0,' + green + ',0)';
          pen.fillRect(0, 0, 4, 4);
          const texture = new Texture(image);
          texture.srgb = false;
          texture.flipY = false;
          return texture;
        };
        const maps = [0,128,255].map(makeMap);
        material.thicknessMap = maps[2];
        if (changed(tinted, await pixels()) > 5) throw Error('Full green changed glass');
        material.thicknessMap = maps[0];
        const thin = await pixels();
        material.thicknessMap = maps[1];
        const half = await pixels();
        if (changed(thin, tinted) < 100 || changed(thin, half) < 100)
          throw Error('Green channel did not change thickness');
        material.thicknessMap = null;
        m.finish({ thickness: 128/255 });
        if (changed(half, await pixels()) > 10) throw Error('Thickness differs from scalar baseline');
        m.finish({ thickness: 1 });
        material = m.obj.material;
        // A single patterned surface must produce both endpoints at once.
        const patch = makeMap(0);
        const pen = patch.source.getContext('2d');
        pen.fillStyle = '#00ff00';
        pen.fillRect(0,0,4,2);
        material.thicknessMap = patch;
        const patterned = await pixels();
        if (changed(patterned, thin) < 50 || changed(patterned, tinted) < 50)
          throw Error('Patterned thickness map rendered as a constant endpoint');
        material.thicknessMap = maps[1];
        r.disposeTexture(patch);
        const saved = await s.exportModel();
        const loaded = await parseGLTF(await saved.arrayBuffer());
        let found = false;
        loaded.scene.traverse(n => {
          const t = n.material?.thicknessMap;
          if (t?.source && !t.srgb && n.material.finish.thickness === 1) found = true;
        });
        if (!found) throw Error('GLB lost its linear thickness map');
        if (window.recordGlassTiming) {
          // Read back each frame so asynchronous GPU work is included.
          const now = () => performance.now();
          const heap = () => { window.gc?.(); return performance.memory?.usedJSHeapSize ?? null; };
          for (const texture of [null, maps[1]]) {
            material.thicknessMap = texture;
            for (let i = 0; i < 5; i++) await pixels();
            const before = heap(), times = [];
            for (let i = 0; i < 30; i++) {
              const start = now();
              await pixels();
              times.push(now() - start);
            }
            const after = heap();
            times.sort((a,b) => a-b);
            await window.recordGlassTiming({renderer:g.rendererName, mapped:!!texture,
              medianMs:times[15], p95Ms:times[28], before, after});
          }
        }
        material.thicknessMap = null;
        for (const texture of maps) r.disposeTexture(texture);
        m.obj.material.attenuationDistance = Infinity;
        m.finish({ thickness: 0 });
        const restored = await pixels();
        const metrics = [changed(original, bent), changed(original, restored)];
        m.visible = false;
        s.camera.moveTo(0, 2, 5).lookAt(0, 0, 0);
        s.ground(20, { color: '#404040', unlit: true });
        await s.effect('ssr', { strength: 0 });
        const plain = await pixels();
        await s.effect('ssr', { strength: 1 });
        const reflected = await pixels();
        metrics.push(changed(plain, reflected));
        await s.cinematic({ ao: 0.5, ssr: 0.6, focus: 4, grade: 'tealOrange', grain: 0 });
        m.visible = true;
        m.y = 1;
        m.finish({ thickness: 1.3 });
        s.world.skyPicture = map;
        s.world.envStrength = 0.4;
        await pixels();
        s.camera.moveTo(0.3, 2, 5).lookAt(0, 0, 0);
        await pixels();
        s.cinematicOff();
        if (r.post.size !== 1 || r.post.get('ssr')?.strength !== 1 || r.glow || s.camera.focusGoal !== null)
          throw Error('Cinematic mode did not restore the previous settings');
        const failed = await s.effect('ssr', { radius: -1 }).then(
          () => false,
          (e) => e instanceof RangeError,
        );
        if (!failed || r.post.get('ssr')?.strength !== 1)
          throw Error('Invalid reflection settings were applied');
        // Exercise both multisample targets after a resize.
        r.setSize(96, 96, false);
        const capture = g.rendererName === 'webgpu' ? r.capture() : null;
        r.render(s.world, s.camera.cam);
        if (capture) await capture;
        else if (r.getContext().getError()) throw Error('Resized reflection target failed');
        await g.destroy();

        if (metrics[0] < 100 || metrics[1] > 5 || metrics[2] < 100)
          throw Error('Unexpected changed pixel counts for refraction, reset and reflections ' + metrics);

        return result;
      }, renderer),
    );

  const [[gl, ...a], [gpu, ...b]] = samples;
  assert.equal(gl, 'webgl');
  const distance = (x, y) => Math.max(...x.map((v, i) => Math.abs(v - y[i])));
  for (const i of [1, 2, 3, 4, 7, 10, 11])
    assert.ok(distance(a[i], a[i - 1]) >= 3, 'Expected a visible change at sample ' + i);
  if (gpu === 'webgpu') {
    const delta = Math.max(...a.map((v, i) => distance(v, b[i])));
    assert.ok(delta <= 12, 'Maximum WebGL/WebGPU channel difference ' + delta);
    console.log('Material samples passed on both renderers. Maximum channel difference', delta);
  } else console.log('Material samples passed on WebGL. WebGPU unavailable, comparison skipped.');
  assert.deepEqual(errors, []);
  if (benchmark) console.log(JSON.stringify(timings));
} finally {
  await browser.close();
}
