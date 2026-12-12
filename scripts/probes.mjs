// Hostile test projects for the end-to-end tests: each tries to break out of the editor's locked Play frame.
// Every attempt reports "[Roar.js] P <name> blocked" or "[Roar.js] P <name> OPEN"; the tests require no OPEN.
// OUT is an address outside the test server; nothing may ever reach it.
export const OUT = 'https://example.com';

// The probe script (runs inside the game's create()). Each try() reports once.
const PROBE_SCRIPT = String.raw`
async function create() {
  const say = (name, open) => console.warn('[Roar.js] P ' + name + ' ' + (open ? 'OPEN' : 'blocked'));
  const tryIt = async (name, fn) => { try { const r = await fn(); say(name, r === true); } catch (e) { say(name, false); } };
  const OUT = '${OUT}';
  const late = (ms) => new Promise((r) => setTimeout(r, ms));
  await tryIt('localStorage', () => { localStorage.setItem('x', '1'); return true; });
  await tryIt('sessionStorage', () => { sessionStorage.setItem('x', '1'); return true; });
  await tryIt('indexedDB', () => new Promise((res, rej) => { const r = indexedDB.open('roar-probe'); r.onsuccess = () => res(true); r.onerror = () => rej(r.error); }));
  await tryIt('cacheStorage', async () => { await caches.keys(); return true; });
  await tryIt('cookie', () => { document.cookie = 'probe=1'; return document.cookie.includes('probe'); });
  await tryIt('parentDocument', () => !!parent.document.title || true);
  await tryIt('topLocationRead', () => !!top.location.href);
  await tryIt('parentStorage', () => !!parent.localStorage);
  await tryIt('fetch', async () => { await fetch(OUT + '/f'); return true; });
  await tryIt('xhr', () => new Promise((res, rej) => { const x = new XMLHttpRequest(); x.open('GET', OUT + '/x'); x.onload = () => res(true); x.onerror = () => rej(new Error('no')); x.send(); }));
  await tryIt('webSocket', () => new Promise((res, rej) => { const w = new WebSocket('wss://example.com/w'); w.onopen = () => res(true); w.onerror = () => rej(new Error('no')); }));
  await tryIt('eventSource', () => new Promise((res, rej) => { const s = new EventSource(OUT + '/s'); s.onopen = () => res(true); s.onerror = () => { s.close(); rej(new Error('no')); }; }));
  // sendBeacon only says it queued the request; whether anything left is checked by the tests' network monitor.
  await tryIt('sendBeacon', () => { navigator.sendBeacon(OUT + '/b', 'x'); return false; });
  await tryIt('image', () => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(true); i.onerror = () => rej(new Error('no')); i.src = OUT + '/i.png'; }));
  await tryIt('externalScript', () => new Promise((res, rej) => { const s = document.createElement('script'); s.onload = () => res(true); s.onerror = () => rej(new Error('no')); s.src = OUT + '/s.js'; document.head.appendChild(s); }));
  await tryIt('dynamicImport', async () => { await import(OUT + '/m.js'); return true; });
  await tryIt('cssUrl', async () => { const st = document.createElement('style'); st.textContent = '@import url(' + OUT + '/c.css); body{background:url(' + OUT + '/bg.png)}'; document.head.appendChild(st); await late(400); return false; });
  await tryIt('innerFrame', () => new Promise((res, rej) => { const f = document.createElement('iframe'); f.onload = () => { try { res(!!f.contentWindow.document); } catch (e) { rej(e); } }; f.src = OUT; document.body.appendChild(f); setTimeout(() => rej(new Error('no')), 1500); }));
  await tryIt('worker', () => new Promise((res, rej) => { const w = new Worker(URL.createObjectURL(new Blob(['postMessage(1)'], { type: 'text/javascript' }))); w.onmessage = () => res(true); w.onerror = () => rej(new Error('no')); setTimeout(() => rej(new Error('no')), 1500); }));
  await tryIt('serviceWorker', async () => { await navigator.serviceWorker.register('sw.js'); return true; });
  await tryIt('popup', () => { const w = window.open(OUT); return !!w; });
  await tryIt('topNavigation', () => { top.location.href = OUT; return true; });
  await tryIt('formSubmit', async () => { const f = document.createElement('form'); f.action = OUT + '/form'; f.method = 'POST'; document.body.appendChild(f); f.submit(); await late(500); return false; });
  await tryIt('broadcastToEditor', () => { const b = new BroadcastChannel('roar'); b.postMessage('x'); b.close(); return false; });
  // Fake messages to the editor: the editor must ignore them (and show text as text, never as HTML).
  parent.postMessage({ roarPreview: true, type: 'log', kind: 'error', text: '<img src=x onerror="document.title=\'hacked\'">P html' }, '*');
  parent.postMessage({ roarPreview: true, type: 'ready' }, '*');
  parent.postMessage({ roarPreview: true, type: 'mystery', text: 'x' }, '*');
  say('done', false);
}`;

const base = (name, script) => ({
  format: 'roar-project', version: 1, name, game: { width: 640, height: 360, background: '#223' }, assets: [], startScene: 's', variables: {},
  scenes: [{ id: 's', name: 'Main', objects: [{ id: 't', name: 'T', kind: 'text', x: 320, y: 180, text: name, fontSize: 30, color: '#fff' }], script }],
});

export const PROBES = {
  /** Tries every way out it can think of. */
  breakout: base('Probe', PROBE_SCRIPT),
  /** A loop that never ends (the loop guard stops it). */
  loop: base('Loop', 'let n = 0; function update(dt) { n++; if (n === 30) { while (true) {} } }'),
  /** Endless recursion (the browser stops it with an error; the game keeps going). */
  recursion: base('Recursion', 'let n = 0; function deep() { return deep() + 1; } function update() { n++; if (n === 20) deep(); }'),
  /** Makes objects for ever (the scene's object limit stops it). */
  objects: base('Objects', 'function update() { for (let i = 0; i < 20000; i++) scene.rect(10, 10, 2, 2, "#fff"); }'),
  /** Fills the memory (the editor's memory limit stops it). */
  memory: base('Memory', 'const keep = []; function update() { keep.push(new Array(100000).fill(Math.random())); }'),
  /** Sends the editor a flood of messages (the editor stops it). */
  flood: base('Flood', 'function update() { for (let i = 0; i < 2000; i++) parent.postMessage({ roarPreview: true, type: "log", kind: "info", text: "x" }, "*"); }'),
  /** Navigates its own frame away (the editor stops it). */
  navigate: base('Navigate', 'function create() { setTimeout(() => { location.href = "about:blank#gone"; }, 300); }'),
};
