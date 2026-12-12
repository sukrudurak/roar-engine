/**
 * SCORM package: put a Roar game into Moodle (or any LMS) as an activity that reports
 * a score and completion to the gradebook. SCORM 1.2 manifest (works in Moodle, Blackboard,
 * Canvas, Teams LMS add-ons…); the bridge also speaks SCORM 2004 if the LMS offers it.
 */
import type { RoarProject } from 'roar-engine';

export interface ScormRules {
  /** Variable that holds the score (e.g. "score"), or '' for none. */
  scoreVar: string;
  /** Highest possible score (for the percentage), 0 = unknown. */
  scoreMax: number;
  /** When is the activity complete? */
  complete: 'open' | 'variable' | 'scene';
  /** For 'variable': complete when scoreVar >= this. */
  target: number;
  /** For 'scene': complete when this scene starts. */
  scene: string;
  /** Pass mark in percent (0 = just "completed", no pass/fail). */
  passPercent: number;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/** The bridge: finds the LMS, reports score and completion, saves on exit. */
export function bridgeScript(rules: ScormRules): string {
  return `/* Roar Engine SCORM bridge */
(function () {
  var RULES = ${JSON.stringify(rules)};
  function find(win, name) {
    for (var i = 0; win && i < 10; i++) {
      try { if (win[name]) return win[name]; } catch (e) {}
      if (win.parent === win) break;
      win = win.parent;
    }
    return null;
  }
  var api = find(window, 'API_1484_11') || (window.opener && find(window.opener, 'API_1484_11'));
  var v2004 = !!api;
  if (!api) api = find(window, 'API') || (window.opener && find(window.opener, 'API'));
  var started = false, finished = false, done = false, lastScore = null;
  function call(name12, name04) {
    if (!api) return '';
    var args = Array.prototype.slice.call(arguments, 2);
    try { return api[v2004 ? name04 : name12].apply(api, args); } catch (e) { return ''; }
  }
  function set(k12, k04, value) { call('LMSSetValue', 'SetValue', v2004 ? k04 : k12, String(value)); }
  function commit() { call('LMSCommit', 'Commit', ''); }
  function start() {
    if (started) return;
    started = true;
    call('LMSInitialize', 'Initialize', '');
    var status = v2004 ? call('', 'GetValue', 'cmi.completion_status') : call('LMSGetValue', '', 'cmi.core.lesson_status');
    if (!status || status === 'not attempted' || status === 'unknown') {
      if (v2004) set('', 'cmi.completion_status', 'incomplete'); else set('cmi.core.lesson_status', '', 'incomplete');
      commit();
    }
  }
  function score(raw, max) {
    raw = Number(raw) || 0;
    max = Number(max) || RULES.scoreMax || 0;
    if (raw === lastScore) return;
    lastScore = raw;
    var pct = max > 0 ? Math.max(0, Math.min(100, Math.round((raw / max) * 100))) : Math.max(0, Math.min(100, raw));
    if (v2004) {
      set('', 'cmi.score.raw', raw); set('', 'cmi.score.min', 0);
      if (max > 0) { set('', 'cmi.score.max', max); set('', 'cmi.score.scaled', (pct / 100).toFixed(2)); }
    } else {
      set('cmi.core.score.raw', '', pct); set('cmi.core.score.min', '', 0); set('cmi.core.score.max', '', 100);
    }
    commit();
  }
  function complete() {
    if (done) return;
    done = true;
    var passFail = RULES.passPercent > 0 && lastScore !== null;
    var pct = RULES.scoreMax > 0 && lastScore !== null ? (lastScore / RULES.scoreMax) * 100 : (lastScore || 0);
    var passed = pct >= RULES.passPercent;
    if (v2004) {
      set('', 'cmi.completion_status', 'completed');
      if (passFail) set('', 'cmi.success_status', passed ? 'passed' : 'failed');
    } else {
      set('cmi.core.lesson_status', '', passFail ? (passed ? 'passed' : 'failed') : 'completed');
    }
    commit();
  }
  function finish() {
    if (finished || !started) return;
    finished = true;
    if (!v2004) set('cmi.core.exit', '', done ? '' : 'suspend'); else set('', 'cmi.exit', done ? 'normal' : 'suspend');
    commit();
    call('LMSFinish', 'Terminate', '');
  }
  window.roarLMS = { complete: complete, score: score, connected: !!api, version: api ? (v2004 ? '2004' : '1.2') : 'none' };
  start();
  if (RULES.complete === 'open') complete();
  setInterval(function () {
    var g = window.roarGame;
    if (!g) return;
    var vars = g.roarVars || {};
    if (RULES.scoreVar && vars[RULES.scoreVar] !== undefined) score(vars[RULES.scoreVar]);
    if (RULES.complete === 'variable' && RULES.scoreVar && Number(vars[RULES.scoreVar]) >= RULES.target) complete();
    if (RULES.complete === 'scene' && g.scene && g.scene.sceneName === RULES.scene) complete();
  }, 1000);
  window.addEventListener('pagehide', finish);
  window.addEventListener('beforeunload', finish);
})();
`;
}

export function manifest(p: RoarProject, files: string[]): string {
  const id = `roar-${(p.name || 'game').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
  const title = esc(p.name || 'Roar game');
  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${id}" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd http://www.imsglobal.org/xsd/imsmd_rootv1p2p1 imsmd_rootv1p2p1.xsd http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="roar-org">
    <organization identifier="roar-org">
      <title>${title}</title>
      <item identifier="roar-item" identifierref="roar-game" isvisible="true">
        <title>${title}</title>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="roar-game" type="webcontent" adlcp:scormtype="sco" href="index.html">
${files.map((f) => `      <file href="${esc(f)}"/>`).join('\n')}
    </resource>
  </resources>
</manifest>
`;
}

export function scormPage(p: RoarProject): string {
  const t = esc(p.name || 'Roar game');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t}</title>
<style>
  html, body { margin: 0; height: 100%; background: #000; overflow: hidden; }
  #game { width: 100vw; height: 100vh; display: flex; align-items: center; justify-content: center; color: #fff; font: 16px system-ui, sans-serif; }
</style>
</head>
<body>
<div id="game"></div>
<script src="scorm-bridge.js"></script>
<script src="project.js"></script>
<script src="roar-player.js"></script>
</body>
</html>
`;
}

/** All files of the SCORM package (at the root of the zip, as LMSs expect). */
export function scormFiles(p: RoarProject, rules: ScormRules, parts: { player: string; licences: string }): Record<string, string> {
  const files: Record<string, string> = {
    'index.html': scormPage(p),
    'scorm-bridge.js': bridgeScript(rules),
    'project.js': `/* ${p.name} — made with Roar Engine */\nwindow.ROAR_PROJECT = ${JSON.stringify(p)};\n`,
    'roar-player.js': parts.player,
    'LICENSES.txt': parts.licences,
  };
  files['imsmanifest.xml'] = manifest(p, Object.keys(files));
  return files;
}
