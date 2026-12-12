// Release and deploy gate: the required checks must have passed on this exact commit, so publishing or deploying
// can never skip them (for example because a quick smoke test passed). Used by publish-npm.yml and pages.yml.
// Required: the "Tests" workflow (unit tests, coverage floor, audits, SBOM, size, e2e in four browsers, editor and
// input checks, clean consumer, stress, renderers) and "CodeQL". "Roar Rig tests" must pass too when it ran for the
// commit (it only runs when the rig changes). Waits while they are still running (up to 45 minutes).
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo SHA=<commit> node scripts/require-checks.mjs
//   USE_GH=1 … uses the gh command instead of a token (for trying it on a computer where gh is signed in).
import { execFileSync } from 'node:child_process';
const repo = process.env.GITHUB_REPOSITORY, sha = process.env.SHA, token = process.env.GITHUB_TOKEN, useGh = !!process.env.USE_GH;
if (!repo || !sha || (!token && !useGh)) { console.error('Needs GITHUB_REPOSITORY, SHA and GITHUB_TOKEN (or USE_GH=1).'); process.exit(2); }
const REQUIRED = ['Tests', 'CodeQL'];
const IF_RAN = ['Roar Rig tests'];

async function runs() {
  const path = `repos/${repo}/actions/runs?head_sha=${sha}&per_page=100`;
  let body;
  if (useGh) body = JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8' }));
  else {
    const r = await fetch(`https://api.github.com/${path}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' } });
    if (!r.ok) throw new Error(`GitHub said ${r.status} ${await r.text()}`);
    body = await r.json();
  }
  const latest = new Map();
  for (const run of body.workflow_runs) {
    const seen = latest.get(run.name);
    if (!seen || new Date(run.created_at) > new Date(seen.created_at)) latest.set(run.name, run);
  }
  return latest;
}

const until = Date.now() + 45 * 60 * 1000;
for (;;) {
  const latest = await runs();
  const state = (name) => { const r = latest.get(name); return !r ? 'missing' : r.status !== 'completed' ? 'running' : r.conclusion; };
  const wanted = [...REQUIRED, ...IF_RAN.filter((n) => latest.has(n))];
  const states = Object.fromEntries(wanted.map((n) => [n, state(n)]));
  console.log(`${sha.slice(0, 7)}: ${Object.entries(states).map(([n, s]) => `${n} ${s}`).join(', ')}`);
  if (wanted.every((n) => states[n] === 'success')) { console.log('All required checks passed on this commit.'); process.exit(0); }
  const bad = wanted.filter((n) => !['running', 'missing', 'success'].includes(states[n]));
  if (bad.length) { console.error(`Stopped: ${bad.map((n) => `${n} ${states[n]}`).join(', ')}. Nothing is published or deployed.`); process.exit(1); }
  if (Date.now() > until) { console.error('Stopped: the required checks did not finish in 45 minutes.'); process.exit(1); }
  await new Promise((r) => setTimeout(r, 30000));
}
