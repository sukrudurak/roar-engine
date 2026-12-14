// Only checks triggered by a push to main can approve that exact revision.
const workflows = new Map([
  ['Tests', '.github/workflows/ci.yml'],
  ['CodeQL', '.github/workflows/codeql.yml'],
  ['Roar Rig tests', '.github/workflows/rig.yml'],
]);

export function releaseStatus(runs, sha) {
  const states = {};
  for (const [name, path] of workflows) {
    const latest = runs.filter(run => run.head_sha === sha && run.head_branch === 'main' &&
      run.event === 'push' && run.path === path && run.name === name)
      .sort((a, b) => b.run_number - a.run_number || b.run_attempt - a.run_attempt)[0];
    states[name] = !latest ? 'missing' : latest.status !== 'completed' ? 'running' : latest.conclusion || 'unknown';
  }
  const failed = Object.keys(states).filter(name => !['success', 'running', 'missing'].includes(states[name]));
  return { states, failed, ready: Object.values(states).every(state => state === 'success') };
}
