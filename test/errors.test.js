import test from 'node:test';
import assert from 'node:assert/strict';
import { runCli } from '../test-support/run-cli.js';

for (const [failure, code] of [
  ['pr', 'ERR_PR_FAILED'],
  ['empty', 'ERR_PR_FAILED'],
  ['malformed', 'ERR_PR_FAILED'],
  ['push', 'ERR_GIT_FAILED'],
  ['claude', 'ERR_CLAUDE_TIMEOUT'],
  ['complete', 'ERR_UNKNOWN'],
]) {
  test(`${failure} failure reports ${code} on the claimed copy`, t => {
    const { status, calls, logs } = runCli(t, ['run', '42'], { env: { FAIL: failure } });
    assert.equal(status, 1);
    assert.equal(logs.find(log => log.msg === 'Task processing failed')?.code, code);
    const summary = logs.find(log => log.msg === 'All attempts complete');
    assert.equal(summary.failures, 1);
    assert.equal(summary.successes, 0);
    assert.deepEqual(summary.prs, []);
    const failed = calls.filter(([bin, action]) => bin === 'ats' && action === 'fail');
    assert.equal(failed.length, 1);
    assert.deepEqual(failed[0].slice(0, 4), ['ats', 'fail', '77', '--reason']);
    assert.ok(failed[0][4].startsWith(`[${code}] `));
    if (failure !== 'complete') assert.ok(!calls.some(([, action]) => action === 'complete'));
  });
}

test('a missing original task never creates a run', t => {
  const { status, calls, logs } = runCli(t, ['run', '42'], { env: { FAIL: 'get' } });
  assert.equal(status, 1);
  assert.ok(logs.some(log => log.code === 'ERR_TASK_NOT_FOUND'));
  assert.ok(!calls.some(([, action]) => action === 'create'));
});

test('a failed claim leaves both the original and the unclaimed copy alone', t => {
  const { status, calls, logs } = runCli(t, ['run', '42'], { env: { FAIL: 'claim' } });
  assert.equal(status, 1);
  assert.ok(logs.some(log => log.code === 'ERR_CLAIM_FAILED'));
  assert.ok(!calls.some(([, action]) => ['complete', 'fail'].includes(action)));
});

for (const noChanges of [false, true]) {
  test(`a successful run ${noChanges ? 'without changes' : 'with a PR'} completes only the copy`, t => {
    const { status, calls } = runCli(t, ['run', '42'], { env: noChanges ? { NO_CHANGES: '1' } : {} });
    assert.equal(status, 0);
    const completed = calls.filter(([, action]) => action === 'complete');
    assert.equal(completed.length, 1);
    assert.deepEqual(completed[0].slice(0, 4), ['ats', 'complete', '77', '--outputs']);
    assert.equal(JSON.parse(completed[0][4]).pr_url, noChanges ? null : 'https://github.com/example/demo/pull/9');
    assert.equal(calls.some(([bin]) => bin === 'gh'), !noChanges);
    assert.ok(!calls.some(([, action]) => action === 'fail'));
  });
}
