/**
 * The right panel: change the selected object — or the scene and game when nothing is selected.
 */
import { X } from 'lucide-react';
import { DEFAULT_SOLID, DEFAULT_TILE_COLORS, type BehaviourName, type ProjectObject } from 'roar-engine';
import { TILE_NAMES } from './SceneView';
import type { Editor } from './store';
import { CodeBox } from './CodeBox';
import { ObjectInspector3D, SceneInspector3D } from './Inspector3D';

/** Each behaviour's settings with their starting values (from the engine's defaults). */
const BEHAVIOURS: Record<BehaviourName, { label: string; options: Record<string, number | boolean> }> = {
  platformer: { label: 'Platformer (run and jump)', options: { speed: 250, jump: 520, gravity: 1400, jumps: 1 } },
  eightDirection: { label: '8 directions (top-down)', options: { speed: 200, rotate: false } },
  bullet: { label: 'Bullet (fly straight)', options: { speed: 400, angle: 0, bounce: false } },
  wrap: { label: 'Wrap round the screen', options: {} },
  fade: { label: 'Fade out', options: { after: 0, duration: 1, destroy: true } },
};

const OBJECT_SCRIPT = `// self = this object. Also: scene, input, game, find(name), findAll(tag), goTo(sceneName), asset(name)

function create() {
}

function update(dt) {
  // self.x += input.axisX() * 200 * dt;
}

function onHit(other) {
  // physics objects only
}
`;

const SCENE_SCRIPT = `// self = this scene. Also: input, game, find(name), findAll(tag), goTo(sceneName), asset(name)

function create() {
}

function update(dt) {
}
`;

export function Num({ label, value, onChange, step = 1, min, keyName }: { label: string; value: number | undefined; onChange: (v: number) => void; step?: number; min?: number; keyName: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input type="number" step={step} min={min} value={Number.isFinite(value) ? Number(value) : 0} data-key={keyName} onChange={(e) => onChange(e.target.value === '' ? 0 : Number(e.target.value))} />
    </label>
  );
}

export function Colour({ label, value, onChange }: { label: string; value: string | undefined; onChange: (v: string) => void }) {
  const v = value && /^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff';
  return (
    <label className="field colour">
      <span>{label}</span>
      <input type="color" value={v} onChange={(e) => onChange(e.target.value)} />
      <input type="text" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function Inspector({ ed }: { ed: Editor }) {
  const o = ed.object;
  if (ed.project!.game.mode === '3d') return <aside className="inspector">{o ? <ObjectInspector3D ed={ed} o={o} /> : <SceneInspector3D ed={ed} />}</aside>;
  return <aside className="inspector">{o ? <ObjectInspector ed={ed} o={o} /> : <SceneInspector ed={ed} />}</aside>;
}

function ObjectInspector({ ed, o }: { ed: Editor; o: ProjectObject }) {
  const set = (fn: (x: ProjectObject) => void, key: string) => ed.updateObject(o.id, fn, `${key}-${o.id}`);
  const images = ed.project!.assets.filter((a) => a.type === 'image');
  const asset = images.find((a) => a.id === o.asset);
  const unused = (Object.keys(BEHAVIOURS) as BehaviourName[]).filter((b) => !(o.behaviours ?? []).some((x) => x.name === b));

  return (
    <div data-testid="inspector">
      <div className="panel-title"><span>{o.kind === 'rect' ? 'Box' : o.kind === 'circle' ? 'Ball' : o.kind === 'text' ? 'Text' : 'Sprite'}</span></div>
      <label className="field wide"><span>Name</span><input value={o.name} onChange={(e) => set((x) => { x.name = e.target.value; }, 'name')} /></label>

      <h4>Position</h4>
      <div className="grid2">
        <Num label="x" keyName="x" value={o.x} onChange={(v) => set((x) => { x.x = v; }, 'x')} />
        <Num label="y" keyName="y" value={o.y} onChange={(v) => set((x) => { x.y = v; }, 'y')} />
        <Num label="Turn °" keyName="rotation" value={o.rotation ?? 0} onChange={(v) => set((x) => { x.rotation = v; }, 'rot')} />
        <Num label="Scale" keyName="scale" step={0.1} value={o.scale ?? 1} onChange={(v) => set((x) => { x.scale = v; }, 'scale')} />
      </div>

      <h4>Look</h4>
      <div className="grid2">
        {o.kind === 'rect' && <>
          <Num label="Width" keyName="width" value={o.width} onChange={(v) => set((x) => { x.width = v; }, 'w')} />
          <Num label="Height" keyName="height" value={o.height} onChange={(v) => set((x) => { x.height = v; }, 'h')} />
          <Num label="Corners" keyName="corner" value={o.cornerRadius ?? 0} onChange={(v) => set((x) => { x.cornerRadius = v; }, 'cr')} />
        </>}
        {o.kind === 'circle' && <Num label="Radius" keyName="radius" value={o.radius} onChange={(v) => set((x) => { x.radius = v; }, 'r')} />}
        {o.kind === 'text' && <Num label="Font size" keyName="fontSize" value={o.fontSize} onChange={(v) => set((x) => { x.fontSize = v; }, 'fs')} />}
        <Num label="See-through" keyName="alpha" step={0.1} min={0} value={o.alpha ?? 1} onChange={(v) => set((x) => { x.alpha = Math.min(1, Math.max(0, v)); }, 'alpha')} />
      </div>
      {o.kind === 'text' && <label className="field wide"><span>Text</span><input value={o.text ?? ''} onChange={(e) => set((x) => { x.text = e.target.value; }, 'text')} /></label>}
      {o.kind !== 'sprite' && <Colour label="Colour" value={o.color} onChange={(v) => set((x) => { x.color = v; }, 'color')} />}
      {o.kind === 'sprite' && (
        <>
          <label className="field wide"><span>Picture</span>
            <select value={o.asset ?? ''} onChange={(e) => set((x) => { x.asset = e.target.value; x.animation = undefined; }, 'asset')}>
              <option value="">— choose —</option>
              {images.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          {asset?.animations && Object.keys(asset.animations).length > 0 && (
            <label className="field wide"><span>Animation</span>
              <select value={o.animation ?? ''} onChange={(e) => set((x) => { x.animation = e.target.value; }, 'anim')}>
                {Object.keys(asset.animations).map((n) => <option key={n}>{n}</option>)}
              </select>
            </label>
          )}
          <label className="check"><input type="checkbox" checked={!!o.flipX} onChange={(e) => set((x) => { x.flipX = e.target.checked; }, 'flip')} /> Face left</label>
        </>
      )}
      <label className="check"><input type="checkbox" checked={o.visible !== false} onChange={(e) => set((x) => { x.visible = e.target.checked; }, 'vis')} /> Visible</label>
      <label className="check" title="Stays still on screen when the camera moves (scores, buttons)"><input type="checkbox" checked={!!o.fixed} onChange={(e) => set((x) => { x.fixed = e.target.checked; }, 'fixed')} /> Fixed to screen</label>

      <h4>Tags</h4>
      <label className="field wide" title="Words separated by spaces. 'solid' blocks behaviours.">
        <input placeholder="e.g. coin  enemy  solid" value={(o.tags ?? []).join(' ')} onChange={(e) => set((x) => { x.tags = e.target.value.split(/\s+/).filter(Boolean); }, 'tags')} />
      </label>

      <h4>Behaviours</h4>
      {(o.behaviours ?? []).map((b, i) => (
        <div className="card" key={b.name}>
          <div className="card-title">{BEHAVIOURS[b.name]?.label ?? b.name}
            <button className="icon" title="Remove" onClick={() => set((x) => { x.behaviours!.splice(i, 1); }, `beh-rm-${i}`)}><X size={14} /></button>
          </div>
          <div className="grid2">
            {Object.entries({ ...BEHAVIOURS[b.name]?.options, ...b.options }).map(([k, v]) =>
              typeof v === 'boolean' ? (
                <label className="check" key={k}><input type="checkbox" checked={v} onChange={(e) => set((x) => { x.behaviours![i].options = { ...x.behaviours![i].options, [k]: e.target.checked }; }, `beh-${i}-${k}`)} /> {k}</label>
              ) : (
                <Num key={k} label={k} keyName={`beh-${k}`} value={v as number} onChange={(nv) => set((x) => { x.behaviours![i].options = { ...x.behaviours![i].options, [k]: nv }; }, `beh-${i}-${k}`)} />
              ),
            )}
          </div>
        </div>
      ))}
      {unused.length > 0 && (
        <select className="add-select" value="" onChange={(e) => { const n = e.target.value as BehaviourName; if (n) set((x) => { (x.behaviours ??= []).push({ name: n, options: { ...BEHAVIOURS[n].options } }); }, `beh-add-${n}`); }}>
          <option value="">+ Add a behaviour…</option>
          {unused.map((n) => <option key={n} value={n}>{BEHAVIOURS[n].label}</option>)}
        </select>
      )}

      <h4>Physics</h4>
      <label className="check"><input type="checkbox" checked={!!o.physics} onChange={(e) => set((x) => { x.physics = e.target.checked ? { type: 'dynamic', bounce: 0.2, friction: 0.5 } : null; }, 'phys')} /> Real physics (falls, bounces, stacks)</label>
      {o.physics && (
        <div className="card">
          <label className="field wide"><span>Type</span>
            <select value={o.physics.type ?? 'dynamic'} onChange={(e) => set((x) => { x.physics!.type = e.target.value as any; }, 'ptype')}>
              <option value="dynamic">Moves (falls and bounces)</option>
              <option value="static">Never moves (floor, wall)</option>
              <option value="kinematic">Moved by script (lift)</option>
            </select>
          </label>
          <div className="grid2">
            <Num label="Bounce" keyName="bounce" step={0.1} value={o.physics.bounce ?? 0.2} onChange={(v) => set((x) => { x.physics!.bounce = v; }, 'pb')} />
            <Num label="Friction" keyName="friction" step={0.1} value={o.physics.friction ?? 0.5} onChange={(v) => set((x) => { x.physics!.friction = v; }, 'pf')} />
            <Num label="Density" keyName="density" step={0.1} value={o.physics.density ?? 1} onChange={(v) => set((x) => { x.physics!.density = v; }, 'pd')} />
          </div>
          <label className="check"><input type="checkbox" checked={!!o.physics.fixedRotation} onChange={(e) => set((x) => { x.physics!.fixedRotation = e.target.checked; }, 'pfr')} /> Never tip over</label>
          <label className="check"><input type="checkbox" checked={!!o.physics.sensor} onChange={(e) => set((x) => { x.physics!.sensor = e.target.checked; }, 'psn')} /> Sensor (feels hits only)</label>
        </div>
      )}

      <h4>Script <span className="muted">Roar.js</span></h4>
      <CodeBox value={o.script ?? ''} placeholder={OBJECT_SCRIPT} onChange={(v) => set((x) => { x.script = v; }, 'script')} onInsertExample={() => set((x) => { x.script = OBJECT_SCRIPT; }, 'script-ex')} />
    </div>
  );
}

function SceneInspector({ ed }: { ed: Editor }) {
  const p = ed.project!;
  const s = ed.scene!;
  const setScene = (fn: (x: typeof s) => void, key: string) => ed.update((pp) => { fn(pp.scenes.find((x) => x.id === s.id)!); }, `${key}-${s.id}`);
  const setGame = (fn: (g: typeof p.game) => void, key: string) => ed.update((pp) => fn(pp.game), key);

  return (
    <div>
      <div className="panel-title"><span>Scene</span></div>
      <label className="field wide"><span>Name</span><input value={s.name} onChange={(e) => setScene((x) => { x.name = e.target.value; }, 'sname')} /></label>
      <Colour label="Background" value={s.background ?? p.game.background} onChange={(v) => setScene((x) => { x.background = v; }, 'sbg')} />
      <label className="field wide"><span>Camera follows</span>
        <select value={s.camera?.follow ?? ''} onChange={(e) => setScene((x) => { x.camera = { ...(x.camera ?? {}), follow: e.target.value || undefined }; }, 'sfollow')}>
          <option value="">— nothing —</option>
          {s.objects.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </label>
      <div className="grid2">
        <Num label="Zoom" keyName="zoom" step={0.1} value={s.camera?.zoom ?? 1} onChange={(v) => setScene((x) => { x.camera = { ...(x.camera ?? {}), zoom: v }; }, 'szoom')} />
      </div>
      <div className="row">
        {p.startScene !== s.id && <button className="small" onClick={() => ed.update((pp) => { pp.startScene = s.id; })}>Make start scene</button>}
        {p.scenes.length > 1 && <button className="small danger" onClick={() => { ed.update((pp) => { pp.scenes = pp.scenes.filter((x) => x.id !== s.id); if (pp.startScene === s.id) pp.startScene = pp.scenes[0].id; }); ed.setSceneId(p.scenes.find((x) => x.id !== s.id)!.id); }}>Delete scene</button>}
      </div>

      {s.tiles && <TilesSection ed={ed} />}

      <h4>Scene script <span className="muted">Roar.js</span></h4>
      <CodeBox value={s.script ?? ''} placeholder={SCENE_SCRIPT} onChange={(v) => setScene((x) => { x.script = v; }, 'sscript')} onInsertExample={() => setScene((x) => { x.script = SCENE_SCRIPT; }, 'sscript-ex')} />

      <div className="panel-title" style={{ marginTop: 18 }}><span>Game</span></div>
      <div className="grid2">
        <Num label="Width" keyName="gw" value={p.game.width} min={64} onChange={(v) => setGame((g) => { g.width = Math.max(64, v); }, 'gw')} />
        <Num label="Height" keyName="gh" value={p.game.height} min={64} onChange={(v) => setGame((g) => { g.height = Math.max(64, v); }, 'gh')} />
        <Num label="Gravity" keyName="gravity" value={p.game.gravity ?? 980} onChange={(v) => setGame((g) => { g.gravity = v; }, 'ggrav')} />
      </div>
      <Colour label="Background" value={p.game.background} onChange={(v) => setGame((g) => { g.background = v; }, 'gbg')} />
      <label className="check"><input type="checkbox" checked={!!p.game.pixelArt} onChange={(e) => setGame((g) => { g.pixelArt = e.target.checked; }, 'gpix')} /> Pixel art (sharp pixels)</label>
      <p className="hint">Tip: select an object in the scene or the list to change it. Right-drag or hold Space to move the view, scroll to zoom.</p>
    </div>
  );
}


/** The scene's tile map: tile size, the tileset picture, colours and which tiles are solid. */
function TilesSection({ ed }: { ed: Editor }) {
  const s = ed.scene!;
  const t = s.tiles!;
  const images = ed.project!.assets.filter((a) => a.type === 'image');
  const set = (fn: (x: NonNullable<typeof s.tiles>) => void, key: string) => ed.update((pp) => { const sc = pp.scenes.find((x) => x.id === s.id)!; if (sc.tiles) fn(sc.tiles); }, `${key}-${s.id}`);
  const colours = t.colors ?? DEFAULT_TILE_COLORS;
  const solid = t.solid ?? DEFAULT_SOLID;
  const kinds = [...Object.keys(colours), ...(t.tileset ? ['0–9'] : [])];
  const count = t.rows.reduce((n, r) => n + r.replace(/[. ]/g, '').length, 0);
  return (
    <div data-testid="tiles-panel">
      <h4>Tile map <span className="muted">{count} tile{count === 1 ? '' : 's'}</span></h4>
      <div className="grid2">
        <Num label="Tile size (px)" keyName="tsize" step={8} min={8} value={t.size ?? 32} onChange={(v) => set((x) => { x.size = Math.max(8, Math.round(v)); }, 'tsize')} />
      </div>
      <label className="field wide" title="A picture with your tiles side by side, each one tile size wide. Its tiles become 0, 1, 2 … in the paint bar.">
        <span>Tile picture</span>
        <select value={t.tileset ?? ''} onChange={(e) => set((x) => { x.tileset = e.target.value || undefined; }, 'tset')}>
          <option value="">— none: coloured squares —</option>
          {images.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </label>
      {kinds.map((k) => {
        const chars = k === '0–9' ? '0123456789' : k;
        const on = chars.split('').every((c) => solid.includes(c));
        return (
          <div className="tile-row" key={k}>
            {k === '0–9' ? <span className="tile-name">Picture tiles</span> : <>
              <input type="color" value={colours[k]} onChange={(e) => set((x) => { x.colors = { ...(x.colors ?? DEFAULT_TILE_COLORS), [k]: e.target.value }; }, `tcol${k}`)} aria-label={`Colour of ${TILE_NAMES[k] ?? k}`} />
              <span className="tile-name">{TILE_NAMES[k] ?? k}</span>
            </>}
            <label className="check"><input type="checkbox" checked={on} onChange={(e) => set((x) => {
              let sv = (x.solid ?? DEFAULT_SOLID).split('').filter((c) => !chars.includes(c)).join('');
              if (e.target.checked) sv += chars;
              x.solid = sv;
            }, `tsol${k}`)} /> Solid</label>
          </div>
        );
      })}
      <p className="hint">Solid tiles stop players, enemies and bullets. Press <b>Tiles</b> on the view to paint. In scripts: <code>scene.maps[0]</code>.</p>
      <button className="small danger" onClick={() => { if (window.confirm('Remove the whole tile map from this scene?')) ed.update((pp) => { pp.scenes.find((x) => x.id === s.id)!.tiles = null; }); }}>Remove tile map</button>
    </div>
  );
}
