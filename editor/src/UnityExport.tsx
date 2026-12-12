/**
 * Export → Unity starter: a folder for a Unity 6 2D project, built into scenes by a Roar menu.
 */
import { Download } from 'lucide-react';
import { strToU8, zipSync } from 'fflate';
import type { RoarProject } from 'roar-engine';
import { unityFiles } from './unity';
import { unity3dFiles } from './unity3d';
import { slugify } from './mobile';

async function shape(circle: boolean): Promise<Uint8Array> {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  if (circle) { g.beginPath(); g.arc(32, 32, 31.5, 0, Math.PI * 2); g.fill(); } else g.fillRect(0, 0, 64, 64);
  const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

export function UnityExport({ project }: { project: RoarProject }) {
  const fileName = `${slugify(project.name)}-unity.zip`;
  const scripts = project.scenes.reduce((n, s) => n + s.objects.filter((o) => o.script?.trim()).length, 0);
  const events = project.scenes.reduce((n, s) => n + (s.events?.length ?? 0), 0);
  const three = project.game.mode === '3d';

  async function download() {
    const files = three ? unity3dFiles(project) : unityFiles(project, { square: await shape(false), circle: await shape(true) });
    const zipped = zipSync({ [slugify(project.name)]: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : v])) }, { level: 6 });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([zipped], { type: 'application/zip' }));
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  return (
    <div>
      {three ? (
        <p className="hint">A <b>starter</b> for Unity 6 (3D): the next step from Roar.js to C#. Scenes, shapes, colours, models, lights, 3D text, particles, physics, the sky and the camera come across. Your {events} event{events === 1 ? '' : 's'} and {scripts} Roar.js script{scripts === 1 ? '' : 's'} arrive as comments inside C# classes, ready to rewrite.</p>
      ) : <p className="hint">A <b>starter</b> for Unity 6: the next step from Roar.js to C#. Scenes, objects, pictures, sounds, behaviours, physics and the camera come across, your {events} event{events === 1 ? '' : 's'} become readable C#, and your {scripts} Roar.js script{scripts === 1 ? '' : 's'} arrive as comments to rewrite.</p>}
      <div className="inside">
        <b>What is inside <code>{fileName}</code>?</b>
        <p className="hint"><code>Assets/Roar</code> ({three ? 'a scene builder, camera scripts, your models, events and scripts' : 'C# helpers, behaviours, your events and scripts, a scene builder'}), <code>Assets/Resources</code> (pictures and sounds) and <code>ROAR-UNITY-GUIDE.md</code>.</p>
        <ol className="plain">
          <li>Unity Hub → <b>New project</b> → <b>{three ? 'Universal 3D' : 'Universal 2D'}</b> → Create.</li>
          {three && project.assets.some((a) => a.type === 'model') && <li>Your game has models: in Unity add the free package <code>com.unity.cloud.gltfast</code> (Package Manager → + → Add package by name).</li>}
          <li>Copy the <b>Assets</b> folder from the zip into the new project's folder (merge).</li>
          <li>In Unity choose <b>Roar → Build scenes</b>, then press <b>▶ Play</b>.</li>
        </ol>
        <button className="play-btn" onClick={() => void download()} data-testid="unity-download"><Download size={16} /> Download Unity starter</button>
      </div>
    </div>
  );
}
