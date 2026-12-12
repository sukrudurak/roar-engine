/**
 * Export → Games websites: a ready pack for itch.io, Poki or CrazyGames, checked against each website's limits.
 */
import { useMemo, useState } from 'react';
import { Download, CheckCircle2, AlertTriangle } from 'lucide-react';
import { strToU8, zipSync } from 'fflate';
import type { RoarProject } from 'roar-engine';
import { SITES, siteFiles, type Site } from './portals';
import { slugify } from './mobile';

const size = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function SitesExport({ project, player, licences }: { project: RoarProject; player: string | null; licences: string }) {
  const [site, setSite] = useState<Site>('itch');
  const info = SITES[site];
  const fileName = `${slugify(project.name)}-${site}.zip`;
  const files = useMemo(() => (player ? siteFiles(project, site, { player, licences }) : null), [project, site, player, licences]);
  const bytes = files ? Object.values(files).reduce((n, f) => n + strToU8(f).length, 0) : 0;
  const count = files ? Object.keys(files).length : 0;
  const fitsFiles = count <= info.maxFiles;
  const fitsSize = bytes <= info.maxMB * 1024 * 1024;

  function download() {
    if (!files) return;
    const zipped = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])), { level: 6 });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([zipped], { type: 'application/zip' }));
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  return (
    <div className="sites">
      <div className="site-pick" role="radiogroup" aria-label="Games website">
        {(Object.keys(SITES) as Site[]).map((s) => (
          <button key={s} className={s === site ? 'on' : ''} onClick={() => setSite(s)} role="radio" aria-checked={s === site} data-testid={`site-${s}`}>{SITES[s].name}</button>
        ))}
      </div>
      <p className="hint">
        {site === 'itch'
          ? 'The web game, ready to upload. itch.io needs no extra code.'
          : <>The web game plus <b>{info.name.endsWith('s') ? `${info.name}'` : `${info.name}'s`}</b> game SDK (loaded from {info.name}, not copied into your game) and <code>portal.js</code>: it tells {info.name} when the game has loaded, when play starts and stops, and asks for an advert break when the scene changes or restarts. The game is paused and quiet during adverts.</>}
      </p>
      <div className="inside">
        <b>Checks</b>
        <ul className="checks">
          <li>{fitsFiles ? <CheckCircle2 size={14} className="ok" /> : <AlertTriangle size={14} className="warn" />} {count} files (limit {info.maxFiles.toLocaleString('en-GB')})</li>
          <li>{fitsSize ? <CheckCircle2 size={14} className="ok" /> : <AlertTriangle size={14} className="warn" />} {player ? size(bytes) : '…'} before zipping (limit {info.maxMB} MB)</li>
          <li><CheckCircle2 size={14} className="ok" /> <code>index.html</code> at the top of the zip</li>
          <li><CheckCircle2 size={14} className="ok" /> Arrow keys, space and the mouse wheel never scroll the page</li>
        </ul>
        <p className="hint">{info.limitsText}</p>
      </div>
      <div className="inside">
        <b>Steps on {info.name}</b>
        <ol className="plain">{info.steps.map((s, i) => <li key={i}>{s.replace('{W}', String(project.game.width)).replace('{H}', String(project.game.height))}</li>)}</ol>
        {site !== 'itch' && <p className="hint">Scripts can use <code>portal.adBreak()</code>, <code>portal.rewarded()</code> (true if the player earned the reward — tell them first), <code>portal.happy()</code>, <code>portal.gameplayStop()</code> and <code>portal.gameplayStart()</code>. On other websites and your own computer they simply do nothing.</p>}
      </div>
      <div className="inside">
        <b>What is inside <code>{fileName}</code>?</b>
        <p className="hint">{files ? Object.keys(files).map((f) => <code key={f}>{f} </code>) : 'Preparing the Roar player…'}</p>
        <button className="play-btn" disabled={!files} onClick={download} data-testid="site-download"><Download size={16} /> Download for {info.name}</button>
      </div>
    </div>
  );
}
