import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { scratchSync } from '@tools/test-scratch';
import { afterEach, describe, expect, it } from 'bun:test';

import {
  CONTRACT_VERSION_PATH,
  CORPUS_FIXTURES,
  gitPort,
  lintCorpusVersion,
} from './corpus-version-lint';

const SCRIPT = join(import.meta.dir, 'corpus-version-base.ts');
const roots: string[] = [];

function git(root: string, ...args: string[]): string {
  const invocation = Bun.spawnSync({
    cmd: ['git', ...args],
    cwd: root,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const message =
    new TextDecoder().decode(invocation.stdout) + new TextDecoder().decode(invocation.stderr);
  if (invocation.exitCode !== 0) throw new Error(message);
  return new TextDecoder().decode(invocation.stdout).trim();
}

function commit(root: string, contents: string): string {
  writeFileSync(join(root, 'boundary.txt'), contents);
  git(root, 'add', 'boundary.txt');
  git(root, 'commit', '-m', contents);
  return git(root, 'rev-parse', 'HEAD');
}

function history(): { root: string; first: string; base: string; head: string } {
  const root = scratchSync('wbs-corpus-base-');
  roots.push(root);
  git(root, 'init');
  git(root, 'config', 'user.name', 'Corpus Base Test');
  git(root, 'config', 'user.email', 'corpus-base@example.invalid');
  const first = commit(root, 'first');
  const base = commit(root, 'base');
  const head = commit(root, 'head');
  git(root, 'update-ref', 'refs/remotes/origin/main', first);
  return { root, first, base, head };
}

function chooseBase(root: string, env: Record<string, string>): ReturnType<typeof Bun.spawnSync> {
  return Bun.spawnSync({
    cmd: [process.execPath, SCRIPT],
    cwd: root,
    env: { ...process.env, ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  });
}

function stdoutOf(invocation: ReturnType<typeof Bun.spawnSync>): string {
  return new TextDecoder().decode(invocation.stdout).trim();
}

function stderrOf(invocation: ReturnType<typeof Bun.spawnSync>): string {
  return new TextDecoder().decode(invocation.stderr).trim();
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('the corpus comparison boundary used by CI', () => {
  it('returns the immutable before SHA for a push', () => {
    // Proof: returned `HEAD` from the production push branch. This failed with
    // `Received: "HEAD"` instead of the before SHA; 6 passed / 1 failed,
    // watched 2026-09-08.
    const { root, base } = history();

    const invocation = chooseBase(root, {
      EVENT_NAME: 'push',
      PUSH_BEFORE: base,
    });

    expect(invocation.exitCode).toBe(0);
    expect(stdoutOf(invocation)).toBe(base);
  });

  it('returns the merge base for an immutable merge-group SHA', () => {
    // Proof: removed the merge-group branch from the production selector. This
    // invocation exited 1 instead of 0; 8 passed / 2 failed, watched 2026-09-08.
    const { root, base } = history();

    const invocation = chooseBase(root, {
      EVENT_NAME: 'merge_group',
      MERGE_GROUP_BASE_SHA: base,
    });

    expect(invocation.exitCode).toBe(0);
    expect(stdoutOf(invocation)).toBe(base);
  });

  it('refuses a merge-group event without its immutable base SHA', () => {
    // Proof: removed the merge-group branch from the production selector. The
    // error named the absent boundary rule instead of `MERGE_GROUP_BASE_SHA`;
    // 8 passed / 2 failed, watched 2026-09-08.
    const { root } = history();

    const invocation = chooseBase(root, {
      EVENT_NAME: 'merge_group',
    });

    expect(invocation.exitCode).not.toBe(0);
    expect(stderrOf(invocation)).toContain('MERGE_GROUP_BASE_SHA');
  });

  it('uses the first parent of the scheduled immutable checkout', () => {
    const { root, base, head } = history();
    const scheduled = chooseBase(root, { EVENT_NAME: 'schedule', GITHUB_SHA: head });
    expect(scheduled.exitCode).toBe(0);
    expect(stdoutOf(scheduled)).toBe(base);
    const stale = chooseBase(root, { EVENT_NAME: 'schedule', GITHUB_SHA: base });
    expect(stale.exitCode).not.toBe(0);
    expect(stderrOf(stale)).toContain('Full CI checkout does not match GITHUB_SHA');
  });

  it('refuses a changed corpus without a version bump on manual p30 even if base_ref is HEAD', () => {
    const { root } = history();
    for (const path of [CONTRACT_VERSION_PATH, ...CORPUS_FIXTURES])
      mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(
      join(root, CONTRACT_VERSION_PATH),
      'export const SCHEDULER_CONTRACT_VERSION = 8;\n',
    );
    for (const path of CORPUS_FIXTURES)
      writeFileSync(
        join(root, path),
        JSON.stringify({ contractVersion: 8, cases: { changed: false } }),
      );
    git(root, 'add', '--', CONTRACT_VERSION_PATH, ...CORPUS_FIXTURES);
    git(root, 'commit', '-m', 'seed recorded corpus');
    const before = git(root, 'rev-parse', 'HEAD');
    writeFileSync(
      join(root, CORPUS_FIXTURES[0]),
      JSON.stringify({ contractVersion: 8, cases: { changed: true } }),
    );
    git(root, 'add', '--', CORPUS_FIXTURES[0]);
    git(root, 'commit', '-m', 'change cases without a bump');
    const head = git(root, 'rev-parse', 'HEAD');
    const selected = chooseBase(root, {
      EVENT_NAME: 'workflow_dispatch',
      CI_DISPATCH_SCOPE: 'p30',
      DISPATCH_BASE_REF: head,
      GITHUB_SHA: head,
    });
    expect(selected.exitCode).toBe(0);
    const base = stdoutOf(selected);
    const issues = lintCorpusVersion({ base, head }, gitPort(root));
    expect(issues).toHaveLength(1);
    expect(issues[0]?.reason).toContain('it did not increase');
    expect(base).toBe(before);
    const stale = chooseBase(root, {
      EVENT_NAME: 'workflow_dispatch',
      CI_DISPATCH_SCOPE: 'p30',
      DISPATCH_BASE_REF: head,
      GITHUB_SHA: before,
    });
    expect(stale.exitCode).toBe(1);
    expect(stderrOf(stale)).toContain('Full CI checkout does not match GITHUB_SHA');
  });

  it('refuses an event with no modeled comparison boundary', () => {
    // Proof: returned `HEAD` for an unsupported event. This failed on
    // `Expected: not 0, Received: 0`; 9 passed / 1 failed, watched 2026-09-08.
    const { root } = history();

    const invocation = chooseBase(root, {
      EVENT_NAME: 'unmodeled',
    });

    expect(invocation.exitCode).not.toBe(0);
    expect(stderrOf(invocation)).toContain('no boundary rule for event unmodeled');
  });

  it('refuses an unknown dispatch corpus scope', () => {
    const { root, head } = history();
    const invocation = chooseBase(root, {
      EVENT_NAME: 'workflow_dispatch',
      CI_DISPATCH_SCOPE: 'p300',
      DISPATCH_BASE_REF: head,
      GITHUB_SHA: head,
    });
    expect(invocation.exitCode).toBe(1);
    expect(stderrOf(invocation)).toContain('Unknown corpus comparison dispatch scope: p300');
  });

  it('terminates option parsing before a dispatch revision beginning with a dash', () => {
    // Proof: removed `--` from the production `git merge-base` invocation.
    // Git reported `unknown switch 'f'` instead of naming `-foo` as the invalid
    // revision, and this assertion failed; 3 passed / 1 failed, watched
    // 2026-09-08.
    const { root } = history();

    const invocation = chooseBase(root, {
      EVENT_NAME: 'workflow_dispatch',
      CI_DISPATCH_SCOPE: 'p20',
      DISPATCH_BASE_REF: '-foo',
    });

    expect(invocation.exitCode).not.toBe(0);
    expect(stderrOf(invocation)).toContain('-foo');
    expect(stderrOf(invocation)).not.toContain('unknown option');
  });

  it('returns the merge base for a valid dispatch revision', () => {
    const { root, base } = history();

    const invocation = chooseBase(root, {
      EVENT_NAME: 'workflow_dispatch',
      CI_DISPATCH_SCOPE: 'p20',
      DISPATCH_BASE_REF: 'HEAD~1',
    });

    expect(invocation.exitCode).toBe(0);
    expect(stdoutOf(invocation)).toBe(base);
  });
});
