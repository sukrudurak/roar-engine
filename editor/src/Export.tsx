/**
 * Export: turn the project into something people can play.
 * - Web game (.zip): upload to itch.io, GitHub Pages, any website — or double-click index.html.
 *   Optionally an installable app (PWA): add it to a phone's home screen, plays offline.
 * - One HTML file: everything in one file, easy to email or share.
 * - Games websites: ready packs for itch.io, Poki and CrazyGames (with their SDKs and advert breaks).
 * - Embed code: put your hosted game inside another web page.
 * Every download shows its name, size and what is inside first.
 */
import { useEffect, useMemo, useState } from 'react';
import { Download, FileCode2, Package, Smartphone, X, Code2, TabletSmartphone, GraduationCap, Monitor, Boxes, Gamepad2 } from 'lucide-react';
import { strToU8, zipSync } from 'fflate';
import type { RoarProject } from 'roar-engine';
import { MobileExport } from './MobileGuide';
import { ScormExport } from './ScormExport';
import { DesktopExport } from './DesktopExport';
import { UnityExport } from './UnityExport';
import { SitesExport } from './SitesExport';

type Kind = 'zip' | 'html' | 'sites' | 'mobile' | 'desktop' | 'scorm' | 'unity' | 'embed';

const slug = (s: string) => s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'game';
const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
/** Keep "</script" inside a script from ending it early. */
const safeScript = (s: string) => s.replace(/<\/script/gi, '<\\/script');

const usesPhysics = (p: RoarProject) => p.scenes.some((s) => s.objects.some((o) => o.physics));

/** A simple app icon: the game's colour with its first letter. */
async function makeIcon(p: RoarProject, size: number): Promise<Uint8Array> {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, p.game.background || '#14141f');
  grad.addColorStop(1, '#f65602');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  g.fillStyle = '#ffffff';
  g.font = `800 ${Math.round(size * 0.55)}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText((p.name.trim()[0] || 'R').toUpperCase(), size / 2, size / 2 + size * 0.04);
  const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

function page(p: RoarProject, opts: { scripts: string; pwa: boolean }): string {
  const title = esc(p.name || 'Roar game');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">
<title>${title}</title>
<meta name="generator" content="Roar Engine">
<meta name="theme-color" content="${esc(p.game.background || '#14141f')}">
${opts.pwa ? '<link rel="manifest" href="manifest.webmanifest">\n<link rel="icon" href="icon-192.png">\n<link rel="apple-touch-icon" href="icon-192.png">\n<meta name="apple-mobile-web-app-capable" content="yes">' : ''}
<style>
  html, body { margin: 0; height: 100%; background: #000; overflow: hidden; }
  #game { width: 100vw; height: 100vh; display: flex; align-items: center; justify-content: center; color: #fff; font: 16px system-ui, sans-serif; }
</style>
</head>
<body>
<div id="game"></div>
${opts.scripts}
${opts.pwa ? `<script>if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js');</script>` : ''}
</body>
</html>
`;
}

function serviceWorker(files: string[], version: string): string {
  return `// Keeps the game working offline after the first visit.
const CACHE = 'roar-game-${version}';
const FILES = ${JSON.stringify(files)};
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request))));
`;
}

function readme(p: RoarProject, pwa: boolean): string {
  return `${p.name}
Made with Roar Engine — https://github.com/sukrudurak/roar-engine

PLAY IT
  Double-click index.html. It opens in your web browser.

PUT IT ONLINE (free)
  itch.io:        New project → Kind of project: HTML → upload this .zip → tick "This file will be played in the browser".
  GitHub Pages:   Put these files in a repository → Settings → Pages → deploy from the main branch.
  Any website:    Upload all the files into one folder.
${pwa ? `
INSTALL IT LIKE AN APP (needs it to be online, on https)
  Phone:   open the web address → Share / menu → "Add to Home Screen".
  Computer: the install button in the browser's address bar.
  After the first visit it also plays offline.
` : ''}
FILES
  index.html     the page
  project.js     your game (scenes, objects, events, scripts, pictures, sounds)
  roar-player.js the Roar engine that plays it
  LICENSES.txt   licences of the open-source code inside
`;
}

export function ExportDialog({ project, onClose }: { project: RoarProject; onClose: () => void }) {
  if (project.game.mode === '3d') {
    return (
      <div className="modal-back" onClick={onClose}>
        <div className="modal" onClick={(e) => e.stopPropagation()} data-testid="export-3d">
          <div className="modal-head"><b>Export</b><button className="icon" onClick={onClose} title="Close">×</button></div>
          <p className="hint">Exporting 3D games (web, phone and desktop) is coming in the next update. Until then, press <b>Save</b>
            to keep the project file, and play it with <code>playProject3D</code> from <code>roar-engine/3d</code>.</p>
        </div>
      </div>
    );
  }
  return <ExportDialog2D project={project} onClose={onClose} />;
}

function ExportDialog2D({ project, onClose }: { project: RoarProject; onClose: () => void }) {
  const [kind, setKind] = useState<Kind>('zip');
  const [pwa, setPwa] = useState(true);
  const [player, setPlayer] = useState<string | null>(null);
  const [licences, setLicences] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [embedUrl, setEmbedUrl] = useState('https://YOUR-NAME.itch.io/YOUR-GAME');
  const physics = usesPhysics(project);
  const name = slug(project.name);
  const projectJs = useMemo(() => `/* ${project.name} — made with Roar Engine */\nwindow.ROAR_PROJECT = ${JSON.stringify(project)};\n`, [project]);

  useEffect(() => {
    const file = physics ? 'roar-player-physics.js' : 'roar-player.js';
    Promise.all([fetch(`./player/${file}`).then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.statusText)))), fetch('./player/LICENSES.txt').then((r) => r.text())])
      .then(([p, l]) => { setPlayer(p); setLicences(l); })
      .catch(() => setError('The Roar player could not be loaded. Check your internet connection and try again.'));
  }, [physics]);

  const htmlSize = player ? player.length + projectJs.length + 2000 : 0;
  const zipList: [string, number][] = player
    ? [['index.html', 1500], ['project.js', projectJs.length], ['roar-player.js', player.length], ['LICENSES.txt', licences.length], ['README.txt', 1200], ...(pwa ? ([['manifest.webmanifest', 400], ['sw.js', 900], ['icon-192.png', 8000], ['icon-512.png', 30000]] as [string, number][]) : [])]
    : [];

  async function download() {
    if (!player) return;
    setBusy(true);
    try {
      let blob: Blob, file: string;
      if (kind === 'html') {
        const scripts = `<script>\n${safeScript(projectJs)}</script>\n<script>\n${safeScript(player)}</script>\n<!--\n${licences.replace(/--/g, '- -')}\n-->`;
        blob = new Blob([page(project, { scripts, pwa: false })], { type: 'text/html' });
        file = `${name}.html`;
      } else {
        const scripts = '<script src="project.js"></script>\n<script src="roar-player.js"></script>';
        const files: Record<string, Uint8Array> = {
          'index.html': strToU8(page(project, { scripts, pwa })),
          'project.js': strToU8(projectJs),
          'roar-player.js': strToU8(player),
          'LICENSES.txt': strToU8(licences),
          'README.txt': strToU8(readme(project, pwa)),
        };
        if (pwa) {
          files['icon-192.png'] = await makeIcon(project, 192);
          files['icon-512.png'] = await makeIcon(project, 512);
          files['manifest.webmanifest'] = strToU8(JSON.stringify({
            name: project.name, short_name: project.name.slice(0, 12), start_url: './', display: 'fullscreen',
            orientation: project.game.width >= project.game.height ? 'landscape' : 'portrait',
            background_color: '#000000', theme_color: project.game.background || '#14141f',
            icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png' }],
          }, null, 2));
          files['sw.js'] = strToU8(serviceWorker(['./', 'index.html', 'project.js', 'roar-player.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'], Date.now().toString(36)));
        }
        const zipped = zipSync({ [name]: files }, { level: 6 });
        blob = new Blob([zipped], { type: 'application/zip' });
        file = `${name}-web.zip`;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = file;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } finally {
      setBusy(false);
    }
  }

  const embed = `<iframe src="${embedUrl}" width="${project.game.width}" height="${project.game.height}" style="border:0; max-width:100%; aspect-ratio:${project.game.width}/${project.game.height}; height:auto" allow="fullscreen; autoplay; gamepad" allowfullscreen title="${esc(project.name)}"></iframe>`;

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} data-testid="export-dialog">
        <div className="modal-head"><b>Export “{project.name}”</b><button className="icon" onClick={onClose} title="Close"><X size={16} /></button></div>
        <div className="export-kinds">
          <button className={kind === 'zip' ? 'on' : ''} onClick={() => setKind('zip')} data-testid="kind-zip"><Package size={18} /> Web game (.zip)<small>itch.io, any website, offline</small></button>
          <button className={kind === 'html' ? 'on' : ''} onClick={() => setKind('html')} data-testid="kind-html"><FileCode2 size={18} /> One HTML file<small>easy to email or share</small></button>
          <button className={kind === 'sites' ? 'on' : ''} onClick={() => setKind('sites')} data-testid="kind-sites"><Gamepad2 size={18} /> Games websites<small>itch.io, Poki, CrazyGames</small></button>
          <button className={kind === 'mobile' ? 'on' : ''} onClick={() => setKind('mobile')} data-testid="kind-mobile"><TabletSmartphone size={18} /> Phone app<small>Android and iPhone, with a guide</small></button>
          <button className={kind === 'desktop' ? 'on' : ''} onClick={() => setKind('desktop')} data-testid="kind-desktop"><Monitor size={18} /> Desktop app<small>Windows, Mac and Linux</small></button>
          <button className={kind === 'scorm' ? 'on' : ''} onClick={() => setKind('scorm')} data-testid="kind-scorm"><GraduationCap size={18} /> Moodle (SCORM)<small>scores to the gradebook</small></button>
          <button className={kind === 'unity' ? 'on' : ''} onClick={() => setKind('unity')} data-testid="kind-unity"><Boxes size={18} /> Unity starter<small>from Roar.js to C#</small></button>
          <button className={kind === 'embed' ? 'on' : ''} onClick={() => setKind('embed')} data-testid="kind-embed"><Code2 size={18} /> Embed code<small>put it on another page</small></button>
        </div>

        {error && <p className="error-text">{error}</p>}

        {kind === 'zip' && (
          <>
            <label className="check"><input type="checkbox" checked={pwa} onChange={(e) => setPwa(e.target.checked)} /> <Smartphone size={14} /> Installable app (PWA): add to a phone's home screen and play offline — free, no app store</label>
            <div className="inside">
              <b>What is inside?</b>
              <ul>{zipList.map(([f, n]) => <li key={f}><code>{name}/{f}</code><span>{f.endsWith('.png') || f === 'index.html' || f === 'README.txt' || f.endsWith('webmanifest') || f === 'sw.js' ? '' : kb(n)}</span></li>)}</ul>
              <p className="hint">Only game files for a web browser: no programs that install themselves on a computer. {physics ? 'Includes the physics engine because your game uses physics.' : 'No physics in this game, so the player stays small.'}</p>
            </div>
          </>
        )}
        {kind === 'html' && (
          <div className="inside">
            <b>What is inside?</b>
            <p>One file, <code>{name}.html</code> (about {kb(htmlSize)}): your game, the Roar player and the licences. Double-click it to play.</p>
          </div>
        )}
        {kind === 'sites' && <SitesExport project={project} player={player} licences={licences} />}
        {kind === 'mobile' && <MobileExport project={project} player={player} licences={licences} />}
        {kind === 'desktop' && <DesktopExport project={project} player={player} licences={licences} />}
        {kind === 'scorm' && <ScormExport project={project} player={player} licences={licences} />}
        {kind === 'unity' && <UnityExport project={project} />}
        {kind === 'embed' && (
          <div className="inside">
            <p>First put the Web game online (for example on itch.io or GitHub Pages). Then paste its address here and copy the code into another page.</p>
            <label className="field wide"><span>Address of your game</span><input value={embedUrl} onChange={(e) => setEmbedUrl(e.target.value)} /></label>
            <textarea className="embed-code" readOnly value={embed} rows={4} onFocus={(e) => e.target.select()} />
            <button onClick={() => void navigator.clipboard?.writeText(embed)}>Copy code</button>
          </div>
        )}

        {(kind === 'zip' || kind === 'html') && (
          <div className="modal-foot">
            <span className="hint">{player ? (kind === 'zip' ? `${name}-web.zip` : `${name}.html`) : 'Preparing the Roar player…'}</span>
            <button className="play-btn" disabled={!player || busy} onClick={() => void download()} data-testid="export-download"><Download size={16} /> {busy ? 'Making…' : 'Download'}</button>
          </div>
        )}
      </div>
    </div>
  );
}
