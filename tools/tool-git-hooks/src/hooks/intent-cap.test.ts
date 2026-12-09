import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { scratchSync } from '@tools/test-scratch';
import { expect, test } from 'bun:test';

const workspace = new URL('../../../../', import.meta.url);
const hook = new URL('doc-caps.ts', import.meta.url).pathname;

test('CI caps changed intent text, preserves template comments and leaves legacy proposals alone', () => {
  const repo = scratchSync('intent-cap-');
  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  const commit = () => {
    git('add', '.');
    git('commit', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  };
  const check = (base: string) =>
    Bun.spawnSync([process.execPath, hook, '--changed-intents', base], { cwd: repo });
  const change = (name: string, words: number, schema: string, comment = '') => {
    const folder = join(repo, 'openspec/changes', name);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, '.openspec.yaml'), `schema: ${schema}\n`);
    writeFileSync(join(folder, 'proposal.md'), `${'word '.repeat(words)}\n${comment}\n`);
  };
  git('init', '-q');
  git('config', 'user.email', 'intent@example.invalid');
  git('config', 'user.name', 'Intent test');
  writeFileSync(join(repo, 'LLM_README.md'), 'index\n');
  symlinkSync(new URL('node_modules', workspace).pathname, join(repo, 'node_modules'));
  for (const schema of ['sdd-lean', 'twilight-v1']) {
    cpSync(
      new URL('openspec/schemas/' + schema, workspace),
      join(repo, 'openspec/schemas', schema),
      {
        recursive: true,
      },
    );
  }
  writeFileSync(join(repo, 'openspec/config.yaml'), 'schema: sdd-lean\n');
  const template = readFileSync(
    join(repo, 'openspec/schemas/sdd-lean/templates/proposal.md'),
    'utf8',
  );
  const comment = /<!--[\s\S]*?-->/.exec(template)?.[0];
  if (!comment) throw new Error('Missing intent template comment');
  change('untouched', 430, 'sdd-lean');
  change('switch-to-intent', 401, 'spec-driven');
  change('inherit-intent', 401, 'spec-driven');
  let base = commit();
  change('at-cap', 400, 'sdd-lean', comment);
  change('legacy', 410, 'spec-driven');
  commit();
  const allowed = check(base);
  expect(allowed.exitCode, allowed.stderr.toString()).toBe(0);
  base = git('rev-parse', 'HEAD');
  change('at-cap', 401, 'sdd-lean', comment);
  change('new-over', 401, 'sdd-lean');
  unlinkSync(join(repo, 'openspec/changes/new-over/.openspec.yaml'));
  change('custom-comment', 400, 'sdd-lean', '<!-- additional author words -->');
  commit();
  const refused = check(base);
  expect(refused.exitCode).toBe(1);
  for (const name of ['at-cap', 'new-over', 'custom-comment'])
    expect(refused.stderr.toString()).toContain(`openspec/changes/${name}/proposal.md`);
  expect(refused.stderr.toString()).toContain('401 words, capped at 400');

  base = git('rev-parse', 'HEAD');
  writeFileSync(
    join(repo, 'openspec/changes/switch-to-intent/.openspec.yaml'),
    'schema: twilight-v1\n',
  );
  unlinkSync(join(repo, 'openspec/changes/inherit-intent/.openspec.yaml'));
  commit();
  const transitioned = check(base);
  expect(transitioned.exitCode).toBe(1);
  for (const name of ['switch-to-intent', 'inherit-intent'])
    expect(transitioned.stderr.toString()).toContain(`openspec/changes/${name}/proposal.md`);

  const invalidBase = check('HEAD');
  expect(invalidBase.exitCode).toBe(1);
  expect(invalidBase.stderr.toString()).toContain('full Git base SHA');
  base = git('rev-parse', 'HEAD');
  const proposal = join(repo, 'openspec/changes/new-over/proposal.md');
  unlinkSync(proposal);
  symlinkSync('../at-cap/proposal.md', proposal);
  commit();
  const indirect = check(base);
  expect(indirect.exitCode).toBe(1);
  expect(indirect.stderr.toString()).toContain('requires a regular file');
}, 20_000);
