/**
 * The 3D scene view: look round with the mouse (drag), zoom with the wheel, click to select,
 * then move (W), turn (E) or size (R) with the handles. "Game camera" saves this view as where the game starts.
 */
import { useEffect, useRef, useState } from 'react';
import { Camera, Move3d, Rotate3d, Scaling } from 'lucide-react';
import type { ProjectObject } from 'roar-engine';
import { makeObject, uniqueName, type Editor } from './store';
import { importFiles } from './assets';
import type { GizmoMode, View3D } from './view3d';

export function SceneView3D({ ed }: { ed: Editor }) {
  const box = useRef<HTMLDivElement>(null);
  const view = useRef<View3D | null>(null);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<GizmoMode>('move');
  const [failed, setFailed] = useState('');
  const edRef = useRef(ed);
  edRef.current = ed;

  // Start the 3D view once (the engine downloads now).
  useEffect(() => {
    let dead = false;
    let v: View3D | null = null;
    void import('./view3d').then(async ({ createView3D }) => {
      if (dead || !box.current) return;
      v = await createView3D(box.current, ed.project!, ed.scene!, {
        onSelect: (id) => edRef.current.select(id),
        onChange: (id, change) => edRef.current.updateObject(id, (o) => { Object.assign(o, change); }, `gizmo-${id}-${Object.keys(change).join()}`),
      });
      if (dead) { v.destroy(); return; }
      view.current = v;
      setReady(true);
    }).catch((e) => setFailed(String(e?.message ?? e)));
    return () => { dead = true; v?.destroy(); view.current = null; };
  }, []);

  // Show every change to the project.
  useEffect(() => { if (ready) void view.current?.sync(ed.project!, ed.scene!); }, [ready, ed.project, ed.scene]);
  useEffect(() => { if (ready) void view.current?.select(ed.selected); }, [ready, ed.selected]);
  useEffect(() => { if (ready) void view.current?.setMode(mode); }, [ready, mode]);

  // W / E / R choose the handles, like most 3D tools.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select') || e.ctrlKey || e.metaKey) return;
      const m = ({ w: 'move', e: 'rotate', r: 'scale' } as Record<string, GizmoMode>)[e.key.toLowerCase()];
      if (m) setMode(m);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  /** Save the editor camera as the game's starting camera. */
  const useAsGameCamera = () => {
    const c = view.current?.cameraNow();
    if (!c) return;
    const r = (v: number) => Math.round(v * 100) / 100;
    ed.update((p) => {
      const s = p.scenes.find((x) => x.id === ed.sceneId)!;
      const old = s.camera3d;
      s.camera3d = { ...(old ?? { mode: 'fixed' as const }), x: r(c.pos[0]), y: r(c.pos[1]), z: r(c.pos[2]), look: { x: r(c.target[0]), y: r(c.target[1]), z: r(c.target[2]) } };
    });
  };

  // Drop a model from the Assets panel, or .glb files from the computer: it lands where the camera looks.
  const drop = async (e: React.DragEvent) => {
    e.preventDefault();
    let ids: string[] = [];
    const id = e.dataTransfer.getData('text/roar-asset');
    if (id) ids = [id];
    else if (e.dataTransfer.files.length) ids = (await importFiles(ed, e.dataTransfer.files)).filter((a) => a.type === 'model').map((a) => a.id);
    const target = view.current?.cameraNow().target ?? [0, 0, 0];
    let last = '';
    ed.update((p) => {
      const s = p.scenes.find((x) => x.id === ed.sceneId)!;
      ids.forEach((aid, i) => {
        const a = p.assets.find((x) => x.id === aid);
        if (!a || a.type !== 'model') return;
        const o: ProjectObject = makeObject('model', Math.round((target[0] + i) * 10) / 10, 0, uniqueName(s, a.name), { asset: a.id, z: Math.round(target[2] * 10) / 10 });
        s.objects.push(o);
        last = o.id;
      });
    });
    if (last) ed.select(last);
  };

  const tool = (m: GizmoMode, label: string, key: string, Icon: typeof Move3d) => (
    <button className={mode === m ? 'on' : ''} onClick={() => setMode(m)} title={`${label} (${key})`} data-mode={m}><Icon size={14} /> {label}</button>
  );

  return (
    <div className="sceneview view3d" onDragOver={(e) => e.preventDefault()} onDrop={drop}>
      <div className="view3d-box" ref={box} data-testid="scene-3d" />
      {!ready && !failed && <div className="view3d-wait">Starting the 3D view…</div>}
      {failed && <div className="view3d-wait">The 3D view could not start: {failed}</div>}
      <div className="viewtools">
        {tool('move', 'Move', 'W', Move3d)}
        {tool('rotate', 'Turn', 'E', Rotate3d)}
        {tool('scale', 'Size', 'R', Scaling)}
        <button onClick={useAsGameCamera} title="The game starts looking from where you are looking now" data-testid="game-camera"><Camera size={14} /> Game camera</button>
      </div>
      <div className="view3d-help">Drag to look round · wheel to zoom · click to select · W move · E turn · R size</div>
    </div>
  );
}
