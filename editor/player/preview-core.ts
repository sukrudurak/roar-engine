/**
 * The editor's Play preview runs inside a locked frame (sandboxed iframe with its own origin and no network).
 * Game code there cannot reach the editor, its saved work, the AI key or the internet. The editor sends the
 * project with postMessage; messages from Roar.js (script mistakes, warnings) go back the same way.
 */
type Play = (project: any, opts: { parent: HTMLElement; scene?: string }) => { destroy(): Promise<void> };

export function startPreview(play: Play): void {
  const box = document.getElementById('game')!;
  const send = (msg: Record<string, unknown>) => parent.postMessage({ roarPreview: true, ...msg }, '*');
  const text = (args: unknown[]) => args.map((a) => (a instanceof Error ? a.message : String(a))).join(' ');

  // Pass Roar.js messages and errors to the editor's message strip.
  for (const kind of ['error', 'warn', 'info'] as const) {
    const orig = console[kind].bind(console);
    console[kind] = (...args: unknown[]) => {
      orig(...args);
      const t = text(args);
      if (/\[Roar\.js\]/.test(t) || kind === 'error') send({ type: 'log', kind, text: t.replace('[Roar.js] ', '').slice(0, 500) });
    };
  }
  addEventListener('error', (e) => send({ type: 'log', kind: 'error', text: String(e.message).slice(0, 500) }));
  addEventListener('unhandledrejection', (e) => send({ type: 'log', kind: 'error', text: text([e.reason]).slice(0, 500) }));
  // Esc (or Ctrl+Enter) inside the game stops playing.
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) { e.preventDefault(); send({ type: 'stop' }); }
  });

  let started = false;
  addEventListener('message', (e) => {
    const d = e.data as { roarPreview?: boolean; type?: string; project?: unknown; scene?: string } | null;
    if (e.source !== parent || !d || d.roarPreview !== true || d.type !== 'play' || started) return;
    started = true;
    try {
      (window as any).roarGame = play(d.project, { parent: box, scene: d.scene });
      send({ type: 'started' });
    } catch (err) {
      send({ type: 'log', kind: 'error', text: (err as Error).message });
    }
  });
  send({ type: 'ready' });
}
