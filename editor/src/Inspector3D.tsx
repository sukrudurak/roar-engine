import { ShaderEditor } from './ShaderEditor';
/**
 * The right panel for 3D projects: position (x, y, z in metres, y is up), turning, size, colour and shine,
 * models and their animations, real 3D physics and scripts — or the scene's sky and camera when nothing is selected.
 */
import type { ProjectObject } from 'roar-engine';
import type { Editor } from './store';
import { graphMaterial, starterGraph } from '../../src/engine3d/shaderGraph';
import { CodeBox } from './CodeBox';
import { Colour, Num } from './fields';

const OBJECT_SCRIPT_3D = `// self = this object (3D). Also: scene, input, game, find(name), findAll(tag), goTo(sceneName), vars

function create() {
}

function update(dt) {
  // self.x += input.axisX() * 4 * dt;   // left and right
  // self.z += input.axisY() * 4 * dt;   // away and nearer
  // self.ry += 90 * dt;                 // turn
}

function onHit(other) {
  // objects with physics only; self.body.push(0, 6, 0) jumps
}
`;

const SCENE_SCRIPT_3D = `// self = this scene. Also: input, game, find(name), findAll(tag), goTo(sceneName), vars

let hud;
function create() {
  // hud = self.text(50, 8, 'Score: 0', { fontSize: 26 });
}

function update(dt) {
}
`;

const LABEL: Record<string, string> = { box: 'Box', sphere: 'Ball', cylinder: 'Cylinder', cone: 'Cone', capsule: 'Capsule', ground: 'Ground', model: 'Model', light: 'Light', text3d: '3D Text', particles: 'Particles' };
/** Each effect's own number of dots (the same as the engine's). */
const COUNTS = { snow: 1500, rain: 2500, sparks: 400, dust: 500, bubbles: 300, fire: 800 } as const;
const EFFECTS = [['snow', 'Snow'], ['rain', 'Rain'], ['sparks', 'Sparks'], ['dust', 'Dust in the light'], ['bubbles', 'Bubbles'], ['fire', 'Fire embers']] as const;
const r2 = (v: number) => Math.round(v * 100) / 100;

export function ObjectInspector3D({ ed, o }: { ed: Editor; o: ProjectObject }) {
  const set = (fn: (x: ProjectObject) => void, key: string) => ed.updateObject(o.id, fn, `${key}-${o.id}`);
  const models = ed.project!.assets.filter((a) => a.type === 'model');
  const round = o.kind === 'sphere' || o.kind === 'cylinder' || o.kind === 'cone' || o.kind === 'capsule';
  const light = o.kind === 'light', parts = o.kind === 'particles', spot = light && o.light?.type === 'spot';
  const turns = o.kind !== 'ground' && !parts && (!light || spot);
  const setLight = (fn: (l: NonNullable<ProjectObject['light']>) => void, key: string) => set((x) => { x.light = { ...(x.light ?? {}) }; fn(x.light); }, key);
  return (
    <div data-testid="inspector">
      <div className="panel-title"><span>{LABEL[o.kind] ?? o.kind}</span></div>
      <label className="field wide"><span>Name</span><input value={o.name} onChange={(e) => set((x) => { x.name = e.target.value; }, 'name')} /></label>

      <h3>Position <span className="muted">metres · y is up</span></h3>
      <div className="grid3">
        <Num label="x" keyName="x" step={0.1} value={o.x} onChange={(v) => set((x) => { x.x = r2(v); }, 'x')} />
        <Num label="y" keyName="y" step={0.1} value={o.y} onChange={(v) => set((x) => { x.y = r2(v); }, 'y')} />
        <Num label="z" keyName="z" step={0.1} value={o.z ?? 0} onChange={(v) => set((x) => { x.z = r2(v); }, 'z')} />
      </div>
      {turns && (
        <>
          <h3>{spot ? 'Points' : 'Turn'} <span className="muted">{spot ? 'down, then tilt and turn it' : 'degrees'}</span></h3>
          <div className="grid3">
            <Num label="Tilt (x)" keyName="rx" step={5} value={o.rx ?? 0} onChange={(v) => set((x) => { x.rx = v; }, 'rx')} />
            <Num label="Turn (y)" keyName="ry" step={5} value={o.ry ?? 0} onChange={(v) => set((x) => { x.ry = v; }, 'ry')} />
            <Num label="Roll (z)" keyName="rz" step={5} value={o.rz ?? 0} onChange={(v) => set((x) => { x.rz = v; }, 'rz')} />
          </div>
        </>
      )}

      {light && (
        <>
          <h3>Light</h3>
          <label className="field wide"><span>Type</span>
            <select value={o.light?.type ?? 'bulb'} onChange={(e) => setLight((l) => { l.type = e.target.value as 'bulb' | 'spot'; l.strength = l.type === 'spot' ? 50 : 20; }, 'ltype')} data-testid="light-type">
              <option value="bulb">Bulb (shines all round)</option>
              <option value="spot">Spot (a beam, like a torch or stage light)</option>
            </select>
          </label>
          <Colour label="Colour" value={o.color} onChange={(v) => set((x) => { x.color = v; }, 'color')} />
          <div className="grid2">
            <Num label="Strength" keyName="lstrength" step={5} min={0} value={o.light?.strength ?? (spot ? 50 : 20)} onChange={(v) => setLight((l) => { l.strength = Math.max(0, v); }, 'lstr')} />
            {spot
              ? <Num label="Beam width °" keyName="langle" step={5} min={1} value={o.light?.angle ?? 30} onChange={(v) => setLight((l) => { l.angle = Math.min(89, Math.max(1, v)); }, 'lang')} />
              : <Num label="Reach (m)" keyName="lrange" step={1} min={0.5} value={o.light?.range ?? 20} onChange={(v) => setLight((l) => { l.range = Math.max(0.5, v); }, 'lrange')} />}
          </div>
          {!spot && <label className="check"><input type="checkbox" checked={!!o.light?.shadows} onChange={(e) => setLight((l) => { l.shadows = e.target.checked; }, 'lsh')} /> Casts shadows (one bulb at a time)</label>}
          <p className="hint">Lights only show in the game. The glowing dot is just for finding it here.</p>
        </>
      )}
      {parts && (
        <>
          <h3>Effect</h3>
          <label className="field wide"><span>Effect</span>
            <select value={o.particles?.effect ?? 'snow'} onChange={(e) => set((x) => { const effect = e.target.value as keyof typeof COUNTS; x.particles = { effect, count: COUNTS[effect] }; }, 'peffect')} data-testid="particle-effect">
              {EFFECTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <div className="grid2">
            <Num label="How many" keyName="pcount" step={100} min={1} value={o.particles?.count ?? 1500} onChange={(v) => set((x) => { x.particles = { ...(x.particles ?? {}), count: Math.min(20000, Math.max(1, Math.round(v))) }; }, 'pcount')} />
          </div>
          <Colour label="Colour" value={o.color} onChange={(v) => set((x) => { x.color = v; }, 'color')} />
          <p className="hint">The dots fill the box you see here. Leave the colour empty for the effect's own colour.</p>
        </>
      )}
      {o.kind === 'text3d' && (
        <>
          <h3>Text</h3>
          <label className="field wide"><span>Words</span><input value={o.text ?? ''} onChange={(e) => set((x) => { x.text = e.target.value; }, 'text')} data-testid="text3d-input" /></label>
        </>
      )}

      {!light && <h3>{parts ? 'Box the dots fill' : 'Size'}</h3>}
      {!light && <div className="grid3">
        {o.kind === 'box' && <>
          <Num label="Width" keyName="width" step={0.1} min={0.01} value={o.width ?? 1} onChange={(v) => set((x) => { x.width = Math.max(0.01, r2(v)); }, 'w')} />
          <Num label="Height" keyName="height" step={0.1} min={0.01} value={o.height ?? 1} onChange={(v) => set((x) => { x.height = Math.max(0.01, r2(v)); }, 'h')} />
          <Num label="Depth" keyName="depth" step={0.1} min={0.01} value={o.depth ?? 1} onChange={(v) => set((x) => { x.depth = Math.max(0.01, r2(v)); }, 'd')} />
        </>}
        {round && <Num label="Radius" keyName="radius" step={0.05} min={0.01} value={o.radius ?? 0.5} onChange={(v) => set((x) => { x.radius = Math.max(0.01, r2(v)); }, 'r')} />}
        {(o.kind === 'cylinder' || o.kind === 'cone' || o.kind === 'capsule') && <Num label="Height" keyName="height" step={0.1} min={0.01} value={o.height ?? 1} onChange={(v) => set((x) => { x.height = Math.max(0.01, r2(v)); }, 'h')} />}
        {o.kind === 'ground' && <Num label="Size" keyName="width" step={1} min={1} value={o.width ?? 40} onChange={(v) => set((x) => { x.width = Math.max(1, v); }, 'w')} />}
        {parts && <>
          <Num label="Width" keyName="width" step={1} min={0.1} value={o.width ?? 10} onChange={(v) => set((x) => { x.width = Math.max(0.1, r2(v)); }, 'w')} />
          <Num label="Height" keyName="height" step={1} min={0.1} value={o.height ?? 6} onChange={(v) => set((x) => { x.height = Math.max(0.1, r2(v)); }, 'h')} />
          <Num label="Depth" keyName="depth" step={1} min={0.1} value={o.depth ?? 10} onChange={(v) => set((x) => { x.depth = Math.max(0.1, r2(v)); }, 'd')} />
        </>}
        {o.kind === 'text3d' && <>
          <Num label="Letter size" keyName="height" step={0.1} min={0.05} value={o.height ?? 1} onChange={(v) => set((x) => { x.height = Math.max(0.05, r2(v)); }, 'h')} />
          <Num label="Thickness" keyName="depth" step={0.05} min={0.01} value={o.depth ?? 0.3} onChange={(v) => set((x) => { x.depth = Math.max(0.01, r2(v)); }, 'd')} />
        </>}
        {o.kind !== 'ground' && !parts && <Num label="Scale" keyName="scale" step={0.1} min={0.01} value={o.scale ?? 1} onChange={(v) => set((x) => { x.scale = Math.max(0.01, r2(v)); }, 'scale')} />}
      </div>}

      {o.kind === 'model' ? (
        <>
          <h3>Model</h3>
          <label className="field wide"><span>File</span>
            <select value={o.asset ?? ''} onChange={(e) => set((x) => { x.asset = e.target.value; x.animation = undefined; }, 'asset')}>
              <option value="">— choose a .glb —</option>
              {models.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          {!models.length && <p className="hint">Import a .glb model in Assets (for example a character from Roar Create).</p>}
          <label className="field wide" title="Animations inside the model, for example Idle, Walk or Wave from Roar Rig">
            <span>Animation</span>
            <input placeholder="e.g. Walk" value={o.animation ?? ''} onChange={(e) => set((x) => { x.animation = e.target.value || undefined; }, 'anim')} />
          </label>
        </>
      ) : light || parts ? null : (
        <>
          <h3>Look</h3>
          <label className="field wide"><span>ORM texture</span>
            <select value={o.ormAsset ?? ''} onChange={e=>set(x=>{x.ormAsset=e.target.value || undefined},'orm')}>
              <option value="">None</option>
              {ed.project!.assets.filter(a=>a.type==='image').map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <details>
            <summary>Shader graph</summary>
            <ShaderEditor key={o.id} initial={o.shaderGraph} apply={graph=>set(x=>{x.shaderGraph=graph},'shader')}/>
            <button onClick={()=>set(x=>{x.shaderGraph=starterGraph()},'shader')}>Use starter</button>
            {o.shaderGraph && <>
              <button onClick={()=>set(x=>{delete x.shaderGraph},'shader')}>Remove shader</button>
              <label className="field wide"><span>Graph output</span>
                <select value={o.shaderGraph.output} onChange={e=>set(x=>{x.shaderGraph={...x.shaderGraph!,output:e.target.value}},'output')}>
                  {o.shaderGraph.nodes.map(n=><option key={n.id} value={n.id}>{n.id} · {n.kind}</option>)}
                </select>
              </label>
            </>}
            <label>Import Shader Studio graph
              <input type="file" accept=".json" onChange={async e=>{
                const f=e.target.files?.[0];
                e.target.value='';
                if(!f)return;
                try{
                  if(f.size>100000)throw Error('Choose a graph under 100 KB');
                  const {graph}=JSON.parse(await f.text());
                  graphMaterial(graph);
                  set(x=>{x.shaderGraph=graph},'shader');
                }catch(error){window.alert(String(error))}
              }}/>
            </label>
          </details>
          <Colour label="Colour" value={o.color} onChange={(v) => set((x) => { x.color = v; }, 'color')} />
          <div className="grid2">
            <Num label="Metal (0–1)" keyName="metal" step={0.1} min={0} value={o.metal ?? 0} onChange={(v) => set((x) => { x.metal = Math.min(1, Math.max(0, v)); }, 'metal')} />
            <Num label="Rough (0–1)" keyName="rough" step={0.1} min={0} value={o.rough ?? 0.6} onChange={(v) => set((x) => { x.rough = Math.min(1, Math.max(0, v)); }, 'rough')} />
            <Num label="See-through" keyName="alpha" step={0.1} min={0} value={o.alpha ?? 1} onChange={(v) => set((x) => { x.alpha = Math.min(1, Math.max(0, v)); }, 'alpha')} />
          </div>
        </>
      )}
      <label className="check"><input type="checkbox" checked={o.visible !== false} onChange={(e) => set((x) => { x.visible = e.target.checked; }, 'vis')} /> Visible</label>

      <h3>Tags</h3>
      <label className="field wide" title="Words separated by spaces, for findAll('coin') in scripts">
        <input placeholder="e.g. coin  enemy  player" value={(o.tags ?? []).join(' ')} onChange={(e) => set((x) => { x.tags = e.target.value.split(/\s+/).filter(Boolean); }, 'tags')} />
      </label>

      {!light && !parts && <>
      <h3>Physics</h3>
      <label className="check"><input type="checkbox" checked={!!o.body} onChange={(e) => set((x) => { x.body = e.target.checked ? { type: o.kind === 'ground' ? 'static' : 'dynamic', bounce: 0.2, friction: 0.5 } : null; }, 'body')} /> Real 3D physics (falls, rolls, stacks)</label>
      {o.body && (
        <div className="card">
          {o.kind !== 'ground' && (
            <label className="field wide"><span>Type</span>
              <select value={o.body.type ?? 'dynamic'} onChange={(e) => set((x) => { x.body!.type = e.target.value as 'dynamic' | 'static' | 'kinematic'; }, 'btype')}>
                <option value="dynamic">Moves (falls and bounces)</option>
                <option value="static">Never moves (floor, wall)</option>
                <option value="kinematic">Moved by script (lift, door)</option>
              </select>
            </label>
          )}
          <div className="grid2">
            <Num label="Bounce" keyName="bounce" step={0.1} value={o.body.bounce ?? 0.2} onChange={(v) => set((x) => { x.body!.bounce = v; }, 'bb')} />
            <Num label="Friction" keyName="friction" step={0.1} value={o.body.friction ?? 0.5} onChange={(v) => set((x) => { x.body!.friction = v; }, 'bf')} />
            <Num label="Density" keyName="density" step={0.1} value={o.body.density ?? 1} onChange={(v) => set((x) => { x.body!.density = v; }, 'bd')} />
          </div>
          <label className="check"><input type="checkbox" checked={!!o.body.fixedRotation} onChange={(e) => set((x) => { x.body!.fixedRotation = e.target.checked; }, 'bfr')} /> Never tip over (players)</label>
          <label className="check"><input type="checkbox" checked={!!o.body.sensor} onChange={(e) => set((x) => { x.body!.sensor = e.target.checked; }, 'bsn')} /> Sensor (feels hits only: coins, goals)</label>
        </div>
      )}

      </>}

      <h3>Script <span className="muted">Roar.js</span></h3>
      <CodeBox value={o.script ?? ''} placeholder={OBJECT_SCRIPT_3D} onChange={(v) => set((x) => { x.script = v; }, 'script')} onInsertExample={() => set((x) => { x.script = OBJECT_SCRIPT_3D; }, 'script-ex')} />
    </div>
  );
}

const TIMES = [['dawn', 'Dawn'], ['morning', 'Morning'], ['midday', 'Midday'], ['golden', 'Golden hour'], ['sunset', 'Sunset'], ['blue', 'Blue hour'], ['night', 'Night']] as const;

export function SceneInspector3D({ ed }: { ed: Editor }) {
  const p = ed.project!;
  const s = ed.scene!;
  const setScene = (fn: (x: typeof s) => void, key: string) => ed.update((pp) => { fn(pp.scenes.find((x) => x.id === s.id)!); }, `${key}-${s.id}`);
  const cam = s.camera3d ?? { x: 6, y: 5, z: 9, look: { x: 0, y: 0.5, z: 0 }, mode: 'fixed' as const };
  const setCam = (fn: (c: NonNullable<typeof s.camera3d>) => void, key: string) => setScene((x) => { x.camera3d = structuredClone(x.camera3d ?? cam); fn(x.camera3d); }, key);

  return (
    <div>
      <div className="panel-title"><span>Scene (3D)</span></div>
      <label className="field wide"><span>Name</span><input value={s.name} onChange={(e) => setScene((x) => { x.name = e.target.value; }, 'sname')} /></label>

      <h3>Sky</h3>
      <label className="check"><input type="checkbox" checked={!!s.sky} onChange={(e) => setScene((x) => { x.sky = e.target.checked ? { time: 'midday', clouds: 0.35 } : null; }, 'sky')} /> Real sky with a sun and clouds</label>
      {s.sky ? (
        <div className="grid2">
          <label className="field"><span>Time of day</span>
            <select value={s.sky.time ?? 'midday'} onChange={(e) => setScene((x) => { x.sky = { ...x.sky, time: e.target.value as NonNullable<typeof s.sky>['time'] }; }, 'stime')}>
              {TIMES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <Num label="Clouds (0–1)" keyName="clouds" step={0.1} min={0} value={s.sky.clouds ?? 0.35} onChange={(v) => setScene((x) => { x.sky = { ...x.sky, clouds: Math.min(1, Math.max(0, v)) }; }, 'sclouds')} />
        </div>
      ) : (
        <Colour label="Sky colour" value={s.background ?? p.game.background} onChange={(v) => setScene((x) => { x.background = v; }, 'sbg')} />
      )}

      <h3>Game camera</h3>
      <label className="field wide"><span>Camera</span>
        <select value={cam.mode ?? 'fixed'} onChange={(e) => setCam((c) => { c.mode = e.target.value as 'fixed' | 'follow' | 'orbit'; }, 'cmode')} data-testid="camera-mode">
          <option value="fixed">Stays where it is</option>
          <option value="follow">Follows an object</option>
          <option value="orbit">Player turns it with the mouse</option>
        </select>
      </label>
      {cam.mode === 'follow' && (
        <label className="field wide"><span>Follows</span>
          <select value={cam.follow ?? ''} onChange={(e) => setCam((c) => { c.follow = e.target.value || undefined; }, 'cfollow')}>
            <option value="">— choose —</option>
            {s.objects.filter((o) => o.kind !== 'ground').map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
      )}
      <div className="grid3">
        <Num label="x" keyName="cx" step={0.5} value={cam.x} onChange={(v) => setCam((c) => { c.x = v; }, 'cx')} />
        <Num label="y" keyName="cy" step={0.5} value={cam.y} onChange={(v) => setCam((c) => { c.y = v; }, 'cy')} />
        <Num label="z" keyName="cz" step={0.5} value={cam.z} onChange={(v) => setCam((c) => { c.z = v; }, 'cz')} />
      </div>
      <p className="hint">Tip: look round in the view until it looks right, then press <b>Game camera</b> (top right).</p>
      <div className="row">
        {p.startScene !== s.id && <button className="small" onClick={() => ed.update((pp) => { pp.startScene = s.id; })}>Make start scene</button>}
        {p.scenes.length > 1 && <button className="small danger" onClick={() => { ed.update((pp) => { pp.scenes = pp.scenes.filter((x) => x.id !== s.id); if (pp.startScene === s.id) pp.startScene = pp.scenes[0].id; }); ed.setSceneId(p.scenes.find((x) => x.id !== s.id)!.id); }}>Delete scene</button>}
      </div>

      <h3>Scene script <span className="muted">Roar.js</span></h3>
      <CodeBox value={s.script ?? ''} placeholder={SCENE_SCRIPT_3D} onChange={(v) => setScene((x) => { x.script = v; }, 'sscript')} onInsertExample={() => setScene((x) => { x.script = SCENE_SCRIPT_3D; }, 'sscript-ex')} />

      <div className="panel-title" style={{ marginTop: 18 }}><span>Game</span></div>
      <div className="grid2">
        <Num label="Width" keyName="gw" value={p.game.width} min={64} onChange={(v) => ed.update((pp) => { pp.game.width = Math.max(64, v); }, 'gw')} />
        <Num label="Height" keyName="gh" value={p.game.height} min={64} onChange={(v) => ed.update((pp) => { pp.game.height = Math.max(64, v); }, 'gh')} />
        <Num label="Gravity m/s²" keyName="gravity" step={0.1} value={p.game.gravity ?? 9.81} onChange={(v) => ed.update((pp) => { pp.game.gravity = v; }, 'ggrav')} />
      </div>
      <p className="hint">Select an object in the view or the list to change it.</p>
    </div>
  );
}
