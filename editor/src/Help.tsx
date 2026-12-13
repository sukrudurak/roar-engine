/**
 * Help: a welcome card the first time someone opens the editor, and a Help window (the ? button or the ? key)
 * with where to start, the guides, keyboard shortcuts and where your work is kept.
 */
import { BookOpen, Box, Gamepad2, Keyboard, ShieldCheck, Sparkles, X } from 'lucide-react';
import { useDialog } from './dialog';

const GUIDE = 'https://github.com/sukrudurak/roar-engine/blob/main/docs/guides/';
const SEEN = 'roar-editor-welcomed';

/** Show the welcome card only the first time (on this computer). */
export function firstVisit(): boolean {
  try {
    if (localStorage.getItem(SEEN)) return false;
    localStorage.setItem(SEEN, '1');
    return true;
  } catch {
    return false;
  }
}

const KEYS: [string, string][] = [
  ['Ctrl + Enter', 'Play / stop'],
  ['Esc', 'Stop playing, or let go of the selection'],
  ['Ctrl + S', 'Save the project file'],
  ['Ctrl + Z / Ctrl + Y', 'Undo / redo'],
  ['Ctrl + D', 'Copy the selected object'],
  ['Delete or Backspace', 'Delete the selected object'],
  ['Arrow keys', 'Nudge the selected object (Shift: bigger steps)'],
  ['?', 'This help'],
];
const KEYS_2D: [string, string][] = [
  ['Scroll', 'Zoom the view'],
  ['Right-drag or Space + drag', 'Slide the view'],
  ['Drag the corner handle', 'Resize'],
];
const KEYS_3D: [string, string][] = [
  ['Drag empty space', 'Look round'],
  ['Scroll', 'Zoom'],
  ['W / E / R', 'Move / turn / size handles'],
  ['Up and down arrows', 'Move away and nearer (z)'],
];

export function HelpDialog({ welcome, onClose, onNew }: { welcome: boolean; onClose: () => void; onNew: () => void }) {
  const table = (rows: [string, string][]) => (
    <table className="keys"><tbody>{rows.map(([k, v]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{v}</td></tr>)}</tbody></table>
  );
  const dialog = useDialog(onClose);
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal help" ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="help-title" onClick={(e) => e.stopPropagation()} data-testid={welcome ? 'welcome' : 'help'}>
        <div className="modal-head">
          <h2 id="help-title">{welcome ? 'Welcome to Roar Engine' : 'Help'}</h2>
          <button className="icon" onClick={onClose} title="Close" aria-label="Close"><X size={18} /></button>
        </div>
        {welcome && <p className="lead">Make 2D and 3D games in your browser — with events (no code) or Roar.js scripts. There is an example game open already: press <b>Play</b> to try it.</p>}

        <div className="help-start">
          <button className="help-card" onClick={() => { onClose(); onNew(); }} data-testid="help-new">
            <Gamepad2 size={22} /><b>Start a game</b><span>Pick a ready 2D or 3D game to change, or start empty.</span>
          </button>
          <a className="help-card" href={`${GUIDE}FIRST-GAME-2D.md`} target="_blank" rel="noopener">
            <BookOpen size={22} /><b>Your first 2D game</b><span>Run, jump and collect a coin. 10 minutes, no code.</span>
          </a>
          <a className="help-card" href={`${GUIDE}FIRST-GAME-3D.md`} target="_blank" rel="noopener">
            <Box size={22} /><b>Your first 3D game</b><span>Drop a ball with physics and catch it. 10 minutes, no code.</span>
          </a>
        </div>

        {!welcome && (
          <>
            <h3><Keyboard size={15} /> Keyboard</h3>
            <div className="help-keys">
              <div>{table(KEYS)}</div>
              <div><b className="muted">2D view</b>{table(KEYS_2D)}<b className="muted">3D view</b>{table(KEYS_3D)}</div>
            </div>
            <h3><Sparkles size={15} /> Good to know</h3>
            <ul className="help-list">
              <li><b>Events</b> (the Events tab) make things happen without code: <i>When</i> something is true → <i>Do</i> something. <b>Describe it (AI)</b> can write them from a sentence.</li>
              <li>Every object and scene has a <b>Script</b> box for Roar.js code. See the <a href="../api/" target="_blank" rel="noopener">API reference</a>.</li>
              <li>In 2D, y goes <b>down</b> and sizes are in pixels. In 3D, y goes <b>up</b> and sizes are in metres.</li>
              <li><b>Export</b> makes a game anyone can play: a web page, one HTML file, a phone or desktop app, or a Moodle activity.</li>
            </ul>
          </>
        )}

        <h3><ShieldCheck size={15} /> Your work</h3>
        <p className="hint">Your project saves itself in this browser on this computer. Press <b>Save</b> to download the
          file to keep it safe or move it to another computer, and <b>Open</b> to load it again.
          Roar collects nothing — see <a href="../privacy.html" target="_blank" rel="noopener">Privacy</a>.
          Something wrong? <a href="https://github.com/sukrudurak/roar-engine/issues/new/choose" target="_blank" rel="noopener">Tell us</a>.</p>

        {welcome && <div className="modal-foot"><span className="hint">The <b>?</b> button (top right) opens help at any time.</span><button className="play-btn" onClick={onClose} data-testid="welcome-close">Let me look round</button></div>}
      </div>
    </div>
  );
}
