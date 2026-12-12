/**
 * The editor's memory: the project being edited, what is selected, undo/redo and autosave.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { checkProject, newProject, type ProjectObject, type ProjectScene, type RoarProject } from 'roar-engine';
import { loadSaved, saveNow } from './idb';
import { starterProject } from './starter';

export type Kind = ProjectObject['kind'];

export { newId } from './ids';
import { newId } from './ids';

/** Defaults for a new object of each kind. */
export function makeObject(kind: Kind, x: number, y: number, name: string, extra: Partial<ProjectObject> = {}): ProjectObject {
  const base: ProjectObject = { id: newId('obj'), name, kind, x: Math.round(x), y: Math.round(y), rotation: 0, scale: 1, alpha: 1, visible: true, tags: [], behaviours: [], physics: null };
  if (kind === 'rect') Object.assign(base, { width: 96, height: 64, color: '#3ee6b0', cornerRadius: 8 });
  if (kind === 'circle') Object.assign(base, { radius: 32, color: '#fe9c53' });
  if (kind === 'text') Object.assign(base, { text: 'Hello!', fontSize: 32, color: '#ffffff' });
  // 3D (metres): standing on the ground at the spot given.
  if (kind === 'box') Object.assign(base, { y: 0.5, z: 0, width: 1, height: 1, depth: 1, color: '#c8783c', metal: 0, rough: 0.6 });
  if (kind === 'sphere') Object.assign(base, { y: 0.5, z: 0, radius: 0.5, color: '#3ee6b0', metal: 0, rough: 0.4 });
  if (kind === 'cylinder') Object.assign(base, { y: 0.5, z: 0, radius: 0.4, height: 1, color: '#8a6a4a', metal: 0, rough: 0.7 });
  if (kind === 'cone') Object.assign(base, { y: 0.5, z: 0, radius: 0.5, height: 1, color: '#f6c445', metal: 0, rough: 0.6 });
  if (kind === 'capsule') Object.assign(base, { y: 0.9, z: 0, radius: 0.35, height: 1.1, color: '#4d8bff', metal: 0, rough: 0.5 });
  if (kind === 'ground') Object.assign(base, { y: 0, z: 0, width: 40, color: '#4a7d44', rough: 0.9 });
  if (kind === 'model') Object.assign(base, { y: 0, z: 0 });
  if (kind === 'light') Object.assign(base, { y: 3, z: 0, color: '#fff4d6', light: { type: 'bulb', strength: 20, range: 20 } });
  if (kind === 'text3d') Object.assign(base, { y: 0, z: 0, text: 'Hello', height: 1, depth: 0.3, color: '#ffd23f', metal: 0, rough: 0.5 });
  if (kind === 'particles') Object.assign(base, { y: 3, z: 0, width: 10, height: 6, depth: 10, particles: { effect: 'snow', count: 1500 } });
  if (is3D(kind)) { base.x = Math.round(x * 100) / 100; delete base.rotation; Object.assign(base, { rx: 0, ry: 0, rz: 0, body: null }); delete base.physics; }
  return { ...base, ...extra };
}

/** 3D kinds of object. */
export const KINDS_3D = ['box', 'sphere', 'cylinder', 'cone', 'capsule', 'ground', 'model', 'light', 'text3d', 'particles'] as const;
export const is3D = (kind: Kind) => (KINDS_3D as readonly string[]).includes(kind);

/** A unique name like "Box 2". */
export function uniqueName(scene: ProjectScene, wanted: string): string {
  const names = new Set(scene.objects.map((o) => o.name));
  if (!names.has(wanted)) return wanted;
  const root = wanted.replace(/\s\d+$/, '');
  for (let i = 2; ; i++) if (!names.has(`${root} ${i}`)) return `${root} ${i}`;
}

interface History {
  past: RoarProject[];
  future: RoarProject[];
  lastKey?: string;
  lastTime: number;
}

export function useEditor() {
  const [project, setProject] = useState<RoarProject | null>(null);
  const [sceneId, setSceneId] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  // true when the last autosave failed (storage full or blocked): the editor says so instead of showing an old "Saved".
  const [saveFailed, setSaveFailed] = useState(false);
  const hist = useRef<History>({ past: [], future: [], lastTime: 0 });
  const [, bump] = useState(0);

  // Open the last project (or the starter) when the editor starts.
  useEffect(() => {
    void loadSaved().then((p) => {
      // Your own saved work always reopens (a stricter check in a newer editor must never replace it);
      // anything it finds is only reported.
      const own = !!p && p.format === 'roar-project' && Array.isArray(p.scenes) && p.scenes.length > 0 && p.scenes.some((s) => s.id === p.startScene);
      if (own) { const problems = checkProject(p); if (problems.length) console.warn('[Roar Engine] Saved project:', problems.join(' ')); }
      const start = own ? p! : starterProject();
      setProject(start);
      setSceneId(start.startScene);
    });
  }, []);

  // Save automatically a moment after every change.
  useEffect(() => {
    if (!project) return;
    const t = setTimeout(() => void saveNow(project).then((ok) => { setSaveFailed(!ok); if (ok) setSavedAt(Date.now()); }), 500);
    return () => clearTimeout(t);
  }, [project]);

  /**
   * Change the project. Changes with the same key close together (dragging, typing)
   * become one undo step.
   */
  const update = useCallback((fn: (p: RoarProject) => void, key?: string) => {
    setProject((cur) => {
      if (!cur) return cur;
      const next = structuredClone(cur);
      fn(next);
      const h = hist.current;
      const now = Date.now();
      if (!(key && h.lastKey === key && now - h.lastTime < 1200)) {
        h.past.push(cur);
        if (h.past.length > 200) h.past.shift();
      }
      h.future = [];
      h.lastKey = key;
      h.lastTime = now;
      return next;
    });
    bump((n) => n + 1);
  }, []);

  const undo = useCallback(() => {
    const h = hist.current;
    setProject((cur) => {
      const prev = h.past.pop();
      if (!prev || !cur) return cur;
      h.future.push(cur);
      h.lastKey = undefined;
      return prev;
    });
    bump((n) => n + 1);
  }, []);

  const redo = useCallback(() => {
    const h = hist.current;
    setProject((cur) => {
      const next = h.future.pop();
      if (!next || !cur) return cur;
      h.past.push(cur);
      h.lastKey = undefined;
      return next;
    });
    bump((n) => n + 1);
  }, []);

  /** Replace the whole project (new or opened file). */
  const replace = useCallback((p: RoarProject) => {
    hist.current = { past: [], future: [], lastTime: 0 };
    setProject(p);
    setSceneId(p.startScene);
    setSelected(null);
  }, []);

  const scene = useMemo(() => project?.scenes.find((s) => s.id === sceneId) ?? project?.scenes[0], [project, sceneId]);
  const object = useMemo(() => scene?.objects.find((o) => o.id === selected) ?? null, [scene, selected]);

  /** Change one object in the current scene. */
  const updateObject = useCallback(
    (id: string, fn: (o: ProjectObject) => void, key?: string) =>
      update((p) => {
        for (const s of p.scenes) {
          const o = s.objects.find((x) => x.id === id);
          if (o) fn(o);
        }
      }, key),
    [update],
  );

  return {
    project,
    scene,
    object,
    sceneId: scene?.id ?? '',
    selected,
    savedAt,
    saveFailed,
    canUndo: hist.current.past.length > 0,
    canRedo: hist.current.future.length > 0,
    setSceneId,
    select: setSelected,
    update,
    updateObject,
    undo,
    redo,
    replace,
    newProject: () => replace(newProject()),
  };
}

export type Editor = ReturnType<typeof useEditor>;
