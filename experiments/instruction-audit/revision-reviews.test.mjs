import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

import { scratchSync } from '../../tools/test/scratch/index.ts';

import { repositoryGitEnvironment, revisionReviews } from './revision-reviews.mjs';

test('later audit reviews recover exact Git wording and reject a mismatched line', () => {
  const root = scratchSync('audit-revision-review-');
  const env = repositoryGitEnvironment();
  const git = (...args) => execFileSync('git', args, { cwd: root, env, encoding: 'utf8' }).trim();
  git('init', '-q');
  writeFileSync(join(root, 'design.md'), 'first line\nexact reviewed wording\n');
  git('add', 'design.md');
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '-qm',
    'fixture',
  );
  const revision = git('rev-parse', 'HEAD');
  const ledger = 'experiments/instruction-audit/fixture-claims.tsv.gz';
  const policy = join(root, 'docs/wiki-policy/policy.json');
  mkdirSync(dirname(policy), { recursive: true });
  mkdirSync(dirname(join(root, ledger)), { recursive: true });
  writeFileSync(
    policy,
    JSON.stringify({
      classificationPolicy: {
        binaryDeclarations: [
          {
            path: ledger,
            consumer: 'experiments/instruction-audit/README.md',
            regenerationAuthority: { kind: 'external' },
          },
        ],
      },
    }),
  );
  const header =
    'original_commit\toriginal_path\tstart_byte\tend_byte\tline\tinitial_class\treview_disposition\tscope';
  const write = (firstLine, columns = header) => {
    const row = [revision, 'design.md', 11, 33, firstLine, 'M', 'reviewed', 'fixture'];
    writeFileSync(join(root, ledger), gzipSync(columns + '\n' + row.join('\t') + '\n'));
  };

  write(2);
  expect([...revisionReviews(root)]).toEqual([
    {
      ledger,
      ledgerLine: 2,
      revision,
      path: 'design.md',
      start: 11,
      end: 33,
      firstLine: 2,
      initialClass: 'M',
      disposition: 'reviewed',
      wording: 'exact reviewed wording',
      details: { scope: 'fixture' },
    },
  ]);
  write(3);
  expect(() => [...revisionReviews(root)]).toThrow('fixture-claims.tsv.gz:2');
  write(2, header.replace('start_byte', 'first_byte'));
  expect(() => [...revisionReviews(root)]).toThrow('invalid coordinate header');
});

test('published later-review coordinates resolve in the repository', () => {
  const root = resolve(import.meta.dir, '../..');
  const rows = [...revisionReviews(root)];
  expect(
    rows.some(
      ({ ledger, wording }) =>
        ledger.endsWith('/work-package-rename-sql-claims.tsv.gz') &&
        wording.includes('ALTER TABLE'),
    ),
  ).toBe(true);
});
