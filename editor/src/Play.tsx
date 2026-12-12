/**
 * Play: run the project with the real engine, inside a locked frame (a sandboxed iframe with its own origin
 * and no network, see public/play-frame.html). Game code there cannot reach the editor, your saved work,
 * the AI key or the internet. Stop returns to editing.
 * Messages from Roar.js (script mistakes, warnings) appear in the strip at the bottom.
 */
import { useEffect, useRef, useState } from 'react';
import { ShieldCheck, Square } from 'lucide-react';
import type { RoarProject } from 'roar-engine';

type Msg = { kind: 'error' | 'warn' | 'info'; text: string };

/** Does the game need the physics engine (an object with physics, or a script that starts it)? */
export const usesPhysics = (p: RoarProject) => p.scenes.some((s) => /\bphysics\s*\(/.test(s.script ?? '') || s.objects.some((o) => (p.game.mode === '3d' ? !!o.body : !!o.physics) || /\bphysics\s*\(/.test(o.script ?? '')));

/** Does the project carry Roar.js code (object or scene scripts)? */
export const hasCode = (p: RoarProject) => p.scenes.some((s) => !!s.script?.trim() || s.objects.some((o) => !!o.script?.trim()));

export function PlayOverlay({ project, sceneId, onStop, needsOk, onOk }: { project: RoarProject; sceneId: string; onStop: () => void; needsOk?: boolean; onOk?: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const ask = !!needsOk && hasCode(project);

  useEffect(() => {
    if (ask) return;
    const f = frame.current!;
    const add = (m: Msg) => setMessages((list) => [...list.slice(-6), m]);
    const onMessage = (e: MessageEvent) => {
      if (e.source !== f.contentWindow) return;
      const d = e.data as { roarPreview?: boolean; type?: string; kind?: Msg['kind']; text?: string } | null;
      if (!d || d.roarPreview !== true) return;
      if (d.type === 'ready') f.contentWindow!.postMessage({ roarPreview: true, type: 'play', project: structuredClone(project), scene: sceneId }, '*');
      else if (d.type === 'started') f.focus();
      else if (d.type === 'stop') onStop();
      else if (d.type === 'log' && typeof d.text === 'string') add({ kind: d.kind === 'warn' || d.kind === 'info' ? d.kind : 'error', text: d.text.slice(0, 500) });
    };
    window.addEventListener('message', onMessage);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onStop(); };
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('keydown', key);
    };
  }, [ask]);

  const three = project.game.mode === '3d';
  const physics = usesPhysics(project);
  const hash = [three && '3d', physics && 'physics'].filter(Boolean).join('-');
  return (
    <div className="play">
      <div className="play-bar">
        <span className="dot" /> Playing <b>{project.name}</b>
        <span className="safe" title="The game runs in a locked box: it cannot reach the editor, your files, your AI key or the internet."><ShieldCheck size={14} /> Safe box</span>
        <button className="stop" onClick={onStop} data-testid="stop"><Square size={14} /> Stop (Esc)</button>
      </div>
      {ask ? (
        <div className="play-ask" data-testid="play-ask">
          <ShieldCheck size={28} />
          <b>This game has Roar.js code written by someone else.</b>
          <p>It will run in a locked box that cannot reach the editor, your saved work, your AI key or the internet.
            Only play games from people you trust.</p>
          <div className="row">
            <button onClick={onStop}>Not now</button>
            <button className="play-btn" onClick={onOk} data-testid="play-ok">Play it</button>
          </div>
        </div>
      ) : (
        <iframe
          ref={frame}
          className="play-game"
          src={`./play-frame.html${hash ? `#${hash}` : ''}`}
          sandbox="allow-scripts allow-pointer-lock"
          allow="fullscreen; gamepad; xr-spatial-tracking; autoplay"
          title="Game preview"
          data-testid="play-area"
        />
      )}
      {messages.length > 0 && (
        <div className="play-console">
          {messages.map((m, i) => <div key={i} className={m.kind}>{m.text}</div>)}
        </div>
      )}
    </div>
  );
}
