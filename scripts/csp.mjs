// Content Security Policy for the built pages: what each page may load and contact. Added at build time only
// (the Vite dev server needs inline scripts). Game code in the editor's Play runs in play-frame.html, which has
// its own, stricter policy with no network at all.
const BASE = {
  'default-src': ["'self'"],
  'script-src': ["'self'", "'wasm-unsafe-eval'"],
  'style-src': ["'self'", "'unsafe-inline'"],
  'img-src': ["'self'", 'data:', 'blob:'],
  'media-src': ["'self'", 'data:', 'blob:'],
  'font-src': ["'self'", 'data:'],
  'connect-src': ["'self'", 'data:', 'blob:'],
  'worker-src': ["'self'", 'blob:'],
  'frame-src': ["'self'"],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'none'"],
};

export function policy(extra = {}) {
  const p = structuredClone(BASE);
  for (const [k, v] of Object.entries(extra)) p[k] = [...(p[k] ?? []), ...v];
  return Object.entries(p).map(([k, v]) => `${k} ${v.join(' ')}`).join('; ');
}

/** A Vite plugin that puts the policy into every built HTML page (`extraFor(file)` adds per-page sources). */
export function cspPlugin(extraFor = () => ({})) {
  return {
    name: 'roar-csp',
    apply: 'build',
    transformIndexHtml(html, ctx) {
      if (html.includes('Content-Security-Policy')) return html; // pages with their own policy keep it
      const meta = `<meta http-equiv="Content-Security-Policy" content="${policy(extraFor(ctx.filename))}">`;
      return html.replace(/<meta charset="utf-8"\s*\/?>/i, (m) => `${m}\n  ${meta}`);
    },
  };
}
