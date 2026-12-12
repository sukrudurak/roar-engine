/**
 * Play: run the project with the real engine, inside the editor. Stop returns to editing.
 * Messages from Roar.js (script mistakes, warnings) appear in the strip at the bottom.
 */
import { useEffect, useRef, useState } from 'react';
import { Square } from 'lucide-react';
import { playProject, type Game, type RoarProject } from 'roar-engine';

export function PlayOverlay({ project, sceneId, onStop }: { project: RoarProject; sceneId: string; onStop: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [messages, setMessages] = useState<{ kind: 'error' | 'warn' | 'info'; text: string }[]>([]);

  useEffect(() => {
    const el = box.current!;
    const orig = { error: console.error, warn: console.warn, info: console.info };
    const catchMsg = (kind: 'error' | 'warn' | 'info') => (...args: unknown[]) => {
      orig[kind](...args);
      const text = args.map((a) => (a instanceof Error ? a.message : String(a))).join(' ');
      if (/\[Roar\.js\]/.test(text) || kind === 'error') setMessages((m) => [...m.slice(-6), { kind, text: text.replace('[Roar.js] ', '') }]);
    };
    console.error = catchMsg('error');
    console.warn = catchMsg('warn');
    console.info = catchMsg('info');
    const onErr = (e: ErrorEvent) => setMessages((m) => [...m.slice(-6), { kind: 'error', text: e.message }]);
    window.addEventListener('error', onErr);

    let game: { destroy(): Promise<void> } | undefined;
    let stopped = false;
    const fail = (e: unknown) => setMessages([{ kind: 'error', text: (e as Error).message }]);
    if (project.game.mode === '3d') {
      // The 3D engine downloads only when a 3D game is played.
      void import('roar-engine/3d').then(({ playProject3D }) => {
        if (stopped) return;
        try {
          game = playProject3D(structuredClone(project), { parent: el, scene: sceneId });
          (window as any).roarGame = game;
        } catch (e) { fail(e); }
      }, fail);
    } else {
      try {
        game = playProject(structuredClone(project), { parent: el, scene: sceneId }) as Game;
        (window as any).roarGame = game;
      } catch (e) { fail(e); }
    }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onStop(); };
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('error', onErr);
      Object.assign(console, orig);
      stopped = true;
      void game?.destroy();
    };
  }, []);

  return (
    <div className="play">
      <div className="play-bar">
        <span className="dot" /> Playing <b>{project.name}</b>
        <button className="stop" onClick={onStop} data-testid="stop"><Square size={14} /> Stop (Esc)</button>
      </div>
      <div className="play-game" ref={box} data-testid="play-area" />
      {messages.length > 0 && (
        <div className="play-console">
          {messages.map((m, i) => <div key={i} className={m.kind}>{m.text}</div>)}
        </div>
      )}
    </div>
  );
}
