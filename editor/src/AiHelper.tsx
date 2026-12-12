/**
 * "Describe it" on the event sheet: write what should happen in plain English and Claude writes the events.
 * Uses the person's own Claude API key (Claude Console → API keys). Nothing is added until they press Add.
 */
import { useRef, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import type { GameEvent } from 'roar-engine';
import { askAi, redactKeys, MODELS, type AiResult } from './ai';
import type { Editor } from './store';

const KEY = 'roar-ai-key', MODEL = 'roar-ai-model';
const read = (k: string) => { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } };
const write = (k: string, v: string | null) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } };
// Without "Remember", the key is kept only in this page's memory: it is gone when the page closes or reloads,
// and it is never written to the browser's storage (safest on shared college computers).
let memoryKey = '';
// Older versions kept an unremembered key in the tab's storage: clear it away.
try { sessionStorage.removeItem(KEY); } catch { /* private mode */ }

/** One event as a short sentence, so learners can read what they are adding. */
function sentence(ev: GameEvent): string {
  const part = (x: any) => Object.entries(x).filter(([k]) => k !== 'type').map(([, v]) => String(v)).join(' ');
  return `When ${ev.conditions.map((c) => `${c.type} ${part(c)}`.trim()).join(' and ')} → ${ev.actions.map((a) => `${a.type} ${part(a)}`.trim()).join(', ')}`;
}

export function AiHelper({ ed }: { ed: Editor }) {
  const [open, setOpen] = useState(false);
  const [request, setRequest] = useState('');
  const [key, setKeyState] = useState(read(KEY) || memoryKey);
  const setKey = (v: string) => { memoryKey = v; setKeyState(v); };
  const [remember, setRemember] = useState(!!read(KEY));
  const [model, setModel] = useState(read(MODEL) || MODELS[0].id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<AiResult | null>(null);
  const abort = useRef<AbortController | null>(null);

  async function go() {
    setError(''); setResult(null);
    if (!key.trim()) return setError('Paste your Claude API key first (from console.anthropic.com → API keys).');
    if (!request.trim()) return setError('Write what should happen, for example: "When the player touches a coin, destroy the coin and add 1 to score".');
    write(KEY, remember ? key.trim() : null);
    memoryKey = key.trim();
    write(MODEL, model);
    setBusy(true);
    abort.current = new AbortController();
    try {
      setResult(await askAi({ key: key.trim(), model, request, project: ed.project!, scene: ed.scene!, signal: abort.current.signal }));
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError(redactKeys((e as Error).message));
    } finally {
      setBusy(false);
    }
  }

  function add() {
    if (!result) return;
    const sid = ed.scene!.id;
    ed.update((p) => {
      p.variables ??= {};
      for (const [k, v] of Object.entries(result.variables)) if (!(k in p.variables)) p.variables[k] = v;
      const sc = p.scenes.find((x) => x.id === sid)!;
      (sc.events ??= []).push(...structuredClone(result.events));
    });
    setResult(null); setRequest('');
  }

  if (!open) return <button className="small ai-open" onClick={() => setOpen(true)} data-testid="ai-open"><Sparkles size={13} /> Describe it (AI)</button>;
  return (
    <div className="ai-panel" data-testid="ai-panel">
      <div className="ai-head"><b><Sparkles size={14} /> Describe what should happen</b><button className="icon" onClick={() => { abort.current?.abort(); setOpen(false); }} title="Close"><X size={14} /></button></div>
      <textarea rows={3} value={request} onChange={(e) => setRequest(e.target.value)} placeholder="When the player touches a coin, destroy it, add 1 to score and show the score. When score reaches 5, go to the scene Win." data-testid="ai-request" />
      <div className="ai-row">
        <label className="field"><span>Your Claude API key</span><input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-…" autoComplete="off" data-testid="ai-key" /></label>
        <label className="field"><span>Model</span><select value={model} onChange={(e) => setModel(e.target.value)}>{MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
      </div>
      <label className="check"><input type="checkbox" data-testid="ai-remember" checked={remember} onChange={(e) => { setRemember(e.target.checked); if (!e.target.checked) write(KEY, null); }} /> Remember the key on this computer</label>
      {remember ? <p className="hint warn" data-testid="ai-remember-warn">The key will be saved in this browser for this website until you press <b>Forget key</b>. Anyone who uses this computer and browser can use it, and so could other pages on this same web address. Only tick this on your own computer. Games you play never see it: they run in a locked box.</p>
        : <p className="hint" data-testid="ai-memory-note">Not ticked: the key stays only in this page's memory and is gone when you close or reload the page.</p>}
      {remember && <p className="hint warn">Only on your own computer: on a shared or college computer the next person could use your key.</p>}
      <p className="hint">Your key goes only from this browser to Anthropic, and each request uses a little of your API credit. Without "Remember" it is forgotten when you close this tab. Nothing is added until you press Add.
        {key && <> <button className="link" onClick={() => { write(KEY, null); setKey(''); setRemember(false); }} data-testid="ai-forget">Forget key</button></>}
        {' '}<a href="../privacy.html" target="_blank" rel="noopener">Privacy</a></p>
      <button className="play-btn" onClick={go} disabled={busy} data-testid="ai-go">{busy ? 'Thinking…' : 'Make events'}</button>
      {error && <p className="error-text">{error}</p>}
      {result && (
        <div className="ai-result" data-testid="ai-result">
          {result.note && <p className="hint">💬 {result.note}</p>}
          {result.events.map((ev) => <div key={ev.id} className="ai-ev"><b>{ev.comment ?? 'Event'}</b><span>{sentence(ev)}</span></div>)}
          {Object.keys(result.variables).length > 0 && <p className="hint">New variables: {Object.entries(result.variables).map(([k, v]) => `${k} = ${v}`).join(', ')}</p>}
          {result.dropped.length > 0 && <details><summary>{result.dropped.length} part(s) left out</summary><ul>{result.dropped.map((d, i) => <li key={i}>{d}</li>)}</ul></details>}
          <div className="ai-row">
            <button className="play-btn" onClick={add} disabled={!result.events.length} data-testid="ai-add">Add {result.events.length} event{result.events.length === 1 ? '' : 's'}</button>
            <button onClick={() => setResult(null)}>Discard</button>
          </div>
        </div>
      )}
    </div>
  );
}
