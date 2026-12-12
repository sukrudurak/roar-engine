/**
 * The left panel: scenes and the objects in the current scene (top of the list = drawn first).
 */
import { ArrowDown, ArrowUp, Circle, Copy, Image, Plus, Square, Trash2, Type } from 'lucide-react';
import type { ProjectScene } from 'roar-engine';
import { makeObject, newId, uniqueName, type Editor, type Kind } from './store';

const ICON = { rect: Square, circle: Circle, text: Type, sprite: Image };

export function Hierarchy({ ed }: { ed: Editor }) {
  const project = ed.project!;
  const scene = ed.scene!;

  const add = (kind: Kind) => {
    const names = { rect: 'Box', circle: 'Ball', text: 'Text', sprite: 'Sprite' };
    const g = project.game;
    const firstImage = project.assets.find((a) => a.type === 'image');
    const o = makeObject(kind, g.width / 2, g.height / 2, uniqueName(scene, names[kind]), kind === 'sprite' && firstImage ? { asset: firstImage.id, animation: Object.keys(firstImage.animations ?? {})[0] } : {});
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
    const copy = { ...structuredClone(src), id: newId('obj'), name: uniqueName(scene, src.name), x: src.x + 24, y: src.y + 24 };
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
    <aside className="hierarchy">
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
        {(['rect', 'circle', 'text', 'sprite'] as Kind[]).map((k) => {
          const I = ICON[k];
          return <button key={k} className="small" onClick={() => add(k)} title={`Add ${k === 'rect' ? 'a box' : k === 'circle' ? 'a ball' : k === 'text' ? 'text' : 'a picture'}`}><I size={14} /> {k === 'rect' ? 'Box' : k === 'circle' ? 'Ball' : k === 'text' ? 'Text' : 'Sprite'}</button>;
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
      {!scene.objects.length && <p className="hint">Empty scene. Add a box above, or drop a picture into the view.</p>}
    </aside>
  );
}

