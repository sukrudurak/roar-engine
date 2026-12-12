/**
 * Phone app export and the Export Guide: one clear path for each computer and phone,
 * one step at a time, with ticks that are remembered. The cloud path is the default for
 * everyone; building on your own computer is the "advanced" choice.
 */
import { useEffect, useMemo, useState } from 'react';
import { Apple, Check, Cloud, Download, Laptop, Printer, Smartphone } from 'lucide-react';
import { strToU8, zipSync } from 'fflate';
import type { RoarProject } from 'roar-engine';
import { checkAppId, defaultAppId, mobileFiles, slugify } from './mobile';

type Computer = 'windows' | 'mac' | 'chromebook' | 'linux';
type Phone = 'android' | 'iphone';
type Route = 'cloud' | 'local';

function detectComputer(): Computer {
  const ua = navigator.userAgent;
  if (/CrOS/.test(ua)) return 'chromebook';
  if (/Mac/.test(ua)) return 'mac';
  if (/Win/.test(ua)) return 'windows';
  return 'linux';
}

const NAMES: Record<Computer, string> = { windows: 'Windows', mac: 'Mac', chromebook: 'Chromebook', linux: 'Linux' };

/** Flat colours keep the pictures small (a 2732-pixel splash stays a few KB). */
async function picture(size: number, p: RoarProject, letterScale: number): Promise<Uint8Array> {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f65602';
  g.fillRect(0, 0, size, size);
  g.fillStyle = '#fff';
  g.font = `800 ${Math.round(size * letterScale)}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText((p.name.trim()[0] || 'R').toUpperCase(), size / 2, size / 2);
  const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

interface Step { title: string; body: React.ReactNode }

function steps(phone: Phone, route: Route, computer: Computer, fileName: string): Step[] {
  const unzip: Step = { title: 'Unzip the app project', body: <>Find <code>{fileName}</code> in your Downloads and unzip it (double-click on a Mac; right-click → <i>Extract All</i> on Windows).</> };
  if (route === 'cloud') {
    const common: Step[] = [
      unzip,
      { title: 'Make a free GitHub account', body: <>Go to <b>github.com</b>, sign up, then press <b>New</b> to create a repository (any name, Public or Private).</> },
      { title: 'Upload the files', body: <>In the new repository choose <b>Add file → Upload files</b> and drag in <b>everything</b> from the unzipped folder, including the hidden <code>.github</code> folder ({computer === 'mac' ? 'press Cmd+Shift+. in Finder to show it' : computer === 'windows' ? 'in File Explorer choose View → Show → Hidden items' : 'show hidden files in your file manager'}). Press <b>Commit changes</b>.</> },
      { title: 'Start the build', body: <>Open the <b>Actions</b> tab. If GitHub asks, allow workflows. <b>Build apps</b> starts by itself — wait for the green tick (about 5–15 minutes). <i>Don't see Build apps?</i> The hidden folder was not uploaded: choose <b>Add file → Create new file</b>, name it <code>.github/workflows/build-apps.yml</code> and paste in the text of that file from the unzipped folder.</> },
    ];
    if (phone === 'android')
      return [
        ...common,
        { title: 'Download your app', body: <>Click the finished run, scroll to <b>Artifacts</b> and download <b>android-app</b>. Unzip it to get <code>app-debug.apk</code>.</> },
        { title: 'Install it on an Android phone', body: <>Send the .apk to the phone (email, Google Drive or a USB cable), tap it and allow <i>Install unknown apps</i> when asked. 🎉</> },
        { title: 'Later: Google Play (optional)', body: <>Publishing needs a Google Play developer account (25 USD, once) and a signed app bundle — see <code>GUIDE.md</code> and the <code>android-release</code> workflow in <code>codemagic.yaml</code>.</> },
      ];
    return [
      ...common,
      { title: 'Check the iPhone test build', body: <>In the run, <b>iphone-simulator-app</b> proves the iPhone version builds. Apple only allows <b>signed</b> apps on real iPhones.</> },
      { title: 'Get it onto real iPhones', body: <>Join the Apple Developer Program (99 USD a year; colleges and schools can ask Apple for a fee waiver). Then connect the repository to <b>Codemagic</b> (free macOS minutes every month for personal accounts), add your App Store Connect key and run <b>ios-testflight</b> from <code>codemagic.yaml</code>. No Mac needed.</> },
      { title: 'Free today instead', body: <>Export a <b>Web game</b> with <i>Installable app</i>, put it online and choose <b>Add to Home Screen</b> in Safari on the iPhone.</> },
    ];
  }
  if (phone === 'android')
    return [
      unzip,
      { title: 'Install the tools', body: <>Install <b>Node.js 22 or newer</b> (nodejs.org) and <b>Android Studio</b> (developer.android.com/studio). Open Android Studio once so it downloads the Android SDK.</> },
      { title: 'Prepare the app', body: <>Open a terminal in the unzipped folder ({computer === 'windows' ? 'in File Explorer type cmd in the address bar' : 'right-click the folder → New Terminal at Folder'}) and run:<pre>npm install{'\n'}npx cap add android{'\n'}npx capacitor-assets generate --android{'\n'}npx cap sync android{'\n'}npx cap open android</pre></> },
      { title: 'Run it', body: <>Android Studio opens. Plug in your phone (turn on <i>USB debugging</i> in Developer options) or start an emulator, then press <b>▶ Run</b>.</> },
    ];
  return [
    unzip,
    { title: 'Install the tools', body: <>Install <b>Xcode</b> from the Mac App Store and <b>Node.js 22 or newer</b> (nodejs.org).</> },
    { title: 'Prepare the app', body: <>Open Terminal in the unzipped folder and run:<pre>npm install{'\n'}npx cap add ios{'\n'}npx capacitor-assets generate --ios{'\n'}npx cap sync ios{'\n'}npx cap open ios</pre></> },
    { title: 'Sign and run', body: <>In Xcode select the <b>App</b> target → <b>Signing & Capabilities</b> → choose your Team (a free Apple account works for 7 days at a time). Plug in the iPhone and press <b>▶ Run</b>. The first time, trust the developer on the iPhone in Settings → General → VPN & Device Management.</> },
  ];
}

export function MobileExport({ project, player, licences }: { project: RoarProject; player: string | null; licences: string }) {
  const [appName, setAppName] = useState(project.name || 'My game');
  const [appId, setAppId] = useState(defaultAppId(project.name || 'game'));
  const [version, setVersion] = useState('1.0.0');
  const [computer, setComputer] = useState<Computer>(detectComputer());
  const [phone, setPhone] = useState<Phone>('android');
  const [route, setRoute] = useState<Route>('cloud');
  const [busy, setBusy] = useState(false);
  const idProblem = checkAppId(appId);
  const fileName = `${slugify(appName)}-app.zip`;
  const iphoneLocalBlocked = phone === 'iphone' && route === 'local' && computer !== 'mac';
  const list = useMemo(() => steps(phone, route, computer, fileName), [phone, route, computer, fileName]);
  const key = `roar-guide:${slugify(appName)}:${phone}:${route}`;
  const [done, setDone] = useState<boolean[]>([]);

  useEffect(() => {
    try { setDone(JSON.parse(localStorage.getItem(key) ?? '[]')); } catch { setDone([]); }
  }, [key]);
  const tick = (i: number) => {
    const next = [...done];
    next[i] = !next[i];
    setDone(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* private mode: ticks last until closing */ }
  };
  const current = list.findIndex((_, i) => !done[i]);

  async function download() {
    if (!player || idProblem) return;
    setBusy(true);
    try {
      const files = mobileFiles(project, { appName, appId, version }, {
        player, licences, icon: await picture(1024, project, 0.55), splash: await picture(2732, project, 0.2),
      });
      const zipped = zipSync({ [slugify(appName)]: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : v])) }, { level: 6 });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([zipped], { type: 'application/zip' }));
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mobile">
      <div className="grid3">
        <label className="field"><span>App name</span><input value={appName} onChange={(e) => setAppName(e.target.value)} /></label>
        <label className="field"><span>App id</span><input value={appId} onChange={(e) => setAppId(e.target.value.trim())} className={idProblem ? 'bad' : ''} data-testid="app-id" /></label>
        <label className="field"><span>Version</span><input value={version} onChange={(e) => setVersion(e.target.value)} /></label>
      </div>
      {idProblem && <p className="error-text">{idProblem}</p>}

      <div className="inside">
        <b>What is inside <code>{fileName}</code>?</b>
        <p className="hint">Your game in <code>www/</code>, the app settings, an icon and splash picture, a free cloud build for GitHub (<code>.github/workflows</code>), a <code>codemagic.yaml</code> for store builds and a step-by-step <code>GUIDE.md</code>. Project files only — nothing runs on your computer by itself.</p>
        <button className="play-btn" disabled={!player || !!idProblem || busy} onClick={() => void download()} data-testid="mobile-download"><Download size={16} /> {busy ? 'Making…' : 'Download app project'}</button>
      </div>

      <div className="guide" data-testid="guide">
        <div className="guide-head">
          <b>Export Guide</b>
          <button className="small" onClick={() => window.print()}><Printer size={13} /> Print</button>
        </div>
        <div className="guide-pick">
          <span>My computer:</span>
          {(Object.keys(NAMES) as Computer[]).map((c) => <button key={c} className={`small ${computer === c ? 'on' : ''}`} onClick={() => setComputer(c)}><Laptop size={13} /> {NAMES[c]}</button>)}
        </div>
        <div className="guide-pick">
          <span>My phone:</span>
          <button className={`small ${phone === 'android' ? 'on' : ''}`} onClick={() => setPhone('android')}><Smartphone size={13} /> Android</button>
          <button className={`small ${phone === 'iphone' ? 'on' : ''}`} onClick={() => setPhone('iphone')}><Apple size={13} /> iPhone</button>
        </div>
        <div className="guide-pick">
          <span>Build:</span>
          <button className={`small ${route === 'cloud' ? 'on' : ''}`} onClick={() => setRoute('cloud')}><Cloud size={13} /> In the cloud (recommended)</button>
          <button className={`small ${route === 'local' ? 'on' : ''}`} onClick={() => setRoute('local')}><Laptop size={13} /> On my computer (advanced)</button>
        </div>
        {iphoneLocalBlocked ? (
          <p className="error-text">Building iPhone apps on your own computer needs a Mac. On {NAMES[computer]}, choose <b>In the cloud</b> — it works the same on every computer.</p>
        ) : (
          <ol className="guide-steps">
            {list.map((s, i) => (
              <li key={s.title} className={`${done[i] ? 'done' : ''} ${i === current ? 'now' : ''}`}>
                <button className="tick" onClick={() => tick(i)} title={done[i] ? 'Not done yet' : 'Done'}>{done[i] ? <Check size={14} /> : i + 1}</button>
                <div><b>{s.title}</b><div className="step-body">{s.body}</div></div>
              </li>
            ))}
          </ol>
        )}
        <p className="hint">Costs, honestly: the cloud builds and Android test apps are free. Google Play charges 25 USD once; the Apple Developer Program costs 99 USD a year (schools can ask for a waiver). The installable web app (PWA) is free on every phone.</p>
      </div>
    </div>
  );
}
