import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { cliFixture } from '../test-support/run-cli.js';

test('the watcher queues a pending task once and ignores stale and unrelated events', async t => {
  const input = [
    '{"event":"task.updated","task_id":12}',
    '{"event":"task.created","task_id":13,"channel":"demo-tasks:run-1"}',
    '{"event":"task.created","task_id":14,"status":"completed"}',
    'task.created Task #40: Wrong channel',
    'task.created Task #41: Already completed',
    '{"event":"task.created","task_id":42,"title":"Fix typo }","channel":"demo-tasks"}',
    'task.created Task #42: Duplicate',
  ].join('\n');
  const fixture = cliFixture(t, { env: { WATCH_EVENTS: input, NO_CHANGES: '1' } });
  const child = spawn(process.execPath, ['index.js', 'watch'], {
    cwd: fixture.cwd, env: fixture.env, timeout: 60000, killSignal: 'SIGKILL',
  });
  const closed = once(child, 'close');
  const queued = [];
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      const entry = JSON.parse(line);
      if (entry.msg === 'Watch: queuing task') queued.push(entry.taskId);
      if (entry.msg === 'All attempts complete') child.kill('SIGTERM');
    }
    assert.deepEqual(await closed, [0, null]);
    assert.deepEqual(queued, [42]);
    const calls = fixture.calls();
    assert.deepEqual(calls.filter(([, action]) => action === 'get').map(call => call[2]), ['40', '41', '42']);
    assert.equal(calls.filter(([, action]) => action === 'complete').length, 1);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }
});
