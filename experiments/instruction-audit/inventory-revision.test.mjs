import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { gzipSync, gunzipSync } from 'node:zlib';

import { file, spawnSync } from 'bun';
import { expect, test } from 'bun:test';

const script = join(import.meta.dir, 'inventory.mjs');

test('an explicit revision inventories committed bytes in a separate output directory', async () => {
  const root = mkdtempSync(join(tmpdir(), 'puni-inventory-revision-'));
  try {
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
    git('init', '--quiet');
    const rule = 'The importer MUST reject an empty record.\n';
    writeFileSync(join(root, '.cursorrules'), rule);
    git('add', '.cursorrules');
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.hooksPath=/dev/null',
      'commit',
      '-qm',
      'inventory fixture',
    );
    const revision = git('rev-parse', 'HEAD');
    const blob = git('rev-parse', 'HEAD:.cursorrules');
    writeFileSync(join(root, '.cursorrules'), 'Replacement commit.\n');
    git('add', '.cursorrules');
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.hooksPath=/dev/null',
      'commit',
      '-qm',
      'replacement fixture',
    );
    git('replace', revision, git('rev-parse', 'HEAD'));
    writeFileSync(join(root, '.cursorrules'), 'Uncommitted rule.\n');
    writeFileSync(join(root, 'AGENTS.md'), 'Untracked instructions.\n');

    const output = join(root, 'inventory');
    const run = (args) => spawnSync([process.execPath, script, ...args], { cwd: root });
    const result = run([output, `--revision=${revision}`]);
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    const [inventoryRow] = (await file(join(output, 'files.tsv')).text())
      .trimEnd()
      .split('\n')
      .slice(1);
    expect(inventoryRow.split('\t')).toEqual([
      '1',
      'baseline',
      '.cursorrules',
      '100644',
      blob,
      String(Buffer.byteLength(rule)),
      'agent-rules',
      '',
      '1',
    ]);
    const claims = gunzipSync(await file(join(output, 'claims.tsv.gz')).bytes()).toString();
    expect(claims.trimEnd().split('\n').slice(1)).toEqual([
      `1\t1\t1\t0\t${Buffer.byteLength(rule.trimEnd())}\tM\tconstraint-and-observable`,
    ]);
    expect((await file(join(output, 'inventory-summary.json')).json()).baseline).toBe(revision);
    expect(run([`--revision=${revision}`]).exitCode).toBe(1);
    const alias = join(root, 'frozen-inventory');
    symlinkSync(import.meta.dir, alias);
    expect(run([alias, `--revision=${revision}`]).exitCode).toBe(1);
    expect(run([output, `--revision=${blob}`]).exitCode).toBe(1);
    const verification = [output, `--revision=${revision}`, '--verify'];
    const reproduced = run(verification);
    expect(reproduced.exitCode, reproduced.stderr.toString()).toBe(0);
    const tampered = gzipSync(claims.replace('constraint-and-observable', 'tampered-claim'));
    writeFileSync(join(output, 'claims.tsv.gz'), tampered);
    const rejected = run(verification);
    expect(rejected.exitCode).toBe(1);
    expect(rejected.stderr.toString()).toContain('Inventory differs: claims.tsv.gz');
    expect(await file(join(output, 'claims.tsv.gz')).bytes()).toEqual(new Uint8Array(tampered));
    expect(run([output, 'reuse', '--verify']).exitCode).toBe(1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
