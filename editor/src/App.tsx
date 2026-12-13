/**
 * Roar Engine — the editor. Build scenes by hand, give objects behaviours, physics and
 * Roar.js scripts, then press Play. Saves itself in the browser; Save downloads a .roar.json file.
 */
import { useEffect, useRef, useState } from 'react';
import { FilePlus, FolderOpen, Play, Redo2, Save, Undo2, BookOpen, Share2, CircleHelp } from 'lucide-react';
import { checkProject, projectNotes } from 'roar-engine';
import { useEditor, newId, uniqueName } from './store';
import { saveNow } from './idb';
import { SceneView } from './SceneView';
import { SceneView3D } from './SceneView3D';
import { Hierarchy } from './Hierarchy';
import { Inspector } from './Inspector';
import { AssetsPanel } from './assets';
import { PlayOverlay } from './Play';

const UNTRUSTED = 'roar-editor-untrusted';
/** Set while a game plays; still there at the next start means the game froze the tab and it was closed. */
const PLAYING = 'roar-editor-playing';
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ } } };
import { EventSheet } from './EventSheet';
import { ExportDialog } from './Export';
import { NewProjectDialog } from './NewProject';
import { HelpDialog, firstVisit } from './Help';

export function App() {
  const ed = useEditor();
  const [playing, setPlayingState] = useState(false);
  /** Save first, then play: if a game ever freezes the tab, nothing is lost. */
  const setPlaying = (v: boolean | ((p: boolean) => boolean)) => setPlayingState((p) => {
    const next = typeof v === 'function' ? v(p) : v;
    if (next && !p && ed.project) void saveNow(ed.project);
    store.set(PLAYING, next ? '1' : null);
    return next;
  });
  const [tab, setTab] = useState<'scene' | 'events'>('scene');
  const [exporting, setExporting] = useState(false);
  const [creating, setCreating] = useState(false);
  // The last game stopped responding and the tab was closed: say so, and ask before playing that project again.
  const [froze] = useState(() => { const f = store.get(PLAYING) === '1'; store.set(PLAYING, null); if (f) store.set('roar-editor-untrusted', '1'); return f; });
  const [frozeNote, setFrozeNote] = useState(froze);
  // A project opened from a file may carry someone else's code: ask once before playing it.
  const [untrusted, setUntrustedState] = useState(() => { try { return localStorage.getItem(UNTRUSTED) === '1'; } catch { return false; } });
  const setUntrusted = (v: boolean) => { setUntrustedState(v); try { if (v) localStorage.setItem(UNTRUSTED, '1'); else localStorage.removeItem(UNTRUSTED); } catch { /* private mode */ } };
  const [help, setHelp] = useState<'welcome' | 'help' | null>(() => (firstVisit() ? 'welcome' : null));
  const fileInput = useRef<HTMLInputElement>(null);

  // Keyboard shortcuts (not while typing in a box).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, select');
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); e.shiftKey ? ed.redo() : ed.undo(); return; }
      if (mod && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); ed.redo(); return; }
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
      if (mod && e.key === 'Enter') { e.preventDefault(); setPlaying((p) => !p); return; }
      if (!typing && !mod && e.key === '?') { e.preventDefault(); setHelp('help'); return; }
      if (typing || playing || tab !== 'scene') return;
      const o = ed.object;
      if (!o) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        ed.update((p) => { const s = p.scenes.find((x) => x.id === ed.sceneId)!; s.objects = s.objects.filter((x) => x.id !== o.id); });
        ed.select(null);
      } else if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        const three = ed.project!.game.mode === '3d';
        const copy = { ...structuredClone(o), id: newId('obj'), name: uniqueName(ed.scene!, o.name), x: o.x + (three ? 1 : 24), y: three ? o.y : o.y + 24, ...(three ? { z: (o.z ?? 0) + 1 } : {}) };
        ed.update((p) => { p.scenes.find((x) => x.id === ed.sceneId)!.objects.push(copy); });
        ed.select(copy.id);
      } else if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        const three = ed.project!.game.mode === '3d';
        // 2D: pixels (Shift: 10). 3D: 10 cm (Shift: 1 m); up and down arrows move away and nearer.
        const step = three ? (e.shiftKey ? 1 : 0.1) : e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const r = (v: number) => Math.round(v * 100) / 100;
        ed.updateObject(o.id, (x) => { x.x = r(x.x + dx); if (three) x.z = r((x.z ?? 0) + dy); else x.y += dy; }, `nudge-${o.id}`);
      } else if (e.key === 'Escape') ed.select(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!ed.project || !ed.scene) return <div className="loading">Loading Roar Engine…</div>;
  const project = ed.project;

  function save() {
    const p = ed.project!;
    const blob = new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${p.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'game'}.roar.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function open(f: File) {
    try {
      const p = JSON.parse(await f.text());
      const problems = checkProject(p);
      if (problems.length) return window.alert(`Cannot open "${f.name}":\n${problems.join('\n')}`);
      ed.replace(p);
      setUntrusted(true);
      const notes = projectNotes(p);
      if (notes.length) window.alert(`Opened "${f.name}". Good to know:\n${notes.join('\n')}`);
    } catch {
      window.alert(`"${f.name}" is not a Roar project file.`);
    }
  }

  return (
    <div className="app">
      <header className="toolbar">
        <img src="./roar-icon.png" alt="" className="logo" />
        <h1 className="brand">Roar Engine</h1>
        <input className="project-name" value={project.name} onChange={(e) => ed.update((p) => { p.name = e.target.value; }, 'pname')} aria-label="Project name" />
        <button onClick={() => setCreating(true)} title="Start a new game from a template" data-testid="new"><FilePlus size={16} /> New</button>
        <button onClick={() => fileInput.current?.click()} title="Open a .roar.json file"><FolderOpen size={16} /> Open</button>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void open(f); e.target.value = ''; }} />
        <button onClick={save} title="Download the project file (Ctrl+S)"><Save size={16} /> Save</button>
        <span className="sep" />
        <button onClick={ed.undo} disabled={!ed.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo"><Undo2 size={16} /></button>
        <button onClick={ed.redo} disabled={!ed.canRedo} title="Redo (Ctrl+Y)" aria-label="Redo"><Redo2 size={16} /></button>
        <span className="sep" />
        <button className="play-btn" onClick={() => setPlaying(true)} title="Play this scene (Ctrl+Enter)" data-testid="play"><Play size={16} /> Play</button>
        <button onClick={() => setExporting(true)} title="Make a playable web game, app or HTML file" data-testid="export"><Share2 size={16} /> Export</button>
        <span className="grow" />
        {ed.saveFailed
          ? <span className="saved not-saved" data-testid="not-saved" title="This browser's storage is full or blocked. Press Save to download a copy of your project.">Not saved in this browser: press Save</span>
          : <span className="saved" role="status">{ed.savedAt ? 'Saved in this browser ✓' : ''}</span>}
        <a className="docs" href="../privacy.html" target="_blank" rel="noreferrer" title="What Roar keeps and sends (nothing, unless you use the AI helper or Roar Create)">Privacy</a>
        <a className="docs" href="https://github.com/sukrudurak/roar-engine#readme" target="_blank" rel="noreferrer"><BookOpen size={16} /> Docs</a>
        <button onClick={() => setHelp('help')} title="Help: where to start, guides and keyboard shortcuts (?)" data-testid="help-btn"><CircleHelp size={16} /> Help</button>
      </header>
      <main className="workspace">
        <Hierarchy ed={ed} />
        <section className="centre">
          <div className="tabs">
            <button className={tab === 'scene' ? 'on' : ''} onClick={() => setTab('scene')} data-testid="tab-scene">Scene</button>
            <button className={tab === 'events' ? 'on' : ''} onClick={() => setTab('events')} data-testid="tab-events">Events{ed.scene.events?.length ? ` (${ed.scene.events.length})` : ''}</button>
          </div>
          {tab === 'scene' ? (project.game.mode === '3d' ? <SceneView3D ed={ed} /> : <SceneView ed={ed} />) : <EventSheet ed={ed} />}
          <AssetsPanel ed={ed} />
          {playing && <PlayOverlay project={project} sceneId={ed.sceneId} onStop={() => setPlaying(false)} needsOk={untrusted} onOk={() => setUntrusted(false)} />}
        </section>
        <Inspector ed={ed} />
      </main>
      {frozeNote && (
        <div className="freeze-note" role="alert" data-testid="froze-note">
          Last time, the page closed while a game was playing (perhaps it stopped responding). Your project is safe: it was
          saved before it played. Roar will ask before playing it again.
          <button className="small" onClick={() => setFrozeNote(false)}>OK</button>
        </div>
      )}
      {help && <HelpDialog welcome={help === 'welcome'} onClose={() => setHelp(null)} onNew={() => setCreating(true)} />}
      {exporting && <ExportDialog project={project} onClose={() => setExporting(false)} />}
      {creating && <NewProjectDialog onClose={() => setCreating(false)} onPick={(p) => { ed.replace(p); setUntrusted(false); ed.select(null); setTab('scene'); setCreating(false); }} />}
    </div>
  );
}
