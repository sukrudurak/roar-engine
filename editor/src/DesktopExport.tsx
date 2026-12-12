/**
 * Export → Desktop app: Windows, Mac and Linux apps built for free on GitHub.
 */
import { useState } from 'react';
import { Download } from 'lucide-react';
import { strToU8, zipSync } from 'fflate';
import type { RoarProject } from 'roar-engine';
import { desktopFiles } from './desktop';
import { checkAppId, defaultAppId, slugify } from './mobile';

async function icon(p: RoarProject): Promise<Uint8Array> {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f65602';
  g.beginPath();
  g.roundRect(64, 64, 896, 896, 180);
  g.fill();
  g.fillStyle = '#fff';
  g.font = '800 560px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText((p.name.trim()[0] || 'R').toUpperCase(), 512, 530);
  const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

export function DesktopExport({ project, player, licences }: { project: RoarProject; player: string | null; licences: string }) {
  const [appName, setAppName] = useState(project.name || 'My game');
  const [appId, setAppId] = useState(defaultAppId(project.name || 'game'));
  const [version, setVersion] = useState('1.0.0');
  const problem = checkAppId(appId);
  const fileName = `${slugify(appName)}-desktop.zip`;

  async function download() {
    if (!player || problem) return;
    const files = desktopFiles(project, { appName, appId, version }, { player, licences, icon: await icon(project) });
    const zipped = zipSync({ [slugify(appName)]: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : v])) }, { level: 6 });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([zipped], { type: 'application/zip' }));
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  return (
    <div>
      <div className="grid3">
        <label className="field"><span>App name</span><input value={appName} onChange={(e) => setAppName(e.target.value)} /></label>
        <label className="field"><span>App id</span><input value={appId} className={problem ? 'bad' : ''} onChange={(e) => setAppId(e.target.value.trim())} /></label>
        <label className="field"><span>Version</span><input value={version} onChange={(e) => setVersion(e.target.value)} /></label>
      </div>
      {problem && <p className="error-text">{problem}</p>}
      <div className="inside">
        <b>What is inside <code>{fileName}</code>?</b>
        <p className="hint">Your game in <code>www/</code>, a small window program (<code>main.js</code>, Electron), an icon, a free cloud build for GitHub and a step-by-step <code>GUIDE.md</code>. Project files only.</p>
        <button className="play-btn" disabled={!player || !!problem} onClick={() => void download()} data-testid="desktop-download"><Download size={16} /> Download desktop app project</button>
      </div>
      <ol className="guide-steps">
        <li><span className="tick">1</span><div><b>Upload to GitHub</b><div className="step-body">Unzip, create a free repository on <b>github.com</b> and upload <b>everything</b> (including the hidden <code>.github</code> folder).</div></div></li>
        <li><span className="tick">2</span><div><b>Wait for the build</b><div className="step-body">Open <b>Actions</b> → <i>Build desktop apps</i> (about 5–10 minutes).</div></div></li>
        <li><span className="tick">3</span><div><b>Download your app</b><div className="step-body"><b>windows-app</b> (.exe), <b>mac-app</b> (.dmg) or <b>linux-app</b> (AppImage).</div></div></li>
        <li><span className="tick">4</span><div><b>Open it the first time</b><div className="step-body">The apps are not signed (that costs money), so confirm once — Windows: <i>More info → Run anyway</i>; Mac: <i>System Settings → Privacy & Security → Open Anyway</i>.</div></div></li>
      </ol>
      <p className="hint">Each app is about 80–120 MB because it carries its own small browser. itch.io accepts these files as they are.</p>
    </div>
  );
}
