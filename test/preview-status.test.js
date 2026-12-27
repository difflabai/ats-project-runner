import test from 'node:test';
import assert from 'node:assert/strict';
import { runCli } from '../test-support/run-cli.js';

function page(first, count) {
  const tasks = Array.from({ length: count }, (_, i) => ({
    id: first + i, title: 'Task [a]', payload: { attempts: 2 },
  }));
  return `${JSON.stringify(tasks, null, 2)}\n\n${count} task(s) found\n`;
}

function verifyPages(calls, offsets) {
  assert.equal(calls.length, offsets.length);
  for (const [i, call] of calls.entries()) {
    assert.deepEqual(call.slice(0, 2), ['ats', 'list']);
    for (const [flag, expected] of [
      ['--channel', 'demo-tasks'], ['--status', 'pending'], ['-f', 'json'],
      ['--limit', '50'], ['--offset', String(offsets[i])],
    ]) {
      assert.equal(call[call.indexOf(flag) + 1], expected, flag);
    }
  }
}

for (const [total, pages, offsets] of [
  [0, ['No tasks found.'], [0]],
  [0, ['[]'], [0]],
  [50, [page(1, 50), 'No tasks found.'], [0, 50]],
  [51, [page(1, 50), page(51, 1)], [0, 50]],
  [101, [page(1, 50), page(51, 50), page(101, 1)], [0, 50, 100]],
]) {
  const format = pages[0] === 'No tasks found.' ? 'empty message' : 'JSON';
  test(`status counts ${total} pending tasks across ${pages.length} page(s) of ${format}`, t => {
    const [PAGE_0, PAGE_50, PAGE_100] = pages;
    const { status, stdout, calls } = runCli(t, ['status'], { env: { PAGE_0, PAGE_50, PAGE_100 }, claude: false });
    assert.equal(status, 0);
    assert.equal(stdout.trim().split(/\s+/).at(-1), String(total));
    verifyPages(calls, offsets);
  });
}

for (const [label, response] of [['failure', undefined], ['malformed data', '{'], ['repeated IDs', page(1, 50)]]) {
  test(`status flags ${label} on a later page and never prints a partial count`, t => {
    const { status, stdout, calls } = runCli(t, ['status'], {
      env: { PAGE_0: page(1, 50), PAGE_50: response }, claude: false,
    });
    assert.equal(status, 1);
    assert.match(stdout, /example\/demo\s+ERR\s*$/);
    verifyPages(calls, [0, 50]);
  });
}

test('dry-run previews task routing with only ATS version and get calls', t => {
  const { status, stdout, calls } = runCli(t, ['run', '42', '--dry-run', '--attempts', '3'], { claude: false });
  assert.equal(status, 0);
  assert.match(stdout, /Project:\s+demo/);
  assert.match(stdout, /Mode:\s+oneshot/);
  assert.match(stdout, /Iterations:\s+1/);
  assert.match(stdout, /task\/42-fix-typo-run3/);
  assert.match(stdout, /Claude prompt preview[\s\S]*Fix typo/);
  assert.deepEqual(calls, [['ats', '--version'], ['ats', 'get', '42', '-f', 'json']]);
});

test('a failed channel does not hide other projects or truncate long paths', t => {
  const repo = '/a/long/path/that/would/otherwise/truncate/the/project/name';
  const projects = {
    first: { channel: 'unavailable', repo: '/example/first', github: 'example/first' },
    second: { channel: 'demo-tasks', repo, github: 'example/second' },
  };
  const { status, stdout } = runCli(t, ['status'], { projects, env: { PAGE_0: page(1, 2) }, claude: false });
  assert.equal(status, 1);
  assert.match(stdout, /example\/first\s+ERR/);
  assert.ok(stdout.includes(repo));
  assert.match(stdout, /example\/second\s+2\s*$/);
});

test('dry-run reflects the project iteration cap without starting Claude', t => {
  const projects = { demo: { channel: 'demo-tasks', repo: '/example/demo', github: 'example/demo', max_iterations: 3 } };
  const { status, stdout, calls } = runCli(t, ['run', '42', '--dry-run', '--iterations', '12'], { projects, claude: false });
  assert.equal(status, 0);
  assert.match(stdout, /Mode:\s+iterative \(override\)/);
  assert.match(stdout, /Iterations:\s+3/);
  assert.deepEqual(calls, [['ats', '--version'], ['ats', 'get', '42', '-f', 'json']]);
});
