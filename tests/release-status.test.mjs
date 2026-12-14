import test from 'node:test';
import assert from 'node:assert/strict';
import { releaseStatus } from '../scripts/release-status.mjs';

const green = [['Tests', 'ci'], ['CodeQL', 'codeql'], ['Roar Rig tests', 'rig']].map(([name, file]) => ({
  name, path: `.github/workflows/${file}.yml`, head_sha: 'abc', head_branch: 'main', event: 'push',
  status: 'completed', conclusion: 'success', run_number: 12, run_attempt: 1,
}));
const status = runs => releaseStatus(runs, 'abc');

test('all three checks must pass on the main push', () => {
  assert.equal(status(green).ready, true);
  for (const run of green) {
    const others = green.filter(other => other !== run);
    assert.equal(status(others).ready, false);
    for (const change of [{ head_sha: 'other' }, { head_branch: 'other' }, { event: 'pull_request' },
      { path: 'other.yml' }, { status: 'in_progress' }, { conclusion: null }, { conclusion: 'skipped' }]) {
      assert.equal(status([...others, { ...run, ...change }]).ready, false);
    }
  }
});

test('a stale success cannot hide a failed run or an unfinished retry', () => {
  const failure = { ...green[2], run_number: 13, conclusion: 'failure' };
  assert.deepEqual(status([failure, ...green]).failed, ['Roar Rig tests']);
  const retry = { ...failure, run_attempt: 2, status: 'queued', conclusion: null };
  assert.equal(status([...green, failure, retry]).states['Roar Rig tests'], 'running');
  assert.equal(status([{ ...retry, status: 'completed', conclusion: 'success' }, ...green, failure]).ready, true);
});
