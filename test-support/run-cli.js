import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Run the real CLI in a disposable checkout. Only fixture binaries are on PATH.
export function cliFixture(t, { env = {}, projects, claude = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ats-runner-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = new URL('../', import.meta.url);
  for (const file of ['package.json', 'index.js']) {
    copyFileSync(new URL(file, source), join(root, file));
  }
  const lib = new URL('lib/', source);
  if (existsSync(lib)) cpSync(lib, join(root, 'lib'), { recursive: true });

  writeFileSync(join(root, 'calls'), '');
  const commands = ['ats', 'git', 'gh'];
  if (claude) commands.push('claude');
  for (const command of commands) {
    copyFileSync(new URL('./mock-command.sh', import.meta.url), join(root, command));
    chmodSync(join(root, command), 0o755);
  }

  writeFileSync(join(root, 'config.json'), JSON.stringify({
    projects: projects ?? { demo: { repo: root, channel: 'demo-tasks', github: 'example/demo' } },
    ats_bin: join(root, 'ats'),
    claude_bin: join(root, 'claude'),
  }));
  return {
    cwd: root,
    env: { ...env, PATH: root },
    calls: () => readFileSync(join(root, 'calls'), 'utf8').split('\0\0').filter(Boolean).map(call => call.split('\0')),
  };
}

export function runCli(t, args, options) {
  const fixture = cliFixture(t, options);
  const result = spawnSync(process.execPath, ['index.js', ...args], {
    cwd: fixture.cwd, env: fixture.env, timeout: 60000, encoding: 'utf8',
  });
  if (result.error) throw result.error;
  const logs = result.stdout.split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line));
  return { ...result, calls: fixture.calls(), logs };
}
