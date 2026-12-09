import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { scratchSync } from '@tools/test-scratch';
import { expect, test } from 'bun:test';

const launcher = new URL('../../../bin/claude-repair.sh', import.meta.url);
const request = 'Repair the boundary in line two.\nPreserve the working copy.';
const profiles = {
  'calendar-date': 'libs/wbs/domain/domain/src/workday.ts',
  'skill-links': 'tools/tool-devsync/src/current-documents.ts',
} as const;

function put(path: string, bytes: string | Buffer) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
}

function fixture(profile: keyof typeof profiles) {
  const root = scratchSync('claude-repair-');
  const repo = join(root, 'caller');
  const temporary = join(root, 'temporary');
  mkdirSync(temporary);
  const implementation = profiles[profile];
  const tests = implementation.replace(/\.ts$/, '.test.ts');
  const files = [implementation, tests];
  const read = (path: string) => readFileSync(join(repo, path), 'utf8');
  put(join(repo, 'bin/claude-repair.sh'), readFileSync(launcher));
  put(join(repo, 'AGENTS.md'), 'full repository instructions\n');
  put(join(repo, '.agents/skills/example/SKILL.md'), 'private project skill\n');
  put(join(repo, '.claude/CLAUDE.md'), 'provider instructions\n');
  for (const path of files) put(join(repo, path), 'committed ' + path + '\n');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });
  git('init', '-q');
  git('add', '.');
  git(
    '-c',
    'user.name=Repair',
    '-c',
    'user.email=repair@example.invalid',
    'commit',
    '-qm',
    'fixture',
  );
  put(join(repo, implementation), read(implementation) + 'local edit\n');
  const before = files.map(read);
  const status = git('status', '--porcelain');
  const fake = join(root, 'installed', 'claude');
  put(
    fake,
    `#!/usr/bin/env bash
set -eu
printf '%s\\0' "$@" > "$RECEIPT/args"
cat > "$RECEIPT/prompt"
find . -mindepth 1 ! -type d -print | LC_ALL=C sort > "$RECEIPT/files"
printf 'private model response\\n'
if [[ $MODE != unchanged ]]; then
  printf 'updated implementation\\n' >> "$IMPLEMENTATION"
  printf 'updated regression\\n' >> "$REGRESSION"
fi
if [[ $MODE == failure ]]; then exit 37; fi
`,
  );
  chmodSync(fake, 0o755);
  function run(mode: 'edited' | 'failure' | 'unchanged') {
    const execution = Bun.spawnSync(
      ['bash', join(repo, 'bin/claude-repair.sh'), profile, request],
      {
        cwd: root,
        env: {
          PATH: dirname(fake) + ':/usr/bin:/bin',
          TMPDIR: temporary,
          RECEIPT: root,
          MODE: mode,
          IMPLEMENTATION: implementation,
          REGRESSION: tests,
        },
      },
    );
    expect(files.map(read)).toEqual(before);
    expect(git('status', '--porcelain')).toBe(status);
    expect(readdirSync(temporary)).toEqual([]);
    return execution;
  }
  return { root, repo, files, before, run };
}

for (const profile of Object.keys(profiles) as (keyof typeof profiles)[]) {
  test(profile + ' exposes only its current file pair and emits an applicable patch', () => {
    const { root, repo, files, before, run } = fixture(profile);
    const executed = run('edited');
    expect(executed.exitCode, executed.stderr.toString()).toBe(0);
    // Proof: adding the caller's root instructions and skill directory made both profiles fail here.
    expect(readFileSync(join(root, 'files'), 'utf8').trimEnd().split('\n')).toEqual(
      files.map((p) => './' + p).sort(),
    );
    const [implementation, regression] = files;
    expect(readFileSync(join(root, 'args'), 'utf8').split('\0').slice(0, -1)).toEqual([
      '--print',
      '--model',
      'sonnet',
      '--effort',
      'medium',
      '--no-session-persistence',
      '--safe-mode',
      '--restricted',
      '--strict-mcp-config',
      '--setting-sources',
      '',
      '--disable-slash-commands',
      '--permission-mode',
      'dontAsk',
      '--tools',
      'Read,Glob,Edit',
      '--allowedTools',
      ...files.map((p) => 'Read(./' + p + ')'),
      ...files.map((p) => 'Edit(./' + p + ')'),
      'Glob',
      '--append-system-prompt',
      '# Repository\n\nUse Bun and Nx for workspace commands.\n',
    ]);
    expect(readFileSync(join(root, 'prompt'), 'utf8')).toBe(
      request +
        '\n\nEdit ' +
        implementation +
        ' and its regression file ' +
        regression +
        ' as needed. The caller runs the tests.\n',
    );
    const patch = executed.stdout.toString();
    expect(patch).not.toContain('private model response');
    execFileSync('git', ['apply', '--check', '-'], { cwd: repo, input: patch });
    const copy = join(root, 'recipient');
    files.forEach((p, i) => {
      put(join(copy, p), before[i]);
    });
    execFileSync('git', ['apply', '-'], { cwd: copy, input: patch });
    expect(files.map((p) => readFileSync(join(copy, p), 'utf8'))).toEqual([
      before[0] + 'updated implementation\n',
      before[1] + 'updated regression\n',
    ]);
  });
}

test('a failed transport or successful no-op returns no patch and preserves the caller', () => {
  const { run } = fixture('skill-links');
  // Proof: swallowing exit 37 returned a patch for edits made before the simulated transport failure.
  const failed = run('failure');
  expect(failed.exitCode).toBe(37);
  expect(failed.stdout.byteLength).toBe(0);
  expect(failed.stderr.toString()).toContain('Claude failed (exit 37)');
  const unchanged = run('unchanged');
  expect(unchanged.exitCode).toBe(1);
  expect(unchanged.stdout.byteLength).toBe(0);
  expect(unchanged.stderr.toString()).toContain('Claude produced no change');
});
