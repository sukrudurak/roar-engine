/**
 * A small code box for Roar.js scripts: dark theme, coloured words and line numbers,
 * like a code editor. Tab adds two spaces.
 */
import { useRef } from 'react';

const KEYWORDS = new Set('function return const let var if else for while of in new await async true false null undefined this break continue typeof'.split(' '));
const ROAR = new Set('self scene input game find findAll goTo asset'.split(' '));

function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Colour JavaScript: comments, strings, numbers, keywords, Roar words and function names. */
export function highlight(code: string): string {
  const re = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)/g;
  let out = '';
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    out += esc(code.slice(last, m.index));
    const [t, com, str, num, word] = m;
    if (com) out += `<span class="tk-com">${esc(t)}</span>`;
    else if (str) out += `<span class="tk-str">${esc(t)}</span>`;
    else if (num) out += `<span class="tk-num">${t}</span>`;
    else if (word && KEYWORDS.has(word)) out += `<span class="tk-key">${t}</span>`;
    else if (word && ROAR.has(word)) out += `<span class="tk-roar">${t}</span>`;
    else if (word && code[re.lastIndex] === '(') out += `<span class="tk-fn">${t}</span>`;
    else out += `<span class="tk-var">${esc(t)}</span>`;
    last = re.lastIndex;
  }
  return out + esc(code.slice(last)) + '\n';
}

export function CodeBox({ value, onChange, placeholder, onInsertExample }: { value: string; onChange: (v: string) => void; placeholder?: string; onInsertExample?: () => void }) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const pre = useRef<HTMLPreElement>(null);
  const nums = useRef<HTMLDivElement>(null);
  const lines = Math.max(value.split('\n').length, 6);

  const sync = () => {
    if (pre.current && ta.current) {
      pre.current.scrollTop = ta.current.scrollTop;
      pre.current.scrollLeft = ta.current.scrollLeft;
    }
    if (nums.current && ta.current) nums.current.scrollTop = ta.current.scrollTop;
  };

  const key = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const t = e.currentTarget, s = t.selectionStart, en = t.selectionEnd;
      const next = value.slice(0, s) + '  ' + value.slice(en);
      onChange(next);
      requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = s + 2; });
    }
    e.stopPropagation(); // typing must not trigger editor shortcuts
  };

  return (
    <div className="codebox">
      {!value && onInsertExample && (
        <button className="small" onClick={onInsertExample}>Start a script</button>
      )}
      {(value || !onInsertExample) && (
        <div className="code-wrap">
          <div className="code-nums" ref={nums}>{Array.from({ length: lines }, (_, i) => <div key={i}>{i + 1}</div>)}</div>
          <div className="code-area">
            <pre ref={pre} aria-hidden dangerouslySetInnerHTML={{ __html: highlight(value) }} />
            <textarea
              ref={ta}
              spellCheck={false}
              value={value}
              placeholder={placeholder}
              onChange={(e) => onChange(e.target.value)}
              onScroll={sync}
              onKeyDown={key}
              data-testid="script"
            />
          </div>
        </div>
      )}
    </div>
  );
}
