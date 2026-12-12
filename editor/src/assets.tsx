/**
 * Assets: pictures and sounds inside the project. They are stored in the project file
 * itself (as data URLs), so one file holds the whole game.
 */
import { useRef, useState } from 'react';
import { Music, Trash2, Upload } from 'lucide-react';
import type { ProjectAsset } from 'roar-engine';
import { newId, type Editor } from './store';

function readAsDataUrl(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(f);
  });
}

/** Add picture and sound files to the project. */
export async function importFiles(ed: Editor, files: FileList | File[]): Promise<ProjectAsset[]> {
  const added: ProjectAsset[] = [];
  for (const f of Array.from(files)) {
    const type = f.type.startsWith('image/') ? 'image' : f.type.startsWith('audio/') ? 'sound' : null;
    if (!type) continue;
    if (f.size > 4 * 1024 * 1024) {
      alertOnce(`"${f.name}" is bigger than 4 MB. Large files make the project slow to save; try a smaller version.`);
      continue;
    }
    added.push({ id: newId('asset'), name: f.name.replace(/\.[^.]+$/, ''), type, url: await readAsDataUrl(f) });
  }
  if (added.length) ed.update((p) => { p.assets.push(...added); });
  return added;
}

let lastAlert = '';
function alertOnce(msg: string) {
  if (msg === lastAlert) return;
  lastAlert = msg;
  window.alert(msg);
}

/** "idle: 0-1; run: 2-7" <-> { idle: '0-1', run: '2-7' } */
export const animsToText = (a?: Record<string, string>) => Object.entries(a ?? {}).map(([k, v]) => `${k}: ${v}`).join('; ');
export function textToAnims(t: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of t.split(';')) {
    const [k, v] = part.split(':').map((x) => x?.trim());
    if (k && v) out[k] = v;
  }
  return out;
}

export function AssetsPanel({ ed }: { ed: Editor }) {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const assets = ed.project!.assets;
  const current = assets.find((a) => a.id === open);

  const change = (fn: (a: ProjectAsset) => void, key: string) =>
    ed.update((p) => { const a = p.assets.find((x) => x.id === open); if (a) fn(a); }, key);

  return (
    <div
      className={`assets ${over ? 'over' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void importFiles(ed, e.dataTransfer.files); }}
    >
      <div className="panel-title">
        <span>Assets</span>
        <button className="small" onClick={() => input.current?.click()}><Upload size={14} /> Import</button>
        <input ref={input} type="file" accept="image/*,audio/*" multiple hidden onChange={(e) => { if (e.target.files) void importFiles(ed, e.target.files); e.target.value = ''; }} />
      </div>
      {!assets.length && <p className="hint">Drop pictures (png, jpg, webp) or sounds (mp3, wav, ogg) here, then drag a picture into the scene.</p>}
      <div className="asset-row">
        {assets.map((a) => (
          <button
            key={a.id}
            className={`asset ${open === a.id ? 'sel' : ''}`}
            draggable={a.type === 'image'}
            onDragStart={(e) => e.dataTransfer.setData('text/roar-asset', a.id)}
            onClick={() => setOpen(open === a.id ? null : a.id)}
            title={a.type === 'image' ? 'Drag into the scene' : 'Sound: play it from a script with scene.sound()'}
          >
            {a.type === 'image' ? <img src={a.url} alt="" /> : <Music size={28} />}
            <span>{a.name}</span>
          </button>
        ))}
      </div>
      {current && (
        <div className="asset-edit">
          <label>Name <input value={current.name} onChange={(e) => change((a) => { a.name = e.target.value; }, `an-${current.id}`)} /></label>
          {current.type === 'image' ? (
            <>
              <label title="For sprite sheets: the size of one frame. Leave 0 for a normal picture.">
                Frame w <input type="number" min={0} value={current.frameWidth ?? 0} onChange={(e) => change((a) => { a.frameWidth = +e.target.value || undefined; }, `afw-${current.id}`)} />
              </label>
              <label>
                Frame h <input type="number" min={0} value={current.frameHeight ?? 0} onChange={(e) => change((a) => { a.frameHeight = +e.target.value || undefined; }, `afh-${current.id}`)} />
              </label>
              <label className="grow" title="Name: frames; separate animations with ;">
                Animations <input placeholder="idle: 0-1; run: 2-7; jump: 8" defaultValue={animsToText(current.animations)} key={current.id} onBlur={(e) => change((a) => { a.animations = textToAnims(e.target.value); }, `aan-${current.id}`)} />
              </label>
              <label>FPS <input type="number" min={1} value={current.fps ?? 10} onChange={(e) => change((a) => { a.fps = +e.target.value || 10; }, `afps-${current.id}`)} /></label>
            </>
          ) : (
            <span className="hint">In a script: <code>const s = await scene.sound(asset('{current.name}')); s.play();</code></span>
          )}
          <button className="danger small" onClick={() => { ed.update((p) => { p.assets = p.assets.filter((x) => x.id !== current.id); }); setOpen(null); }}>
            <Trash2 size={14} /> Remove
          </button>
        </div>
      )}
    </div>
  );
}
