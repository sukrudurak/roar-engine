/**
 * The left panel: scenes and the objects in the current scene (top of the list = drawn first).
 */
import { ArrowDown, ArrowUp, Box, Circle, Cone, Copy, Cylinder, Globe, Image, Pill, Plus, Shapes, Square, Trash2, Type, Grid3x3, Lightbulb, CaseUpper, Sparkles } from 'lucide-react';
import type { ProjectScene } from 'roar-engine';
import { makeObject, newId, uniqueName, type Editor, type Kind } from './store';

const ICON: Record<Kind, typeof Square> = { rect: Square, circle: Circle, text: Type, sprite: Image, box: Box, sphere: Globe, cylinder: Cylinder, cone: Cone, capsule: Pill, ground: Grid3x3, model: Shapes, light: Lightbulb, text3d: CaseUpper, particles: Sparkles };
const NAME: Record<Kind, string> = { rect: 'Box', circle: 'Ball', text: 'Text', sprite: 'Sprite', box: 'Box', sphere: 'Ball', cylinder: 'Cylinder', cone: 'Cone', capsule: 'Capsule', ground: 'Ground', model: 'Model', light: 'Light', text3d: '3D Text', particles: 'Particles' };
const KINDS_2D: Kind[] = ['rect', 'circle', 'text', 'sprite'];
const KINDS_3D: Kind[] = ['box', 'sphere', 'cylinder', 'cone', 'capsule', 'ground', 'model', 'light', 'text3d', 'particles'];

export function Hierarchy({ ed }: { ed: Editor }) {
  const project = ed.project!;
  const scene = ed.scene!;

  const three = project.game.mode === '3d';
  const add = (kind: Kind) => {
    const g = project.game;
    const firstImage = project.assets.find((a) => a.type === 'image');
    const firstModel = project.assets.find((a) => a.type === 'model');
    const extra = kind === 'sprite' && firstImage ? { asset: firstImage.id, animation: Object.keys(firstImage.animations ?? {})[0] }
      : kind === 'model' && firstModel ? { asset: firstModel.id, name: firstModel.name } : {};
    // 2D: the middle of the screen. 3D: in front of the middle, a little apart from the last object.
    const at = three ? { x: (scene.objects.length % 5) - 2, y: 0 } : { x: g.width / 2, y: g.height / 2 };
    const o = makeObject(kind, at.x, at.y, uniqueName(scene, NAME[kind]), extra);
    ed.update((p) => { p.scenes.find((s) => s.id === scene.id)!.objects.push(o); });
    ed.select(o.id);
  };

  const order = (id: string, dir: -1 | 1) =>
    ed.update((p) => {
      const list = p.scenes.find((s) => s.id === scene.id)!.objects;
      const i = list.findIndex((o) => o.id === id), j = i + dir;
      if (i < 0 || j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
    });

  const duplicate = (id: string) => {
    const src = scene.objects.find((o) => o.id === id);
    if (!src) return;
    const step = three ? 1 : 24;
    const copy = { ...structuredClone(src), id: newId('obj'), name: uniqueName(scene, src.name), x: src.x + step, y: three ? src.y : src.y + step, ...(three ? { z: (src.z ?? 0) + step } : {}) };
    ed.update((p) => {
      const list = p.scenes.find((s) => s.id === scene.id)!.objects;
      list.splice(list.findIndex((o) => o.id === id) + 1, 0, copy);
    });
    ed.select(copy.id);
  };

  const remove = (id: string) => {
    ed.update((p) => {
      const s = p.scenes.find((x) => x.id === scene.id)!;
      s.objects = s.objects.filter((o) => o.id !== id);
      if (s.camera?.follow === id) delete s.camera.follow;
      if (s.camera3d?.follow === id) delete s.camera3d.follow;
    });
    ed.select(null);
  };

  const addScene = () => {
    const s: ProjectScene = { id: newId('scene'), name: `Scene ${project.scenes.length + 1}`, objects: [] };
    ed.update((p) => { p.scenes.push(s); });
    ed.setSceneId(s.id);
    ed.select(null);
  };

  return (
    <aside className="hierarchy" aria-label="Scenes and objects">
      <div className="panel-title"><span>Scenes</span><button className="small" onClick={addScene} title="New scene"><Plus size={14} /></button></div>
      <ul className="list scenes">
        {project.scenes.map((s) => (
          <li key={s.id} className={s.id === scene.id ? 'sel' : ''} onClick={() => { ed.setSceneId(s.id); ed.select(null); }}>
            {s.name}{s.id === project.startScene && <span className="badge">start</span>}
          </li>
        ))}
      </ul>

      <div className="panel-title"><span>Objects</span></div>
      <div className="adders">
        {(three ? KINDS_3D : KINDS_2D).map((k) => {
          const I = ICON[k];
          return <button key={k} className="small" onClick={() => add(k)} data-add={k} title={`Add ${NAME[k].toLowerCase()}`}><I size={14} /> {NAME[k]}</button>;
        })}
      </div>
      <ul className="list objects" data-testid="object-list">
        {scene.objects.map((o) => {
          const I = ICON[o.kind];
          return (
            <li key={o.id} className={o.id === ed.selected ? 'sel' : ''} onClick={() => ed.select(o.id)}>
              <I size={14} className="ic" />
              <span className="nm">{o.name}</span>
              {o.script?.trim() && <span className="badge code" title="Has a script">JS</span>}
              {o.id === ed.selected && (
                <span className="row-tools" onClick={(e) => e.stopPropagation()}>
                  <button title="Draw earlier" onClick={() => order(o.id, -1)}><ArrowUp size={13} /></button>
                  <button title="Draw later (on top)" onClick={() => order(o.id, 1)}><ArrowDown size={13} /></button>
                  <button title="Duplicate (Ctrl+D)" onClick={() => duplicate(o.id)}><Copy size={13} /></button>
                  <button title="Delete (Del)" onClick={() => remove(o.id)}><Trash2 size={13} /></button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {!scene.objects.length && <p className="hint">{three ? 'Empty world. Add ground and a box above, or drop a .glb model into the view.' : 'Empty scene. Add a box above, or drop a picture into the view.'}</p>}
    </aside>
  );
}

