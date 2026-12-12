/**
 * Export → Moodle (SCORM): choose what counts as the score and when the activity is complete.
 */
import { useState } from 'react';
import { Download } from 'lucide-react';
import { strToU8, zipSync } from 'fflate';
import type { RoarProject } from 'roar-engine';
import { scormFiles, type ScormRules } from './scorm';
import { slugify } from './mobile';

export function ScormExport({ project, player, licences }: { project: RoarProject; player: string | null; licences: string }) {
  const vars = Object.keys(project.variables ?? {});
  const [rules, setRules] = useState<ScormRules>({
    scoreVar: vars.includes('score') ? 'score' : vars[0] ?? '',
    scoreMax: 0,
    complete: vars.length ? 'variable' : 'open',
    target: 5,
    scene: project.scenes[project.scenes.length - 1]?.name ?? '',
    passPercent: 0,
  });
  const set = <K extends keyof ScormRules>(k: K, v: ScormRules[K]) => setRules((r) => ({ ...r, [k]: v }));
  const fileName = `${slugify(project.name)}-scorm.zip`;

  function download() {
    if (!player) return;
    const files = scormFiles(project, rules, { player, licences });
    const zipped = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])), { level: 6 });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([zipped], { type: 'application/zip' }));
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  return (
    <div className="scorm">
      <p className="hint">A SCORM package is an activity for Moodle (and most other learning platforms). The game sends the learner's score and completion to the gradebook.</p>
      <div className="grid2">
        <label className="field"><span>Score comes from the variable</span>
          <select value={rules.scoreVar} onChange={(e) => set('scoreVar', e.target.value)} data-testid="scorm-var">
            <option value="">— no score —</option>
            {vars.map((v) => <option key={v}>{v}</option>)}
          </select>
        </label>
        <label className="field"><span>Highest possible score (0 = not sure)</span>
          <input type="number" min={0} value={rules.scoreMax} onChange={(e) => set('scoreMax', Number(e.target.value))} data-testid="scorm-max" />
        </label>
        <label className="field"><span>Complete when</span>
          <select value={rules.complete} onChange={(e) => set('complete', e.target.value as ScormRules['complete'])} data-testid="scorm-complete">
            <option value="open">the game is opened</option>
            <option value="variable" disabled={!rules.scoreVar}>the score reaches a target</option>
            <option value="scene">a scene starts (e.g. "Win")</option>
          </select>
        </label>
        {rules.complete === 'variable' && <label className="field"><span>Target score</span><input type="number" value={rules.target} onChange={(e) => set('target', Number(e.target.value))} data-testid="scorm-target" /></label>}
        {rules.complete === 'scene' && (
          <label className="field"><span>Scene</span>
            <select value={rules.scene} onChange={(e) => set('scene', e.target.value)}>{project.scenes.map((s) => <option key={s.id}>{s.name}</option>)}</select>
          </label>
        )}
        <label className="field"><span>Pass mark % (0 = no pass / fail)</span>
          <input type="number" min={0} max={100} value={rules.passPercent} onChange={(e) => set('passPercent', Number(e.target.value))} />
        </label>
      </div>
      {!vars.length && <p className="hint">Tip: add a variable such as <b>score</b> in the Events tab to send scores to the gradebook.</p>}
      <p className="hint">Scripts can report too: <code>lms.score(7, 10)</code> and <code>lms.complete()</code>.</p>
      <div className="inside">
        <b>What is inside <code>{fileName}</code>?</b>
        <p className="hint"><code>imsmanifest.xml</code> (SCORM 1.2), <code>index.html</code>, <code>scorm-bridge.js</code>, <code>project.js</code>, <code>roar-player.js</code>, <code>LICENSES.txt</code>.</p>
        <p className="hint"><b>In Moodle:</b> turn editing on → <i>Add an activity or resource</i> → <b>SCORM package</b> → drop in the .zip → Save. Grades appear in the gradebook.</p>
        <button className="play-btn" disabled={!player} onClick={download} data-testid="scorm-download"><Download size={16} /> Download SCORM package</button>
      </div>
    </div>
  );
}
