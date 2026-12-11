import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { expect, test } from 'bun:test';

import { readIndexedJournal } from './historical-journal-location';
import { journalRevision } from './read-journal-command';

const revisions = [
  ['historical journal', journalRevision],
  ['Test Axes name review', '6043639bc832fa7e68ad8fddbcf724c033d30cc8'],
] as const;

for (const [name, revision] of revisions) {
  test(`a fresh checkout retains the ${name} commit in its history`, () => {
    // Proof: the pre-repair checkout failed with exit 128 without the journal object and
    // exit 1 after fetching both evidence commits without linking them to HEAD.
    const ancestry = spawnSync(
      'git',
      ['--no-replace-objects', 'merge-base', '--is-ancestor', revision, 'HEAD'],
      { cwd: join(import.meta.dir, '../../..'), encoding: 'utf8' },
    );
    expect(ancestry.status, ancestry.stderr || `HEAD does not retain ${revision}`).toBe(0);
  });
}

test('the step-catalogue journal index resolves original sections and checked receipts', () => {
  const checked = spawnSync(
    process.execPath,
    ['experiments/instruction-audit/catalogue-journal.mjs'],
    {
      cwd: join(import.meta.dir, '../../..'),
      encoding: 'utf8',
    },
  );
  expect(checked.status, checked.stderr).toBe(0);
});

test('the work-package journal links original tables in their observed sections', () => {
  const checked = spawnSync(
    process.execPath,
    ['experiments/instruction-audit/work-package-journal.mjs'],
    {
      cwd: join(import.meta.dir, '../../..'),
      encoding: 'utf8',
    },
  );
  expect(checked.status, checked.stderr).toBe(0);
  expect(JSON.parse(checked.stdout)).toEqual({ tables: 29, rows: 267, bytesRemoved: 63428 });
});

test('journal checks follow an archive when an active change reuses its name', () => {
  const root = mkdtempSync(join(tmpdir(), 'indexed-journal-'));
  const active = 'openspec/changes/example/verify.md';
  const archive = 'openspec/changes/archive/2026-12-11-example/verify.md';
  try {
    mkdirSync(join(root, dirname(active)), { recursive: true });
    mkdirSync(join(root, dirname(archive)), { recursive: true });
    const pinned = 'Historical receipt marker\n';
    writeFileSync(join(root, active), pinned);
    expect(readIndexedJournal(root, 'example', pinned).path).toBe(active);
    writeFileSync(join(root, archive), pinned);
    expect(() => readIndexedJournal(root, 'example', pinned)).toThrow('Expected one indexed');
    writeFileSync(join(root, active), 'New verification draft\n');
    expect(readIndexedJournal(root, 'example', pinned)).toEqual({ path: archive, body: pinned });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
