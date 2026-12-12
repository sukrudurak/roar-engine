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

/** Limits for a game in the Play frame (the window value lets the browser tests use small limits). */
const limits = () => ({
  heapMB: (window as { __roarHeapLimitMB?: number }).__roarHeapLimitMB ?? 1500,
  messagesPerSecond: 300,
  silentSeconds: 6,
});

/** Does the game need the physics engine (an object with physics, or a script that starts it)? */
export const usesPhysics = (p: RoarProject) => p.scenes.some((s) => /\bphysics\s*\(/.test(s.script ?? '') || s.objects.some((o) => (p.game.mode === '3d' ? !!o.body : !!o.physics) || /\bphysics\s*\(/.test(o.script ?? '')));

/** Does the project carry Roar.js code (object or scene scripts)? */
export const hasCode = (p: RoarProject) => p.scenes.some((s) => !!s.script?.trim() || s.objects.some((o) => !!o.script?.trim()));

export function PlayOverlay({ project, sceneId, onStop, needsOk, onOk }: { project: RoarProject; sceneId: string; onStop: () => void; needsOk?: boolean; onOk?: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [stopped, setStopped] = useState('');
  const [quiet, setQuiet] = useState(false);
  const ask = !!needsOk && hasCode(project);
  // Stop: ask the game in the frame to free its graphics and sounds first (some browsers, such as Firefox, only
  // free a removed frame's graphics much later), then close the frame. A game that does not answer quickly
  // is closed anyway.
  const ending = useRef<(() => void) | null>(null);
  const stop = () => {
    const w = frame.current?.contentWindow;
    if (!w || ending.current) { if (!w) onStop(); return; }
    let done = false;
    const finish = () => { if (done) return; done = true; ending.current = null; onStop(); };
    ending.current = finish;
    try { w.postMessage({ roarPreview: true, type: 'end' }, '*'); } catch { finish(); return; }
    setTimeout(finish, 400);
  };

  useEffect(() => {
    if (ask) return;
    const f = frame.current!;
    const L = limits();
    const add = (m: Msg) => setMessages((list) => [...list.slice(-6), m]);
    let sent = false, count = 0, loads = 0, lastAlive = performance.now(), halted = false;
    /** Stop the game for a reason the learner can read; the frame is removed, which ends everything in it. */
    const halt = (why: string) => {
      if (halted) return;
      halted = true;
      f.src = 'about:blank'; // unloads the game page, which ends everything running in it
      f.style.visibility = 'hidden';
      setStopped(why);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source !== f.contentWindow || halted) return;
      // A flood of messages is stopped (a game cannot slow the editor down this way).
      if (++count > L.messagesPerSecond) { halt('The game sent too many messages to the editor, so Roar stopped it.'); return; }
      const d = e.data as { roarPreview?: unknown; type?: unknown; kind?: unknown; text?: unknown; heapMB?: unknown } | null;
      if (!d || typeof d !== 'object' || d.roarPreview !== true || typeof d.type !== 'string') return;
      switch (d.type) {
        case 'ready':
          // Only once: the project is sent to the frame a single time.
          if (!sent) { sent = true; f.contentWindow!.postMessage({ roarPreview: true, type: 'play', project: structuredClone(project), scene: sceneId }, '*'); }
          break;
        case 'started': f.focus(); break;
        case 'stop': stop(); break;
        case 'ended': ending.current?.(); break;
        case 'alive':
          lastAlive = performance.now();
          setQuiet(false);
          if (typeof d.heapMB === 'number' && d.heapMB > L.heapMB) halt(`The game used more than ${L.heapMB} MB of memory, so Roar stopped it. Check for objects or lists that keep growing.`);
          break;
        case 'log':
          if (typeof d.text === 'string') add({ kind: d.kind === 'warn' || d.kind === 'info' ? d.kind : 'error', text: d.text.slice(0, 500) });
          break;
        default: // anything else is ignored
      }
    };
    // The frame may load its page once; a second load means the game tried to open another page.
    const onLoad = () => { if (++loads > 1) halt('The game tried to open another page, so Roar stopped it.'); };
    f.addEventListener('load', onLoad);
    const tick = setInterval(() => {
      count = 0;
      if (sent && performance.now() - lastAlive > L.silentSeconds * 1000) setQuiet(true);
    }, 1000);
    window.addEventListener('message', onMessage);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') stop(); };
    window.addEventListener('keydown', key);
    return () => {
      clearInterval(tick);
      f.removeEventListener('load', onLoad);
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
        <button className="stop" onClick={stop} data-testid="stop"><Square size={14} /> Stop (Esc)</button>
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
      {stopped && <div className="play-stopped" role="alert" data-testid="play-stopped"><b>Stopped.</b> {stopped}</div>}
      {quiet && !stopped && <div className="play-stopped" role="alert" data-testid="play-quiet">The game is not responding. Press <b>Stop</b> to end it.</div>}
      {messages.length > 0 && (
        <div className="play-console">
          {messages.map((m, i) => <div key={i} className={m.kind}>{m.text}</div>)}
        </div>
      )}
    </div>
  );
}
