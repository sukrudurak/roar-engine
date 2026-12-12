/**
 * The editor's Play preview runs inside a locked frame (sandboxed iframe with its own origin and no network).
 * Game code there cannot reach the editor, its saved work, the AI key or the internet. The editor sends the
 * project with postMessage; messages from Roar.js (script mistakes, warnings) go back the same way.
 */
type Play = (project: any, opts: { parent: HTMLElement; scene?: string }) => { destroy(): Promise<void> };

export function startPreview(play: Play): void {
  const box = document.getElementById('game')!;
  const send = (msg: Record<string, unknown>) => parent.postMessage({ roarPreview: true, ...msg }, '*');
  // At most 20 messages a second reach the editor's message strip; the rest are counted and summarised.
  let budget = 20, hidden = 0;
  setInterval(() => {
    if (hidden) { send({ type: 'log', kind: 'warn', text: `${hidden} more message${hidden === 1 ? '' : 's'} hidden (too many at once).` }); hidden = 0; }
    budget = 20;
  }, 1000);
  const log = (kind: string, t: string) => { if (budget-- > 0) send({ type: 'log', kind, text: t.slice(0, 500) }); else hidden++; };
  // A heartbeat four times a second, with memory use where the browser tells it (Chromium), so the editor can
  // stop a game that uses too much memory.
  setInterval(() => {
    const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    send({ type: 'alive', heapMB: mem ? Math.round(mem.usedJSHeapSize / 1048576) : null });
  }, 250);
  const text = (args: unknown[]) => args.map((a) => (a instanceof Error ? a.message : String(a))).join(' ');

  // Pass Roar.js messages and errors to the editor's message strip.
  for (const kind of ['error', 'warn', 'info'] as const) {
    const orig = console[kind].bind(console);
    console[kind] = (...args: unknown[]) => {
      orig(...args);
      const t = text(args);
      if (/\[Roar\.js\]/.test(t) || kind === 'error') log(kind, t.replace('[Roar.js] ', ''));
    };
  }
  addEventListener('error', (e) => log('error', String(e.message)));
  addEventListener('unhandledrejection', (e) => log('error', text([e.reason])));
  // Esc (or Ctrl+Enter) inside the game stops playing.
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) { e.preventDefault(); send({ type: 'stop' }); }
  });

  let started = false, ended = false;
  addEventListener('message', (e) => {
    const d = e.data as { roarPreview?: boolean; type?: string; project?: unknown; scene?: string } | null;
    if (e.source !== parent || !d || d.roarPreview !== true) return;
    // Stop: free the game's graphics, physics and sounds now, then tell the editor it can close the frame.
    if (d.type === 'end') {
      if (ended) return;
      ended = true;
      const game = (window as any).roarGame as { destroy?: () => Promise<void> } | undefined;
      Promise.resolve(game?.destroy?.()).catch(() => undefined).finally(() => send({ type: 'ended' }));
      return;
    }
    if (d.type !== 'play' || started || ended) return;
    started = true;
    try {
      (window as any).roarGame = play(d.project, { parent: box, scene: d.scene });
      send({ type: 'started' });
    } catch (err) {
      log('error', (err as Error).message);
    }
  });
  send({ type: 'ready' });
}
