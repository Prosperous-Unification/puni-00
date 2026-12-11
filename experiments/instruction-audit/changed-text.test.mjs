import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import process from 'node:process';

import { file, spawnSync } from 'bun';
import { expect, test } from 'bun:test';

test('the change census includes rules and documentation formats indexed at baseline', async () => {
  const root = mkdtempSync(join(tmpdir(), 'puni-instruction-delta-'));
  try {
    const audit = join(root, 'experiments/instruction-audit');
    mkdirSync(audit, { recursive: true });
    for (const file of ['changed-text.mjs', 'document-paths.mjs'])
      copyFileSync(join(import.meta.dir, file), join(audit, file));
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
    const write = (path, value) => {
      const target = join(root, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, value);
    };
    git('init', '--quiet');
    const initial = { '.cursorrules': 'old rule\n', 'docs/interface.mdx': 'old text\n' };
    for (const [path, value] of Object.entries(initial)) write(path, value);
    git('add', '--', ...Object.keys(initial));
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
      'fixture',
    );
    const baseline = git('rev-parse', 'HEAD');
    const rows = Object.entries(initial).map(([path, value], index) =>
      [
        index + 1,
        'baseline',
        path,
        '100644',
        git('rev-parse', `HEAD:${path}`),
        Buffer.byteLength(value),
      ].join('\t'),
    );
    writeFileSync(join(audit, 'protocol.json'), JSON.stringify({ baseline }));
    writeFileSync(join(audit, 'files.tsv'), `header\n${rows.join('\n')}\n`);

    rmSync(join(root, '.cursorrules'));
    write('apps/sample/.cursor/rules/wbs.mdc', 'new rule\n');
    write('docs/interface.mdx', 'new interface\n');
    write('docs/operator.rst', 'operator notes\n');
    write('docs/readme.md', 'new markdown\n');

    const result = spawnSync([process.execPath, join(audit, 'changed-text.mjs'), '--write']);
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    const ledger = await file(join(audit, 'text-changes.tsv')).text();
    const entries = ledger
      .trimEnd()
      .split('\n')
      .slice(1)
      .map((line) => line.split('\t'));
    expect(entries.map((entry) => entry.slice(0, 4))).toEqual([
      ['.cursorrules', 'agent-rules', '9', '0'],
      ['apps/sample/.cursor/rules/wbs.mdc', 'agent-rules', '0', '9'],
      ['docs/interface.mdx', 'document', '9', '14'],
      ['docs/operator.rst', 'document', '0', '15'],
      ['docs/readme.md', 'markdown', '0', '13'],
    ]);
    expect(entries[0].slice(5)).toEqual([git('rev-parse', 'HEAD:.cursorrules'), '-']);
    expect(entries[1].slice(5)).toEqual([
      '-',
      git('hash-object', 'apps/sample/.cursor/rules/wbs.mdc'),
    ]);

    rmSync(join(root, 'docs/readme.md'));
    const footprint = spawnSync([process.execPath, join(audit, 'changed-text.mjs'), '--footprint']);
    expect(footprint.exitCode, footprint.stderr.toString()).toBe(0);
    expect(JSON.parse(footprint.stdout.toString()).productionMarkdownDelta).toBe(0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
