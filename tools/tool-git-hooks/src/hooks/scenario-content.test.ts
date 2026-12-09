import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { scratchSync } from '@tools/test-scratch';
import { expect, test } from 'bun:test';

const hook = new URL('./scenario-content.ts', import.meta.url).pathname;
function fixture() {
  const root = scratchSync('scenario-content-');
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'user.email', 'scenario@example.invalid');
  git('config', 'user.name', 'Scenario test');
  function write(path: string, body: string) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  }
  return {
    write,
    commit() {
      git('add', '.');
      git('commit', '--allow-empty', '-qm', 'scenario');
      return git('rev-parse', 'HEAD');
    },
    check(base: string) {
      return Bun.spawnSync([process.execPath, hook, base], { cwd: root });
    },
  };
}

test('CI reports authored cells that GFM discards when rendering a table', () => {
  const repo = fixture();
  const base = repo.commit();
  const path = 'docs/architecture.md';
  const header = '| Check | Outcome |\n| --- | --- |\n';
  const malformed = '| `left | right` | failed on restore |';
  repo.write(path, header + malformed + '\n');
  repo.commit();
  const lost = repo.check(base);
  expect(lost.exitCode).toBe(1);
  expect(lost.stderr.toString()).toContain(
    path + ':3: rendered table drops content beyond column 2',
  );
  repo.write(
    path,
    header +
      '| `left \\| right` | failed on restore |' +
      '\n| short row |\n| value | empty extra cell | |\n\n```md\n' +
      header +
      malformed +
      '\n```\n',
  );
  repo.commit();
  const corrected = repo.check(base);
  expect(corrected.exitCode, corrected.stderr.toString()).toBe(0);
});

test('CI rejects comment-only, empty and unfilled template scenarios on canonical active deltas and live specs', () => {
  const repo = fixture();
  const base = repo.commit();
  const delta = 'openspec/changes/example/specs/twilight/layout/spec.md';
  const live = 'openspec/specs/layout/spec.md';
  repo.write(
    delta,
    '#### Scenario: Visible result\n\n<!-- coaching -->\n\n#### Scenario: Named\n\n- **WHEN** <!-- input -->\n- **THEN**: <!-- outcome -->\n',
  );
  repo.write(
    live,
    '#### Scenario: Empty\n\n### Requirement: Another rule\n\nThis text belongs to the next requirement.\n',
  );
  repo.commit();
  const checked = repo.check(base);
  expect(checked.exitCode).toBe(1);
  expect(checked.stderr.toString().trim().split('\n')).toEqual([
    delta + ':1: scenario has no authored content',
    delta + ':5: scenario has no authored content',
    live + ':1: scenario has no authored content',
  ]);
});

test('prose, tables and code are accepted, fenced headings, archived files, evidence copies and unedited legacy bodies are ignored', () => {
  const repo = fixture();
  const path = 'openspec/changes/example/specs/layout/spec.md';
  const older = '#### Scenario: Legacy\n\n<!-- previous author -->\n';
  repo.write(path, older);
  const base = repo.commit();
  repo.write(
    path,
    older +
      '\n#### Scenario: Prose\n\nThe view shows the saved rows.\n\n#### Scenario: Table\n\n| Input | Output |\n| --- | --- |\n| false | hidden |\n\n#### Scenario: Code\n\n~~~text\n#### Scenario: fenced heading\n~~~\n',
  );
  for (const exempt of [
    'openspec/changes/archive/old/specs/layout/spec.md',
    'openspec/changes/example/evidence/openspec/specs/layout/spec.md',
    'openspec/schemas/lean/templates/spec.md',
  ])
    repo.write(exempt, '#### Scenario: Example\n');
  repo.commit();
  const checked = repo.check(base);
  expect(checked.exitCode, checked.stderr.toString()).toBe(0);
  repo.write(path, older.replace('previous author', 'edited coaching'));
  repo.commit();
  expect(repo.check(base).exitCode).toBe(1);
});

test('both CI paths call the same scenario check with the validated base', () => {
  const workflow = readFileSync(
    new URL('../../../../.github/workflows/ci.yml', import.meta.url),
    'utf8',
  );
  for (const base of ['$base', '$INTENT_BASE'])
    expect(
      workflow.includes(
        'bun run tools/tool-git-hooks/src/hooks/scenario-content.ts "' + base + '"',
      ),
    ).toBe(true);
});
